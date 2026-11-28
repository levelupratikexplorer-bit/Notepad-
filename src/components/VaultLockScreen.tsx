import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import type {
  ThemeMode,
  VaultAttachment,
  VaultData,
  VaultSecurityMeta,
} from '../types/vault';
import { importEncryptedZipBackup } from '../utils/exportDocuments';

interface VaultLockScreenProps {
  meta: VaultSecurityMeta | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  cloudUserEmail?: string | null;
  isSigningInGoogle?: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut?: () => Promise<void>;
  onContinueWithoutPassword?: () => void;
  onSetupPassword: (masterPassword: string, pin?: string) => Promise<void>;
  onUnlock: (credential: string, mode: 'master' | 'pin') => Promise<void>;
  onRestoreBackup: (data: VaultData, attachments?: VaultAttachment[]) => void;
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

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({
  meta,
  theme,
  onToggleTheme,
  cloudUserEmail,
  isSigningInGoogle = false,
  onGoogleSignIn,
  onGoogleSignOut,
  onContinueWithoutPassword,
  onSetupPassword,
  onUnlock,
  onRestoreBackup,
}) => {
  const isInitialSetup = !meta?.encryptionEnabled;

  const [setupMaster, setSetupMaster] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [mode, setMode] = useState<'master' | 'pin'>(meta?.pinEnabled ? 'pin' : 'master');
  const [credential, setCredential] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(0);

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
      const { vault, attachments } = await importEncryptedZipBackup(backupFile, backupPass);
      onRestoreBackup(vault, attachments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decrypt backup archive.');
    }
  };

  const handleGoogleClick = async () => {
    setError(null);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6 relative">
      <button
        type="button"
        onClick={onToggleTheme}
        title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        className="fixed top-5 right-5 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center mb-4">
            {isInitialSetup ? (
              <ShieldCheck className="w-5 h-5 text-[var(--accent)]" />
            ) : (
              <Lock className="w-5 h-5 text-[var(--accent)]" />
            )}
          </div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--text-heading)]">
            PRATIK&apos;S PEN
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5">
            {showRestore
              ? 'Restore your encrypted literary archive'
              : isInitialSetup
              ? 'Sign in with Google to sync across devices, or protect your local vault'
              : 'Enter your local Vault Password to decrypt this device'}
          </p>
        </div>

        {/* Cloud Sign-In Option (Initial Setup) */}
        {!showRestore && isInitialSetup && (
          <div className="space-y-4 mb-6">
            <button
              type="button"
              disabled={isSigningInGoogle}
              onClick={handleGoogleClick}
              className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-sm font-medium inline-flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
            >
              <GoogleIcon className="w-4 h-4 shrink-0" />
              <span>
                {isSigningInGoogle ? 'Signing in with Google...' : 'Continue with Google'}
              </span>
            </button>

            <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <div className="flex-1 h-px bg-[var(--border-hairline)]" />
              <span>or set a local device password</span>
              <div className="flex-1 h-px bg-[var(--border-hairline)]" />
            </div>
          </div>
        )}

        {/* Signed-in Banner on Locked Device */}
        {!showRestore && !isInitialSetup && cloudUserEmail && (
          <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <div className="text-[11px] text-[var(--text-muted)]">Cloud Account Connected</div>
              <div className="text-[var(--text-primary)] font-medium truncate">{cloudUserEmail}</div>
            </div>
            {onGoogleSignOut && (
              <button
                type="button"
                onClick={onGoogleSignOut}
                className="text-[11px] text-[var(--text-secondary)] hover:text-red-500 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        )}

        {!showRestore && !isInitialSetup && meta?.pinEnabled && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--bg-inset)] rounded-lg border border-[var(--border-hairline)] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('pin');
                setCredential('');
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'pin'
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Master Password
            </button>
          </div>
        )}

        {showRestore ? (
          <form onSubmit={handleRestore} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                Encrypted Backup Archive (.zip)
              </label>
              <input
                type="file"
                accept=".zip"
                onChange={(e) => setBackupFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:bg-[var(--bg-elevated)] file:text-[var(--text-primary)] hover:file:bg-[var(--bg-elevated-hover)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                Backup Passphrase
              </label>
              <input
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Passphrase used during export"
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
            {error && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-500 dark:text-red-300">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={!backupFile || !backupPass}
              className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold text-sm disabled:opacity-40 cursor-pointer"
            >
              Decrypt &amp; Restore Backup
            </button>
          </form>
        ) : isInitialSetup ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Master Password (min 6 characters)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={setupMaster}
                  onChange={(e) => setSetupMaster(e.target.value)}
                  placeholder="Create your master password"
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg pl-10 pr-10 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Confirm Master Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Re-enter master password"
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Optional Quick PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={setupPin}
                onChange={(e) => setSetupPin(e.target.value)}
                placeholder="e.g. 2468 (optional)"
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-500 dark:text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-fg)] font-semibold text-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Securing Vault...' : 'Set Password & Open Vault'}
            </button>

            {onContinueWithoutPassword && (
              <button
                type="button"
                onClick={onContinueWithoutPassword}
                className="w-full py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
              >
                Continue locally without a password (you can add one anytime)
              </button>
            )}
          </form>
        ) : (
          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                {mode === 'pin' ? 'Enter Vault PIN' : 'Enter Master Password'}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  inputMode={mode === 'pin' ? 'numeric' : 'text'}
                  value={credential}
                  onChange={(e) => setCredential(e.target.value)}
                  disabled={lockoutRemaining > 0 || isSubmitting}
                  placeholder={mode === 'pin' ? '••••' : 'Master passphrase'}
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg pl-10 pr-10 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Toggle visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-500 dark:text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {lockoutRemaining > 0 && (
              <div className="text-xs text-amber-600 dark:text-amber-300 font-mono-tabular text-center">
                Security cooldown active: {lockoutRemaining}s remaining
              </div>
            )}

            <button
              type="submit"
              disabled={!credential.trim() || lockoutRemaining > 0 || isSubmitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--accent-fg)] font-semibold text-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Decrypting Vault...' : 'Unlock Vault'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>AES-256-GCM · PBKDF2</span>
          <button
            type="button"
            onClick={() => {
              setShowRestore(!showRestore);
              setError(null);
            }}
            className="text-[var(--text-secondary)] hover:text-[var(--accent-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{showRestore ? 'Back' : 'Restore .zip Backup'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
