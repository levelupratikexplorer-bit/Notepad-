import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Cloud,
  CloudOff,
  FilePlus2,
  Lock,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { DashboardView } from './components/DashboardView';
import { GraphView } from './components/GraphView';
import { MigrationModal } from './components/MigrationModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PrintSheet } from './components/PrintSheet';
import { QuickIdeaModal } from './components/QuickIdeaModal';
import { RichTextEditorPane } from './components/RichTextEditorPane';
import { SecurityBackupView } from './components/SecurityBackupView';
import { Sidebar } from './components/Sidebar';
import { StoryStudioView } from './components/StoryStudioView';
import { VaultLockScreen } from './components/VaultLockScreen';
import { DEFAULT_SEED_FOLDER_IDS, INITIAL_VAULT_DATA } from './data/seedVault';
import {
  auth,
  connectGoogleDrive,
  hasDriveAccessToken,
  onAuthStateChanged,
  onDriveTokenChange,
  signInWithGoogle,
  signOutFromGoogle,
  type User,
} from './lib/firebase';
import type {
  CloudUserProfile,
  CollectionType,
  ConflictRecord,
  DeletedCloudIds,
  DeviceSession,
  EditorPreferences,
  Folder,
  StoryProject,
  SyncStatus,
  ThemeMode,
  VaultAttachment,
  VaultData,
  VaultDocument,
  VaultSecurityMeta,
  WorkspaceMode,
} from './types/vault';
import {
  deleteAttachmentFromStore,
  extractAttachmentIdsFromHtml,
  getAttachmentBlobAsync,
  loadAttachmentsFromStore,
  revokeAllCachedAttachmentUrls,
  saveAllAttachmentsToStore,
  saveAttachmentToStore,
  setActiveStoreDek,
} from './utils/attachmentStore';
import {
  applyThemeToDom,
  BackendUnavailableError,
  clearOfflineQueue,
  fetchAccountProfile,
  formatSyncErrorForUi,
  getSavedTheme,
  hasMigratedUid,
  hasPendingQueueItems,
  heartbeatSession,
  loadOfflineQueue,
  markUidMigrated,
  migrateLocalToCloud,
  pullCloudVault,
  pushCloudSync,
  revokeSession,
  saveOfflineQueue,
  SessionRevokedError,
  subscribeToCloudVault,
  type OfflineSyncQueue,
} from './utils/cloudSync';
import {
  changeMasterPasswordWithDek,
  disableVaultEncryption,
  enableVaultEncryption,
  loadPlainVault,
  loadSecurityMeta,
  saveEncryptedVault,
  savePlainVault,
  saveSecurityMeta,
  unlockVaultWithCredential,
  updatePinWithDek,
} from './utils/storageManager';
import {
  deleteMediaFromDrive,
  DriveAuthError,
  DriveQuotaExceededError,
  getDriveStorageQuota,
  uploadMediaToDrive,
  type DriveQuotaInfo,
} from './utils/googleDriveMedia';
import {
  isCloudSyncableAttachment,
  isDriveBackedAttachment,
  isFirestorePointerSyncable,
} from './utils/mediaProcessor';
import { getTodayKey } from './utils/textMetrics';

function hasUserLocalContent(data: VaultData | null): boolean {
  if (!data) return false;
  if (data.documents.length > 0 || data.stories.length > 0) return true;
  return data.folders.some((f) => !DEFAULT_SEED_FOLDER_IDS.has(f.id));
}

function mergeCloudWithLocalUnsynced(
  cloudVault: VaultData,
  localVault: VaultData,
  cloudAttachments: VaultAttachment[],
  localAttachments: VaultAttachment[],
  deletedIds: DeletedCloudIds | undefined,
  queue: OfflineSyncQueue
): {
  merged: VaultData;
  mergedAttachments: VaultAttachment[];
  extraFolders: Folder[];
  extraStories: StoryProject[];
  extraDocs: VaultDocument[];
  extraAttachments: VaultAttachment[];
} {
  const remoteDeletedDocs = new Set(deletedIds?.documents || []);
  const remoteDeletedStories = new Set(deletedIds?.stories || []);
  const remoteDeletedFolders = new Set(deletedIds?.folders || []);
  const remoteDeletedAttachments = new Set(deletedIds?.attachments || []);

  const localDeletedDocs = new Set(queue.deletedDocumentIds);
  const localDeletedStories = new Set(queue.deletedStoryIds);
  const localDeletedFolders = new Set(queue.deletedFolderIds);
  const localDeletedAttachments = new Set(queue.deletedAttachmentIds || []);

  const cloudDocIds = new Set(cloudVault.documents.map((d) => d.id));
  const cloudStoryIds = new Set(cloudVault.stories.map((s) => s.id));
  const cloudFolderIds = new Set(cloudVault.folders.map((f) => f.id));
  const cloudAttachmentIds = new Set(cloudAttachments.map((a) => a.id));

  const extraDocs = localVault.documents.filter(
    (d) =>
      !cloudDocIds.has(d.id) &&
      !remoteDeletedDocs.has(d.id) &&
      !localDeletedDocs.has(d.id)
  );
  const extraStories = localVault.stories.filter(
    (s) =>
      !cloudStoryIds.has(s.id) &&
      !remoteDeletedStories.has(s.id) &&
      !localDeletedStories.has(s.id)
  );
  const extraFolders = localVault.folders.filter(
    (f) =>
      !cloudFolderIds.has(f.id) &&
      !remoteDeletedFolders.has(f.id) &&
      !localDeletedFolders.has(f.id) &&
      (!DEFAULT_SEED_FOLDER_IDS.has(f.id) || cloudVault.folders.length === 0)
  );
  const extraAttachments = localAttachments.filter(
    (a) =>
      !cloudAttachmentIds.has(a.id) &&
      !remoteDeletedAttachments.has(a.id) &&
      !localDeletedAttachments.has(a.id)
  );

  // Also keep whichever version of a locally dirty document is newer
  const localDocById = new Map(localVault.documents.map((d) => [d.id, d]));
  const mergedDocs = [
    ...extraDocs,
    ...cloudVault.documents
      .filter((d) => !localDeletedDocs.has(d.id))
      .map((cd) => {
        if (queue.dirtyDocBaseTimes[cd.id]) {
          const ld = localDocById.get(cd.id);
          if (ld && new Date(ld.updatedAt).getTime() >= new Date(cd.updatedAt).getTime()) {
            return ld;
          }
        }
        return cd;
      }),
  ];

  const mergedStories = [
    ...extraStories,
    ...cloudVault.stories.filter((s) => !localDeletedStories.has(s.id)),
  ];

  const mergedFolders = [
    ...cloudVault.folders.filter((f) => !localDeletedFolders.has(f.id)),
    ...extraFolders,
  ];

  const localAttById = new Map(localAttachments.map((a) => [a.id, a]));
  const dirtyAttSet = new Set(queue.dirtyAttachmentIds || []);
  const mergedAttachments = [
    ...extraAttachments,
    ...cloudAttachments
      .filter((a) => !localDeletedAttachments.has(a.id))
      .map((ca) => {
        const la = localAttById.get(ca.id);
        if (la?.hasLocalMediaChunks && !ca.hasLocalMediaChunks) {
          if (ca.driveFileId && !la.driveFileId) {
            return {
              ...la,
              driveFileId: ca.driveFileId,
              driveFolderId: ca.driveFolderId,
              driveSizeBytes: ca.driveSizeBytes,
              driveUploadedAt: ca.driveUploadedAt,
              driveStatus: 'synced' as const,
            };
          }
          return la;
        }
        if (la?.driveFileId && !ca.driveFileId) {
          return la;
        }
        if (dirtyAttSet.has(ca.id)) {
          if (la && new Date(la.updatedAt).getTime() >= new Date(ca.updatedAt).getTime()) {
            return la;
          }
        }
        return ca;
      }),
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const mergedDailyWords: Record<string, number> = { ...localVault.stats.dailyWords };
  for (const [day, count] of Object.entries(cloudVault.stats.dailyWords)) {
    mergedDailyWords[day] = Math.max(mergedDailyWords[day] || 0, count);
  }

  return {
    merged: {
      ...cloudVault,
      folders: mergedFolders,
      stories: mergedStories,
      documents: mergedDocs,
      stats: {
        streakDays: Math.max(cloudVault.stats.streakDays, localVault.stats.streakDays),
        lastWriteDate:
          cloudVault.stats.lastWriteDate >= localVault.stats.lastWriteDate
            ? cloudVault.stats.lastWriteDate
            : localVault.stats.lastWriteDate,
        dailyWords: mergedDailyWords,
      },
    },
    mergedAttachments,
    extraFolders,
    extraStories,
    extraDocs,
    extraAttachments,
  };
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [securityMeta, setSecurityMeta] = useState<VaultSecurityMeta | null>(() =>
    loadSecurityMeta()
  );
  const [dek, setDek] = useState<CryptoKey | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(true);

  const [vaultData, setVaultData] = useState<VaultData>(() => {
    const meta = loadSecurityMeta();
    if (meta?.encryptionEnabled) {
      return INITIAL_VAULT_DATA;
    }
    return loadPlainVault() || INITIAL_VAULT_DATA;
  });

  // Cloud Auth & Sync state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => auth.currentUser);
  const [cloudProfile, setCloudProfile] = useState<CloudUserProfile | null>(null);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [noticeAction, setNoticeAction] = useState<{
    label: string;
    onClick: () => void;
  } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const clearNotice = useCallback(() => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNoticeBanner(null);
    setNoticeAction(null);
  }, []);
  const showNotice = useCallback(
    (
      message: string,
      options?: {
        action?: { label: string; onClick: () => void } | null;
        autoDismissMs?: number;
      }
    ) => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setNoticeBanner(message);
      setNoticeAction(options?.action ?? null);
      if (options?.autoDismissMs && options.autoDismissMs > 0) {
        noticeTimerRef.current = window.setTimeout(() => {
          noticeTimerRef.current = null;
          setNoticeBanner(null);
          setNoticeAction(null);
        }, options.autoDismissMs);
      }
    },
    []
  );
  const [migrationVault, setMigrationVault] = useState<VaultData | null>(null);
  const [isMigrationOpen, setIsMigrationOpen] = useState(false);

  // Google Drive media storage state (in-memory token only)
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(() => hasDriveAccessToken());
  const [driveQuota, setDriveQuota] = useState<DriveQuotaInfo | null>(null);
  const [driveQuotaLoading, setDriveQuotaLoading] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveUploadProgress, setDriveUploadProgress] = useState<Record<string, number>>({});
  const [pendingDriveDeleteModal, setPendingDriveDeleteModal] = useState<{
    attachments: VaultAttachment[];
  } | null>(null);
  const [isDeletingDriveFiles, setIsDeletingDriveFiles] = useState(false);

  const [workspace, setWorkspace] = useState<WorkspaceMode>('dashboard');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [showPrivateFolders, setShowPrivateFolders] = useState(false);

  const [activeCollectionFilter, setActiveCollectionFilter] = useState<
    CollectionType | 'all'
  >('all');
  const [activeFolderFilter, setActiveFolderFilter] = useState<string | null>(null);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);

  const [primaryDocId, setPrimaryDocId] = useState<string>('');
  const [secondaryDocId, setSecondaryDocId] = useState<string>('');
  const [activeStoryId, setActiveStoryId] = useState<string>('');

  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isQuickIdeaOpen, setIsQuickIdeaOpen] = useState(false);
  const [printDoc, setPrintDoc] = useState<VaultDocument | null>(null);

  const [attachments, setAttachments] = useState<VaultAttachment[]>([]);
  const attachmentsRef = useRef<VaultAttachment[]>(attachments);
  attachmentsRef.current = attachments;
  const dekRef = useRef<CryptoKey | null>(dek);
  dekRef.current = dek;
  useEffect(() => {
    setActiveStoreDek(dek);
  }, [dek]);
  const securityMetaRef = useRef<VaultSecurityMeta | null>(securityMeta);
  securityMetaRef.current = securityMeta;

  const vaultDataRef = useRef<VaultData>(vaultData);
  vaultDataRef.current = vaultData;
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;
  const syncTimerRef = useRef<number | null>(null);
  const isSyncingRef = useRef(false);
  const hydratedUidRef = useRef<string | null>(null);
  const [hydratedUid, setHydratedUid] = useState<string | null>(null);

  const commitVaultData = useCallback(
    (updater: VaultData | ((prev: VaultData) => VaultData)): VaultData => {
      const next =
        typeof updater === 'function' ? updater(vaultDataRef.current) : updater;
      vaultDataRef.current = next;
      setVaultData(next);
      return next;
    },
    []
  );

  const commitAttachments = useCallback(
    (updater: VaultAttachment[] | ((prev: VaultAttachment[]) => VaultAttachment[])): VaultAttachment[] => {
      const next =
        typeof updater === 'function' ? updater(attachmentsRef.current) : updater;
      attachmentsRef.current = next;
      setAttachments(next);
      return next;
    },
    []
  );

  // Load plaintext IndexedDB attachments on startup if encryption is not enabled
  useEffect(() => {
    const meta = loadSecurityMeta();
    if (!meta?.encryptionEnabled) {
      loadAttachmentsFromStore(null, false)
        .then((loaded) => {
          commitAttachments(loaded);
        })
        .catch(console.error);
    }
  }, [commitAttachments]);

  // Apply theme class to <html>
  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  // Network online/offline listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (firebaseUser) {
        setSyncStatus('syncing');
      } else {
        setSyncStatus('local');
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [firebaseUser]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        hydratedUidRef.current = null;
        setHydratedUid(null);
        setCloudProfile(null);
        setSessions([]);
        setSyncError(null);
        setIsMigrationOpen(false);
        setMigrationVault(null);
        setSyncStatus(navigator.onLine ? 'local' : 'offline');
        return;
      }

      // If no local encryption password is enabled, unlock automatically upon Google Sign-In
      const meta = loadSecurityMeta();
      if (!meta?.encryptionEnabled) {
        setIsLocked(false);
      }

      setCloudProfile({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || '',
        photoUrl: user.photoURL || '',
        lastSyncAt: null,
      });
    });
    return () => unsub();
  }, []);

  // Persist vault changes locally (encrypted or plaintext)
  useEffect(() => {
    if (isLocked) return;
    if (securityMeta?.encryptionEnabled && dek) {
      saveEncryptedVault(dek, vaultData).catch(console.error);
    } else if (!securityMeta?.encryptionEnabled) {
      savePlainVault(vaultData);
    }
  }, [vaultData, isLocked, securityMeta, dek]);

  const handleConflicts = useCallback((conflicts: ConflictRecord[]) => {
    if (!conflicts.length) return;
    const names = conflicts.map((c) => `"${c.title}"`).join(', ');
    setNoticeBanner(
      `Concurrent edits detected for ${names}. A "(Conflict Copy)" note was created so nothing was lost.`
    );
  }, []);

  const handleSessionRevoked = useCallback(async () => {
    setNoticeBanner('This device session was revoked from another device. Signed out of cloud sync.');
    await signOutFromGoogle().catch(() => {});
  }, []);

  // Flush offline queue to Cloud SQL
  const flushSyncQueue = useCallback(
    async (
      userOverride?: User,
      options?: { keepalive?: boolean; throwOnError?: boolean }
    ) => {
      const user = userOverride || firebaseUser;
      if (!user || isLocked) return;
      if (!navigator.onLine) {
        setSyncStatus('offline');
        return;
      }
      if (isSyncingRef.current) return;

      const queue = loadOfflineQueue(user.uid);
      if (!hasPendingQueueItems(queue)) {
        if (!syncError) setSyncStatus('synced');
        return;
      }

      isSyncingRef.current = true;
      setSyncStatus('syncing');

      try {
        const snapshot = vaultDataRef.current;
        const dirtyDocIds = Object.keys(queue.dirtyDocBaseTimes);
        const upsertDocuments = snapshot.documents
          .filter((d) => dirtyDocIds.includes(d.id))
          .map((d) => ({
            ...d,
            baseUpdatedAt: queue.dirtyDocBaseTimes[d.id],
          }));

        const upsertStories = snapshot.stories.filter((s) =>
          queue.dirtyStoryIds.includes(s.id)
        );
        const upsertFolders = snapshot.folders.filter((f) =>
          queue.dirtyFolderIds.includes(f.id)
        );
        const dirtyAttSet = new Set(queue.dirtyAttachmentIds || []);
        const upsertAttachments = attachmentsRef.current.filter((a) =>
          dirtyAttSet.has(a.id)
        );

        const res = await pushCloudSync(
          user,
          {
            upsertFolders,
            deletedFolderIds: queue.deletedFolderIds,
            upsertStories,
            deletedStoryIds: queue.deletedStoryIds,
            upsertDocuments,
            deletedDocumentIds: queue.deletedDocumentIds,
            upsertAttachments,
            deletedAttachmentIds: queue.deletedAttachmentIds || [],
            preferences: queue.settingsDirty ? snapshot.preferences : undefined,
            stats: queue.settingsDirty ? snapshot.stats : undefined,
            theme: queue.settingsDirty ? themeRef.current : undefined,
          },
          options
        );

        clearOfflineQueue(user.uid);
        setSyncError(null);
        setCloudProfile((prev) =>
          prev ? { ...prev, lastSyncAt: res.lastSyncAt } : prev
        );

        if (res.conflicts.length > 0) {
          handleConflicts(res.conflicts);
          commitVaultData(res.vault);
        }
        setSyncStatus('synced');
      } catch (err) {
        if (err instanceof SessionRevokedError) {
          await handleSessionRevoked();
        } else {
          console.error('Sync push failed:', err);
          const msg = formatSyncErrorForUi(err);
          setSyncError(msg);
          if (err instanceof BackendUnavailableError) {
            setNoticeBanner(msg);
          }
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
          if (options?.throwOnError) {
            throw new Error(msg);
          }
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    [firebaseUser, isLocked, syncError, commitVaultData, handleConflicts, handleSessionRevoked]
  );

  // Trigger sync when back online
  useEffect(() => {
    if (isOnline && firebaseUser && !isLocked) {
      if (hydratedUidRef.current !== firebaseUser.uid) {
        pullAndHydrateCloudRef.current?.(firebaseUser);
      } else {
        flushSyncQueue(firebaseUser);
      }
    }
  }, [isOnline, firebaseUser, isLocked, flushSyncQueue]);

  // Flush pending changes immediately when hiding tab or closing window
  useEffect(() => {
    const flushNow = () => {
      if (!firebaseUser || isLocked || !navigator.onLine) return;
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      const q = loadOfflineQueue(firebaseUser.uid);
      if (hasPendingQueueItems(q)) {
        flushSyncQueue(firebaseUser, { keepalive: true });
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flushNow);
    };
  }, [firebaseUser, isLocked, flushSyncQueue]);

  // Enqueue local edits into offline queue & schedule debounced sync
  const enqueueQueueUpdate = useCallback(
    (updater: (q: OfflineSyncQueue) => void, delayMs = 600) => {
      if (!firebaseUser) {
        setSyncStatus(navigator.onLine ? 'local' : 'offline');
        return;
      }
      const queue = loadOfflineQueue(firebaseUser.uid);
      updater(queue);
      saveOfflineQueue(firebaseUser.uid, queue);

      if (!navigator.onLine) {
        setSyncStatus('offline');
        return;
      }

      setSyncStatus('saving');
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        flushSyncQueue(firebaseUser);
      }, delayMs);
    },
    [firebaseUser, flushSyncQueue]
  );

  // Pull cloud data & check migration once authenticated AND unlocked
  const pullAndHydrateCloud = useCallback(
    async (user: User) => {
      if (!navigator.onLine) {
        setSyncStatus('offline');
        return;
      }
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        await user.getIdToken();
        const accountRes = await fetchAccountProfile(user);
        setCloudProfile(accountRes.profile);
        setSessions(accountRes.sessions);

        try {
          const sessionList = await heartbeatSession(user);
          setSessions(sessionList);
        } catch (hbErr) {
          if (hbErr instanceof SessionRevokedError) {
            throw hbErr;
          }
          console.warn('Device session heartbeat failed:', hbErr);
        }

        // Flush any pending offline edits for this uid before pulling
        const pendingQueue = loadOfflineQueue(user.uid);
        if (hasPendingQueueItems(pendingQueue)) {
          await flushSyncQueue(user);
        }

        // Check if local data migration is needed for this account
        if (!hasMigratedUid(user.uid)) {
          const localCandidate = securityMeta?.encryptionEnabled
            ? vaultDataRef.current
            : loadPlainVault() || vaultDataRef.current;

          if (hasUserLocalContent(localCandidate)) {
            hydratedUidRef.current = user.uid;
            setHydratedUid(user.uid);
            setMigrationVault(localCandidate);
            setIsMigrationOpen(true);
            setSyncStatus('saved');
            return;
          }
          markUidMigrated(user.uid);
        }

        const cloud = await pullCloudVault(user);
        const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
        let localAtts = attachmentsRef.current;
        if (localAtts.length === 0 && (!encEnabled || dekRef.current)) {
          localAtts = await loadAttachmentsFromStore(dekRef.current, encEnabled);
        }
        const currentQueue = loadOfflineQueue(user.uid);
        const {
          merged,
          mergedAttachments,
          extraFolders,
          extraStories,
          extraDocs,
          extraAttachments,
        } = mergeCloudWithLocalUnsynced(
          cloud.vault,
          vaultDataRef.current,
          cloud.attachments,
          localAtts,
          cloud.deletedIds,
          currentQueue
        );

        commitVaultData(merged);
        commitAttachments(mergedAttachments);
        if (!encEnabled || dekRef.current) {
          await saveAllAttachmentsToStore(mergedAttachments, dekRef.current, encEnabled).catch(
            console.error
          );
        }
        setTheme(cloud.theme);
        setCloudProfile((prev) =>
          prev ? { ...prev, lastSyncAt: cloud.lastSyncAt } : prev
        );
        if (merged.documents[0]) {
          setPrimaryDocId((prev) => prev || merged.documents[0].id);
        }
        if (merged.stories[0]) {
          setActiveStoryId((prev) => prev || merged.stories[0].id);
        }

        // If local device had unsynced items not yet in cloud, push them immediately
        const syncableExtraAttachments = extraAttachments.filter(isFirestorePointerSyncable);
        if (
          extraFolders.length ||
          extraStories.length ||
          extraDocs.length ||
          syncableExtraAttachments.length
        ) {
          const nextQueue = loadOfflineQueue(user.uid);
          extraFolders.forEach((f) => {
            if (!nextQueue.dirtyFolderIds.includes(f.id)) nextQueue.dirtyFolderIds.push(f.id);
          });
          extraStories.forEach((s) => {
            if (!nextQueue.dirtyStoryIds.includes(s.id)) nextQueue.dirtyStoryIds.push(s.id);
          });
          extraDocs.forEach((d) => {
            if (!nextQueue.dirtyDocBaseTimes[d.id]) {
              nextQueue.dirtyDocBaseTimes[d.id] = d.updatedAt;
            }
          });
          syncableExtraAttachments.forEach((a) => {
            if (!nextQueue.dirtyAttachmentIds.includes(a.id)) {
              nextQueue.dirtyAttachmentIds.push(a.id);
            }
          });
          saveOfflineQueue(user.uid, nextQueue);
          await flushSyncQueue(user);
        }

        hydratedUidRef.current = user.uid;
        setHydratedUid(user.uid);
        setSyncStatus('synced');
      } catch (err) {
        hydratedUidRef.current = null;
        setHydratedUid(null);
        if (err instanceof SessionRevokedError) {
          await handleSessionRevoked();
        } else {
          console.error('Failed to hydrate cloud vault:', err);
          const msg = formatSyncErrorForUi(err);
          setSyncError(msg);
          setNoticeBanner(msg);
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        }
      }
    },
    [
      commitVaultData,
      commitAttachments,
      flushSyncQueue,
      handleSessionRevoked,
      securityMeta?.encryptionEnabled,
    ]
  );

  const pullAndHydrateCloudRef = useRef<((user: User) => Promise<void>) | null>(null);
  pullAndHydrateCloudRef.current = pullAndHydrateCloud;

  useEffect(() => {
    if (!firebaseUser || isLocked) return;
    if (hydratedUidRef.current === firebaseUser.uid) return;
    pullAndHydrateCloud(firebaseUser);
  }, [firebaseUser, isLocked, pullAndHydrateCloud]);

  // Real-time Google Keep-style Firestore subscription across all devices
  useEffect(() => {
    if (!firebaseUser || isLocked || isMigrationOpen) return;
    if (hydratedUid !== firebaseUser.uid) return;

    const unsubscribe = subscribeToCloudVault(firebaseUser, {
      onCloudUpdate: (cloud) => {
        if (hydratedUidRef.current !== firebaseUser.uid) return;
        if (isSyncingRef.current) return;
        const q = loadOfflineQueue(firebaseUser.uid);
        if (hasPendingQueueItems(q)) return;

        const { merged, mergedAttachments } = mergeCloudWithLocalUnsynced(
          cloud.vault,
          vaultDataRef.current,
          cloud.attachments,
          attachmentsRef.current,
          cloud.deletedIds,
          q
        );
        commitVaultData(merged);
        commitAttachments(mergedAttachments);
        const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
        if (!encEnabled || dekRef.current) {
          void saveAllAttachmentsToStore(mergedAttachments, dekRef.current, encEnabled).catch(
            console.error
          );
        }
        setTheme(cloud.theme);
        setSyncError(null);
        setCloudProfile((prev) =>
          prev ? { ...prev, lastSyncAt: cloud.lastSyncAt } : prev
        );
        setSyncStatus(navigator.onLine ? 'synced' : 'offline');
      },
      onSessionsUpdate: (updatedSessions, isCurrentRevoked) => {
        if (isCurrentRevoked) {
          void handleSessionRevoked();
          return;
        }
        setSessions(updatedSessions);
      },
      onError: (err) => {
        const msg = formatSyncErrorForUi(err);
        setSyncError(msg);
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
      },
    });

    return () => unsubscribe();
  }, [firebaseUser, isLocked, isMigrationOpen, hydratedUid, commitVaultData, commitAttachments, handleSessionRevoked]);

  const lockVault = useCallback(() => {
    if (!securityMeta?.encryptionEnabled) {
      setWorkspace('security');
      return;
    }
    revokeAllCachedAttachmentUrls();
    setActiveStoreDek(null);
    commitAttachments([]);
    setDek(null);
    setIsLocked(true);
    setIsFocusMode(false);
  }, [securityMeta, commitAttachments]);

  // Inactivity Auto-Lock timer
  useEffect(() => {
    if (isLocked || !securityMeta?.encryptionEnabled) return;
    const mins = vaultData.preferences.autoLockMinutes;
    if (!mins || mins <= 0) return;

    let timerId = window.setTimeout(lockVault, mins * 60 * 1000);
    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(lockVault, mins * 60 * 1000);
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isLocked, securityMeta, vaultData.preferences.autoLockMinutes, lockVault]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Shift+I, Esc)
  useEffect(() => {
    if (isLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setIsQuickIdeaOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isFocusMode) {
        setIsFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, isFocusMode]);

  const handleGoogleSignIn = async () => {
    setIsSigningInGoogle(true);
    try {
      await signInWithGoogle();
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutFromGoogle();
    setNoticeBanner('Signed out of Google account. Your local vault remains intact.');
  };

  const handleInitialPasswordSetup = async (masterPassword: string, pin?: string) => {
    const existingAtts =
      attachmentsRef.current.length > 0
        ? attachmentsRef.current
        : await loadAttachmentsFromStore(null, false);
    const res = await enableVaultEncryption(
      vaultData,
      masterPassword,
      pin,
      vaultData.preferences.autoLockMinutes
    );
    setActiveStoreDek(res.dek);
    await saveAllAttachmentsToStore(existingAtts, res.dek, true, { previousDek: null });
    const normalizedState = existingAtts.map((a) =>
      a.mediaBlob instanceof Blob
        ? { ...a, mediaBlob: undefined, dataUrl: '', hasLocalMediaChunks: true }
        : a
    );
    commitAttachments(normalizedState);
    setDek(res.dek);
    setSecurityMeta(res.meta);
    setIsLocked(false);
  };

  const handleUnlock = async (credential: string, mode: 'master' | 'pin') => {
    try {
      const result = await unlockVaultWithCredential(credential, mode);
      setActiveStoreDek(result.dek);
      const loadedAttachments = await loadAttachmentsFromStore(result.dek, true);
      setDek(result.dek);
      commitVaultData(result.data);
      commitAttachments(loadedAttachments);
      setSecurityMeta(result.meta);
      setIsLocked(false);
      if (result.data.documents[0]) setPrimaryDocId(result.data.documents[0].id);
      if (result.data.documents[1]) setSecondaryDocId(result.data.documents[1].id);
      if (result.data.stories[0]) setActiveStoryId(result.data.stories[0].id);
    } catch (err) {
      setSecurityMeta(loadSecurityMeta());
      throw err;
    }
  };

  const handleRestoreBackup = async (
    restoredData: VaultData,
    restoredAttachments?: VaultAttachment[]
  ) => {
    if (securityMeta?.encryptionEnabled && dek) {
      await saveEncryptedVault(dek, restoredData);
    } else if (securityMeta?.encryptionEnabled && !dek) {
      await disableVaultEncryption(restoredData);
      setSecurityMeta(null);
    } else {
      savePlainVault(restoredData);
    }

    const nextAttachments = Array.isArray(restoredAttachments)
      ? restoredAttachments
      : attachmentsRef.current;
    const useEncryption = Boolean(securityMeta?.encryptionEnabled && dek);
    setActiveStoreDek(useEncryption ? dek : null);
    await saveAllAttachmentsToStore(nextAttachments, useEncryption ? dek : null, useEncryption, {
      pruneRemoved: Array.isArray(restoredAttachments),
    });
    const normalizedRestoredAtts = nextAttachments.map((a) =>
      a.mediaBlob instanceof Blob
        ? { ...a, mediaBlob: undefined, dataUrl: '', hasLocalMediaChunks: true }
        : a
    );
    commitAttachments(normalizedRestoredAtts);

    commitVaultData(restoredData);
    setIsLocked(false);
    if (restoredData.documents[0]) setPrimaryDocId(restoredData.documents[0].id);
    if (restoredData.stories[0]) setActiveStoryId(restoredData.stories[0].id);
    setWorkspace('dashboard');

    if (firebaseUser) {
      enqueueQueueUpdate((q) => {
        restoredData.folders.forEach((f) => {
          if (!q.dirtyFolderIds.includes(f.id)) q.dirtyFolderIds.push(f.id);
        });
        restoredData.stories.forEach((s) => {
          if (!q.dirtyStoryIds.includes(s.id)) q.dirtyStoryIds.push(s.id);
        });
        restoredData.documents.forEach((d) => {
          if (!q.dirtyDocBaseTimes[d.id]) q.dirtyDocBaseTimes[d.id] = d.updatedAt;
        });
        nextAttachments.filter(isFirestorePointerSyncable).forEach((a) => {
          if (!q.dirtyAttachmentIds.includes(a.id)) q.dirtyAttachmentIds.push(a.id);
        });
        q.settingsDirty = true;
      }, 200);
    }
  };

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    themeRef.current = next;
    enqueueQueueUpdate((q) => {
      q.settingsDirty = true;
    }, 250);
  };

  const handleUpdateDocument = useCallback(
    (docId: string, patch: Partial<VaultDocument>) => {
      let baseUpdatedAt = new Date().toISOString();
      let statsChanged = false;

      commitVaultData((prev) => {
        const existing = prev.documents.find((d) => d.id === docId);
        if (existing) {
          baseUpdatedAt = existing.updatedAt;
        }
        const wordDelta =
          existing && typeof patch.wordCount === 'number'
            ? Math.max(0, patch.wordCount - existing.wordCount)
            : 0;

        const today = getTodayKey();
        let nextStats = prev.stats;
        if (wordDelta > 0) {
          statsChanged = true;
          const isNewDay = prev.stats.lastWriteDate !== today;
          const prevDayDate = prev.stats.lastWriteDate
            ? new Date(prev.stats.lastWriteDate)
            : null;
          const todayDate = new Date(today);
          const dayDiff = prevDayDate
            ? Math.round((todayDate.getTime() - prevDayDate.getTime()) / 86400000)
            : 0;
          const nextStreak = isNewDay
            ? dayDiff === 1
              ? prev.stats.streakDays + 1
              : 1
            : Math.max(1, prev.stats.streakDays);
          nextStats = {
            streakDays: nextStreak,
            lastWriteDate: today,
            dailyWords: {
              ...prev.stats.dailyWords,
              [today]: (prev.stats.dailyWords[today] || 0) + wordDelta,
            },
          };
        }

        return {
          ...prev,
          stats: nextStats,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? { ...d, ...patch, updatedAt: new Date().toISOString() }
              : d
          ),
        };
      });

      enqueueQueueUpdate((q) => {
        if (!q.dirtyDocBaseTimes[docId]) {
          q.dirtyDocBaseTimes[docId] = baseUpdatedAt;
        }
        q.deletedDocumentIds = q.deletedDocumentIds.filter((id) => id !== docId);
        if (statsChanged) q.settingsDirty = true;
      }, 650);
    },
    [commitVaultData, enqueueQueueUpdate]
  );

  const handleCreateDocument = (
    collection: CollectionType = 'stories',
    folderId: string | null = null,
    storyProjectId?: string
  ) => {
    const id = `doc-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const isPrivateFolder = folderId
      ? Boolean(vaultData.folders.find((f) => f.id === folderId)?.isPrivate)
      : false;

    const existingChapters = storyProjectId
      ? vaultData.documents.filter((d) => d.storyProjectId === storyProjectId).length
      : 0;

    const newDoc: VaultDocument = {
      id,
      title: storyProjectId ? `Chapter ${existingChapters + 1}` : 'Untitled Manuscript',
      subtitle: '',
      content: '<p></p>',
      collection,
      folderId,
      storyProjectId,
      chapterNumber: storyProjectId ? existingChapters + 1 : undefined,
      tags: [],
      isPinned: false,
      isFavorite: false,
      isPrivate: isPrivateFolder,
      properties: [],
      wordCount: 0,
      charCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    commitVaultData((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));
    enqueueQueueUpdate((q) => {
      q.dirtyDocBaseTimes[id] = nowIso;
    }, 200);
    setPrimaryDocId(id);
    setWorkspace('editor');
  };

  const refreshDriveQuota = useCallback(async () => {
    if (!hasDriveAccessToken()) {
      setDriveQuota(null);
      return;
    }
    setDriveQuotaLoading(true);
    try {
      const info = await getDriveStorageQuota();
      setDriveQuota(info);
      setDriveError(
        info.isFull
          ? 'Your Google Drive storage is full. New recordings will remain safely on this device only.'
          : null
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setIsDriveConnected(false);
        setDriveQuota(null);
        setDriveError(err.message);
      } else {
        setDriveError(err instanceof Error ? err.message : 'Unable to check Google Drive space.');
      }
    } finally {
      setDriveQuotaLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onDriveTokenChange((connected) => {
      setIsDriveConnected(connected);
      if (connected) {
        setDriveError(null);
        void refreshDriveQuota();
      } else {
        setDriveQuota(null);
      }
    });
    return unsub;
  }, [refreshDriveQuota]);

  const handleConnectDrive = useCallback(async () => {
    setDriveError(null);
    setDriveBusy(true);
    try {
      await connectGoogleDrive();
      setIsDriveConnected(true);
      await refreshDriveQuota();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Google Drive.';
      setDriveError(msg);
      throw new Error(msg);
    } finally {
      setDriveBusy(false);
    }
  }, [refreshDriveQuota]);

  const retryUploadFnRef = useRef<((attId: string) => Promise<void>) | null>(null);

  const uploadAttachmentBlobToDrive = useCallback(
    async (
      att: VaultAttachment,
      blobOverride?: Blob
    ): Promise<'synced' | 'quota_full' | 'auth_needed' | 'error'> => {
      const blob = blobOverride || (await getAttachmentBlobAsync(att, dekRef.current));
      if (!blob) {
        setDriveError(`Local file for "${att.name}" is unavailable to upload.`);
        return 'error';
      }

      setDriveUploadProgress((prev) => ({ ...prev, [att.id]: 1 }));
      try {
        const result = await uploadMediaToDrive(
          blob,
          { attId: att.id, name: att.name, mimeType: att.mimeType },
          {
            onProgress: (pct) => {
              setDriveUploadProgress((prev) => ({ ...prev, [att.id]: pct }));
            },
          }
        );

        const nowIso = new Date().toISOString();
        const latest = attachmentsRef.current.find((a) => a.id === att.id) || att;
        const { mediaBlob: _b, ...latestNoBlob } = latest;
        const updatedAtt: VaultAttachment = {
          ...latestNoBlob,
          dataUrl: '',
          driveFileId: result.driveFileId,
          driveFolderId: result.driveFolderId,
          driveSizeBytes: result.driveSizeBytes,
          driveUploadedAt: result.driveUploadedAt,
          driveStatus: 'synced',
          driveError: undefined,
          updatedAt: nowIso,
        };

        commitAttachments((prev) => prev.map((a) => (a.id === att.id ? updatedAtt : a)));
        const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
        await saveAttachmentToStore(updatedAtt, dekRef.current, encEnabled).catch(console.error);
        enqueueQueueUpdate((q) => {
          if (!q.dirtyAttachmentIds.includes(att.id)) q.dirtyAttachmentIds.push(att.id);
          q.deletedAttachmentIds = q.deletedAttachmentIds.filter((id) => id !== att.id);
        }, 300);
        setDriveError(null);
        void refreshDriveQuota();
        clearNotice();
        return 'synced';
      } catch (err) {
        const nowIso = new Date().toISOString();
        if (err instanceof DriveQuotaExceededError) {
          commitAttachments((prev) =>
            prev.map((a) =>
              a.id === att.id
                ? {
                    ...a,
                    driveStatus: 'quota_full',
                    driveError: err.message,
                    updatedAt: nowIso,
                  }
                : a
            )
          );
          const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
          const latest = attachmentsRef.current.find((a) => a.id === att.id);
          if (latest) {
            void saveAttachmentToStore(
              { ...latest, driveStatus: 'quota_full', driveError: err.message, updatedAt: nowIso },
              dekRef.current,
              encEnabled
            ).catch(console.error);
          }
          setDriveError(err.message);
          showNotice(
            `"${att.name}" could not sync — Google Drive storage is full. It stays safe on this device.`,
            {
              action: {
                label: 'Manage Storage',
                onClick: () => setWorkspace('security'),
              },
            }
          );
          void refreshDriveQuota();
          return 'quota_full';
        }
        if (err instanceof DriveAuthError) {
          commitAttachments((prev) =>
            prev.map((a) =>
              a.id === att.id
                ? { ...a, driveStatus: 'auth_needed', driveError: err.message, updatedAt: nowIso }
                : a
            )
          );
          setIsDriveConnected(false);
          setDriveError(err.message);
          showNotice(
            `"${att.name}" stays safe on this device. Reconnect Google Drive to finish syncing.`,
            {
              action: {
                label: 'Reconnect & Retry',
                onClick: () => void retryUploadFnRef.current?.(att.id),
              },
            }
          );
          return 'auth_needed';
        }
        const msg = err instanceof Error ? err.message : 'Unable to upload recording to Google Drive.';
        commitAttachments((prev) =>
          prev.map((a) =>
            a.id === att.id ? { ...a, driveStatus: 'error', driveError: msg, updatedAt: nowIso } : a
          )
        );
        setDriveError(msg);
        showNotice(`"${att.name}" could not sync to Google Drive: ${msg}`, {
          action: {
            label: 'Retry Upload',
            onClick: () => void retryUploadFnRef.current?.(att.id),
          },
        });
        return 'error';
      } finally {
        setDriveUploadProgress((prev) => {
          const next = { ...prev };
          delete next[att.id];
          return next;
        });
      }
    },
    [clearNotice, commitAttachments, enqueueQueueUpdate, refreshDriveQuota, showNotice]
  );

  const handleUploadAttachmentToDrive = useCallback(
    async (attId: string) => {
      const target = attachmentsRef.current.find((a) => a.id === attId);
      if (!target) return;
      if (!hasDriveAccessToken()) {
        try {
          await handleConnectDrive();
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Connect Google Drive to upload this recording.',
            {
              action: {
                label: 'Connect Drive',
                onClick: () => void handleUploadAttachmentToDrive(attId),
              },
            }
          );
          return;
        }
      }
      setDriveBusy(true);
      try {
        const outcome = await uploadAttachmentBlobToDrive(target);
        if (outcome === 'synced') {
          showNotice(`"${target.name}" is synced to Google Drive.`, { autoDismissMs: 4500 });
        }
      } finally {
        setDriveBusy(false);
      }
    },
    [handleConnectDrive, showNotice, uploadAttachmentBlobToDrive]
  );
  retryUploadFnRef.current = handleUploadAttachmentToDrive;

  const handleUploadPendingMediaToDrive = useCallback(async () => {
    const pending = attachmentsRef.current.filter(
      (a) =>
        !isDriveBackedAttachment(a) &&
        !isCloudSyncableAttachment(a) &&
        (a.mimeType.startsWith('audio/') || a.mimeType.startsWith('video/'))
    );
    if (pending.length === 0) return;
    if (!hasDriveAccessToken()) {
      await handleConnectDrive();
    }
    setDriveBusy(true);
    let uploadedCount = 0;
    let failedCount = 0;
    try {
      for (const att of pending) {
        const res = await uploadAttachmentBlobToDrive(att);
        if (res === 'synced') {
          uploadedCount++;
        } else if (res === 'quota_full') {
          throw new Error(
            uploadedCount > 0
              ? `Uploaded ${uploadedCount} recording(s), then paused because Google Drive is full. Remaining files stay safe on this device.`
              : 'Google Drive storage is full. Free space in Drive and try again.'
          );
        } else if (res === 'auth_needed') {
          throw new Error('Google Drive session expired. Tap Reconnect Google Drive and retry.');
        } else {
          failedCount++;
        }
      }
      if (failedCount > 0) {
        throw new Error(
          `Uploaded ${uploadedCount} recording(s). ${failedCount} could not be read locally on this device.`
        );
      }
    } finally {
      setDriveBusy(false);
    }
  }, [handleConnectDrive, uploadAttachmentBlobToDrive]);

  const handleAddAttachments = useCallback(
    async (newAttachments: VaultAttachment[]) => {
      if (newAttachments.length === 0) return;
      const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
      const persistedCopies: VaultAttachment[] = [];
      const blobById = new Map<string, Blob>();
      for (const att of newAttachments) {
        await saveAttachmentToStore(att, dekRef.current, encEnabled);
        if (att.mediaBlob instanceof Blob) {
          blobById.set(att.id, att.mediaBlob);
          const { mediaBlob: _b, ...rest } = att;
          persistedCopies.push({ ...rest, dataUrl: '', hasLocalMediaChunks: true });
        } else {
          persistedCopies.push(att);
        }
      }
      commitAttachments((prev) => {
        const existingMap = new Map(prev.map((a) => [a.id, a]));
        persistedCopies.forEach((a) => existingMap.set(a.id, a));
        return Array.from(existingMap.values()).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      });
      const syncable = persistedCopies.filter(isFirestorePointerSyncable);
      const largeMedia = persistedCopies.filter(
        (a) =>
          !isCloudSyncableAttachment(a) &&
          !isDriveBackedAttachment(a) &&
          (a.mimeType.startsWith('audio/') || a.mimeType.startsWith('video/'))
      );
      if (syncable.length > 0) {
        enqueueQueueUpdate((q) => {
          syncable.forEach((a) => {
            if (!q.dirtyAttachmentIds.includes(a.id)) q.dirtyAttachmentIds.push(a.id);
            q.deletedAttachmentIds = q.deletedAttachmentIds.filter((id) => id !== a.id);
          });
        }, 450);
      }
      if (largeMedia.length > 0) {
        if (hasDriveAccessToken()) {
          void (async () => {
            let syncedCount = 0;
            for (const att of largeMedia) {
              const res = await uploadAttachmentBlobToDrive(att, blobById.get(att.id));
              if (res === 'synced') {
                syncedCount += 1;
              } else if (res === 'quota_full' || res === 'auth_needed') {
                break;
              }
            }
            if (syncedCount > 0 && syncedCount === largeMedia.length) {
              showNotice(
                syncedCount === 1
                  ? `"${largeMedia[0].name}" is synced to Google Drive.`
                  : `${syncedCount} recordings are synced to Google Drive.`,
                { autoDismissMs: 4500 }
              );
            }
          })();
        } else {
          const label =
            largeMedia.length === 1
              ? `"${largeMedia[0].name}"`
              : `${largeMedia.length} recordings`;
          showNotice(
            `${label} saved on this device. Connect Google Drive to sync across your devices.`,
            {
              action: {
                label: 'Connect Drive & Sync',
                onClick: () => {
                  void handleUploadPendingMediaToDrive().then(
                    () => {
                      showNotice('Recordings synced to Google Drive.', { autoDismissMs: 4500 });
                    },
                    (err) => {
                      showNotice(
                        err instanceof Error
                          ? err.message
                          : 'Unable to sync recordings to Google Drive.',
                        {
                          action: {
                            label: 'Retry',
                            onClick: () => void handleUploadPendingMediaToDrive().catch(() => {}),
                          },
                        }
                      );
                    }
                  );
                },
              },
            }
          );
        }
      }
    },
    [
      commitAttachments,
      enqueueQueueUpdate,
      handleUploadPendingMediaToDrive,
      showNotice,
      uploadAttachmentBlobToDrive,
    ]
  );

  const handleUpdateAttachment = useCallback(
    async (attId: string, patch: Partial<VaultAttachment>) => {
      let updatedTarget: VaultAttachment | null = null;
      const nowIso = new Date().toISOString();
      commitAttachments((prev) =>
        prev.map((a) => {
          if (a.id !== attId) return a;
          updatedTarget = { ...a, ...patch, updatedAt: nowIso };
          return updatedTarget;
        })
      );
      if (updatedTarget) {
        const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
        await saveAttachmentToStore(updatedTarget, dekRef.current, encEnabled);
        if (isFirestorePointerSyncable(updatedTarget)) {
          enqueueQueueUpdate((q) => {
            if (!q.dirtyAttachmentIds.includes(attId)) q.dirtyAttachmentIds.push(attId);
          }, 450);
        }
      }
    },
    [commitAttachments, enqueueQueueUpdate]
  );

  const handleConfirmDeleteDriveFiles = useCallback(async () => {
    const modal = pendingDriveDeleteModal;
    if (!modal) return;
    setIsDeletingDriveFiles(true);
    try {
      if (!hasDriveAccessToken()) {
        await handleConnectDrive();
      }
      for (const att of modal.attachments) {
        if (att.driveFileId) {
          await deleteMediaFromDrive(att.driveFileId);
        }
      }
      setNoticeBanner(
        `Removed ${modal.attachments.length} recording file(s) from Google Drive.`
      );
      void refreshDriveQuota();
      setPendingDriveDeleteModal(null);
    } catch (err) {
      setNoticeBanner(
        err instanceof Error
          ? `Could not delete file(s) from Google Drive: ${err.message}`
          : 'Could not delete file(s) from Google Drive.'
      );
      setPendingDriveDeleteModal(null);
    } finally {
      setIsDeletingDriveFiles(false);
    }
  }, [handleConnectDrive, pendingDriveDeleteModal, refreshDriveQuota]);

  const handleDeleteDocument = (docId: string) => {
    let remainingDocs: VaultDocument[] = [];
    commitVaultData((prev) => {
      const remaining = prev.documents.filter((d) => d.id !== docId);
      remainingDocs = remaining;
      if (primaryDocId === docId) setPrimaryDocId(remaining[0]?.id || '');
      if (secondaryDocId === docId) setSecondaryDocId(remaining[0]?.id || '');
      return { ...prev, documents: remaining };
    });

    // Clean up attachments only referenced by the deleted document
    const stillReferencedIds = new Set<string>();
    remainingDocs.forEach((d) => {
      extractAttachmentIdsFromHtml(d.content).forEach((id) => stillReferencedIds.add(id));
    });

    const toDeleteAttIds: string[] = [];
    const driveBackedToConfirm: VaultAttachment[] = [];
    const toUpdateAtts: VaultAttachment[] = [];
    const nextAttachmentsList: VaultAttachment[] = [];
    const nowIso = new Date().toISOString();

    attachmentsRef.current.forEach((att) => {
      const hasOtherRefs = stillReferencedIds.has(att.id);
      const remainingNoteIds = att.noteIds.filter((nid) => nid !== docId);
      if (!hasOtherRefs && remainingNoteIds.length === 0) {
        toDeleteAttIds.push(att.id);
        if (att.driveFileId) {
          driveBackedToConfirm.push(att);
        }
      } else if (remainingNoteIds.length !== att.noteIds.length) {
        const updated = { ...att, noteIds: remainingNoteIds, updatedAt: nowIso };
        toUpdateAtts.push(updated);
        nextAttachmentsList.push(updated);
      } else {
        nextAttachmentsList.push(att);
      }
    });

    if (toDeleteAttIds.length > 0 || toUpdateAtts.length > 0) {
      commitAttachments(nextAttachmentsList);
      const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
      toDeleteAttIds.forEach((id) => void deleteAttachmentFromStore(id));
      toUpdateAtts.forEach((att) => void saveAttachmentToStore(att, dekRef.current, encEnabled));
    }

    if (driveBackedToConfirm.length > 0) {
      setPendingDriveDeleteModal({ attachments: driveBackedToConfirm });
    }

    enqueueQueueUpdate((q) => {
      delete q.dirtyDocBaseTimes[docId];
      if (!q.deletedDocumentIds.includes(docId)) {
        q.deletedDocumentIds.push(docId);
      }
      toDeleteAttIds.forEach((aid) => {
        q.dirtyAttachmentIds = q.dirtyAttachmentIds.filter((x) => x !== aid);
        if (!q.deletedAttachmentIds.includes(aid)) q.deletedAttachmentIds.push(aid);
      });
      toUpdateAtts.filter(isFirestorePointerSyncable).forEach((att) => {
        if (!q.dirtyAttachmentIds.includes(att.id)) q.dirtyAttachmentIds.push(att.id);
      });
    }, 200);
  };

  const handleCreateFolder = (payload: {
    name: string;
    parentId: string | null;
    collection: CollectionType;
    isPrivate: boolean;
  }) => {
    const folder: Folder = {
      id: `folder-${Date.now()}`,
      name: payload.name,
      parentId: payload.parentId,
      collection: payload.collection,
      isPrivate: payload.isPrivate,
      createdAt: new Date().toISOString(),
    };
    commitVaultData((prev) => ({
      ...prev,
      folders: [...prev.folders, folder],
    }));
    enqueueQueueUpdate((q) => {
      if (!q.dirtyFolderIds.includes(folder.id)) {
        q.dirtyFolderIds.push(folder.id);
      }
    }, 200);
    if (payload.isPrivate) setShowPrivateFolders(true);
  };

  const handleCreateStory = (payload: {
    title: string;
    subtitle: string;
    seriesName: string;
    genre: string;
    author: string;
  }) => {
    const id = `story-${Date.now()}`;
    const newStory: StoryProject = {
      id,
      title: payload.title,
      subtitle: payload.subtitle,
      seriesName: payload.seriesName,
      author: payload.author,
      genre: payload.genre,
      synopsis: '',
      coverPalette: 'emerald',
      plotBeats: [],
      characters: [],
      locations: [],
      timelineEvents: [],
      dialogues: [],
      worldRules: [],
      updatedAt: new Date().toISOString(),
    };
    commitVaultData((prev) => ({
      ...prev,
      stories: [newStory, ...prev.stories],
    }));
    enqueueQueueUpdate((q) => {
      if (!q.dirtyStoryIds.includes(id)) {
        q.dirtyStoryIds.push(id);
      }
    }, 200);
    setActiveStoryId(id);
    setWorkspace('studio');
  };

  const handleUpdateStory = (storyId: string, patch: Partial<StoryProject>) => {
    commitVaultData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === storyId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
      ),
    }));
    enqueueQueueUpdate((q) => {
      if (!q.dirtyStoryIds.includes(storyId)) {
        q.dirtyStoryIds.push(storyId);
      }
    }, 450);
  };

  const handleSaveQuickIdea = (payload: {
    title: string;
    content: string;
    tags: string[];
    attachStoryId?: string;
    convertToStory?: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    let targetStoryId = payload.attachStoryId;
    let createdStoryId: string | null = null;

    if (payload.convertToStory) {
      const storyId = `story-${Date.now()}`;
      createdStoryId = storyId;
      const newStory: StoryProject = {
        id: storyId,
        title: payload.title,
        subtitle: 'Converted from Quick Idea',
        seriesName: 'New Story',
        author: cloudProfile?.displayName || 'Author',
        genre: 'Fiction',
        synopsis: payload.content.replace(/<[^>]+>/g, ' ').trim(),
        coverPalette: 'emerald',
        plotBeats: [],
        characters: [],
        locations: [],
        timelineEvents: [],
        dialogues: [],
        worldRules: [],
        updatedAt: nowIso,
      };
      commitVaultData((prev) => ({
        ...prev,
        stories: [newStory, ...prev.stories],
      }));
      targetStoryId = storyId;
      setActiveStoryId(storyId);
    }

    const docId = `doc-${Date.now() + 1}`;
    const newDoc: VaultDocument = {
      id: docId,
      title: payload.title,
      subtitle: payload.convertToStory ? 'Chapter 1 Draft' : 'Quick Idea Spark',
      content: payload.content,
      collection: payload.convertToStory ? 'stories' : 'ideas',
      folderId: null,
      storyProjectId: targetStoryId,
      tags: payload.tags,
      isPinned: false,
      isFavorite: false,
      isPrivate: false,
      properties: [],
      wordCount: payload.content.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length,
      charCount: payload.content.replace(/<[^>]+>/g, '').length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    commitVaultData((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));

    enqueueQueueUpdate((q) => {
      q.dirtyDocBaseTimes[docId] = nowIso;
      if (createdStoryId && !q.dirtyStoryIds.includes(createdStoryId)) {
        q.dirtyStoryIds.push(createdStoryId);
      }
    }, 200);

    if (payload.convertToStory) {
      setWorkspace('studio');
    } else {
      setPrimaryDocId(docId);
      setWorkspace('editor');
    }
  };

  const handleOpenDocument = (docId: string, split = false) => {
    if (split) {
      if (primaryDocId && primaryDocId !== docId) {
        setSecondaryDocId(docId);
      } else {
        setPrimaryDocId(docId);
      }
      setWorkspace('split');
    } else {
      setPrimaryDocId(docId);
      setWorkspace('editor');
    }
  };

  const handlePrintDocument = async (doc: VaultDocument) => {
    setPrintDoc(doc);
    // Allow React to mount/update #ink-print-sheet and wait for all inline images to finish decoding
    await new Promise<void>((resolve) =>
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
    );
    const sheet = document.getElementById('ink-print-sheet');
    if (sheet) {
      const imgs = Array.from(sheet.querySelectorAll<HTMLImageElement>('img'));
      if (imgs.length > 0) {
        const waitForImages = Promise.all(
          imgs.map(async (img) => {
            if (!img.complete) {
              await new Promise<void>((res) => {
                const done = () => res();
                img.addEventListener('load', done, { once: true });
                img.addEventListener('error', done, { once: true });
              });
            }
            if (typeof img.decode === 'function') {
              await img.decode().catch(() => {});
            }
          })
        );
        await Promise.race([
          waitForImages,
          new Promise<void>((res) => window.setTimeout(res, 2500)),
        ]);
      }
    }
    window.print();
  };

  const handleRunMigration = async () => {
    if (!firebaseUser || !migrationVault) {
      throw new Error('No cloud user or local vault data available for migration.');
    }
    try {
      const res = await migrateLocalToCloud(
        firebaseUser,
        migrationVault,
        theme,
        attachmentsRef.current
      );
      markUidMigrated(firebaseUser.uid);
      commitVaultData(res.vault);
      commitAttachments(res.attachments);
      const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
      if (!encEnabled || dekRef.current) {
        await saveAllAttachmentsToStore(res.attachments, dekRef.current, encEnabled).catch(
          console.error
        );
      }
      setTheme(res.theme);
      setSyncError(null);
      setCloudProfile((prev) =>
        prev ? { ...prev, lastSyncAt: res.lastSyncAt } : prev
      );
      setSyncStatus('synced');
      return {
        migratedFolders: res.migratedFolders,
        migratedStories: res.migratedStories,
        migratedDocuments: res.migratedDocuments,
        skippedDuplicates: res.skippedDuplicates,
      };
    } catch (err) {
      throw new Error(formatSyncErrorForUi(err));
    }
  };

  const handleCompleteMigration = () => {
    setIsMigrationOpen(false);
    setMigrationVault(null);
  };

  const handleSkipMigration = async () => {
    if (firebaseUser) {
      markUidMigrated(firebaseUser.uid);
      setIsMigrationOpen(false);
      setMigrationVault(null);
      try {
        const cloud = await pullCloudVault(firebaseUser);
        const cloudHasData =
          cloud.vault.documents.length > 0 || cloud.vault.stories.length > 0;
        if (cloudHasData) {
          commitVaultData(cloud.vault);
          setTheme(cloud.theme);
        }
        const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
        const localAtts =
          attachmentsRef.current.length > 0
            ? attachmentsRef.current
            : !encEnabled || dekRef.current
              ? await loadAttachmentsFromStore(dekRef.current, encEnabled)
              : [];
        if (cloud.attachments.length > 0 || localAtts.length > 0) {
          const cloudMap = new Map(cloud.attachments.map((a) => [a.id, a]));
          localAtts.forEach((la) => {
            if (!cloudMap.has(la.id)) cloudMap.set(la.id, la);
          });
          const mergedAtts = Array.from(cloudMap.values()).sort(
            (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
          commitAttachments(mergedAtts);
          if (!encEnabled || dekRef.current) {
            await saveAllAttachmentsToStore(mergedAtts, dekRef.current, encEnabled).catch(
              console.error
            );
          }
        }
        setSyncError(null);
        setCloudProfile((prev) =>
          prev ? { ...prev, lastSyncAt: cloud.lastSyncAt } : prev
        );
        setSyncStatus('synced');
      } catch (err) {
        console.error(err);
        const msg = formatSyncErrorForUi(err);
        setSyncError(msg);
        setNoticeBanner(msg);
        setSyncStatus('error');
      }
    } else {
      setIsMigrationOpen(false);
    }
  };

  const primaryDoc = useMemo(
    () =>
      vaultData.documents.find((d) => d.id === primaryDocId) ||
      vaultData.documents[0] ||
      null,
    [vaultData.documents, primaryDocId]
  );

  const secondaryDoc = useMemo(
    () =>
      vaultData.documents.find((d) => d.id === secondaryDocId) ||
      vaultData.documents[1] ||
      vaultData.documents[0] ||
      null,
    [vaultData.documents, secondaryDocId]
  );

  if (isLocked) {
    return (
      <VaultLockScreen
        meta={securityMeta}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        cloudUserEmail={firebaseUser?.email}
        isSigningInGoogle={isSigningInGoogle}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={firebaseUser ? handleGoogleSignOut : undefined}
        onContinueWithoutPassword={
          !securityMeta?.encryptionEnabled ? () => setIsLocked(false) : undefined
        }
        onSetupPassword={handleInitialPasswordSetup}
        onUnlock={handleUnlock}
        onRestoreBackup={handleRestoreBackup}
      />
    );
  }

  const workspaceLabel: Record<WorkspaceMode, string> = {
    dashboard: 'Library & Dashboard',
    editor: primaryDoc?.title || 'Manuscript Editor',
    split: 'Multi-Pane Split Editor',
    studio: 'Story Studio',
    graph: 'Knowledge Graph',
    security: 'Account & Security',
  };

  const syncLabelMap: Record<SyncStatus, string> = {
    local: 'Local',
    saving: 'Saving...',
    saved: 'Saved',
    syncing: 'Syncing...',
    synced: 'Synced',
    offline: 'Offline',
    error: 'Sync Retry',
  };

  return (
    <>
      <div className="no-print h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] flex">
        {!isFocusMode && (
          <Sidebar
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((p) => !p)}
            workspace={workspace}
            onChangeWorkspace={(mode) => setWorkspace(mode)}
            documents={vaultData.documents}
            folders={vaultData.folders}
            activeCollectionFilter={activeCollectionFilter}
            activeFolderFilter={activeFolderFilter}
            activeTagFilter={activeTagFilter}
            showPrivateFolders={showPrivateFolders}
            encryptionEnabled={Boolean(securityMeta?.encryptionEnabled)}
            onSelectCollection={(col) => {
              setActiveCollectionFilter(col);
              setActiveFolderFilter(null);
              setActiveTagFilter(null);
            }}
            onSelectFolder={(folderId) => {
              setActiveFolderFilter(folderId);
              setActiveCollectionFilter('all');
              setActiveTagFilter(null);
            }}
            onSelectTag={(tag) => {
              setActiveTagFilter(tag);
              setActiveFolderFilter(null);
            }}
            onTogglePrivateFolders={() => setShowPrivateFolders((p) => !p)}
            onCreateFolder={handleCreateFolder}
            onNewDocument={(col, folderId) => handleCreateDocument(col, folderId)}
            onOpenQuickIdea={() => setIsQuickIdeaOpen(true)}
            onLockOrSecurity={lockVault}
          />
        )}

        {/* Main Workspace Canvas */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {!isFocusMode && (
            <header className="px-5 py-3 bg-[var(--bg-canvas)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 shrink-0">
              {/* Zone 1: Context Breadcrumb */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsSidebarCollapsed((p) => !p)}
                  className="md:hidden p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label="Toggle navigation"
                >
                  <Menu className="w-4 h-4" />
                </button>
                {(workspace === 'editor' || workspace === 'split') && (
                  <button
                    type="button"
                    onClick={() => setWorkspace('dashboard')}
                    className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                    title="Back to Dashboard"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {workspaceLabel[workspace]}
                </div>
              </div>

              {/* Zone 2: Command Search Trigger */}
              <button
                type="button"
                onClick={() => setIsCommandOpen(true)}
                className="hidden md:flex items-center justify-between gap-8 px-3.5 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] w-64 lg:w-88 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span className="truncate">Search manuscripts, characters, #tags...</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)] font-mono-tabular shrink-0">
                  Ctrl+K
                </span>
              </button>

              {/* Zone 3: Sync Status, Install App, Theme Toggle, Account & Primary Action */}
              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton variant="header" />

                {/* Sync Status Indicator */}
                <button
                  type="button"
                  onClick={() => {
                    if (firebaseUser && isOnline) {
                      if (hydratedUidRef.current !== firebaseUser.uid) {
                        pullAndHydrateCloud(firebaseUser);
                      } else {
                        flushSyncQueue(firebaseUser);
                      }
                    } else {
                      setWorkspace('security');
                    }
                  }}
                  title={
                    firebaseUser
                      ? `Cloud status: ${syncLabelMap[syncStatus]}`
                      : 'Sign in with Google to sync across devices'
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {syncStatus === 'offline' ? (
                    <CloudOff className="w-3.5 h-3.5 text-amber-500" />
                  ) : syncStatus === 'syncing' || syncStatus === 'saving' ? (
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
                  ) : syncStatus === 'synced' || syncStatus === 'saved' ? (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  )}
                  <span className="hidden sm:inline">{syncLabelMap[syncStatus]}</span>
                </button>

                {/* Dark / Light Mode Toggle */}
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="p-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
                  aria-label="Toggle color theme"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-3.5 h-3.5" />
                  ) : (
                    <Moon className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Account Profile Trigger */}
                <button
                  type="button"
                  onClick={() => setWorkspace('security')}
                  title={
                    cloudProfile
                      ? `${cloudProfile.displayName || cloudProfile.email} — Account & Security`
                      : 'Sign in with Google / Account Settings'
                  }
                  className="p-1 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  {cloudProfile?.photoUrl ? (
                    <img
                      src={cloudProfile.photoUrl}
                      alt={cloudProfile.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-md object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-md bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--accent-text)]">
                      <UserIcon className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>

                {workspace === 'split' && (
                  <button
                    type="button"
                    onClick={() => {
                      const temp = primaryDocId;
                      setPrimaryDocId(secondaryDocId);
                      setSecondaryDocId(temp);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span className="hidden lg:inline">Swap Panes</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    handleCreateDocument(
                      activeCollectionFilter === 'all' ? 'stories' : activeCollectionFilter,
                      activeFolderFilter
                    )
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>New Note</span>
                </button>
              </div>
            </header>
          )}

          {noticeBanner && (
            <div className="px-5 py-2.5 bg-[var(--accent-soft)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span className="truncate sm:whitespace-normal">{noticeBanner}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {noticeAction && (
                  <button
                    type="button"
                    onClick={noticeAction.onClick}
                    className="px-2.5 py-1 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
                  >
                    {noticeAction.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearNotice}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Active Workspace Viewport */}
          {workspace === 'dashboard' && (
            <DashboardView
              documents={vaultData.documents}
              folders={vaultData.folders}
              stories={vaultData.stories}
              stats={vaultData.stats}
              encryptionEnabled={Boolean(securityMeta?.encryptionEnabled)}
              showPrivateFolders={showPrivateFolders}
              activeCollectionFilter={activeCollectionFilter}
              activeFolderFilter={activeFolderFilter}
              activeTagFilter={activeTagFilter}
              onClearFilters={() => {
                setActiveCollectionFilter('all');
                setActiveFolderFilter(null);
                setActiveTagFilter(null);
              }}
              onSelectCollection={(col) => {
                setActiveCollectionFilter(col);
                setActiveFolderFilter(null);
              }}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onOpenSplit={(id) => handleOpenDocument(id, true)}
              onOpenStory={(storyId) => {
                setActiveStoryId(storyId);
                setWorkspace('studio');
              }}
              onCreateStoryWorkspace={() => setWorkspace('studio')}
              onCreateDocument={(col, fid) => handleCreateDocument(col, fid)}
              onTogglePin={(id) => {
                const target = vaultData.documents.find((d) => d.id === id);
                if (target) handleUpdateDocument(id, { isPinned: !target.isPinned });
              }}
              onToggleFavorite={(id) => {
                const target = vaultData.documents.find((d) => d.id === id);
                if (target) handleUpdateDocument(id, { isFavorite: !target.isFavorite });
              }}
              onDeleteDocument={handleDeleteDocument}
              onOpenSecurity={() => setWorkspace('security')}
            />
          )}

          {workspace === 'editor' &&
            (primaryDoc ? (
              <RichTextEditorPane
                doc={primaryDoc}
                allDocuments={vaultData.documents}
                folders={vaultData.folders}
                stories={vaultData.stories}
                attachments={attachments}
                showPrivateFolders={showPrivateFolders}
                preferences={vaultData.preferences}
                isFocusMode={isFocusMode}
                isDriveConnected={isDriveConnected}
                driveUploadProgress={driveUploadProgress}
                onConnectDrive={handleConnectDrive}
                onUploadAttachmentToDrive={handleUploadAttachmentToDrive}
                onUpdateDocument={handleUpdateDocument}
                onAddAttachments={handleAddAttachments}
                onUpdateAttachment={handleUpdateAttachment}
                onUpdatePreferences={(patch: Partial<EditorPreferences>) => {
                  commitVaultData((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, ...patch },
                  }));
                  enqueueQueueUpdate((q) => {
                    q.settingsDirty = true;
                  });
                }}
                onSelectDocument={(id) => setPrimaryDocId(id)}
                onToggleSplit={() => setWorkspace('split')}
                onToggleFocusMode={() => setIsFocusMode((p) => !p)}
                onPrintDocument={handlePrintDocument}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm text-[var(--text-secondary)]">No manuscripts open yet.</p>
                <button
                  type="button"
                  onClick={() => handleCreateDocument('stories')}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Create First Manuscript
                </button>
              </div>
            ))}

          {workspace === 'split' &&
            (primaryDoc && secondaryDoc ? (
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)] overflow-hidden">
                <RichTextEditorPane
                  doc={primaryDoc}
                  allDocuments={vaultData.documents}
                  folders={vaultData.folders}
                  stories={vaultData.stories}
                  attachments={attachments}
                  showPrivateFolders={showPrivateFolders}
                  preferences={vaultData.preferences}
                  isSplitMode
                  paneLabel="Pane A"
                  isDriveConnected={isDriveConnected}
                  driveUploadProgress={driveUploadProgress}
                  onConnectDrive={handleConnectDrive}
                  onUploadAttachmentToDrive={handleUploadAttachmentToDrive}
                  onUpdateDocument={handleUpdateDocument}
                  onAddAttachments={handleAddAttachments}
                  onUpdateAttachment={handleUpdateAttachment}
                  onUpdatePreferences={(patch) => {
                    commitVaultData((prev) => ({
                      ...prev,
                      preferences: { ...prev.preferences, ...patch },
                    }));
                    enqueueQueueUpdate((q) => {
                      q.settingsDirty = true;
                    });
                  }}
                  onSelectDocument={(id) => setPrimaryDocId(id)}
                  onOpenInOtherPane={(id) => setSecondaryDocId(id)}
                  onToggleSplit={() => setWorkspace('editor')}
                  onPrintDocument={handlePrintDocument}
                />
                <RichTextEditorPane
                  doc={secondaryDoc}
                  allDocuments={vaultData.documents}
                  folders={vaultData.folders}
                  stories={vaultData.stories}
                  attachments={attachments}
                  showPrivateFolders={showPrivateFolders}
                  preferences={vaultData.preferences}
                  isSplitMode
                  paneLabel="Pane B"
                  isDriveConnected={isDriveConnected}
                  driveUploadProgress={driveUploadProgress}
                  onConnectDrive={handleConnectDrive}
                  onUploadAttachmentToDrive={handleUploadAttachmentToDrive}
                  onUpdateDocument={handleUpdateDocument}
                  onAddAttachments={handleAddAttachments}
                  onUpdateAttachment={handleUpdateAttachment}
                  onUpdatePreferences={(patch) => {
                    commitVaultData((prev) => ({
                      ...prev,
                      preferences: { ...prev.preferences, ...patch },
                    }));
                    enqueueQueueUpdate((q) => {
                      q.settingsDirty = true;
                    });
                  }}
                  onSelectDocument={(id) => setSecondaryDocId(id)}
                  onOpenInOtherPane={(id) => setPrimaryDocId(id)}
                  onClosePane={() => setWorkspace('editor')}
                  onPrintDocument={handlePrintDocument}
                />
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  Create at least one note or chapter to use the Split Editor.
                </p>
                <button
                  type="button"
                  onClick={() => handleCreateDocument('stories')}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Create Note
                </button>
              </div>
            ))}

          {workspace === 'studio' && (
            <StoryStudioView
              stories={vaultData.stories}
              activeStoryId={activeStoryId}
              documents={vaultData.documents}
              onSelectStory={(id) => setActiveStoryId(id)}
              onCreateStory={handleCreateStory}
              onUpdateStory={handleUpdateStory}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onCreateChapter={(storyId) =>
                handleCreateDocument('stories', null, storyId)
              }
            />
          )}

          {workspace === 'graph' && (
            <GraphView
              documents={vaultData.documents}
              stories={vaultData.stories}
              showPrivateFolders={showPrivateFolders}
              theme={theme}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onOpenSplit={(id) => handleOpenDocument(id, true)}
              onOpenStory={(storyId) => {
                setActiveStoryId(storyId);
                setWorkspace('studio');
              }}
            />
          )}

          {workspace === 'security' && (
            <SecurityBackupView
              vaultData={vaultData}
              attachments={attachments}
              securityMeta={securityMeta}
              showPrivateFolders={showPrivateFolders}
              cloudUser={cloudProfile}
              sessions={sessions}
              syncStatus={syncStatus}
              syncError={syncError}
              isSigningInGoogle={isSigningInGoogle}
              hasLocalMigrationCandidate={Boolean(
                firebaseUser && hasUserLocalContent(loadPlainVault() || vaultData)
              )}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onSyncNow={async () => {
                if (!firebaseUser) return;
                setSyncError(null);
                setSyncStatus('syncing');
                try {
                  await firebaseUser.getIdToken(true);
                  await flushSyncQueue(firebaseUser, { throwOnError: true });
                  const latest = await pullCloudVault(firebaseUser);
                  const currentQueue = loadOfflineQueue(firebaseUser.uid);
                  const {
                    merged,
                    mergedAttachments,
                    extraFolders,
                    extraStories,
                    extraDocs,
                    extraAttachments,
                  } = mergeCloudWithLocalUnsynced(
                    latest.vault,
                    vaultDataRef.current,
                    latest.attachments,
                    attachmentsRef.current,
                    latest.deletedIds,
                    currentQueue
                  );

                  commitVaultData(merged);
                  commitAttachments(mergedAttachments);
                  const encEnabled = Boolean(securityMetaRef.current?.encryptionEnabled);
                  if (!encEnabled || dekRef.current) {
                    await saveAllAttachmentsToStore(
                      mergedAttachments,
                      dekRef.current,
                      encEnabled
                    ).catch(console.error);
                  }
                  setTheme(latest.theme);
                  setCloudProfile((prev) =>
                    prev ? { ...prev, lastSyncAt: latest.lastSyncAt } : prev
                  );

                  const syncableExtraAtts = extraAttachments.filter(isFirestorePointerSyncable);
                  if (
                    extraFolders.length ||
                    extraStories.length ||
                    extraDocs.length ||
                    syncableExtraAtts.length
                  ) {
                    const nextQ = loadOfflineQueue(firebaseUser.uid);
                    extraFolders.forEach((f) => {
                      if (!nextQ.dirtyFolderIds.includes(f.id)) nextQ.dirtyFolderIds.push(f.id);
                    });
                    extraStories.forEach((s) => {
                      if (!nextQ.dirtyStoryIds.includes(s.id)) nextQ.dirtyStoryIds.push(s.id);
                    });
                    extraDocs.forEach((d) => {
                      if (!nextQ.dirtyDocBaseTimes[d.id]) {
                        nextQ.dirtyDocBaseTimes[d.id] = d.updatedAt;
                      }
                    });
                    syncableExtraAtts.forEach((a) => {
                      if (!nextQ.dirtyAttachmentIds.includes(a.id)) {
                        nextQ.dirtyAttachmentIds.push(a.id);
                      }
                    });
                    saveOfflineQueue(firebaseUser.uid, nextQ);
                    await flushSyncQueue(firebaseUser);
                  }

                  const updatedSessions = await heartbeatSession(firebaseUser);
                  setSessions(updatedSessions);
                  hydratedUidRef.current = firebaseUser.uid;
                  setHydratedUid(firebaseUser.uid);
                  setSyncStatus('synced');
                } catch (err) {
                  const msg = formatSyncErrorForUi(err);
                  setSyncError(msg);
                  setSyncStatus(navigator.onLine ? 'error' : 'offline');
                  throw new Error(msg);
                }
              }}
              onOpenMigration={() => {
                setMigrationVault(loadPlainVault() || vaultData);
                setIsMigrationOpen(true);
              }}
              onRevokeSession={async (sessionId) => {
                if (!firebaseUser) return;
                const nextSessions = await revokeSession(firebaseUser, sessionId);
                setSessions(nextSessions);
              }}
              onEnableEncryption={async (masterPassword, pin) => {
                const existingAtts =
                  attachmentsRef.current.length > 0
                    ? attachmentsRef.current
                    : await loadAttachmentsFromStore(null, false);
                const res = await enableVaultEncryption(
                  vaultData,
                  masterPassword,
                  pin,
                  vaultData.preferences.autoLockMinutes
                );
                setActiveStoreDek(res.dek);
                await saveAllAttachmentsToStore(existingAtts, res.dek, true, {
                  previousDek: null,
                });
                const normalizedState = existingAtts.map((a) =>
                  a.mediaBlob instanceof Blob
                    ? { ...a, mediaBlob: undefined, dataUrl: '', hasLocalMediaChunks: true }
                    : a
                );
                commitAttachments(normalizedState);
                setDek(res.dek);
                setSecurityMeta(res.meta);
              }}
              onChangeMasterPassword={async (newPass) => {
                if (!dek || !securityMeta) return;
                const updated = await changeMasterPasswordWithDek(
                  dek,
                  securityMeta,
                  newPass
                );
                setSecurityMeta(updated);
              }}
              onDisableEncryption={async () => {
                const prevDek = dek;
                const existingAtts =
                  attachmentsRef.current.length > 0
                    ? attachmentsRef.current
                    : prevDek
                      ? await loadAttachmentsFromStore(prevDek, true)
                      : [];
                await disableVaultEncryption(vaultData);
                await saveAllAttachmentsToStore(existingAtts, null, false, {
                  previousDek: prevDek,
                });
                const normalizedState = existingAtts.map((a) =>
                  a.mediaBlob instanceof Blob
                    ? { ...a, mediaBlob: undefined, dataUrl: '', hasLocalMediaChunks: true }
                    : a
                );
                setActiveStoreDek(null);
                commitAttachments(normalizedState);
                setDek(null);
                setSecurityMeta(null);
              }}
              onUpdatePin={async (pin) => {
                if (!dek || !securityMeta) return;
                const updated = await updatePinWithDek(dek, securityMeta, pin);
                setSecurityMeta(updated);
              }}
              onUpdateAutoLock={(minutes) => {
                commitVaultData((prev) => ({
                  ...prev,
                  preferences: { ...prev.preferences, autoLockMinutes: minutes },
                }));
                if (securityMeta) {
                  const updatedMeta = { ...securityMeta, autoLockMinutes: minutes };
                  saveSecurityMeta(updatedMeta);
                  setSecurityMeta(updatedMeta);
                }
                enqueueQueueUpdate((q) => {
                  q.settingsDirty = true;
                });
              }}
              onLockNow={lockVault}
              onToggleFolderPrivacy={(folderId) => {
                const changedDocIds: string[] = [];
                const baseTimes: Record<string, string> = {};

                commitVaultData((prev) => {
                  const nextFolders = prev.folders.map((f) =>
                    f.id === folderId ? { ...f, isPrivate: !f.isPrivate } : f
                  );
                  const toggled = nextFolders.find((f) => f.id === folderId);
                  const nextDocs = prev.documents.map((d) => {
                    if (d.folderId === folderId && toggled) {
                      changedDocIds.push(d.id);
                      baseTimes[d.id] = d.updatedAt;
                      return { ...d, isPrivate: toggled.isPrivate, updatedAt: new Date().toISOString() };
                    }
                    return d;
                  });
                  return { ...prev, folders: nextFolders, documents: nextDocs };
                });

                enqueueQueueUpdate((q) => {
                  if (!q.dirtyFolderIds.includes(folderId)) q.dirtyFolderIds.push(folderId);
                  changedDocIds.forEach((docId) => {
                    if (!q.dirtyDocBaseTimes[docId]) q.dirtyDocBaseTimes[docId] = baseTimes[docId];
                  });
                }, 250);
              }}
              onToggleShowPrivateFolders={() => setShowPrivateFolders((p) => !p)}
              onRestoreVault={handleRestoreBackup}
              isDriveConnected={isDriveConnected}
              driveQuota={driveQuota}
              driveQuotaLoading={driveQuotaLoading}
              driveBusy={driveBusy}
              driveError={driveError}
              onConnectDrive={handleConnectDrive}
              onRefreshDriveQuota={refreshDriveQuota}
              onUploadPendingMediaToDrive={handleUploadPendingMediaToDrive}
            />
          )}
        </div>

        {/* Modals */}
        <CommandPalette
          isOpen={isCommandOpen}
          onClose={() => setIsCommandOpen(false)}
          documents={vaultData.documents}
          stories={vaultData.stories}
          showPrivateFolders={showPrivateFolders}
          onSelectDocument={(id, split) => handleOpenDocument(id, Boolean(split))}
          onSelectStory={(storyId) => {
            setActiveStoryId(storyId);
            setWorkspace('studio');
          }}
          onSelectTag={(tag) => {
            setActiveTagFilter(tag);
            setActiveCollectionFilter('all');
            setActiveFolderFilter(null);
            setWorkspace('dashboard');
          }}
        />

        <QuickIdeaModal
          isOpen={isQuickIdeaOpen}
          onClose={() => setIsQuickIdeaOpen(false)}
          stories={vaultData.stories}
          onSaveIdea={handleSaveQuickIdea}
        />

        {migrationVault && firebaseUser && (
          <MigrationModal
            isOpen={isMigrationOpen}
            localVault={migrationVault}
            userEmail={firebaseUser.email || ''}
            onMigrate={handleRunMigration}
            onComplete={handleCompleteMigration}
            onSkip={handleSkipMigration}
          />
        )}

        {pendingDriveDeleteModal && (
          <div
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Google Drive file deletion confirmation"
          >
            <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                    Keep Google Drive recordings?
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    You deleted a note containing {pendingDriveDeleteModal.attachments.length}{' '}
                    recording file(s) backed up in Google Drive. Nothing in Drive has been deleted yet.
                  </p>
                </div>
              </div>
              <div className="max-h-32 overflow-y-auto rounded-lg bg-[var(--bg-inset)] border border-[var(--border-hairline)] p-2.5 space-y-1">
                {pendingDriveDeleteModal.attachments.map((att) => (
                  <div
                    key={att.id}
                    className="text-xs text-[var(--text-primary)] truncate"
                  >
                    {att.name}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isDeletingDriveFiles}
                  onClick={() => setPendingDriveDeleteModal(null)}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  Keep in Drive
                </button>
                <button
                  type="button"
                  disabled={isDeletingDriveFiles}
                  onClick={() => void handleConfirmDeleteDriveFiles()}
                  className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isDeletingDriveFiles ? 'Deleting...' : 'Delete from Drive'}
                </button>
              </div>
            </div>
          </div>
        )}

        {securityMeta?.encryptionEnabled && isFocusMode && (
          <button
            type="button"
            onClick={lockVault}
            title="Lock Vault"
            className="fixed bottom-4 right-4 p-2.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] shadow-lg cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Offline connectivity indicator */}
      <OfflineIndicator />

      {/* Printable Manuscript Overlay for PDF Export */}
      <PrintSheet doc={printDoc || primaryDoc} attachments={attachments} />
    </>
  );
}
