import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ListEnd, ListPlus, Play, Trash2 } from 'lucide-react';

export interface RowContextMenuState {
  x: number;
  y: number;
  title: string;
  url?: string;
  canPlay?: boolean;
  canPlayNext?: boolean;
  canAddToQueue?: boolean;
  addToQueueLabel?: string;
  canCopyLink?: boolean;
  canRemove?: boolean;
  onPlay?: () => void;
  onPlayNext?: () => void;
  onAddToQueue?: () => void;
  onCopyLink?: () => void;
  onRemove?: () => void;
}

interface RowContextMenuProps {
  menu: RowContextMenuState | null;
  onClose: () => void;
}

export const RowContextMenu: React.FC<RowContextMenuProps> = ({ menu, onClose }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 208;
    const height = el?.offsetHeight || 220;
    const margin = 10;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const maxTop = Math.max(margin, window.innerHeight - height - margin);
    setPosition({
      left: Math.min(Math.max(margin, menu.x), maxLeft),
      top: Math.min(Math.max(margin, menu.y), maxTop),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      onClose();
    };
    const onScrollOrResize = () => onClose();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [menu, onClose]);

  if (!menu || typeof document === 'undefined') return null;

  const actions: Array<{
    key: string;
    label: string;
    icon: React.ReactNode;
    enabled: boolean;
    danger?: boolean;
    shortcut?: string;
    onSelect?: () => void;
  }> = [
    {
      key: 'play',
      label: 'Play',
      icon: <Play className="w-3.5 h-3.5" />,
      enabled: menu.canPlay !== false && Boolean(menu.onPlay),
      shortcut: 'Enter',
      onSelect: menu.onPlay,
    },
    {
      key: 'play-next',
      label: 'Play next',
      icon: <ListEnd className="w-3.5 h-3.5" />,
      enabled: menu.canPlayNext !== false && Boolean(menu.onPlayNext),
      onSelect: menu.onPlayNext,
    },
    {
      key: 'add-queue',
      label: menu.addToQueueLabel || 'Add to queue',
      icon: <ListPlus className="w-3.5 h-3.5" />,
      enabled: menu.canAddToQueue !== false && Boolean(menu.onAddToQueue),
      onSelect: menu.onAddToQueue,
    },
    {
      key: 'copy',
      label: 'Copy link',
      icon: <Copy className="w-3.5 h-3.5" />,
      enabled: menu.canCopyLink !== false && Boolean(menu.url && menu.onCopyLink),
      onSelect: menu.onCopyLink,
    },
    {
      key: 'remove',
      label: 'Remove',
      icon: <Trash2 className="w-3.5 h-3.5" />,
      enabled: menu.canRemove !== false && Boolean(menu.onRemove),
      danger: true,
      onSelect: menu.onRemove,
    },
  ];

  return createPortal(
    <div
      ref={menuRef}
      tabIndex={-1}
      role="menu"
      aria-label={`Actions for ${menu.title}`}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: position.left, top: position.top }}
      className="fixed z-[115] w-52 max-w-[calc(100vw-20px)] rounded-xl border border-[var(--vx-border-strong)] bg-[var(--vx-surface)]/98 backdrop-blur-md shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 text-[var(--vx-text-primary)] outline-none"
    >
      <div className="px-2.5 py-1.5 border-b border-[var(--vx-border)] mb-1">
        <p className="text-[11px] font-semibold truncate text-[var(--vx-text-primary)]">
          {menu.title}
        </p>
      </div>
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          role="menuitem"
          disabled={!action.enabled}
          onClick={() => {
            if (!action.enabled) return;
            onClose();
            action.onSelect?.();
          }}
          className={`w-full min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs font-medium transition text-left disabled:opacity-35 disabled:cursor-not-allowed ${
            action.danger
              ? 'text-[#FF6B9A] hover:bg-[#FF2A6D]/14'
              : 'text-[var(--vx-text-primary)] hover:bg-[var(--vx-surface-raised)]'
          }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className="shrink-0 opacity-85">{action.icon}</span>
            <span className="truncate">{action.label}</span>
          </span>
          {action.shortcut && (
            <kbd className="hidden sm:inline-flex text-[10px] opacity-80 shrink-0">
              {action.shortcut}
            </kbd>
          )}
        </button>
      ))}
    </div>,
    document.body
  );
};

export interface LongPressHandlers {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
  onTouchCancel: () => void;
}

/**
 * Detects a ~500ms stationary touch press on a list row to open the context menu,
 * cancelling immediately if the user starts scrolling or drags beyond 10px.
 */
export function useLongPressMenu(delayMs = 500) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const firedRef = useRef<boolean>(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const bind = useCallback(
    (onOpen: (x: number, y: number) => void): LongPressHandlers => ({
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches.length !== 1) return;
        if ((e.target as HTMLElement | null)?.closest('button, input, select, textarea, a')) {
          return;
        }
        const touch = e.touches[0];
        startRef.current = { x: touch.clientX, y: touch.clientY };
        firedRef.current = false;
        clearTimer();
        timerRef.current = window.setTimeout(() => {
          firedRef.current = true;
          onOpen(touch.clientX, touch.clientY);
        }, delayMs);
      },
      onTouchMove: (e: React.TouchEvent) => {
        const start = startRef.current;
        const touch = e.touches[0];
        if (!start || !touch) return;
        if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10) {
          clearTimer();
        }
      },
      onTouchEnd: () => {
        clearTimer();
      },
      onTouchCancel: () => {
        clearTimer();
      },
    }),
    [clearTimer, delayMs]
  );

  return { bind, firedRef };
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
