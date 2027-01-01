import React from 'react';

export interface VideoCardProps {
  /** Pre-rendered 16:9 thumbnail content (e.g., AnimatedVideoThumbnail or img). */
  thumbnail: React.ReactNode;
  /** Video title (clamped to 2 lines across all lists). */
  title: React.ReactNode;
  /** Quiet unboxed metadata line (e.g., "YouTube · 12:34 · 2.0x"). */
  meta?: React.ReactNode;
  /** Optional secondary line below metadata (e.g., note, source URL, or progress text). */
  submeta?: React.ReactNode;
  /** Playback or watch progress percentage (0-100) rendered as a bottom bar in the active accent. */
  progressPercent?: number | null;
  /** Highlight card as the active / currently playing item. */
  active?: boolean;
  /** Optional compact top-left overlay inside the 16:9 thumbnail frame (e.g., favicon or score badge). */
  overlayTopLeft?: React.ReactNode;
  /** Optional compact bottom-right overlay inside the 16:9 thumbnail frame (e.g., duration or status). */
  overlayBottomRight?: React.ReactNode;
  /** Optional leading slot (e.g., queue index "#01") for dense horizontal rows. */
  leading?: React.ReactNode;
  /** Optional action buttons column/row. */
  actions?: React.ReactNode;
  /** Optional extra footer rendered inside the same card frame (e.g., expandable inline preview). */
  footer?: React.ReactNode;
  /** Card layout: horizontal row (lists) or vertical stack (spotlight/preview). */
  layout?: 'row' | 'stack';
  /** Apply shared-element view transition class on the thumbnail frame. */
  vtThumbnail?: boolean;
  /** Click handler for activating/playing the video item. */
  onPrimaryClick?: () => void;
  /** Accessible label for the clickable title/thumbnail region. */
  primaryAriaLabel?: string;
  /** Optional custom width class for the 16:9 thumbnail in row layout. */
  thumbnailWidthClass?: string;
  /** Extra container classes. */
  className?: string;
  /** Optional test ID or data attribute. */
  'data-testid'?: string;
  /** Optional HTML5 drag-and-drop support for reorderable list rows. */
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLElement>) => void;
  onDragLeave?: (e: React.DragEvent<HTMLElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd?: (e: React.DragEvent<HTMLElement>) => void;
  /** Optional right-click & long-press row context menu handlers. */
  onContextMenu?: (e: React.MouseEvent<HTMLElement>) => void;
  onTouchStart?: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchMove?: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchEnd?: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchCancel?: (e: React.TouchEvent<HTMLElement>) => void;
}

/**
 * Unified Velox video card shared across Queue, Watch History, Up Next, and Link Previews.
 * Enforces one 16:9 frame, theme corner radius, 2-line title, quiet unboxed metadata,
 * and an optional bottom progress bar painted in the active theme accent.
 */
export const VideoCard: React.FC<VideoCardProps> = ({
  thumbnail,
  title,
  meta,
  submeta,
  progressPercent = null,
  active = false,
  overlayTopLeft,
  overlayBottomRight,
  leading,
  actions,
  footer,
  layout = 'row',
  vtThumbnail = false,
  onPrimaryClick,
  primaryAriaLabel,
  thumbnailWidthClass = 'w-28 sm:w-36',
  className = '',
  'data-testid': dataTestId,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onContextMenu,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}) => {
  const clampedProgress =
    typeof progressPercent === 'number' && Number.isFinite(progressPercent)
      ? Math.max(0, Math.min(100, progressPercent))
      : null;

  const isStack = layout === 'stack';

  const frameClass = [
    'relative aspect-video shrink-0 overflow-hidden',
    'rounded-[var(--vx-radius-sm)] border border-[var(--vx-border)]',
    'bg-[var(--vx-surface-deep)]',
    isStack ? 'w-full' : thumbnailWidthClass,
    vtThumbnail ? 'vx-vt-player' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardClass = [
    'group relative rounded-[var(--vx-radius)] border transition-colors',
    active
      ? 'border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)]'
      : 'border-[var(--vx-border)] bg-[var(--vx-surface)] hover:border-[var(--vx-border-strong)]',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const thumbNode = (
    <div className={frameClass}>
      <div className="h-full w-full">{thumbnail}</div>
      {overlayTopLeft && (
        <div className="pointer-events-none absolute left-1.5 top-1.5 z-10 flex items-center gap-1">
          {overlayTopLeft}
        </div>
      )}
      {overlayBottomRight && (
        <div className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 flex items-center gap-1">
          {overlayBottomRight}
        </div>
      )}
      {clampedProgress !== null && clampedProgress > 0 && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3px] bg-black/50"
          aria-hidden="true"
        >
          <div
            className="h-full bg-[var(--vx-accent)] transition-[width] duration-300"
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      )}
    </div>
  );

  const titleNode = (
    <div className="vx-type-body line-clamp-2 font-medium leading-snug text-[var(--vx-text-primary)]">
      {title}
    </div>
  );

  const bodyNode = (
    <div className="min-w-0 flex-1 space-y-1">
      {onPrimaryClick ? (
        <button
          type="button"
          onClick={onPrimaryClick}
          aria-label={primaryAriaLabel}
          className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--vx-bg)]"
        >
          {titleNode}
        </button>
      ) : (
        titleNode
      )}
      {meta && (
        <div className="vx-type-label truncate font-mono tabular-nums text-[var(--vx-text-muted)]">
          {meta}
        </div>
      )}
      {submeta && (
        <div className="vx-type-label line-clamp-1 text-[var(--vx-text-muted)]">
          {submeta}
        </div>
      )}
    </div>
  );

  return (
    <article
      className={cardClass}
      data-testid={dataTestId}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onContextMenu={onContextMenu}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      <div
        className={
          isStack
            ? 'flex flex-col gap-3 p-3'
            : 'flex flex-col gap-2.5 p-2.5 sm:flex-row sm:items-center sm:gap-3'
        }
      >
        <div className={isStack ? 'flex flex-col gap-3' : 'flex min-w-0 flex-1 items-center gap-3'}>
          {leading && (
            <div className="vx-type-label shrink-0 font-mono tabular-nums text-[var(--vx-text-muted)]">
              {leading}
            </div>
          )}
          {onPrimaryClick ? (
            <button
              type="button"
              onClick={onPrimaryClick}
              aria-label={primaryAriaLabel}
              className={
                isStack
                  ? 'block w-full shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-accent)]'
                  : 'block shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-accent)]'
              }
            >
              {thumbNode}
            </button>
          ) : (
            thumbNode
          )}
          {bodyNode}
        </div>

        {actions && (
          <div
            className={
              isStack
                ? 'flex flex-wrap items-center gap-2 border-t border-[var(--vx-border)] pt-2.5'
                : 'flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end'
            }
          >
            {actions}
          </div>
        )}
      </div>

      {footer && (
        <div className="border-t border-[var(--vx-border)] bg-[var(--vx-surface-deep)] px-3 py-2.5">
          {footer}
        </div>
      )}
    </article>
  );
};
