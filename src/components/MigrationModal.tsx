import React, { useState } from 'react';
import { CheckCircle2, CloudUpload, ShieldAlert, X } from 'lucide-react';
import type { VaultData } from '../types/vault';

interface MigrationModalProps {
  isOpen: boolean;
  localVault: VaultData;
  userEmail: string;
  onMigrate: () => Promise<{
    migratedFolders: number;
    migratedStories: number;
    migratedDocuments: number;
    skippedDuplicates: number;
  }>;
  onComplete?: () => void;
  onSkip: () => void;
}

export const MigrationModal: React.FC<MigrationModalProps> = ({
  isOpen,
  localVault,
  userEmail,
  onMigrate,
  onComplete,
  onSkip,
}) => {
  const [isMigrating, setIsMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    migratedFolders: number;
    migratedStories: number;
    migratedDocuments: number;
    skippedDuplicates: number;
  } | null>(null);

  if (!isOpen) return null;

  const customFoldersCount = localVault.folders.filter(
    (f) =>
      ![
        'folder-amar-golpo',
        'folder-kobita',
        'folder-ideas',
        'folder-personal-diary',
      ].includes(f.id)
  ).length;

  const handleConfirm = async () => {
    setError(null);
    setIsMigrating(true);
    try {
      const res = await onMigrate();
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed. Your local notes remain safe.');
    } finally {
      setIsMigrating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CloudUpload className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Migrate Local Writing to Cloud
            </h2>
          </div>
          {!isMigrating && !summary && (
            <button
              type="button"
              onClick={onSkip}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Close migration prompt"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {summary ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-subtle)] flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-[var(--text-primary)]">
                  <div className="font-semibold">Migration verified and complete</div>
                  <p className="text-[var(--text-secondary)]">
                    Uploaded {summary.migratedDocuments} note{summary.migratedDocuments === 1 ? '' : 's'},{' '}
                    {summary.migratedStories} story world{summary.migratedStories === 1 ? '' : 's'}, and{' '}
                    {summary.migratedFolders} folder{summary.migratedFolders === 1 ? '' : 's'} to{' '}
                    <span className="font-medium text-[var(--text-primary)]">{userEmail}</span>.
                    {summary.skippedDuplicates > 0
                      ? ` (${summary.skippedDuplicates} duplicate item${summary.skippedDuplicates === 1 ? '' : 's'} skipped safely.)`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onComplete || onSkip}
                className="w-full py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
              >
                Continue to Vault
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-sm font-medium text-[var(--text-heading)]">
                  Local notes detected on this device
                </p>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  You signed in as <span className="font-medium text-[var(--text-primary)]">{userEmail}</span>. Would you like to upload your existing local writing to your Google cloud account?
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-center">
                  <div className="text-xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                    {localVault.documents.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Notes &amp; Drafts</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-center">
                  <div className="text-xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                    {localVault.stories.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Story Worlds</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-center">
                  <div className="text-xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                    {customFoldersCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Custom Folders</div>
                </div>
              </div>

              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Existing cloud notes will never be overwritten, and duplicate titles or IDs are automatically skipped. Your local data remains untouched until upload verification completes.
              </p>

              {error && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 flex items-start gap-2 text-xs text-red-500 dark:text-red-300">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  disabled={isMigrating}
                  onClick={onSkip}
                  className="px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
                >
                  Skip for Now
                </button>
                <button
                  type="button"
                  disabled={isMigrating}
                  onClick={handleConfirm}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>{isMigrating ? 'Migrating & Verifying...' : 'Migrate to Cloud'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
