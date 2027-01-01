import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatOutageDuration, ServiceStatusState } from '../hooks/useServiceStatus';

interface ServiceStatusBadgeProps {
  serviceStatus: ServiceStatusState;
}

export const ServiceStatusBadge: React.FC<ServiceStatusBadgeProps> = ({ serviceStatus }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const { status, outageElapsedMs, server, firebase, checking, checkNow } = serviceStatus;

  const dotClass =
    status === 'online'
      ? 'bg-[#00FF88]'
      : status === 'slow'
        ? 'bg-[#FCEE0A]'
        : 'bg-[#FF6B9A] animate-pulse';

  const labelText =
    status === 'online'
      ? 'Online'
      : status === 'slow'
        ? `Slow · ${formatOutageDuration(outageElapsedMs)}`
        : `Offline · ${formatOutageDuration(outageElapsedMs)}`;

  const labelColor =
    status === 'online'
      ? 'text-[#8A9BB8]'
      : status === 'slow'
        ? 'text-[#FCEE0A]'
        : 'text-[#FF6B9A]';

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Service status: ${labelText}`}
        className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2 text-[11px] font-medium hover:bg-[var(--vx-surface-raised)]/70 transition whitespace-nowrap"
      >
        <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
        <span className={`font-mono-tabular ${labelColor} hidden sm:inline`}>{labelText}</span>
        {status !== 'online' && (
          <span className={`font-mono-tabular ${labelColor} sm:hidden`}>
            {formatOutageDuration(outageElapsedMs)}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Service status details"
          className="absolute right-0 top-full mt-2 z-50 w-64 rounded-xl border border-[var(--vx-border)] bg-[var(--vx-surface)] p-3 shadow-2xl space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--vx-text-primary)]">
              Service Status
            </span>
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkNow()}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] px-2 text-[11px] font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
              Check
            </button>
          </div>

          <div className="divide-y divide-[var(--vx-border)] text-xs">
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-[var(--vx-text-muted)]">App Server</span>
              <span className="font-mono-tabular text-[var(--vx-text-primary)]">
                {server.ok
                  ? server.latencyMs !== null
                    ? `${server.latencyMs} ms`
                    : 'OK'
                  : 'Unreachable'}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-[var(--vx-text-muted)]">Firebase</span>
              <span className="font-mono-tabular text-[var(--vx-text-primary)]">
                {firebase.ok
                  ? firebase.latencyMs !== null
                    ? `${firebase.latencyMs} ms`
                    : 'OK'
                  : 'Unreachable'}
              </span>
            </div>
            {status !== 'online' && (
              <div className="py-1.5 flex items-center justify-between gap-2">
                <span className="text-[var(--vx-text-muted)]">Duration</span>
                <span className="font-mono-tabular text-[#FF6B9A]">
                  {formatOutageDuration(outageElapsedMs)}
                </span>
              </div>
            )}
          </div>
          {server.checkedAt && (
            <p className="text-[10px] font-mono-tabular text-[var(--vx-text-muted)]">
              Last checked {new Date(server.checkedAt).toLocaleTimeString()}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
