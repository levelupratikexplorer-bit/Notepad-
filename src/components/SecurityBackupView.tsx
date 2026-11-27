import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  KeyRound,
  Lock,
  Shield,
  ShieldAlert,
  Timer,
  Unlock,
  Upload,
} from 'lucide-react';
import type { Folder, VaultData, VaultSecurityMeta } from '../types/vault';
import {
  exportEncryptedZipBackup,
  importEncryptedZipBackup,
} from '../utils/exportDocuments';

interface SecurityBackupViewProps {
  vaultData: VaultData;
  securityMeta: VaultSecurityMeta | null;
  showPrivateFolders: boolean;
  onEnableEncryption: (masterPassword: string, pin?: string) => Promise<void>;
  onChangeMasterPassword: (newMasterPassword: string) => Promise<void>;
  onDisableEncryption: () => Promise<void>;
  onUpdatePin: (pin: string | null) => Promise<void>;
  onUpdateAutoLock: (minutes: number) => void;
  onLockNow: () => void;
  onToggleFolderPrivacy: (folderId: string) => void;
  onToggleShowPrivateFolders: () => void;
  onRestoreVault: (data: VaultData) => void;
}

export const SecurityBackupView: React.FC<SecurityBackupViewProps> = ({
  vaultData,
  securityMeta,
  showPrivateFolders,
  onEnableEncryption,
  onChangeMasterPassword,
  onDisableEncryption,
  onUpdatePin,
  onUpdateAutoLock,
  onLockNow,
  onToggleFolderPrivacy,
  onToggleShowPrivateFolders,
  onRestoreVault,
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
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const isEncrypted = Boolean(securityMeta?.encryptionEnabled);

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
      await exportEncryptedZipBackup(vaultData, backupPassword);
      setBackupPassword('');
      setStatusMessage({
        type: 'success',
        text: 'Encrypted .zip backup downloaded successfully.',
      });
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
      const restored = await importEncryptedZipBackup(restoreFile, restorePassword);
      onRestoreVault(restored);
      setRestoreFile(null);
      setRestorePassword('');
      setStatusMessage({
        type: 'success',
        text: `Restored ${restored.documents.length} manuscripts and ${restored.stories.length} stories.`,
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

  return (
    <div className="flex-1 overflow-y-auto px-6 lg:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl font-semibold text-[#F2F7F4]">
              Password Protection &amp; Encrypted Backup
            </h1>
            <p className="text-xs sm:text-sm text-[#95A89E] mt-1">
              AES-256-GCM local payload encryption, PBKDF2-SHA256 key derivation, Quick PIN &amp; encrypted ZIP archives
            </p>
          </div>
          {isEncrypted && (
            <button
              type="button"
              onClick={onLockNow}
              className="px-4 py-2 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] text-[#0F1412] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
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
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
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

        {/* Section 1: Encryption & Master Password */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#151C19] border border-[#A7D7BE]/10 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Shield className="w-4 h-4 text-[#5FB388]" />
                <h2 className="text-sm font-semibold text-[#EEF3F0]">
                  Master Password &amp; AES-256-GCM
                </h2>
              </div>
              <span
                className={`text-xs font-medium ${
                  isEncrypted ? 'text-[#74C69D]' : 'text-[#95A89E]'
                }`}
              >
                {isEncrypted ? 'Active' : 'Not Enabled'}
              </span>
            </div>

            {!isEncrypted ? (
              <form onSubmit={handleEnableEncryption} className="space-y-3">
                <p className="text-xs text-[#95A89E] leading-relaxed">
                  Set a Master Password to encrypt every manuscript, story world, and character sheet at rest in your browser storage.
                </p>
                <input
                  type="password"
                  value={masterPass}
                  onChange={(e) => setMasterPass(e.target.value)}
                  placeholder="Master Password (min 6 characters)"
                  className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-xs text-[#EEF3F0] outline-none"
                />
                <input
                  type="password"
                  value={confirmMaster}
                  onChange={(e) => setConfirmMaster(e.target.value)}
                  placeholder="Confirm Master Password"
                  className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-xs text-[#EEF3F0] outline-none"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  value={initialPin}
                  onChange={(e) => setInitialPin(e.target.value)}
                  placeholder="Optional Quick PIN (4–6 digits)"
                  className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-xs text-[#EEF3F0] outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] text-[#0F1412] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Encrypting Vault...' : 'Enable AES-256-GCM Encryption'}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-[#95A89E] leading-relaxed">
                  Your Data Encryption Key is wrapped with PBKDF2-SHA256 (310,000 iterations). Five consecutive failed unlock attempts trigger a 30-second security lockout.
                </p>
                <form onSubmit={handleChangeMaster} className="space-y-2.5 pt-2 border-t border-white/[0.07]">
                  <div className="text-xs font-medium text-[#EEF3F0]">Change Master Password</div>
                  <input
                    type="password"
                    value={newMasterPass}
                    onChange={(e) => setNewMasterPass(e.target.value)}
                    placeholder="New Master Password (min 6 chars)"
                    className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3 py-2 text-xs text-[#EEF3F0] outline-none"
                  />
                  <input
                    type="password"
                    value={confirmNewMaster}
                    onChange={(e) => setConfirmNewMaster(e.target.value)}
                    placeholder="Confirm New Master Password"
                    className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3 py-2 text-xs text-[#EEF3F0] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[#1C2521] hover:bg-[#232f2a] border border-white/10 text-xs text-[#EEF3F0] font-medium cursor-pointer"
                  >
                    Update Master Password
                  </button>
                </form>

                <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between">
                  <span className="text-xs text-[#64786E]">Remove password protection</span>
                  <button
                    type="button"
                    onClick={() => onDisableEncryption()}
                    className="px-3 py-1.5 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Disable Password</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick PIN & Auto-Lock */}
          <div className="bg-[#151C19] border border-[#A7D7BE]/10 rounded-2xl p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-4 h-4 text-[#5FB388]" />
              <h2 className="text-sm font-semibold text-[#EEF3F0]">
                Quick PIN &amp; Inactivity Auto-Lock
              </h2>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-[#95A89E]">
                <Timer className="w-3.5 h-3.5 text-[#5FB388]" />
                <span>Inactivity Auto-Lock Timeout</span>
              </label>
              <select
                value={vaultData.preferences.autoLockMinutes}
                onChange={(e) => onUpdateAutoLock(Number(e.target.value))}
                className="w-full bg-[#0F1412] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#EEF3F0] outline-none focus:border-[#5FB388]"
              >
                <option value={0}>Disabled (Manual lock only)</option>
                <option value={1}>After 1 minute</option>
                <option value={5}>After 5 minutes</option>
                <option value={15}>After 15 minutes</option>
                <option value={30}>After 30 minutes</option>
              </select>
            </div>

            {isEncrypted ? (
              <form onSubmit={handleUpdatePin} className="space-y-3 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#95A89E]">
                    Quick PIN Status:{' '}
                    <span className="text-[#EEF3F0]">
                      {securityMeta?.pinEnabled ? 'Enabled' : 'Not set'}
                    </span>
                  </span>
                  {securityMeta?.pinEnabled && (
                    <button
                      type="button"
                      onClick={() => onUpdatePin(null)}
                      className="text-red-300 hover:underline cursor-pointer"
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
                    className="flex-1 bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3 py-2 text-xs text-[#EEF3F0] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[#1C2521] hover:bg-[#232f2a] border border-white/10 text-xs text-[#EEF3F0] cursor-pointer"
                  >
                    Save PIN
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-[#64786E] pt-2 border-t border-white/[0.07]">
                Enable Master Password encryption first to configure Quick PIN unlock.
              </p>
            )}
          </div>
        </div>

        {/* Section 2: Private Folders */}
        <div className="bg-[#151C19] border border-[#A7D7BE]/10 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#EEF3F0]">Private Folders</h2>
              <p className="text-xs text-[#64786E] mt-0.5">
                Hide sensitive journals or private drafts from the main dashboard and graph view
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleShowPrivateFolders}
              className="px-3.5 py-1.5 rounded-lg border border-white/10 text-xs text-[#EEF3F0] hover:border-[#5FB388]/50 cursor-pointer"
            >
              {showPrivateFolders ? 'Hide Private Folders' : 'Reveal Private Folders'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {vaultData.folders.map((folder: Folder) => (
              <div
                key={folder.id}
                className="p-3.5 rounded-xl bg-[#0F1412] border border-white/[0.07] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#EEF3F0] truncate">
                    {folder.name}
                  </div>
                  <div className="text-[11px] text-[#64786E] capitalize">
                    {folder.collection}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleFolderPrivacy(folder.id)}
                  className={`px-2.5 py-1 rounded text-[11px] cursor-pointer transition-colors ${
                    folder.isPrivate
                      ? 'bg-[#5FB388]/15 text-[#74C69D]'
                      : 'bg-[#1C2521] text-[#95A89E]'
                  }`}
                >
                  {folder.isPrivate ? 'Private' : 'Standard'}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Section 3: Encrypted ZIP Backup & Restore */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleExportZip}
            className="bg-[#151C19] border border-[#A7D7BE]/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-[#5FB388]" />
              <h2 className="text-sm font-semibold text-[#EEF3F0]">
                Export Encrypted ZIP Backup
              </h2>
            </div>
            <p className="text-xs text-[#95A89E] leading-relaxed">
              Packages your entire vault (all Bengali/English manuscripts, Story Studio worlds, folders, and streak stats) into an AES-256-GCM encrypted `.zip` archive.
            </p>
            <input
              type="password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="Backup encryption passphrase..."
              className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-xs text-[#EEF3F0] outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] text-[#0F1412] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Download Encrypted .zip Archive
            </button>
          </form>

          <form
            onSubmit={handleRestoreZip}
            className="bg-[#151C19] border border-[#A7D7BE]/10 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Upload className="w-4 h-4 text-[#5FB388]" />
              <h2 className="text-sm font-semibold text-[#EEF3F0]">
                Restore from Encrypted ZIP
              </h2>
            </div>
            <p className="text-xs text-[#95A89E] leading-relaxed">
              Select a previously exported PRATIK&apos;S PEN `.zip` archive and enter its passphrase to restore your library.
            </p>
            <input
              type="file"
              accept=".zip"
              onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-[#95A89E] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-[#1C2521] file:text-[#EEF3F0] hover:file:bg-[#24302b]"
            />
            <input
              type="password"
              value={restorePassword}
              onChange={(e) => setRestorePassword(e.target.value)}
              placeholder="Backup decryption passphrase..."
              className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-xs text-[#EEF3F0] outline-none"
            />
            <button
              type="submit"
              disabled={!restoreFile || !restorePassword || busy}
              className="w-full py-2.5 rounded-lg bg-[#1C2521] hover:bg-[#24302b] border border-white/10 text-xs text-[#EEF3F0] font-semibold cursor-pointer disabled:opacity-40"
            >
              Decrypt &amp; Restore Vault
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
