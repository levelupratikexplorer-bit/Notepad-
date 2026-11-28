import type { User } from 'firebase/auth';
import type {
  CloudUserProfile,
  ConflictRecord,
  DeletedCloudIds,
  DeviceSession,
  EditorPreferences,
  Folder,
  StoryProject,
  ThemeMode,
  VaultData,
  VaultDocument,
  WritingStats,
} from '../types/vault';

const DEVICE_SESSION_KEY = 'pratiks_pen_device_session_id';
const THEME_STORAGE_KEY = 'pratiks_pen_theme';
const SYNC_QUEUE_PREFIX = 'pratiks_pen_sync_queue_';
const MIGRATED_FLAG_PREFIX = 'pratiks_pen_migrated_';

export interface OfflineSyncQueue {
  dirtyDocBaseTimes: Record<string, string>;
  deletedDocumentIds: string[];
  dirtyStoryIds: string[];
  deletedStoryIds: string[];
  dirtyFolderIds: string[];
  deletedFolderIds: string[];
  settingsDirty: boolean;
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
      localStorage.setItem(DEVICE_SESSION_KEY, existing);
    }
    return existing;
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
        'Cloud sync server (/api) is not reachable on this host. Notes are saved locally on this device only. Open the live full-stack app URL (or export an encrypted .zip backup) to sync across devices.'
    );
    this.name = 'BackendUnavailableError';
  }
}

async function fetchWithAuth(
  user: User,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = await user.getIdToken();
  const sessionId = getOrCreateDeviceSessionId();
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('x-session-id', sessionId);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new BackendUnavailableError(
      'Unable to reach the cloud sync server. Check your internet connection or server URL.'
    );
  }

  const contentType = res.headers.get('content-type') || '';

  if (res.status === 404) {
    throw new BackendUnavailableError();
  }

  if (res.status === 401) {
    const body = await res.json().catch(() => ({}));
    if (body?.code === 'SESSION_REVOKED') {
      throw new SessionRevokedError();
    }
    throw new Error(body?.error || 'Authentication expired. Please sign in again.');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Cloud sync request failed (${res.status}).`);
  }

  if (!contentType.includes('application/json')) {
    throw new BackendUnavailableError();
  }

  return res;
}

export async function fetchAccountProfile(user: User): Promise<{
  profile: CloudUserProfile;
  sessions: DeviceSession[];
}> {
  const res = await fetchWithAuth(user, '/api/auth/me');
  const data = await res.json();
  return {
    profile: {
      uid: data.uid,
      email: data.email || user.email || '',
      displayName: data.displayName || user.displayName || '',
      photoUrl: data.photoUrl || user.photoURL || '',
      lastSyncAt: data.lastSyncAt || null,
    },
    sessions: data.sessions || [],
  };
}

export async function heartbeatSession(user: User): Promise<DeviceSession[]> {
  const res = await fetchWithAuth(user, '/api/sessions/heartbeat', {
    method: 'POST',
    body: JSON.stringify({
      sessionId: getOrCreateDeviceSessionId(),
      deviceLabel: getDeviceLabel(),
    }),
  });
  const data = await res.json();
  return data.sessions || [];
}

export async function revokeSession(
  user: User,
  sessionId: string
): Promise<DeviceSession[]> {
  const res = await fetchWithAuth(user, `/api/sessions/${encodeURIComponent(sessionId)}/revoke`, {
    method: 'POST',
  });
  const data = await res.json();
  return data.sessions || [];
}

export async function pullCloudVault(user: User): Promise<{
  vault: VaultData;
  theme: ThemeMode;
  lastSyncAt: string;
  deletedIds?: DeletedCloudIds;
}> {
  const res = await fetchWithAuth(user, '/api/vault');
  return res.json();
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
    preferences?: EditorPreferences;
    stats?: WritingStats;
    theme?: ThemeMode;
  },
  options?: { keepalive?: boolean }
): Promise<{
  vault: VaultData;
  theme: ThemeMode;
  lastSyncAt: string;
  deletedIds?: DeletedCloudIds;
  conflicts: ConflictRecord[];
}> {
  const bodyStr = JSON.stringify(payload);
  const useKeepalive = Boolean(options?.keepalive && bodyStr.length < 60000);
  const res = await fetchWithAuth(user, '/api/vault/sync', {
    method: 'POST',
    body: bodyStr,
    keepalive: useKeepalive,
  });
  return res.json();
}

export async function migrateLocalToCloud(
  user: User,
  localVault: VaultData,
  localTheme: ThemeMode
): Promise<{
  migratedFolders: number;
  migratedStories: number;
  migratedDocuments: number;
  skippedDuplicates: number;
  vault: VaultData;
  theme: ThemeMode;
  lastSyncAt: string;
}> {
  const res = await fetchWithAuth(user, '/api/vault/migrate', {
    method: 'POST',
    body: JSON.stringify({ localVault, localTheme }),
  });
  return res.json();
}
