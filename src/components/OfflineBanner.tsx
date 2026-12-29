import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [checking, setChecking] = useState(false);
  const [showBackOnline, setShowBackOnline] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setShowBackOnline(false);
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setShowBackOnline(true);
      const t = window.setTimeout(() => setShowBackOnline(false), 3200);
      return () => window.clearTimeout(t);
    }
  }, [isOnline]);

  const handleRetryCheck = async () => {
    setChecking(true);
    try {
      await fetch('/manifest.webmanifest', { method: 'HEAD', cache: 'no-store' });
      window.dispatchEvent(new Event('online'));
    } catch {
      // Still offline
    } finally {
      window.setTimeout(() => setChecking(false), 400);
    }
  };

  if (isOnline && !showBackOnline) return null;

  if (showBackOnline) {
    return (
      <div
        role="status"
        className="rounded-xl fixed top-16 left-4 right-4 sm:left-auto sm:right-6 sm:w-auto z-50 flex items-center gap-2.5 bg-[#0A1713] border border-[#00FF88]/40 px-4 py-2.5 text-xs font-medium text-[#D1FAE5] shadow-lg"
      >
        <CheckCircle2 className="w-4 h-4 text-[#00FF88] shrink-0" />
        <span>Back online · Streaming and sync are ready again.</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="rounded-xl fixed top-16 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 bg-[#140B14] border border-[#FF2A6D]/45 px-4 py-3 text-xs text-[#FFE3EC] shadow-xl"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <WifiOff className="w-4 h-4 text-[#FF6B9A] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="font-display font-bold text-[#FFE3EC]">You are offline</p>
          <p className="text-[11px] text-[#D8B4C2] leading-snug">
            Saved presets, rules, notes, and offline videos still work normally.
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={checking}
        onClick={() => void handleRetryCheck()}
        className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[34px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
      >
        <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
        {checking ? 'Checking...' : 'Retry'}
      </button>
    </div>
  );
};
