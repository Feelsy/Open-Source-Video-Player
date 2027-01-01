import { useEffect, useRef } from 'react';

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

interface WakeLockNavigatorShape {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

/**
 * Keeps the screen awake while playback is active in a visible tab.
 * Automatically releases on pause, tab hide, or unmount and degrades silently if unsupported.
 */
export function useWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const nav = navigator as unknown as WakeLockNavigatorShape;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;

    let cancelled = false;

    const release = async () => {
      const current = sentinelRef.current;
      sentinelRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Ignore release failures on backgrounded tabs
        }
      }
    };

    const acquire = async () => {
      if (cancelled || !active || document.visibilityState !== 'visible') return;
      if (sentinelRef.current && !sentinelRef.current.released) return;
      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled || !active || document.visibilityState !== 'visible') {
          await sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (sentinelRef.current === sentinel) {
            sentinelRef.current = null;
          }
        });
      } catch {
        // Browsers may reject wake lock due to low battery or policy
      }
    };

    if (active) {
      void acquire();
    } else {
      void release();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && active) {
        void acquire();
      } else {
        void release();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void release();
    };
  }, [active]);
}
