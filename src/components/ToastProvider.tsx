import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, X, XCircle } from 'lucide-react';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  id?: string;
  kind?: ToastKind;
  title: string;
  description?: string;
  durationMs?: number;
  action?: ToastAction;
}

interface ToastRecord {
  id: string;
  kind: ToastKind;
  title: string;
  description?: string;
  durationMs: number;
  action?: ToastAction;
  createdAt: number;
}

interface ToastContextValue {
  showToast: (input: ToastInput) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const MAX_VISIBLE_TOASTS = 4;
const DEFAULT_DURATION_MS = 4500;

const ToastContext = createContext<ToastContextValue | null>(null);

type ExternalToastListener = (input: ToastInput) => string;
let externalListener: ExternalToastListener | null = null;

/**
 * Allows deeply nested components or action callbacks to push messages to the unified
 * bottom-right toast stack without prop drilling.
 */
export function notifyToast(input: ToastInput): string {
  if (externalListener) {
    return externalListener(input);
  }
  return '';
}

const KIND_STYLES: Record<
  ToastKind,
  {
    icon: React.FC<{ className?: string }>;
    accentClass: string;
    borderClass: string;
    barClass: string;
    ariaLive: 'polite' | 'assertive';
  }
> = {
  success: {
    icon: CheckCircle2,
    accentClass: 'text-[var(--vx-status-success)]',
    borderClass: 'border-[var(--vx-status-success)]/45',
    barClass: 'bg-[var(--vx-status-success)]',
    ariaLive: 'polite',
  },
  info: {
    icon: Info,
    accentClass: 'text-[var(--vx-accent)]',
    borderClass: 'border-[var(--vx-accent-border)]',
    barClass: 'bg-[var(--vx-accent)]',
    ariaLive: 'polite',
  },
  warning: {
    icon: AlertTriangle,
    accentClass: 'text-[var(--vx-status-warn)]',
    borderClass: 'border-[var(--vx-status-warn)]/45',
    barClass: 'bg-[var(--vx-status-warn)]',
    ariaLive: 'polite',
  },
  error: {
    icon: XCircle,
    accentClass: 'text-[var(--vx-status-danger)]',
    borderClass: 'border-[var(--vx-status-danger)]/50',
    barClass: 'bg-[var(--vx-status-danger)]',
    ariaLive: 'assertive',
  },
};

const ToastItem: React.FC<{
  item: ToastRecord;
  onDismiss: (id: string) => void;
}> = ({ item, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (paused) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
      return;
    }

    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, Math.max(250, remainingRef.current));

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [paused, item.id, onDismiss]);

  const style = KIND_STYLES[item.kind];
  const Icon = style.icon;

  return (
    <div
      role={item.kind === 'error' ? 'alert' : 'status'}
      aria-live={style.ariaLive}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`vx-panel-reveal-up pointer-events-auto relative overflow-hidden rounded-[var(--vx-radius)] border ${style.borderClass} bg-[var(--vx-surface)] shadow-2xl`}
    >
      <div className="flex items-start gap-2.5 p-3">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.accentClass}`} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="vx-type-body text-xs font-semibold text-[var(--vx-text-primary)] leading-snug">
            {item.title}
          </p>
          {item.description && (
            <p className="vx-type-label text-[var(--vx-text-muted)] leading-snug">
              {item.description}
            </p>
          )}
          {item.action && (
            <div className="pt-1.5">
              <button
                type="button"
                onClick={() => {
                  item.action?.onClick();
                  onDismiss(item.id);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--vx-border-strong)] bg-[var(--vx-surface-raised)] px-2.5 py-1 vx-type-label font-semibold text-[var(--vx-accent)] hover:border-[var(--vx-accent-border)] transition"
              >
                <RotateCcw className="h-3 w-3" />
                {item.action.label}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--vx-text-muted)] hover:bg-[var(--vx-surface-raised)] hover:text-[var(--vx-text-primary)] transition"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="h-[2px] w-full bg-[var(--vx-border)]/60" aria-hidden="true">
        <div
          className={`vx-toast-progress h-full origin-left ${style.barClass}`}
          style={{
            animationDuration: `${item.durationMs}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
      </div>
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const showToast = useCallback((input: ToastInput): string => {
    const title = input.title.trim();
    if (!title) return '';
    const kind = input.kind || 'info';
    const id = input.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const durationMs = Math.max(1800, Math.min(12000, input.durationMs ?? (input.action ? 6000 : DEFAULT_DURATION_MS)));
    const nextRecord: ToastRecord = {
      id,
      kind,
      title,
      description: input.description?.trim() || undefined,
      durationMs,
      action: input.action,
      createdAt: Date.now(),
    };

    setToasts((prev) => {
      // Deduplicate identical active message by ID or title+kind
      const filtered = prev.filter(
        (existing) => existing.id !== id && !(existing.title === title && existing.kind === kind)
      );
      return [...filtered, nextRecord].slice(-MAX_VISIBLE_TOASTS);
    });
    return id;
  }, []);

  useEffect(() => {
    externalListener = showToast;
    return () => {
      if (externalListener === showToast) {
        externalListener = null;
      }
    };
  }, [showToast]);

  const value = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast, clearToasts }),
    [showToast, dismissToast, clearToasts]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-label="Notifications"
            className="pointer-events-none fixed bottom-20 right-3 z-[130] flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2 sm:bottom-5 sm:right-5"
          >
            {toasts.map((item) => (
              <ToastItem key={item.id} item={item} onDismiss={dismissToast} />
            ))}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: notifyToast,
      dismissToast: () => {},
      clearToasts: () => {},
    };
  }
  return ctx;
}
