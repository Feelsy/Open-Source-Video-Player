import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type AppDialogSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AppDialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  size?: AppDialogSize;
  /** Fixed footer action row rendered beneath the scrollable body. */
  footer?: React.ReactNode;
  ariaLabel?: string;
  closeLabel?: string;
  /** When true, clicking the backdrop will not dismiss the dialog. */
  preventBackdropClose?: boolean;
  /** Extra classes for the scrollable body area. */
  bodyClassName?: string;
  /** Optional z-index utility class for backdrop layering (default z-[100]). */
  zIndexClass?: string;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<AppDialogSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

/**
 * Single unified dialog frame used across Velox modals and sheets.
 * Renders centered on desktop (sm/md/lg/xl) and slides up as a safe-area bottom sheet
 * on small mobile screens, with consistent header, close button, Escape/backdrop handling,
 * focus restoration, and optional fixed action row.
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  size = 'md',
  footer,
  ariaLabel,
  closeLabel = 'Close dialog',
  preventBackdropClose = false,
  bodyClassName = '',
  zIndexClass = 'z-[100]',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus({ preventScroll: true });
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === panel || active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!active || active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (triggerRef.current && triggerRef.current.isConnected) {
        triggerRef.current.focus({ preventScroll: true });
      }
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="presentation"
      onClick={() => {
        if (!preventBackdropClose) onClose();
      }}
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4`}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || (typeof title === 'string' ? title : 'Dialog')}
        onClick={(e) => e.stopPropagation()}
        className={`vx-dialog-sheet flex w-full max-h-[90dvh] flex-col overflow-hidden rounded-t-2xl border border-[var(--vx-border-strong)] bg-[var(--vx-surface)] text-[var(--vx-text-primary)] shadow-2xl outline-none sm:rounded-[var(--vx-radius)] ${SIZE_CLASSES[size]}`}
      >
        {/* Subtle bottom-sheet grab bar on mobile */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[var(--vx-border-strong)]" />
        </div>

        {/* Unified Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--vx-border)] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon && <div className="mt-0.5 shrink-0 text-[var(--vx-accent)]">{icon}</div>}
            <div className="min-w-0">
              <h2 className="vx-type-heading text-[var(--vx-text-primary)] leading-snug">
                {title}
              </h2>
              {subtitle && (
                <p className="vx-type-label mt-0.5 text-[var(--vx-text-muted)] leading-snug">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            data-vx-tip={closeLabel}
            data-vx-kbd="Esc"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] text-[var(--vx-text-muted)] hover:border-[var(--vx-accent-border)] hover:text-[var(--vx-text-primary)] transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 ${bodyClassName}`}>
          {children}
        </div>

        {/* Optional Fixed Footer Action Row */}
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--vx-border)] bg-[var(--vx-surface-deep)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
