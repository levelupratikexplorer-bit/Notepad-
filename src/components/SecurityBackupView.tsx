import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudUpload,
  Download,
  FolderOpen,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  Timer,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  CloudUserProfile,
  DeviceSession,
  Folder,
  SyncStatus,
  VaultAttachment,
  VaultData,
  VaultSecurityMeta,
} from '../types/vault';
import {
  getLocalMediaStorageHealth,
  requestPersistentLocalStorage,
  type LocalStorageHealth,
} from '../utils/attachmentStore';
import { getOrCreateDeviceSessionId } from '../utils/cloudSync';
import {
  convertEncryptedZipToReadableArchive,
  exportEncryptedZipBackup,
  exportReadableHtmlZipArchive,
  importEncryptedZipBackup,
} from '../utils/exportDocuments';
import {
  formatDriveStorageBytes,
  type DriveQuotaInfo,
} from '../utils/googleDriveMedia';
import {
  isCloudSyncableAttachment,
  isDriveBackedAttachment,
} from '../utils/mediaProcessor';
import { formatRelativeDate } from '../utils/textMetrics';
import { PWAInstallButton } from './PWAInstallButton';

interface SecurityBackupViewProps {
  vaultData: VaultData;
  attachments: VaultAttachment[];
  securityMeta: VaultSecurityMeta | null;
  showPrivateFolders: boolean;
  cloudUser: CloudUserProfile | null;
  sessions: DeviceSession[];
  syncStatus: SyncStatus;
  syncError?: string | null;
  isSigningInGoogle: boolean;
  hasLocalMigrationCandidate: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onOpenMigration: () => void;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onEnableEncryption: (masterPassword: string, pin?: string) => Promise<void>;
  onChangeMasterPassword: (newMasterPassword: string) => Promise<void>;
  onDisableEncryption: () => Promise<void>;
  onUpdatePin: (pin: string | null) => Promise<void>;
  onUpdateAutoLock: (minutes: number) => void;
  onLockNow: () => void;
  onToggleFolderPrivacy: (folderId: string) => void;
  onToggleShowPrivateFolders: () => void;
  onRestoreVault: (data: VaultData, attachments?: VaultAttachment[]) => void;
  isDriveConnected?: boolean;
  driveQuota?: DriveQuotaInfo | null;
  driveQuotaLoading?: boolean;
  driveBusy?: boolean;
  driveError?: string | null;
  onConnectDrive?: () => Promise<void>;
  onRefreshDriveQuota?: () => Promise<void>;
  onUploadPendingMediaToDrive?: () => Promise<void>;
}

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const SecurityBackupView: React.FC<SecurityBackupViewProps> = ({
  vaultData,
  attachments,
  securityMeta,
  showPrivateFolders,
  cloudUser,
  sessions,
  syncStatus,
  syncError,
  isSigningInGoogle,
  hasLocalMigrationCandidate,
  onGoogleSignIn,
  onGoogleSignOut,
  onSyncNow,
  onOpenMigration,
  onRevokeSession,
  onEnableEncryption,
  onChangeMasterPassword,
  onDisableEncryption,
  onUpdatePin,
  onUpdateAutoLock,
  onLockNow,
  onToggleFolderPrivacy,
  onToggleShowPrivateFolders,
  onRestoreVault,
  isDriveConnected = false,
  driveQuota = null,
  driveQuotaLoading = false,
  driveBusy = false,
  driveError = null,
  onConnectDrive,
  onRefreshDriveQuota,
  onUploadPendingMediaToDrive,
}) => {
  const [masterPass, setMasterPass] = useState('');
  const [confirmMaster, setConfirmMaster] = useState('');
  const [initialPin, setInitialPin] = useState('');
  const [newMasterPass, setNewMasterPass] = useState('');
  const [confirmNewMaster, setConfirmNewMaster] = useState('');
  const [newPin, setNewPin] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [includePrivateReadable, setIncludePrivateReadable] = useState(true);
  const [archiveProgress, setArchiveProgress] = useState<{
    pct: number;
    label: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [storageHealth, setStorageHealth] = useState<LocalStorageHealth | null>(null);

  React.useEffect(() => {
    void getLocalMediaStorageHealth().then(setStorageHealth);
  }, []);

  const isEncrypted = Boolean(securityMeta?.encryptionEnabled);
  const currentSessionId = getOrCreateDeviceSessionId();

  const handleEnableEncryption = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (masterPass.length < 6) {
      setStatusMessage({
        type: 'error',
        text: 'Master Password must be at least 6 characters.',
      });
      return;
    }
    if (masterPass !== confirmMaster) {
      setStatusMessage({ type: 'error', text: 'Master passwords do not match.' });
      return;
    }
    if (initialPin && !/^\d{4,6}$/.test(initialPin)) {
      setStatusMessage({ type: 'error', text: 'Quick PIN must be 4 to 6 digits.' });
      return;
    }
    setBusy(true);
    try {
      await onEnableEncryption(masterPass, initialPin || undefined);
      setMasterPass('');
      setConfirmMaster('');
      setInitialPin('');
      setStatusMessage({
        type: 'success',
        text: 'Vault encrypted with AES-256-GCM. Local plaintext storage cleared.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Encryption setup failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleChangeMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (newMasterPass.length < 6) {
      setStatusMessage({
        type: 'error',
        text: 'New Master Password must be at least 6 characters.',
      });
      return;
    }
    if (newMasterPass !== confirmNewMaster) {
      setStatusMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    setBusy(true);
    try {
      await onChangeMasterPassword(newMasterPass);
      setNewMasterPass('');
      setConfirmNewMaster('');
      setStatusMessage({
        type: 'success',
        text: 'Master Password updated successfully.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update password.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (!/^\d{4,6}$/.test(newPin)) {
      setStatusMessage({ type: 'error', text: 'PIN must be 4 to 6 numeric digits.' });
      return;
    }
    setBusy(true);
    try {
      await onUpdatePin(newPin);
      setNewPin('');
      setStatusMessage({ type: 'success', text: 'Quick PIN updated and wrapped securely.' });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update PIN.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportZip = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (backupPassword.length < 4) {
      setStatusMessage({
        type: 'error',
        text: 'Choose a backup passphrase of at least 4 characters.',
      });
      return;
    }
    setBusy(true);
    try {
      const result = await exportEncryptedZipBackup(vaultData, backupPassword, attachments);
      setBackupPassword('');
      if (result.missingMediaNames.length > 0) {
        const preview = result.missingMediaNames.slice(0, 3).join(', ');
        const extra =
          result.missingMediaNames.length > 3
            ? ` (+${result.missingMediaNames.length - 3} more)`
            : '';
        setStatusMessage({
          type: 'error',
          text: `Encrypted .zip downloaded (${vaultData.documents.length} notes, ${result.includedMediaCount} large media saved), but ${result.missingMediaNames.length} recording(s) were missing on this device and NOT included: ${preview}${extra}.`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `Encrypted .zip backup downloaded (${vaultData.documents.length} notes, ${attachments.length} attachments including ${result.includedMediaCount} local media file(s)).`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreZip = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    if (!restoreFile || !restorePassword) return;
    setBusy(true);
    try {
      const { vault, attachments: restoredAttachments } = await importEncryptedZipBackup(
        restoreFile,
        restorePassword
      );
      onRestoreVault(vault, restoredAttachments);
      setRestoreFile(null);
      setRestorePassword('');
      setStatusMessage({
        type: 'success',
        text: `Restored ${vault.documents.length} manuscripts, ${vault.stories.length} stories, and ${restoredAttachments.length} image attachments.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to decrypt backup archive.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportReadableArchive = async () => {
    setStatusMessage(null);
    setBusy(true);
    setArchiveProgress({ pct: 5, label: 'Preparing folders and webpages...' });
    try {
      const summary = await exportReadableHtmlZipArchive(vaultData, attachments, {
        includePrivate: includePrivateReadable,
        onProgress: (pct, label) => setArchiveProgress({ pct, label }),
      });
      setStatusMessage({
        type: 'success',
        text: `Readable folder archive (.zip) downloaded: ${summary.documentCount} HTML webpages, ${summary.storyCount} Story Studio pages, and ${summary.mediaFileCount} external media files.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Readable archive export failed.',
      });
    } finally {
      setArchiveProgress(null);
      setBusy(false);
    }
  };

  const handleConvertZipToReadable = async () => {
    setStatusMessage(null);
    if (!restoreFile || !restorePassword) return;
    setBusy(true);
    setArchiveProgress({ pct: 5, label: 'Decrypting backup archive...' });
    try {
      const summary = await convertEncryptedZipToReadableArchive(
        restoreFile,
        restorePassword,
        {
          includePrivate: true,
          onProgress: (pct, label) => setArchiveProgress({ pct, label }),
        }
      );
      setStatusMessage({
        type: 'success',
        text: `Converted backup into readable folders (.zip): ${summary.documentCount} HTML webpages, ${summary.storyCount} Story Studio pages, and ${summary.mediaFileCount} external media files.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to convert encrypted archive.',
      });
    } finally {
      setArchiveProgress(null);
      setBusy(false);
    }
  };

  const handleCloudAction = async (fn: () => Promise<void>, successText?: string) => {
    setStatusMessage(null);
    setBusy(true);
    try {
      await fn();
      if (successText) {
        setStatusMessage({ type: 'success', text: successText });
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Cloud action failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 lg:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl font-semibold text-[var(--text-heading)]">
              Account, Cloud Sync &amp; Vault Security
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
              Cross-device Google account sync, active sessions, AES-256-GCM vault lock &amp; encrypted ZIP recovery
            </p>
          </div>
          {isEncrypted && (
            <button
              type="button"
              onClick={onLockNow}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock Vault Now</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div
            className={`p-4 rounded-xl border flex items-center gap-3 text-xs ${
              statusMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        {/* Section 0: Google Account & Cross-Device Cloud Sync */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Cloud className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Google Account &amp; Cloud Sync
                </h2>
              </div>
              <span className="text-xs font-medium text-[var(--accent-text)] capitalize">
                {cloudUser ? `Status: ${syncStatus}` : 'Not Connected'}
              </span>
            </div>

            {cloudUser ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4 flex-wrap p-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)]">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {cloudUser.photoUrl ? (
                      <img
                        src={cloudUser.photoUrl}
                        alt={cloudUser.displayName || 'Profile'}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center font-editorial text-xl font-semibold text-[var(--accent-text)] shrink-0">
                        {(cloudUser.displayName || cloudUser.email || 'P').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text-heading)] truncate">
                        {cloudUser.displayName || "PRATIK'S PEN Writer"}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] truncate">
                        {cloudUser.email}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Connected Google Account ·{' '}
                        {syncError
                          ? 'Cloud sync blocked — see error below'
                          : cloudUser.lastSyncAt
                          ? `Last synced ${formatRelativeDate(cloudUser.lastSyncAt)}`
                          : 'Waiting for first cloud sync'}
                      </div>
                    </div>
                  </div>
                </div>

                {syncError && (
                  <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2.5 text-xs text-red-600 dark:text-red-300 leading-relaxed">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{syncError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={busy || syncStatus === 'syncing'}
                    onClick={() => handleCloudAction(onSyncNow, 'Cloud vault synchronized.')}
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    <span>{syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}</span>
                  </button>

                  {hasLocalMigrationCandidate && (
                    <button
                      type="button"
                      onClick={onOpenMigration}
                      className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <CloudUpload className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>Migrate Local Data</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleCloudAction(onGoogleSignOut, 'Signed out of Google account.')}
                    className="ml-auto px-3.5 py-2 rounded-lg border border-red-500/30 text-xs text-red-500 dark:text-red-300 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Connect your Google account to automatically synchronize all notes, stories, chapters, folders, preferences, and theme across desktop, laptop, and mobile devices.
                </p>
                <button
                  type="button"
                  disabled={isSigningInGoogle || busy}
                  onClick={() => handleCloudAction(onGoogleSignIn)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
                >
                  <GoogleIcon className="w-4 h-4" />
                  <span>
                    {isSigningInGoogle ? 'Connecting Google Account...' : 'Continue with Google'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Active Device Sessions */}
          <div className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Laptop className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Active Device Sessions
              </h2>
            </div>

            {!cloudUser ? (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Sign in with Google to view connected devices and manage active cloud sessions.
              </p>
            ) : sessions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No active sessions recorded yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                {sessions.map((s) => {
                  const isCurrent = s.id === currentSessionId;
                  return (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {s.deviceLabel}
                          {isCurrent && (
                            <span className="ml-2 text-[11px] text-[var(--accent-text)]">
                              (This device)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Active {formatRelativeDate(s.lastActiveAt)}
                        </div>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() =>
                            handleCloudAction(
                              () => onRevokeSession(s.id),
                              'Device session revoked.'
                            )
                          }
                          className="text-[11px] text-red-500 dark:text-red-300 hover:underline shrink-0 cursor-pointer"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Section 0.4: Google Drive Media Storage */}
        {(() => {
          const driveMediaCount = attachments.filter((a) => isDriveBackedAttachment(a)).length;
          const inlineCloudCount = attachments.filter(
            (a) => !isDriveBackedAttachment(a) && isCloudSyncableAttachment(a)
          ).length;
          const pendingLocalMedia = attachments.filter(
            (a) =>
              !isDriveBackedAttachment(a) &&
              !isCloudSyncableAttachment(a) &&
              (a.mimeType.startsWith('audio/') || a.mimeType.startsWith('video/'))
          );
          const quotaFullCount = pendingLocalMedia.filter(
            (a) => a.driveStatus === 'quota_full'
          ).length;
          const isDriveFull = Boolean(driveQuota?.isFull || quotaFullCount > 0);

          return (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <HardDrive className="w-4 h-4 text-[var(--accent)]" />
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      Google Drive Media Storage
                    </h2>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Dedicated <span className="font-medium text-[var(--text-secondary)]">PRATIK&apos;S PEN Media</span> folder · only files created by this app are accessible
                    </p>
                  </div>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    isDriveFull
                      ? 'text-red-500 dark:text-red-400'
                      : isDriveConnected
                      ? 'text-[var(--accent-text)]'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {isDriveFull
                    ? 'Drive Full'
                    : isDriveConnected
                    ? 'Connected'
                    : cloudUser
                    ? 'Reconnect Needed'
                    : 'Not Connected'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Google Drive Backup</div>
                  <div className="text-base font-semibold text-[var(--text-heading)] font-mono-tabular">
                    {driveMediaCount}
                  </div>
                  <div className="text-[10px] text-[var(--accent-text)]">Cloud Safe · Drive</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Small Media &amp; Photos</div>
                  <div className="text-base font-semibold text-[var(--text-heading)] font-mono-tabular">
                    {inlineCloudCount}
                  </div>
                  <div className="text-[10px] text-[var(--accent-text)]">Cloud Safe</div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Device Only</div>
                  <div className="text-base font-semibold text-[var(--text-heading)] font-mono-tabular">
                    {pendingLocalMedia.length}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {pendingLocalMedia.length === 0
                      ? 'All recordings backed up'
                      : quotaFullCount > 0
                      ? `${quotaFullCount} paused (Drive Full)`
                      : 'Tap upload to back up'}
                  </div>
                </div>
              </div>

              {driveQuota && driveQuota.limitBytes > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      Drive Space Used: {formatDriveStorageBytes(driveQuota.usageBytes)} /{' '}
                      {formatDriveStorageBytes(driveQuota.limitBytes)}
                    </span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        driveQuota.isFull
                          ? 'text-red-500 dark:text-red-400'
                          : driveQuota.percentUsed >= 85
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {driveQuota.percentUsed}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-inset)] overflow-hidden border border-[var(--border-hairline)]">
                    <div
                      style={{ width: `${driveQuota.percentUsed}%` }}
                      className={`h-full transition-all ${
                        driveQuota.isFull
                          ? 'bg-red-500'
                          : driveQuota.percentUsed >= 85
                          ? 'bg-amber-500'
                          : 'bg-[var(--accent)]'
                      }`}
                    />
                  </div>
                  {driveQuota.isFull && (
                    <p className="text-[11px] text-red-500 dark:text-red-400 leading-relaxed">
                      Your Google Drive is full. Existing recordings and notes remain 100% safe — new recordings stay safely on this device until you free up Drive space.
                    </p>
                  )}
                </div>
              )}

              {driveError && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{driveError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                {onConnectDrive && (
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={() =>
                      handleCloudAction(
                        onConnectDrive,
                        'Google Drive connected for media backup and playback.'
                      )
                    }
                    className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                      isDriveConnected
                        ? 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-[var(--text-primary)]'
                        : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>
                      {isDriveConnected
                        ? 'Refresh Drive Access'
                        : cloudUser
                        ? 'Reconnect Google Drive'
                        : 'Connect Google Drive'}
                    </span>
                  </button>
                )}

                {isDriveConnected && onRefreshDriveQuota && (
                  <button
                    type="button"
                    disabled={driveQuotaLoading || driveBusy}
                    onClick={() => void onRefreshDriveQuota()}
                    className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${driveQuotaLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Check Space</span>
                  </button>
                )}

                {pendingLocalMedia.length > 0 && onUploadPendingMediaToDrive && (
                  <button
                    type="button"
                    disabled={driveBusy}
                    onClick={() =>
                      handleCloudAction(
                        onUploadPendingMediaToDrive,
                        'Uploaded pending local recordings to Google Drive.'
                      )
                    }
                    className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>
                      {driveBusy
                        ? 'Uploading...'
                        : `Upload Pending (${pendingLocalMedia.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Section 0.5: Install App & Home Screen Icon */}
        <PWAInstallButton variant="card" />

        {/* Section 1: Encryption & Master Password */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Shield className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Local Master Password &amp; AES-256-GCM
                </h2>
              </div>
              <span
                className={`text-xs font-medium ${
                  isEncrypted ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {isEncrypted ? 'Active' : 'Not Enabled'}
              </span>
            </div>

            {!isEncrypted ? (
              <form onSubmit={handleEnableEncryption} className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Set a Master Password to lock and encrypt your manuscripts at rest on this device. Works seamlessly alongside Google Cloud Sync.
                </p>
                <input
                  type="password"
                  value={masterPass}
                  onChange={(e) => setMasterPass(e.target.value)}
                  placeholder="Master Password (min 6 characters)"
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none"
                />
                <input
                  type="password"
                  value={confirmMaster}
                  onChange={(e) => setConfirmMaster(e.target.value)}
                  placeholder="Confirm Master Password"
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  value={initialPin}
                  onChange={(e) => setInitialPin(e.target.value)}
                  placeholder="Optional Quick PIN (4–6 digits)"
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Encrypting Vault...' : 'Enable AES-256-GCM Encryption'}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Your local Data Encryption Key is wrapped with PBKDF2-SHA256 (310,000 iterations). Five consecutive failed unlock attempts trigger a 30-second security lockout.
                </p>
                <form
                  onSubmit={handleChangeMaster}
                  className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]"
                >
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Change Master Password
                  </div>
                  <input
                    type="password"
                    value={newMasterPass}
                    onChange={(e) => setNewMasterPass(e.target.value)}
                    placeholder="New Master Password (min 6 chars)"
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <input
                    type="password"
                    value={confirmNewMaster}
                    onChange={(e) => setConfirmNewMaster(e.target.value)}
                    placeholder="Confirm New Master Password"
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] font-medium cursor-pointer"
                  >
                    Update Master Password
                  </button>
                </form>

                <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between">
                  <span className="text-xs text-[var(--text-muted)]">Remove password protection</span>
                  <button
                    type="button"
                    onClick={() => onDisableEncryption()}
                    className="px-3 py-1.5 rounded-lg border border-red-500/30 text-xs text-red-500 dark:text-red-300 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Disable Password</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick PIN & Auto-Lock */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Quick PIN &amp; Inactivity Auto-Lock
              </h2>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <Timer className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Inactivity Auto-Lock Timeout</span>
              </label>
              <select
                value={vaultData.preferences.autoLockMinutes}
                onChange={(e) => onUpdateAutoLock(Number(e.target.value))}
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              >
                <option value={0}>Disabled (Manual lock only)</option>
                <option value={1}>After 1 minute</option>
                <option value={5}>After 5 minutes</option>
                <option value={15}>After 15 minutes</option>
                <option value={30}>After 30 minutes</option>
              </select>
            </div>

            {isEncrypted ? (
              <form
                onSubmit={handleUpdatePin}
                className="space-y-3 pt-2 border-t border-[var(--border-hairline)]"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">
                    Quick PIN Status:{' '}
                    <span className="text-[var(--text-primary)]">
                      {securityMeta?.pinEnabled ? 'Enabled' : 'Not set'}
                    </span>
                  </span>
                  {securityMeta?.pinEnabled && (
                    <button
                      type="button"
                      onClick={() => onUpdatePin(null)}
                      className="text-red-500 dark:text-red-300 hover:underline cursor-pointer"
                    >
                      Remove PIN
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="New 4–6 digit PIN"
                    className="flex-1 bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] cursor-pointer"
                  >
                    Save PIN
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-hairline)]">
                Enable Master Password encryption first to configure Quick PIN unlock.
              </p>
            )}
          </div>
        </div>

        {/* Section 2: Private Folders */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Private Folders</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Hide sensitive journals or private drafts from the main dashboard and graph view
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleShowPrivateFolders}
              className="px-3.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              {showPrivateFolders ? 'Hide Private Folders' : 'Reveal Private Folders'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {vaultData.folders.map((folder: Folder) => (
              <div
                key={folder.id}
                className="p-3.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                    {folder.name}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] capitalize">
                    {folder.collection}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleFolderPrivacy(folder.id)}
                  className={`px-2.5 py-1 rounded text-[11px] cursor-pointer transition-colors ${
                    folder.isPrivate
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {folder.isPrivate ? 'Private' : 'Standard'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Section 3: Encrypted ZIP Backup & Recovery */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleExportZip}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Export Encrypted Recovery Archive (.zip)
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Packages your entire vault (all Bengali/English manuscripts, Story Studio worlds, folders, images, and local recordings present on this device) into an AES-256-GCM encrypted `.zip` recovery archive.
            </p>
            {storageHealth?.supported && (
              <div className="p-2.5 rounded-lg bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  {storageHealth.persisted
                    ? 'Browser persistent storage is active for large local recordings.'
                    : 'Large recordings are saved on this device only (not cloud-synced). Enable persistent storage to reduce browser cleanup risk.'}
                </span>
                {!storageHealth.persisted && (
                  <button
                    type="button"
                    onClick={async () => {
                      const granted = await requestPersistentLocalStorage();
                      const updated = await getLocalMediaStorageHealth();
                      setStorageHealth(updated);
                      setStatusMessage({
                        type: granted ? 'success' : 'error',
                        text: granted
                          ? 'Persistent local storage enabled for this browser/device.'
                          : 'Browser declined persistent storage automatically — install the app to your home screen and keep regular .zip backups.',
                      });
                    }}
                    className="px-2.5 py-1 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--accent-text)] font-medium cursor-pointer shrink-0"
                  >
                    Protect Storage
                  </button>
                )}
              </div>
            )}
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="Backup encryption passphrase..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Download Encrypted .zip Archive
            </button>
          </form>

          <form
            onSubmit={handleRestoreZip}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Upload className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Restore from Encrypted ZIP
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Select a previously exported PRATIK&apos;S PEN `.zip` archive and enter its passphrase to recover or restore your library.
            </p>
            <input
              type="file"
              accept=".zip"
              onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-[var(--bg-elevated)] file:text-[var(--text-primary)] hover:file:bg-[var(--bg-elevated-hover)]"
            />
            <input
              type="password"
              value={restorePassword}
              onChange={(e) => setRestorePassword(e.target.value)}
              placeholder="Backup decryption passphrase..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none"
            />
              <button
                type="submit"
                disabled={!restoreFile || !restorePassword || busy}
                className="w-full py-2.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] font-semibold cursor-pointer disabled:opacity-40"
              >
                Decrypt &amp; Restore Vault
              </button>
              <button
                type="button"
                disabled={!restoreFile || !restorePassword || busy}
                onClick={handleConvertZipToReadable}
                className="w-full py-2 rounded-lg bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--accent-text)] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Convert Backup .zip to Readable Folders (HTML)</span>
              </button>
            </form>
          </div>

          {/* Section 4: Portable Offline Reader Archive (.zip) — No App Required */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="flex items-center gap-2.5">
                <FolderOpen className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Export Portable Offline Archive (.zip) &mdash; Folders, Webpages &amp; Print-to-PDF
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Unzips anywhere on Android, iOS, Windows, or Mac into your exact Collections, Folders, and Story Studio structure. Every note opens offline as a clean `.html` webpage (with embedded photos, playable audio/video, an `index.html` library search hub, and a 1-tap <strong className="text-[var(--text-primary)]">Print / Save PDF</strong> button) &mdash; even without this app.
              </p>
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={includePrivateReadable}
                  onChange={(e) => setIncludePrivateReadable(e.target.checked)}
                  className="accent-[var(--accent)] rounded cursor-pointer"
                />
                <span>Include private folders in readable archive</span>
              </label>
              {archiveProgress && (
                <div className="pt-1 space-y-1 max-w-sm">
                  <div className="flex justify-between text-[11px] text-[var(--accent-text)] font-medium">
                    <span>{archiveProgress.label}</span>
                    <span>{archiveProgress.pct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--bg-inset)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-200"
                      style={{ width: `${archiveProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleExportReadableArchive}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Readable Folders (.zip)</span>
            </button>
          </div>
        </div>
      </div>
  );
};
