import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  type DocumentReference,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type {
  AttachmentMimeType,
  CloudUserProfile,
  CollectionType,
  ConflictRecord,
  DeletedCloudIds,
  DeviceSession,
  EditorPreferences,
  Folder,
  StoryProject,
  ThemeMode,
  VaultAttachment,
  VaultData,
  VaultDocument,
  WritingStats,
} from '../types/vault';
import {
  isDriveBackedAttachment,
  isFirestorePointerSyncable,
} from './mediaProcessor';

const DEVICE_SESSION_KEY = 'pratiks_pen_device_session_id';
const THEME_STORAGE_KEY = 'pratiks_pen_theme';
const SYNC_QUEUE_PREFIX = 'pratiks_pen_sync_queue_';
const MIGRATED_FLAG_PREFIX = 'pratiks_pen_migrated_';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error: ', serialized);
  throw new Error(serialized);
}

export function isPermissionError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: string }).code || '').toLowerCase();
    if (code.includes('permission')) return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('permission');
}

async function withFreshTokenRetry<T>(user: User, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isPermissionError(err)) {
      try {
        await user.getIdToken(true);
        await new Promise((resolve) => setTimeout(resolve, 250));
      } catch {
        // Ignore token refresh errors; retry will surface the underlying error if any
      }
      return await fn();
    }
    throw err;
  }
}

export function formatSyncErrorForUi(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Cloud sync failed. Your edits are saved locally and will retry.';
  }
  try {
    const parsed = JSON.parse(err.message) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied while syncing with Firestore. Please sign out and sign in with Google again.';
      }
      if (parsed.error.toLowerCase().includes('quota')) {
        return 'Daily Firestore free-tier quota exceeded. Your notes remain saved locally and will resume syncing tomorrow.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message;
}

export interface OfflineSyncQueue {
  dirtyDocBaseTimes: Record<string, string>;
  deletedDocumentIds: string[];
  dirtyStoryIds: string[];
  deletedStoryIds: string[];
  dirtyFolderIds: string[];
  deletedFolderIds: string[];
  dirtyAttachmentIds: string[];
  deletedAttachmentIds: string[];
  settingsDirty: boolean;
}

const DEFAULT_PREFS: EditorPreferences = {
  fontSize: 17,
  lineHeight: 1.75,
  editorFont: 'sans',
  autoLockMinutes: 15,
};

const DEFAULT_STATS: WritingStats = {
  streakDays: 0,
  lastWriteDate: '',
  dailyWords: {},
};

const VALID_COLLECTIONS = new Set<CollectionType>([
  'stories',
  'poetry',
  'ideas',
  'journal',
]);
const VALID_PALETTES = new Set<StoryProject['coverPalette']>([
  'gold',
  'crimson',
  'emerald',
  'slate',
]);

function sanitizeId(rawId: string, fallbackPrefix = 'item'): string {
  const cleaned = String(rawId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

function sanitizeCollection(val: unknown): CollectionType {
  return VALID_COLLECTIONS.has(val as CollectionType)
    ? (val as CollectionType)
    : 'stories';
}

function sanitizePrefs(prefs?: Partial<EditorPreferences> | null): EditorPreferences {
  const fontSize = Number(prefs?.fontSize);
  const lineHeight = Number(prefs?.lineHeight);
  const autoLockMinutes = Number(prefs?.autoLockMinutes);
  return {
    fontSize: Number.isFinite(fontSize) ? Math.min(40, Math.max(10, fontSize)) : 17,
    lineHeight: Number.isFinite(lineHeight) ? Math.min(3, Math.max(1, lineHeight)) : 1.75,
    editorFont: prefs?.editorFont === 'serif' ? 'serif' : 'sans',
    autoLockMinutes: Number.isFinite(autoLockMinutes)
      ? Math.min(1440, Math.max(0, Math.round(autoLockMinutes)))
      : 15,
  };
}

function sanitizeStats(stats?: Partial<WritingStats> | null): WritingStats {
  const streakDays = Number(stats?.streakDays);
  const rawDaily = stats?.dailyWords && typeof stats.dailyWords === 'object' ? stats.dailyWords : {};
  const entries = Object.entries(rawDaily)
    .filter(([k, v]) => typeof k === 'string' && typeof v === 'number' && Number.isFinite(v))
    .slice(-3660);
  return {
    streakDays: Number.isFinite(streakDays)
      ? Math.min(100000, Math.max(0, Math.round(streakDays)))
      : 0,
    lastWriteDate: String(stats?.lastWriteDate || '').slice(0, 32),
    dailyWords: Object.fromEntries(entries),
  };
}

function toIso(val: unknown, fallback?: string): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return fallback || new Date().toISOString();
}

async function getDocPreferServer(ref: DocumentReference) {
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    if (isPermissionError(err)) {
      throw err;
    }
    return await getDoc(ref);
  }
}

export function getSavedTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyThemeToDom(theme: ThemeMode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function getOrCreateDeviceSessionId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_SESSION_KEY);
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      existing = sanitizeId(existing, 'sess');
      localStorage.setItem(DEVICE_SESSION_KEY, existing);
    }
    return sanitizeId(existing, 'sess');
  } catch {
    return `sess-${Date.now()}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  let os = 'Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} on ${os}`;
}

export function hasMigratedUid(uid: string): boolean {
  try {
    return localStorage.getItem(`${MIGRATED_FLAG_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function markUidMigrated(uid: string) {
  try {
    localStorage.setItem(`${MIGRATED_FLAG_PREFIX}${uid}`, '1');
  } catch {
    // ignore
  }
}

export function loadOfflineQueue(uid: string): OfflineSyncQueue {
  const empty: OfflineSyncQueue = {
    dirtyDocBaseTimes: {},
    deletedDocumentIds: [],
    dirtyStoryIds: [],
    deletedStoryIds: [],
    dirtyFolderIds: [],
    deletedFolderIds: [],
    dirtyAttachmentIds: [],
    deletedAttachmentIds: [],
    settingsDirty: false,
  };
  try {
    const raw = localStorage.getItem(`${SYNC_QUEUE_PREFIX}${uid}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<OfflineSyncQueue>;
    return {
      dirtyDocBaseTimes: parsed.dirtyDocBaseTimes || {},
      deletedDocumentIds: parsed.deletedDocumentIds || [],
      dirtyStoryIds: parsed.dirtyStoryIds || [],
      deletedStoryIds: parsed.deletedStoryIds || [],
      dirtyFolderIds: parsed.dirtyFolderIds || [],
      deletedFolderIds: parsed.deletedFolderIds || [],
      dirtyAttachmentIds: parsed.dirtyAttachmentIds || [],
      deletedAttachmentIds: parsed.deletedAttachmentIds || [],
      settingsDirty: Boolean(parsed.settingsDirty),
    };
  } catch {
    return empty;
  }
}

export function saveOfflineQueue(uid: string, queue: OfflineSyncQueue) {
  try {
    localStorage.setItem(`${SYNC_QUEUE_PREFIX}${uid}`, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export function clearOfflineQueue(uid: string) {
  try {
    localStorage.removeItem(`${SYNC_QUEUE_PREFIX}${uid}`);
  } catch {
    // ignore
  }
}

export function hasPendingQueueItems(queue: OfflineSyncQueue): boolean {
  return (
    Object.keys(queue.dirtyDocBaseTimes).length > 0 ||
    queue.deletedDocumentIds.length > 0 ||
    queue.dirtyStoryIds.length > 0 ||
    queue.deletedStoryIds.length > 0 ||
    queue.dirtyFolderIds.length > 0 ||
    queue.deletedFolderIds.length > 0 ||
    queue.dirtyAttachmentIds.length > 0 ||
    queue.deletedAttachmentIds.length > 0 ||
    queue.settingsDirty
  );
}

export class SessionRevokedError extends Error {
  constructor() {
    super('This device session was revoked.');
    this.name = 'SessionRevokedError';
  }
}

export class BackendUnavailableError extends Error {
  constructor(message?: string) {
    super(
      message ||
        'Cloud sync is temporarily unavailable. Your notes remain safely stored locally.'
    );
    this.name = 'BackendUnavailableError';
  }
}

function mapDocSnapshot(id: string, data: Record<string, unknown>): VaultDocument {
  const createdAt =
    typeof data.clientCreatedAt === 'string' && data.clientCreatedAt
      ? data.clientCreatedAt
      : toIso(data.createdAt);
  const updatedAt =
    typeof data.clientUpdatedAt === 'string' && data.clientUpdatedAt
      ? data.clientUpdatedAt
      : toIso(data.updatedAt, createdAt);

  return {
    id: String(data.clientId || id),
    title: String(data.title || 'Untitled Manuscript'),
    subtitle: String(data.subtitle || ''),
    content: String(data.content || '<p></p>'),
    collection: sanitizeCollection(data.collection),
    folderId: typeof data.folderId === 'string' && data.folderId ? data.folderId : null,
    storyProjectId:
      typeof data.storyProjectId === 'string' && data.storyProjectId
        ? data.storyProjectId
        : undefined,
    chapterNumber:
      typeof data.chapterNumber === 'number' ? data.chapterNumber : undefined,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    isPinned: Boolean(data.isPinned),
    isFavorite: Boolean(data.isFavorite),
    isPrivate: Boolean(data.isPrivate),
    properties: Array.isArray(data.properties)
      ? (data.properties as VaultDocument['properties'])
      : [],
    wordCount: typeof data.wordCount === 'number' ? data.wordCount : 0,
    charCount: typeof data.charCount === 'number' ? data.charCount : 0,
    createdAt,
    updatedAt,
  };
}

function mapStorySnapshot(id: string, data: Record<string, unknown>): StoryProject {
  return {
    id: String(data.clientId || id),
    title: String(data.title || 'Untitled Story'),
    subtitle: String(data.subtitle || ''),
    seriesName: String(data.seriesName || ''),
    author: String(data.author || ''),
    genre: String(data.genre || ''),
    synopsis: String(data.synopsis || ''),
    coverPalette: VALID_PALETTES.has(data.coverPalette as StoryProject['coverPalette'])
      ? (data.coverPalette as StoryProject['coverPalette'])
      : 'emerald',
    coverImage:
      typeof data.coverImage === 'string' && data.coverImage ? data.coverImage : undefined,
    plotBeats: Array.isArray(data.plotBeats)
      ? (data.plotBeats as StoryProject['plotBeats'])
      : [],
    characters: Array.isArray(data.characters)
      ? (data.characters as StoryProject['characters'])
      : [],
    locations: Array.isArray(data.locations)
      ? (data.locations as StoryProject['locations'])
      : [],
    timelineEvents: Array.isArray(data.timelineEvents)
      ? (data.timelineEvents as StoryProject['timelineEvents'])
      : [],
    dialogues: Array.isArray(data.dialogues)
      ? (data.dialogues as StoryProject['dialogues'])
      : [],
    worldRules: Array.isArray(data.worldRules)
      ? (data.worldRules as StoryProject['worldRules'])
      : [],
    updatedAt:
      typeof data.clientUpdatedAt === 'string' && data.clientUpdatedAt
        ? data.clientUpdatedAt
        : toIso(data.updatedAt),
  };
}

function mapFolderSnapshot(id: string, data: Record<string, unknown>): Folder {
  return {
    id: String(data.clientId || id),
    name: String(data.name || 'Untitled Folder'),
    parentId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
    collection: sanitizeCollection(data.collection),
    isPrivate: Boolean(data.isPrivate),
    createdAt:
      typeof data.clientCreatedAt === 'string' && data.clientCreatedAt
        ? data.clientCreatedAt
        : toIso(data.createdAt),
  };
}

function mapSessionSnapshot(id: string, data: Record<string, unknown>): DeviceSession {
  return {
    id: String(data.sessionId || id),
    deviceLabel: String(data.deviceLabel || 'Web Browser'),
    userAgent: String(data.userAgent || ''),
    lastActiveAt: toIso(data.lastActiveAt),
    createdAt: toIso(data.createdAt),
  };
}

const VALID_ATTACHMENT_MIMES = new Set<AttachmentMimeType>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'video/webm',
  'video/mp4',
  'video/quicktime',
]);

function sanitizeAttachmentMime(raw: unknown): VaultAttachment['mimeType'] {
  if (typeof raw === 'string' && VALID_ATTACHMENT_MIMES.has(raw as AttachmentMimeType)) {
    return raw as AttachmentMimeType;
  }
  return 'image/jpeg';
}

function mapAttachmentSnapshot(id: string, data: Record<string, unknown>): VaultAttachment {
  const createdAt =
    typeof data.clientCreatedAt === 'string' && data.clientCreatedAt
      ? data.clientCreatedAt
      : toIso(data.createdAt);
  const updatedAt =
    typeof data.clientUpdatedAt === 'string' && data.clientUpdatedAt
      ? data.clientUpdatedAt
      : toIso(data.updatedAt, createdAt);

  const rawDriveFileId =
    typeof data.driveFileId === 'string' && data.driveFileId.trim()
      ? data.driveFileId.trim()
      : undefined;
  const rawDriveFolderId =
    typeof data.driveFolderId === 'string' && data.driveFolderId.trim()
      ? data.driveFolderId.trim()
      : undefined;
  const rawDriveSizeBytes =
    typeof data.driveSizeBytes === 'number' && Number.isFinite(data.driveSizeBytes) && data.driveSizeBytes > 0
      ? Math.round(data.driveSizeBytes)
      : undefined;
  const rawDriveUploadedAt =
    typeof data.driveUploadedAt === 'string' && data.driveUploadedAt
      ? data.driveUploadedAt
      : undefined;
  const rawDurationSeconds =
    typeof data.durationSeconds === 'number' && Number.isFinite(data.durationSeconds)
      ? Math.max(0, Math.round(data.durationSeconds))
      : undefined;
  const rawDataUrl = String(data.dataUrl || '');
  const cleanDataUrl = rawDriveFileId && rawDataUrl.startsWith('drive:') ? '' : rawDataUrl;

  return {
    id: String(data.clientId || id),
    name: String(data.name || 'Reference image'),
    mimeType: sanitizeAttachmentMime(data.mimeType),
    width: Math.max(1, Math.min(20000, Number(data.width) || 1)),
    height: Math.max(1, Math.min(20000, Number(data.height) || 1)),
    sizeBytes: Math.max(
      1,
      Math.min(rawDriveFileId ? 500000000 : 1000000, Number(data.sizeBytes) || 1)
    ),
    ...(rawDurationSeconds !== undefined ? { durationSeconds: rawDurationSeconds } : {}),
    ...(rawDriveFileId
      ? {
          driveFileId: rawDriveFileId,
          ...(rawDriveFolderId ? { driveFolderId: rawDriveFolderId } : {}),
          ...(rawDriveSizeBytes ? { driveSizeBytes: rawDriveSizeBytes } : {}),
          ...(rawDriveUploadedAt ? { driveUploadedAt: rawDriveUploadedAt } : {}),
          driveStatus: 'synced' as const,
        }
      : {}),
    dataUrl: cleanDataUrl,
    thumbnailDataUrl: String(data.thumbnailDataUrl || cleanDataUrl || ''),
    noteIds: Array.isArray(data.noteIds) ? data.noteIds.map(String) : [],
    createdAt,
    updatedAt,
  };
}

async function ensureUserProfile(
  user: User,
  overrides?: {
    theme?: ThemeMode;
    preferences?: EditorPreferences;
    stats?: WritingStats;
  }
): Promise<{
  profile: CloudUserProfile;
  theme: ThemeMode;
  preferences: EditorPreferences;
  stats: WritingStats;
}> {
  const uid = sanitizeId(user.uid, 'user');
  const profilePath = `users/${uid}/private/profile`;
  const profileRef = doc(db, 'users', uid, 'private', 'profile');

  try {
    const snap = await getDocPreferServer(profileRef);
    if (!snap.exists()) {
      const theme: ThemeMode = overrides?.theme === 'light' ? 'light' : getSavedTheme();
      const preferences = sanitizePrefs(overrides?.preferences || DEFAULT_PREFS);
      const stats = sanitizeStats(overrides?.stats || DEFAULT_STATS);
      await setDoc(profileRef, {
        uid,
        email: String(user.email || '').slice(0, 320),
        displayName: String(user.displayName || '').slice(0, 200),
        photoUrl: String(user.photoURL || '').slice(0, 1000),
        theme,
        preferences,
        stats,
        lastSyncAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        profile: {
          uid,
          email: user.email || '',
          displayName: user.displayName || '',
          photoUrl: user.photoURL || '',
          lastSyncAt: new Date().toISOString(),
        },
        theme,
        preferences,
        stats,
      };
    }

    const cur = snap.data() as Record<string, unknown>;
    const theme: ThemeMode = overrides?.theme
      ? overrides.theme
      : cur.theme === 'light'
      ? 'light'
      : 'dark';
    const preferences = sanitizePrefs(
      overrides?.preferences || (cur.preferences as EditorPreferences)
    );
    const stats = sanitizeStats(overrides?.stats || (cur.stats as WritingStats));

    if (overrides?.theme || overrides?.preferences || overrides?.stats) {
      await updateDoc(profileRef, {
        email: String(user.email || cur.email || '').slice(0, 320),
        displayName: String(user.displayName || cur.displayName || '').slice(0, 200),
        photoUrl: String(user.photoURL || cur.photoUrl || '').slice(0, 1000),
        theme,
        preferences,
        stats,
        lastSyncAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      profile: {
        uid,
        email: String(user.email || cur.email || ''),
        displayName: String(user.displayName || cur.displayName || ''),
        photoUrl: String(user.photoURL || cur.photoUrl || ''),
        lastSyncAt: toIso(cur.lastSyncAt),
      },
      theme,
      preferences,
      stats,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
}

async function listActiveSessions(uid: string): Promise<DeviceSession[]> {
  const sessionsPath = `users/${uid}/sessions`;
  try {
    const q = query(collection(db, 'users', uid, 'sessions'), where('userUid', '==', uid));
    const snap = await getDocs(q);
    const sessions: DeviceSession[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      if (!data.revoked) {
        sessions.push(mapSessionSnapshot(docSnap.id, data));
      }
    });
    sessions.sort(
      (a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime()
    );
    return sessions;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, sessionsPath);
  }
}

export async function fetchAccountProfile(user: User): Promise<{
  profile: CloudUserProfile;
  sessions: DeviceSession[];
}> {
  const uid = sanitizeId(user.uid, 'user');
  return withFreshTokenRetry(user, async () => {
    const [{ profile }, sessions] = await Promise.all([
      ensureUserProfile(user),
      listActiveSessions(uid),
    ]);
    return { profile, sessions };
  });
}

export async function heartbeatSession(user: User): Promise<DeviceSession[]> {
  const uid = sanitizeId(user.uid, 'user');
  const sessionId = getOrCreateDeviceSessionId();
  const sessionPath = `users/${uid}/sessions/${sessionId}`;
  const sessionRef = doc(db, 'users', uid, 'sessions', sessionId);
  const deviceLabel = getDeviceLabel().slice(0, 120);
  const userAgent =
    typeof navigator !== 'undefined' ? String(navigator.userAgent || 'Browser').slice(0, 500) : 'Browser';

  return withFreshTokenRetry(user, async () => {
    try {
      const snap = await getDocPreferServer(sessionRef);
      const writeNewSession = async () => {
        await setDoc(sessionRef, {
          userUid: uid,
          sessionId,
          deviceLabel,
          userAgent,
          revoked: false,
          createdAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
      };

      if (!snap.exists()) {
        await writeNewSession();
      } else {
        const cur = snap.data() as Record<string, unknown>;
        if (cur.revoked) {
          throw new SessionRevokedError();
        }
        const hasValidShape =
          cur.userUid === uid &&
          cur.sessionId === sessionId &&
          typeof cur.userAgent === 'string' &&
          typeof cur.revoked === 'boolean' &&
          (cur.createdAt instanceof Timestamp ||
            (Boolean(cur.createdAt) &&
              typeof (cur.createdAt as { toDate?: () => Date }).toDate === 'function'));

        if (!hasValidShape) {
          await deleteDoc(sessionRef);
          await writeNewSession();
        } else {
          await updateDoc(sessionRef, {
            deviceLabel,
            userAgent,
            revoked: false,
            lastActiveAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      if (err instanceof SessionRevokedError) throw err;
      handleFirestoreError(err, OperationType.WRITE, sessionPath);
    }

    return listActiveSessions(uid);
  });
}

export async function revokeSession(
  user: User,
  sessionId: string
): Promise<DeviceSession[]> {
  const uid = sanitizeId(user.uid, 'user');
  const safeSessId = sanitizeId(sessionId, 'sess');
  const sessionPath = `users/${uid}/sessions/${safeSessId}`;
  const sessionRef = doc(db, 'users', uid, 'sessions', safeSessId);

  try {
    const snap = await getDocPreferServer(sessionRef);
    if (snap.exists()) {
      await updateDoc(sessionRef, {
        revoked: true,
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, sessionPath);
  }

  return listActiveSessions(uid);
}

export async function pullCloudVault(user: User): Promise<{
  vault: VaultData;
  attachments: VaultAttachment[];
  theme: ThemeMode;
  lastSyncAt: string;
  deletedIds: DeletedCloudIds;
}> {
  const uid = sanitizeId(user.uid, 'user');
  const basePath = `users/${uid}`;

  return withFreshTokenRetry(user, async () => {
  try {
    const [profileRes, foldersSnap, storiesSnap, docsSnap, attachmentsSnap] = await Promise.all([
      ensureUserProfile(user),
      getDocs(query(collection(db, 'users', uid, 'folders'), where('userUid', '==', uid))),
      getDocs(query(collection(db, 'users', uid, 'stories'), where('userUid', '==', uid))),
      getDocs(query(collection(db, 'users', uid, 'documents'), where('userUid', '==', uid))),
      getDocs(query(collection(db, 'users', uid, 'attachments'), where('userUid', '==', uid))),
    ]);

    const folders: Folder[] = [];
    const deletedFolders: string[] = [];
    foldersSnap.forEach((s) => {
      const d = s.data() as Record<string, unknown>;
      if (d.deleted) {
        deletedFolders.push(String(d.clientId || s.id));
      } else {
        folders.push(mapFolderSnapshot(s.id, d));
      }
    });

    const stories: StoryProject[] = [];
    const deletedStories: string[] = [];
    storiesSnap.forEach((s) => {
      const d = s.data() as Record<string, unknown>;
      if (d.deleted) {
        deletedStories.push(String(d.clientId || s.id));
      } else {
        stories.push(mapStorySnapshot(s.id, d));
      }
    });

    const documents: VaultDocument[] = [];
    const deletedDocuments: string[] = [];
    docsSnap.forEach((s) => {
      const d = s.data() as Record<string, unknown>;
      if (d.deleted) {
        deletedDocuments.push(String(d.clientId || s.id));
      } else {
        documents.push(mapDocSnapshot(s.id, d));
      }
    });

    const attachments: VaultAttachment[] = [];
    const deletedAttachments: string[] = [];
    attachmentsSnap.forEach((s) => {
      const d = s.data() as Record<string, unknown>;
      if (d.deleted) {
        deletedAttachments.push(String(d.clientId || s.id));
      } else {
        attachments.push(mapAttachmentSnapshot(s.id, d));
      }
    });

    documents.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    attachments.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    return {
      vault: {
        version: 2,
        folders,
        stories,
        documents,
        preferences: profileRes.preferences,
        stats: profileRes.stats,
      },
      attachments,
      theme: profileRes.theme,
      lastSyncAt: profileRes.profile.lastSyncAt || new Date().toISOString(),
      deletedIds: {
        folders: deletedFolders,
        stories: deletedStories,
        documents: deletedDocuments,
        attachments: deletedAttachments,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, basePath);
  }
  });
}

async function upsertFolderDoc(uid: string, f: Folder) {
  const folderId = sanitizeId(f.id, 'folder');
  const folderPath = `users/${uid}/folders/${folderId}`;
  const ref = doc(db, 'users', uid, 'folders', folderId);

  try {
    const snap = await getDocPreferServer(ref);
    const parentId = f.parentId ? sanitizeId(f.parentId, 'folder') : null;
    if (!snap.exists()) {
      await setDoc(ref, {
        userUid: uid,
        clientId: folderId,
        name: String(f.name || 'Untitled Folder').slice(0, 200),
        parentId,
        collection: sanitizeCollection(f.collection),
        isPrivate: Boolean(f.isPrivate),
        deleted: false,
        clientCreatedAt: String(f.createdAt || new Date().toISOString()).slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: String(f.name || 'Untitled Folder').slice(0, 200),
        parentId,
        collection: sanitizeCollection(f.collection),
        isPrivate: Boolean(f.isPrivate),
        deleted: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, folderPath);
  }
}

async function upsertStoryDoc(uid: string, s: StoryProject) {
  const storyId = sanitizeId(s.id, 'story');
  const storyPath = `users/${uid}/stories/${storyId}`;
  const ref = doc(db, 'users', uid, 'stories', storyId);

  const fields = {
    title: String(s.title || 'Untitled Story').slice(0, 300),
    subtitle: String(s.subtitle || '').slice(0, 500),
    seriesName: String(s.seriesName || '').slice(0, 300),
    author: String(s.author || '').slice(0, 200),
    genre: String(s.genre || '').slice(0, 120),
    synopsis: String(s.synopsis || '').slice(0, 50000),
    coverPalette: VALID_PALETTES.has(s.coverPalette) ? s.coverPalette : 'emerald',
    coverImage: s.coverImage ? String(s.coverImage).slice(0, 350000) : null,
    plotBeats: Array.isArray(s.plotBeats) ? s.plotBeats.slice(0, 200) : [],
    characters: Array.isArray(s.characters) ? s.characters.slice(0, 200) : [],
    locations: Array.isArray(s.locations) ? s.locations.slice(0, 200) : [],
    timelineEvents: Array.isArray(s.timelineEvents) ? s.timelineEvents.slice(0, 200) : [],
    dialogues: Array.isArray(s.dialogues) ? s.dialogues.slice(0, 500) : [],
    worldRules: Array.isArray(s.worldRules) ? s.worldRules.slice(0, 200) : [],
    deleted: false,
    clientUpdatedAt: String(s.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  try {
    const snap = await getDocPreferServer(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userUid: uid,
        clientId: storyId,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, storyPath);
  }
}

async function upsertVaultDoc(
  uid: string,
  d: VaultDocument & { baseUpdatedAt?: string },
  conflicts: ConflictRecord[]
) {
  const docId = sanitizeId(d.id, 'doc');
  const docPath = `users/${uid}/documents/${docId}`;
  const ref = doc(db, 'users', uid, 'documents', docId);

  const commonFields = {
    title: String(d.title || 'Untitled Manuscript').slice(0, 500),
    subtitle: String(d.subtitle || '').slice(0, 500),
    content: String(d.content || '<p></p>').slice(0, 850000),
    collection: sanitizeCollection(d.collection),
    folderId: d.folderId ? sanitizeId(d.folderId, 'folder') : null,
    storyProjectId: d.storyProjectId ? sanitizeId(d.storyProjectId, 'story') : null,
    chapterNumber:
      typeof d.chapterNumber === 'number' && Number.isFinite(d.chapterNumber)
        ? Math.min(100000, Math.max(0, d.chapterNumber))
        : null,
    tags: Array.isArray(d.tags) ? d.tags.map((t) => String(t).slice(0, 60)).slice(0, 50) : [],
    isPinned: Boolean(d.isPinned),
    isFavorite: Boolean(d.isFavorite),
    isPrivate: Boolean(d.isPrivate),
    properties: Array.isArray(d.properties) ? d.properties.slice(0, 50) : [],
    wordCount: Math.min(5000000, Math.max(0, Number(d.wordCount) || 0)),
    charCount: Math.min(20000000, Math.max(0, Number(d.charCount) || 0)),
    deleted: false,
    clientUpdatedAt: String(d.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  try {
    const snap = await getDocPreferServer(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userUid: uid,
        clientId: docId,
        ...commonFields,
        clientCreatedAt: String(d.createdAt || new Date().toISOString()).slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existing = snap.data() as Record<string, unknown>;
    if (!existing.deleted && d.baseUpdatedAt) {
      const baseTime = new Date(d.baseUpdatedAt).getTime();
      const serverIso =
        typeof existing.clientUpdatedAt === 'string' && existing.clientUpdatedAt
          ? existing.clientUpdatedAt
          : toIso(existing.updatedAt);
      const serverTime = new Date(serverIso).getTime();
      const contentDiverged =
        String(existing.content || '') !== commonFields.content ||
        String(existing.title || '') !== commonFields.title;

      if (
        Number.isFinite(baseTime) &&
        Number.isFinite(serverTime) &&
        serverTime > baseTime + 1500 &&
        contentDiverged
      ) {
        const conflictId = sanitizeId(`${docId}-conflict-${Date.now()}`, 'conflict');
        const conflictRef = doc(db, 'users', uid, 'documents', conflictId);
        await setDoc(conflictRef, {
          userUid: uid,
          clientId: conflictId,
          title: `${String(existing.title || 'Untitled').slice(0, 470)} (Conflict Copy)`,
          subtitle: String(existing.subtitle || '').slice(0, 500),
          content: String(existing.content || '<p></p>').slice(0, 850000),
          collection: sanitizeCollection(existing.collection),
          folderId: typeof existing.folderId === 'string' ? existing.folderId : null,
          storyProjectId:
            typeof existing.storyProjectId === 'string' ? existing.storyProjectId : null,
          chapterNumber:
            typeof existing.chapterNumber === 'number' ? existing.chapterNumber : null,
          tags: Array.isArray(existing.tags) ? existing.tags.slice(0, 50) : [],
          isPinned: Boolean(existing.isPinned),
          isFavorite: Boolean(existing.isFavorite),
          isPrivate: Boolean(existing.isPrivate),
          properties: Array.isArray(existing.properties)
            ? existing.properties.slice(0, 50)
            : [],
          wordCount: Number(existing.wordCount) || 0,
          charCount: Number(existing.charCount) || 0,
          deleted: false,
          clientCreatedAt: String(
            existing.clientCreatedAt || new Date().toISOString()
          ).slice(0, 64),
          clientUpdatedAt: new Date().toISOString(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        conflicts.push({
          originalDocId: docId,
          conflictCopyId: conflictId,
          title: String(existing.title || 'Untitled'),
        });
      }
    }

    await updateDoc(ref, {
      ...commonFields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

async function upsertAttachmentDoc(uid: string, att: VaultAttachment) {
  // Large audio/video recordings without a Google Drive file ID cannot fit in Firestore's 1MB limit
  if (!att.thumbnailDataUrl || !isFirestorePointerSyncable(att)) {
    return;
  }

  const attId = sanitizeId(att.id, 'att');
  const attPath = `users/${uid}/attachments/${attId}`;
  const ref = doc(db, 'users', uid, 'attachments', attId);

  const isDriveBacked = isDriveBackedAttachment(att);
  const safeDataUrl = isDriveBacked ? `drive:${att.driveFileId}` : String(att.dataUrl);
  const safeThumbUrl = String(att.thumbnailDataUrl || safeDataUrl);

  const commonFields: Record<string, unknown> = {
    name: String(att.name || 'Reference image').slice(0, 260) || 'Reference image',
    mimeType: sanitizeAttachmentMime(att.mimeType),
    width: Math.max(1, Math.min(20000, Math.round(Number(att.width) || 1))),
    height: Math.max(1, Math.min(20000, Math.round(Number(att.height) || 1))),
    sizeBytes: Math.max(
      1,
      Math.min(isDriveBacked ? 500000000 : 1000000, Math.round(Number(att.sizeBytes) || 1))
    ),
    dataUrl: safeDataUrl,
    thumbnailDataUrl: safeThumbUrl,
    noteIds: Array.isArray(att.noteIds)
      ? att.noteIds.map((nid) => String(nid).slice(0, 128)).slice(0, 200)
      : [],
    deleted: false,
    clientUpdatedAt: String(att.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  if (typeof att.durationSeconds === 'number' && Number.isFinite(att.durationSeconds)) {
    commonFields.durationSeconds = Math.max(0, Math.min(86400, Math.round(att.durationSeconds)));
  }
  if (isDriveBacked && att.driveFileId) {
    commonFields.driveFileId = String(att.driveFileId).slice(0, 200);
    if (att.driveFolderId) {
      commonFields.driveFolderId = String(att.driveFolderId).slice(0, 200);
    }
    if (typeof att.driveSizeBytes === 'number' && Number.isFinite(att.driveSizeBytes) && att.driveSizeBytes > 0) {
      commonFields.driveSizeBytes = Math.max(1, Math.min(500000000, Math.round(att.driveSizeBytes)));
    }
    if (att.driveUploadedAt) {
      commonFields.driveUploadedAt = String(att.driveUploadedAt).slice(0, 64);
    }
  }

  try {
    const snap = await getDocPreferServer(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userUid: uid,
        clientId: attId,
        ...commonFields,
        clientCreatedAt: String(att.createdAt || new Date().toISOString()).slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...commonFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, attPath);
  }
}

export async function pushCloudSync(
  user: User,
  payload: {
    upsertFolders?: Folder[];
    deletedFolderIds?: string[];
    upsertStories?: StoryProject[];
    deletedStoryIds?: string[];
    upsertDocuments?: Array<VaultDocument & { baseUpdatedAt?: string }>;
    deletedDocumentIds?: string[];
    upsertAttachments?: VaultAttachment[];
    deletedAttachmentIds?: string[];
    preferences?: EditorPreferences;
    stats?: WritingStats;
    theme?: ThemeMode;
  },
  _options?: { keepalive?: boolean }
): Promise<{
  vault: VaultData;
  attachments: VaultAttachment[];
  theme: ThemeMode;
  lastSyncAt: string;
  deletedIds: DeletedCloudIds;
  conflicts: ConflictRecord[];
}> {
  const uid = sanitizeId(user.uid, 'user');
  return withFreshTokenRetry(user, async () => {
  const conflicts: ConflictRecord[] = [];

  if (payload.upsertFolders?.length) {
    for (const f of payload.upsertFolders) {
      await upsertFolderDoc(uid, f);
    }
  }

  if (payload.deletedFolderIds?.length) {
    for (const fid of payload.deletedFolderIds) {
      const safeId = sanitizeId(fid, 'folder');
      const ref = doc(db, 'users', uid, 'folders', safeId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            deleted: true,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/folders/${safeId}`);
      }
    }
  }

  if (payload.upsertStories?.length) {
    for (const s of payload.upsertStories) {
      await upsertStoryDoc(uid, s);
    }
  }

  if (payload.deletedStoryIds?.length) {
    for (const sid of payload.deletedStoryIds) {
      const safeId = sanitizeId(sid, 'story');
      const ref = doc(db, 'users', uid, 'stories', safeId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            deleted: true,
            clientUpdatedAt: new Date().toISOString(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/stories/${safeId}`);
      }
    }
  }

  if (payload.upsertDocuments?.length) {
    for (const d of payload.upsertDocuments) {
      await upsertVaultDoc(uid, d, conflicts);
    }
  }

  if (payload.deletedDocumentIds?.length) {
    for (const did of payload.deletedDocumentIds) {
      const safeId = sanitizeId(did, 'doc');
      const ref = doc(db, 'users', uid, 'documents', safeId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            deleted: true,
            clientUpdatedAt: new Date().toISOString(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/documents/${safeId}`);
      }
    }
  }

  if (payload.upsertAttachments?.length) {
    for (const att of payload.upsertAttachments) {
      await upsertAttachmentDoc(uid, att);
    }
  }

  if (payload.deletedAttachmentIds?.length) {
    for (const aid of payload.deletedAttachmentIds) {
      const safeId = sanitizeId(aid, 'att');
      const ref = doc(db, 'users', uid, 'attachments', safeId);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            deleted: true,
            clientUpdatedAt: new Date().toISOString(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/attachments/${safeId}`);
      }
    }
  }

  if (payload.preferences || payload.stats || payload.theme) {
    await ensureUserProfile(user, {
      preferences: payload.preferences,
      stats: payload.stats,
      theme: payload.theme,
    });
  } else {
    // Bump lastSyncAt
    const profileRef = doc(db, 'users', uid, 'private', 'profile');
    try {
      const snap = await getDocPreferServer(profileRef);
      if (!snap.exists()) {
        await ensureUserProfile(user);
      } else {
        const cur = snap.data() as Record<string, unknown>;
        await updateDoc(profileRef, {
          email: String(user.email || cur.email || '').slice(0, 320),
          displayName: String(user.displayName || cur.displayName || '').slice(0, 200),
          photoUrl: String(user.photoURL || cur.photoUrl || '').slice(0, 1000),
          theme: cur.theme === 'light' ? 'light' : 'dark',
          preferences: sanitizePrefs(cur.preferences as EditorPreferences),
          stats: sanitizeStats(cur.stats as WritingStats),
          lastSyncAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/private/profile`);
    }
  }

  const latest = await pullCloudVault(user);
  return {
    ...latest,
    conflicts,
  };
  });
}

export async function migrateLocalToCloud(
  user: User,
  localVault: VaultData,
  localTheme: ThemeMode,
  localAttachments: VaultAttachment[] = []
): Promise<{
  migratedFolders: number;
  migratedStories: number;
  migratedDocuments: number;
  skippedDuplicates: number;
  vault: VaultData;
  attachments: VaultAttachment[];
  theme: ThemeMode;
  lastSyncAt: string;
}> {
  const existing = await pullCloudVault(user);
  const existingFolderIds = new Set(existing.vault.folders.map((f) => f.id));
  const existingFolderNames = new Set(
    existing.vault.folders.map((f) => `${f.collection}:${f.name.trim().toLowerCase()}`)
  );
  const existingStoryIds = new Set(existing.vault.stories.map((s) => s.id));
  const existingStoryTitles = new Set(
    existing.vault.stories.map((s) => s.title.trim().toLowerCase())
  );
  const existingDocIds = new Set(existing.vault.documents.map((d) => d.id));
  const existingDocFingerprints = new Set(
    existing.vault.documents.map(
      (d) => `${d.collection}:${d.title.trim().toLowerCase()}:${d.wordCount}`
    )
  );
  const existingAttIds = new Set(existing.attachments.map((a) => a.id));

  const foldersToInsert: Folder[] = [];
  const storiesToInsert: StoryProject[] = [];
  const docsToInsert: VaultDocument[] = [];
  const attsToInsert: VaultAttachment[] = [];
  let skippedDuplicates = 0;

  for (const f of localVault.folders) {
    const key = `${f.collection}:${f.name.trim().toLowerCase()}`;
    if (existingFolderIds.has(f.id) || existingFolderNames.has(key)) {
      skippedDuplicates++;
      continue;
    }
    foldersToInsert.push(f);
  }

  for (const s of localVault.stories) {
    const key = s.title.trim().toLowerCase();
    if (existingStoryIds.has(s.id) || existingStoryTitles.has(key)) {
      skippedDuplicates++;
      continue;
    }
    storiesToInsert.push(s);
  }

  for (const d of localVault.documents) {
    const fp = `${d.collection}:${d.title.trim().toLowerCase()}:${d.wordCount}`;
    if (existingDocIds.has(d.id) || existingDocFingerprints.has(fp)) {
      skippedDuplicates++;
      continue;
    }
    docsToInsert.push(d);
  }

  for (const a of localAttachments) {
    if (!existingAttIds.has(a.id)) {
      attsToInsert.push(a);
    }
  }

  const mergedDailyWords: Record<string, number> = {
    ...localVault.stats.dailyWords,
  };
  for (const [day, count] of Object.entries(existing.vault.stats.dailyWords)) {
    mergedDailyWords[day] = Math.max(mergedDailyWords[day] || 0, count);
  }
  const mergedStats: WritingStats = {
    streakDays: Math.max(existing.vault.stats.streakDays, localVault.stats.streakDays),
    lastWriteDate:
      existing.vault.stats.lastWriteDate >= localVault.stats.lastWriteDate
        ? existing.vault.stats.lastWriteDate
        : localVault.stats.lastWriteDate,
    dailyWords: mergedDailyWords,
  };

  const syncRes = await pushCloudSync(user, {
    upsertFolders: foldersToInsert,
    upsertStories: storiesToInsert,
    upsertDocuments: docsToInsert,
    upsertAttachments: attsToInsert,
    preferences:
      existing.vault.documents.length > 0 || existing.vault.stories.length > 0
        ? existing.vault.preferences
        : localVault.preferences,
    stats: mergedStats,
    theme:
      existing.vault.documents.length > 0 || existing.vault.stories.length > 0
        ? existing.theme
        : localTheme || 'dark',
  });

  return {
    migratedFolders: foldersToInsert.length,
    migratedStories: storiesToInsert.length,
    migratedDocuments: docsToInsert.length,
    skippedDuplicates,
    vault: syncRes.vault,
    attachments: syncRes.attachments,
    theme: syncRes.theme,
    lastSyncAt: syncRes.lastSyncAt,
  };
}

/**
 * Real-time Google Keep-style Firestore subscription across all collections.
 */
export function subscribeToCloudVault(
  user: User,
  callbacks: {
    onCloudUpdate: (payload: {
      vault: VaultData;
      attachments: VaultAttachment[];
      theme: ThemeMode;
      lastSyncAt: string;
      deletedIds: DeletedCloudIds;
      fromRemoteServer: boolean;
    }) => void;
    onSessionsUpdate: (sessions: DeviceSession[], isCurrentRevoked: boolean) => void;
    onError: (err: Error) => void;
  }
): () => void {
  const uid = sanitizeId(user.uid, 'user');
  const currentSessionId = getOrCreateDeviceSessionId();

  let latestProfile: {
    theme: ThemeMode;
    preferences: EditorPreferences;
    stats: WritingStats;
    lastSyncAt: string;
  } = {
    theme: getSavedTheme(),
    preferences: DEFAULT_PREFS,
    stats: DEFAULT_STATS,
    lastSyncAt: new Date().toISOString(),
  };

  let latestFolders: Folder[] = [];
  let deletedFolderIds: string[] = [];
  let latestStories: StoryProject[] = [];
  let deletedStoryIds: string[] = [];
  let latestDocs: VaultDocument[] = [];
  let deletedDocIds: string[] = [];
  let latestAttachments: VaultAttachment[] = [];
  let deletedAttachmentIds: string[] = [];

  let readyProfile = false;
  let readyFolders = false;
  let readyStories = false;
  let readyDocs = false;
  let readyAttachments = false;

  const emitIfReady = (fromRemoteServer: boolean) => {
    if (!readyProfile || !readyFolders || !readyStories || !readyDocs || !readyAttachments) return;
    callbacks.onCloudUpdate({
      vault: {
        version: 2,
        folders: latestFolders,
        stories: latestStories,
        documents: latestDocs,
        preferences: latestProfile.preferences,
        stats: latestProfile.stats,
      },
      attachments: latestAttachments,
      theme: latestProfile.theme,
      lastSyncAt: latestProfile.lastSyncAt,
      deletedIds: {
        folders: deletedFolderIds,
        stories: deletedStoryIds,
        documents: deletedDocIds,
        attachments: deletedAttachmentIds,
      },
      fromRemoteServer,
    });
  };

  const unsubProfile = onSnapshot(
    doc(db, 'users', uid, 'private', 'profile'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() as Record<string, unknown>;
        latestProfile = {
          theme: d.theme === 'light' ? 'light' : 'dark',
          preferences: sanitizePrefs(d.preferences as EditorPreferences),
          stats: sanitizeStats(d.stats as WritingStats),
          lastSyncAt: toIso(d.lastSyncAt),
        };
      }
      readyProfile = true;
      emitIfReady(!snap.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/private/profile`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const unsubFolders = onSnapshot(
    query(collection(db, 'users', uid, 'folders'), where('userUid', '==', uid)),
    (snap) => {
      const active: Folder[] = [];
      const deleted: string[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (d.deleted) deleted.push(String(d.clientId || docSnap.id));
        else active.push(mapFolderSnapshot(docSnap.id, d));
      });
      latestFolders = active;
      deletedFolderIds = deleted;
      readyFolders = true;
      emitIfReady(!snap.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/folders`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const unsubStories = onSnapshot(
    query(collection(db, 'users', uid, 'stories'), where('userUid', '==', uid)),
    (snap) => {
      const active: StoryProject[] = [];
      const deleted: string[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (d.deleted) deleted.push(String(d.clientId || docSnap.id));
        else active.push(mapStorySnapshot(docSnap.id, d));
      });
      latestStories = active;
      deletedStoryIds = deleted;
      readyStories = true;
      emitIfReady(!snap.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/stories`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const unsubDocs = onSnapshot(
    query(collection(db, 'users', uid, 'documents'), where('userUid', '==', uid)),
    (snap) => {
      const active: VaultDocument[] = [];
      const deleted: string[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (d.deleted) deleted.push(String(d.clientId || docSnap.id));
        else active.push(mapDocSnapshot(docSnap.id, d));
      });
      active.sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      latestDocs = active;
      deletedDocIds = deleted;
      readyDocs = true;
      emitIfReady(!snap.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/documents`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const unsubSessions = onSnapshot(
    query(collection(db, 'users', uid, 'sessions'), where('userUid', '==', uid)),
    (snap) => {
      const active: DeviceSession[] = [];
      let isCurrentRevoked = false;
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        const sid = String(d.sessionId || docSnap.id);
        if (d.revoked) {
          if (sid === currentSessionId) isCurrentRevoked = true;
        } else {
          active.push(mapSessionSnapshot(docSnap.id, d));
        }
      });
      active.sort(
        (a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime()
      );
      callbacks.onSessionsUpdate(active, isCurrentRevoked);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/sessions`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  const unsubAttachments = onSnapshot(
    query(collection(db, 'users', uid, 'attachments'), where('userUid', '==', uid)),
    (snap) => {
      const active: VaultAttachment[] = [];
      const deleted: string[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (d.deleted) deleted.push(String(d.clientId || docSnap.id));
        else active.push(mapAttachmentSnapshot(docSnap.id, d));
      });
      active.sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      latestAttachments = active;
      deletedAttachmentIds = deleted;
      readyAttachments = true;
      emitIfReady(!snap.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/attachments`);
      } catch (wrapped) {
        callbacks.onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubProfile();
    unsubFolders();
    unsubStories();
    unsubDocs();
    unsubSessions();
    unsubAttachments();
  };
}
