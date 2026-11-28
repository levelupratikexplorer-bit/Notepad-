import React, { useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (variant === 'header') {
    if (isInstalled) {
      return null;
    }

    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={install}
          title="Install PRATIK'S PEN as a Home Screen App"
          className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--accent-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Install App</span>
        </button>
      );
    }

    if (isIOS) {
      return (
        <>
          <button
            type="button"
            onClick={() => setShowGuideModal(true)}
            title="Add PRATIK'S PEN to Home Screen"
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Add App</span>
          </button>

          {showGuideModal && (
            <IOSInstallModal onClose={() => setShowGuideModal(false)} />
          )}
        </>
      );
    }

    return null;
  }

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
      <div className="flex items-start gap-4 min-w-0">
        <img
          src="/pwa-192x192.png"
          alt="PRATIK'S PEN app icon"
          className="w-12 h-12 rounded-xl border border-[var(--border-strong)] object-cover shrink-0 shadow-sm"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Install App &amp; Home Screen Icon
            </h2>
            {isInstalled && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Installed
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
            {isInstalled
              ? "PRATIK'S PEN is running in standalone app mode with offline support."
              : "Install PRATIK'S PEN on your tablet, phone, or desktop so it launches with its emerald pen logo and works offline."}
          </p>
        </div>
      </div>

      {!isInstalled && (
        <div className="shrink-0">
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>How to Install</span>
            </button>
          )}
        </div>
      )}

      {showGuideModal && (
        <IOSInstallModal
          isIOS={isIOS}
          onClose={() => setShowGuideModal(false)}
        />
      )}
    </div>
  );
};

const IOSInstallModal: React.FC<{ isIOS?: boolean; onClose: () => void }> = ({
  isIOS = true,
  onClose,
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
    <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 shadow-2xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="PRATIK'S PEN icon"
            className="w-10 h-10 rounded-lg border border-[var(--border-strong)]"
          />
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-heading)]">
              Add PRATIK&apos;S PEN to Home Screen
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isIOS ? 'iPhone / iPad Safari' : 'Android Chrome & Desktop'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          aria-label="Close install instructions"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isIOS ? (
        <ol className="text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed list-decimal list-inside">
          <li>
            Tap the <Share className="w-3.5 h-3.5 inline mx-0.5 text-[var(--accent-text)]" />{' '}
            <strong className="text-[var(--text-primary)]">Share</strong> button
            in Safari&apos;s toolbar.
          </li>
          <li>
            Scroll down and tap{' '}
            <strong className="text-[var(--text-primary)]">
              Add to Home Screen
            </strong>
            .
          </li>
          <li>
            Tap <strong className="text-[var(--text-primary)]">Add</strong> to
            place the PRATIK&apos;S PEN app icon on your home screen.
          </li>
        </ol>
      ) : (
        <ol className="text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed list-decimal list-inside">
          <li>
            If you saved an older grey shortcut before, remove that old icon
            from your home screen first.
          </li>
          <li>
            Open Chrome&apos;s <strong className="text-[var(--text-primary)]">⋮</strong>{' '}
            menu and tap{' '}
            <strong className="text-[var(--text-primary)]">
              Add to Home screen
            </strong>{' '}
            → <strong className="text-[var(--text-primary)]">Install</strong>.
          </li>
          <li>
            Your home screen will now show the PRATIK&apos;S PEN emerald pen
            logo and launch full-screen.
          </li>
        </ol>
      )}

      <button
        type="button"
        onClick={onClose}
        className="w-full py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
      >
        Got it
      </button>
    </div>
  </div>
);

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-amber-500/95 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      <span>Offline Mode — Local vault cache active.</span>
    </div>
  );
};
