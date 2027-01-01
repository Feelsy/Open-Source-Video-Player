import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { addBreadcrumb } from '../utils/reliabilityLog';
import {
  clearBlockedUpdates,
  getUpdateGuardState,
  initUpdateHealthGuard,
  isUpdateBlockedForVersion,
  markUpdateStartupHealthy,
  recordUpdatePendingReload,
  subscribeUpdateGuard,
} from '../utils/updateHealthGuard';

export const SwUpdateBanner: React.FC = () => {
  const [updateReady, setUpdateReady] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [blockedNote, setBlockedNote] = useState<string>('');
  const [dismissedBlocked, setDismissedBlocked] = useState(false);
  const updateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    initUpdateHealthGuard();
    markUpdateStartupHealthy();

    const syncBlocked = () => {
      const state = getUpdateGuardState();
      setBlockedNote(state.blockedVersions.length > 0 ? state.lastBlockedReason : '');
      if (isUpdateBlockedForVersion()) {
        setUpdateReady(false);
      }
    };
    syncBlocked();
    const unsub = subscribeUpdateGuard(syncBlocked);

    const updateSW = registerSW({
      onNeedRefresh() {
        if (isUpdateBlockedForVersion()) {
          addBreadcrumb('update', 'Skipped offering previously flagged update');
          return;
        }
        addBreadcrumb('update', 'New app version ready');
        setUpdateReady(true);
      },
      onOfflineReady() {
        addBreadcrumb('update', 'App ready for offline use');
      },
    });
    updateFnRef.current = updateSW;
    return () => unsub();
  }, []);

  if (blockedNote && !dismissedBlocked && !updateReady) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-20 left-1/2 z-[125] w-[min(25rem,calc(100vw-1.5rem))] -translate-x-1/2 sm:bottom-5 sm:left-5 sm:translate-x-0"
      >
        <div className="vx-panel-reveal-up flex items-center gap-2.5 rounded-[var(--vx-radius)] border border-[var(--vx-status-warn)]/45 bg-[var(--vx-surface)] px-3.5 py-2.5 shadow-2xl">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--vx-status-warn)]/12 text-[var(--vx-status-warn)]">
            <ShieldAlert className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="vx-type-body text-xs font-semibold text-[var(--vx-text-primary)]">
              Update paused for safety
            </p>
            <p className="vx-type-label text-[var(--vx-text-muted)] truncate">
              Keeping your working version until a fix ships.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              clearBlockedUpdates();
              setDismissedBlocked(true);
            }}
            className="min-h-[32px] px-2.5 rounded-md border border-[var(--vx-border)] text-[11px] font-medium text-[var(--vx-text-muted)] hover:text-[var(--vx-text-primary)]"
          >
            Allow retry
          </button>
          <button
            type="button"
            onClick={() => setDismissedBlocked(true)}
            aria-label="Dismiss paused update notice"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--vx-text-muted)] hover:bg-[var(--vx-surface-raised)] hover:text-[var(--vx-text-primary)] transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (!updateReady) return null;

  const handleReload = async (): Promise<void> => {
    setReloading(true);
    recordUpdatePendingReload('pending-next-build');
    addBreadcrumb('update', 'User triggered reload for new version');
    try {
      if (updateFnRef.current) {
        await updateFnRef.current(true);
      } else {
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-[125] w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 sm:bottom-5 sm:left-5 sm:translate-x-0"
    >
      <div className="vx-panel-reveal-up flex items-center gap-2.5 rounded-[var(--vx-radius)] border border-[var(--vx-accent-border)] bg-[var(--vx-surface)] px-3.5 py-2.5 shadow-2xl">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--vx-accent-soft)] text-[var(--vx-accent)]">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="vx-type-body text-xs font-semibold text-[var(--vx-text-primary)]">
            New version ready
          </p>
          <p className="vx-type-label text-[var(--vx-text-muted)] truncate">
            Reload to apply the latest fixes.
          </p>
        </div>
        <button
          type="button"
          disabled={reloading}
          onClick={() => void handleReload()}
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--vx-accent)] px-3 text-xs font-bold text-[var(--vx-accent-contrast)] hover:opacity-90 disabled:opacity-60 transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} />
          {reloading ? 'Loading' : 'Reload'}
        </button>
        <button
          type="button"
          onClick={() => setUpdateReady(false)}
          aria-label="Dismiss update notice"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--vx-text-muted)] hover:bg-[var(--vx-surface-raised)] hover:text-[var(--vx-text-primary)] transition"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
