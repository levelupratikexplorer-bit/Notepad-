import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldAlert, ShieldCheck, Upload } from 'lucide-react';
import type { VaultData, VaultSecurityMeta } from '../types/vault';
import { importEncryptedZipBackup } from '../utils/exportDocuments';

interface VaultLockScreenProps {
  meta: VaultSecurityMeta | null;
  onSetupPassword: (masterPassword: string, pin?: string) => Promise<void>;
  onUnlock: (credential: string, mode: 'master' | 'pin') => Promise<void>;
  onRestoreBackup: (data: VaultData) => void;
}

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({
  meta,
  onSetupPassword,
  onUnlock,
  onRestoreBackup,
}) => {
  const isInitialSetup = !meta?.encryptionEnabled;

  // Setup state
  const [setupMaster, setSetupMaster] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Unlock state
  const [mode, setMode] = useState<'master' | 'pin'>(meta?.pinEnabled ? 'pin' : 'master');
  const [credential, setCredential] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(0);

  // Restore backup state
  const [showRestore, setShowRestore] = useState(false);
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupPass, setBackupPass] = useState('');

  useEffect(() => {
    if (!meta?.lockoutUntil) {
      setLockoutRemaining(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((meta.lockoutUntil! - Date.now()) / 1000));
      setLockoutRemaining(rem);
    };
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [meta?.lockoutUntil]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupMaster.length < 6) {
      setError('Master Password must be at least 6 characters.');
      return;
    }
    if (setupMaster !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    if (setupPin && !/^\d{4,6}$/.test(setupPin)) {
      setError('Quick PIN must be 4 to 6 digits.');
      return;
    }
    setIsSubmitting(true);
    try {
      await onSetupPassword(setupMaster, setupPin || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to protect vault.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credential.trim() || lockoutRemaining > 0) return;
    setError(null);
    setIsSubmitting(true);
    try {
      await onUnlock(credential, mode);
      setCredential('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock vault.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupFile || !backupPass) return;
    setError(null);
    try {
      const data = await importEncryptedZipBackup(backupFile, backupPass);
      onRestoreBackup(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decrypt backup archive.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1412] text-[#EEF3F0] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#151C19] border border-[#A7D7BE]/15 rounded-2xl p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-xl bg-[#1C2521] border border-[#5FB388]/35 flex items-center justify-center mb-4">
            {isInitialSetup ? (
              <ShieldCheck className="w-5 h-5 text-[#5FB388]" />
            ) : (
              <Lock className="w-5 h-5 text-[#5FB388]" />
            )}
          </div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[#F2F7F4]">
            PRATIK&apos;S PEN
          </h1>
          <p className="text-sm text-[#95A89E] mt-1.5">
            {showRestore
              ? 'Restore your encrypted literary archive'
              : isInitialSetup
              ? 'Create a Master Password to lock and encrypt your personal vault'
              : 'Your manuscripts are sealed with AES-256-GCM encryption'}
          </p>
        </div>

        {!showRestore && !isInitialSetup && meta?.pinEnabled && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0F1412] rounded-lg border border-white/[0.07] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('pin');
                setCredential('');
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'pin'
                  ? 'bg-[#1C2521] text-[#74C69D]'
                  : 'text-[#95A89E] hover:text-[#EEF3F0]'
              }`}
            >
              Quick PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('master');
                setCredential('');
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'master'
                  ? 'bg-[#1C2521] text-[#74C69D]'
                  : 'text-[#95A89E] hover:text-[#EEF3F0]'
              }`}
            >
              Master Password
            </button>
          </div>
        )}

        {showRestore ? (
          <form onSubmit={handleRestore} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-2">
                Encrypted Backup Archive (.zip)
              </label>
              <input
                type="file"
                accept=".zip"
                onChange={(e) => setBackupFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#95A89E] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-[#1C2521] file:text-[#EEF3F0] hover:file:bg-[#24302b]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-2">
                Backup Passphrase
              </label>
              <input
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Passphrase used during export"
                className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-sm text-[#EEF3F0] outline-none"
              />
            </div>
            {error && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={!backupFile || !backupPass}
              className="w-full py-2.5 px-4 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] text-[#0F1412] font-semibold text-sm disabled:opacity-40 cursor-pointer"
            >
              Decrypt &amp; Restore Backup
            </button>
          </form>
        ) : isInitialSetup ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-1.5">
                Master Password (min 6 characters)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#64786E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  value={setupMaster}
                  onChange={(e) => setSetupMaster(e.target.value)}
                  placeholder="Create your master password"
                  className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg pl-10 pr-10 py-2.5 text-sm text-[#EEF3F0] placeholder:text-[#64786E] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64786E] hover:text-[#EEF3F0] cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-1.5">
                Confirm Master Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Re-enter master password"
                className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-sm text-[#EEF3F0] placeholder:text-[#64786E] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-1.5">
                Optional Quick PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={setupPin}
                onChange={(e) => setSetupPin(e.target.value)}
                placeholder="e.g. 2468 (optional)"
                className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg px-3.5 py-2.5 text-sm text-[#EEF3F0] placeholder:text-[#64786E] outline-none"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] disabled:opacity-40 text-[#0F1412] font-semibold text-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Securing Vault...' : 'Set Password & Open Vault'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#95A89E] mb-2">
                {mode === 'pin' ? 'Enter Vault PIN' : 'Enter Master Password'}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#64786E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  inputMode={mode === 'pin' ? 'numeric' : 'text'}
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  disabled={lockoutRemaining > 0 || isSubmitting}
                  placeholder={mode === 'pin' ? '••••' : 'Master passphrase'}
                  className="w-full bg-[#0F1412] border border-white/10 focus:border-[#5FB388] rounded-lg pl-10 pr-10 py-2.5 text-sm text-[#EEF3F0] placeholder:text-[#64786E] outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64786E] hover:text-[#EEF3F0] cursor-pointer"
                  aria-label="Toggle visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            {lockoutRemaining > 0 && (
              <div className="text-xs text-amber-300 font-mono-tabular text-center">
                Security cooldown active: {lockoutRemaining}s remaining
              </div>
            )}

            <button
              type="submit"
              disabled={!credential.trim() || lockoutRemaining > 0 || isSubmitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] disabled:opacity-40 text-[#0F1412] font-semibold text-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Decrypting Vault...' : 'Unlock Vault'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-white/[0.07] flex items-center justify-between text-xs text-[#64786E]">
          <span>AES-256-GCM · PBKDF2</span>
          <button
            type="button"
            onClick={() => {
              setShowRestore(!showRestore);
              setError(null);
            }}
            className="text-[#95A89E] hover:text-[#74C69D] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{showRestore ? 'Back' : 'Restore .zip Backup'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
