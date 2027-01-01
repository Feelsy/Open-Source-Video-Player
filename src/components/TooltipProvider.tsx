import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type TooltipSide = 'top' | 'bottom';

interface ActiveTooltip {
  label: string;
  shortcut?: string;
  x: number;
  y: number;
  arrowOffsetX: number;
  side: TooltipSide;
}

const SHOW_DELAY_MS = 280;
const VIEWPORT_MARGIN = 10;
const OFFSET_PX = 8;

/**
 * Extracts an optional trailing keyboard shortcut hint such as "(Space)" or "[M]"
 * when explicit data-vx-kbd is not provided.
 */
function parseTooltipText(rawLabel: string, explicitKbd?: string): { label: string; shortcut?: string } {
  const trimmed = rawLabel.trim();
  if (explicitKbd && explicitKbd.trim()) {
    return { label: trimmed, shortcut: explicitKbd.trim().slice(0, 16) };
  }
  const parenMatch = trimmed.match(/^(.*?)\s*\((Shift\+[A-Za-z0-9]|Ctrl\+[A-Za-z0-9]|Alt\+[A-Za-z0-9]|Space|Enter|Esc|Escape|ArrowLeft|ArrowRight|[A-Za-z0-9[\],.<>/?+-])\)$/);
  if (parenMatch && parenMatch[1].trim().length > 0) {
    return { label: parenMatch[1].trim(), shortcut: parenMatch[2] };
  }
  return { label: trimmed };
}

function claimNativeTitle(el: HTMLElement): string | null {
  const nativeTitle = el.getAttribute('title');
  if (nativeTitle && nativeTitle.trim().length > 0) {
    const clean = nativeTitle.trim();
    if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
      el.setAttribute('aria-label', clean);
    }
    el.setAttribute('data-vx-tip', clean);
    el.removeAttribute('title');
    return clean;
  }
  const existing = el.getAttribute('data-vx-tip') || el.getAttribute('data-tip');
  return existing && existing.trim().length > 0 ? existing.trim() : null;
}

function findTooltipHost(start: EventTarget | null): { el: HTMLElement; text: string; kbd?: string } | null {
  if (!(start instanceof Element)) return null;
  let current: Element | null = start;
  let depth = 0;
  while (current && depth < 6) {
    if (current instanceof HTMLElement) {
      if (current.getAttribute('data-vx-tip-ignore') === 'true') return null;
      const text = claimNativeTitle(current);
      if (text) {
        return {
          el: current,
          text,
          kbd: current.getAttribute('data-vx-kbd') || undefined,
        };
      }
    }
    current = current.parentElement;
    depth += 1;
  }
  return null;
}

/**
 * Global themed tooltip portal controller.
 * Upgrades native browser title attributes automatically on hover/focus (while preserving
 * aria-label for screen readers), with a short delay, directional arrow, and keyboard hint.
 */
export const TooltipProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [tooltip, setTooltip] = useState<ActiveTooltip | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      activeElRef.current = null;
      setTooltip(null);
    };

    const scheduleShow = (el: HTMLElement, rawText: string, explicitKbd?: string) => {
      clearTimer();
      activeElRef.current = el;
      const { label, shortcut } = parseTooltipText(rawText, explicitKbd);
      if (!label) return;

      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== el || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        const vw = window.innerWidth;
        const estimatedWidth = Math.min(280, Math.max(80, label.length * 7 + (shortcut ? 44 : 24)));
        const preferTop = rect.top > 56;
        const side: TooltipSide = preferTop ? 'top' : 'bottom';
        const centerX = rect.left + rect.width / 2;
        const minX = VIEWPORT_MARGIN + estimatedWidth / 2;
        const maxX = vw - VIEWPORT_MARGIN - estimatedWidth / 2;
        const clampedX = Math.max(minX, Math.min(maxX, centerX));
        const y = side === 'top' ? rect.top - OFFSET_PX : rect.bottom + OFFSET_PX;
        const arrowOffsetX = Math.max(-estimatedWidth / 2 + 14, Math.min(estimatedWidth / 2 - 14, centerX - clampedX));

        setTooltip({ label, shortcut, x: clampedX, y, arrowOffsetX, side });
      }, SHOW_DELAY_MS);
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const found = findTooltipHost(e.target);
      if (!found) {
        hide();
        return;
      }
      if (found.el === activeElRef.current) return;
      scheduleShow(found.el, found.text, found.kbd);
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeElRef.current) return;
      const related = e.relatedTarget;
      if (related instanceof Node && activeElRef.current.contains(related)) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      // Only show on keyboard focus-visible to avoid flashing after mouse clicks
      try {
        if (!target.matches(':focus-visible')) return;
      } catch {
        // Fallback if selector unsupported
      }
      const found = findTooltipHost(target);
      if (!found) return;
      scheduleShow(found.el, found.text, found.kbd);
    };

    const onFocusOut = () => hide();
    const onPointerDown = () => hide();
    const onScroll = () => hide();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    document.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('scroll', onScroll, { capture: true });
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Fine-tune horizontal clamping after actual DOM width is measured
  useEffect(() => {
    if (!tooltip || !tipRef.current) return;
    const rect = tipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    if (rect.left < VIEWPORT_MARGIN) {
      const delta = VIEWPORT_MARGIN - rect.left;
      setTooltip((prev) =>
        prev ? { ...prev, x: prev.x + delta, arrowOffsetX: prev.arrowOffsetX - delta } : null
      );
    } else if (rect.right > vw - VIEWPORT_MARGIN) {
      const delta = rect.right - (vw - VIEWPORT_MARGIN);
      setTooltip((prev) =>
        prev ? { ...prev, x: prev.x - delta, arrowOffsetX: prev.arrowOffsetX + delta } : null
      );
    }
  }, [tooltip?.label, tooltip?.shortcut, tooltip?.side]);

  return (
    <>
      {children}
      {tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              left: `${Math.round(tooltip.x)}px`,
              top: `${Math.round(tooltip.y)}px`,
              transform: tooltip.side === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            }}
            className="vx-tooltip pointer-events-none fixed z-[140] max-w-[280px] rounded-[var(--vx-radius-sm)] border border-[var(--vx-border-strong)] bg-[var(--vx-surface-raised)] px-2.5 py-1.5 shadow-xl text-[var(--vx-text-primary)]"
          >
            <div className="flex items-center gap-2 text-xs leading-snug">
              <span className="font-medium">{tooltip.label}</span>
              {tooltip.shortcut && (
                <kbd className="shrink-0 rounded border border-[var(--vx-border)] bg-[var(--vx-surface-deep)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--vx-accent)]">
                  {tooltip.shortcut}
                </kbd>
              )}
            </div>
            <span
              aria-hidden="true"
              style={{
                left: `calc(50% + ${Math.round(tooltip.arrowOffsetX)}px)`,
              }}
              className={`absolute h-2 w-2 -translate-x-1/2 rotate-45 border-[var(--vx-border-strong)] bg-[var(--vx-surface-raised)] ${
                tooltip.side === 'top'
                  ? '-bottom-[5px] border-b border-r'
                  : '-top-[5px] border-t border-l'
              }`}
            />
          </div>,
          document.body
        )}
    </>
  );
};

interface TooltipProps {
  label: string;
  shortcut?: string;
  children: React.ReactElement<{ 'data-vx-tip'?: string; 'data-vx-kbd'?: string; 'aria-label'?: string }>;
}

/**
 * Convenience wrapper for attaching a themed tooltip + optional keyboard hint directly to a control.
 */
export const Tooltip: React.FC<TooltipProps> = ({ label, shortcut, children }) => {
  return React.cloneElement(children, {
    'data-vx-tip': label,
    ...(shortcut ? { 'data-vx-kbd': shortcut } : {}),
    'aria-label': children.props['aria-label'] || label,
  });
};
