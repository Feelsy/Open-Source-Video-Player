import React, { useEffect, useMemo, useRef, useState } from 'react';

interface VirtualListProps<T> {
  items: T[];
  estimateRowHeight: number;
  overscan?: number;
  className?: string;
  getKey: (item: T, index: number) => string;
  renderRow: (item: T, index: number) => React.ReactNode;
  ariaLabel?: string;
}

/**
 * Lightweight zero-dependency windowed list renderer. Draws only visible rows
 * plus a small overscan buffer so long queue and history lists scroll smoothly
 * during high-speed video playback.
 */
export function VirtualList<T>({
  items,
  estimateRowHeight,
  overscan = 4,
  className = '',
  getKey,
  renderRow,
  ariaLabel,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setViewportHeight(el.clientHeight || 520);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clamp scroll offset if items shrink
  const totalHeight = items.length * estimateRowHeight;
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (el.scrollTop > totalHeight) {
      el.scrollTop = Math.max(0, totalHeight - viewportHeight);
      setScrollTop(el.scrollTop);
    }
  }, [totalHeight, viewportHeight]);

  const { startIndex, endIndex, offsetTop } = useMemo(() => {
    if (items.length === 0) {
      return { startIndex: 0, endIndex: 0, offsetTop: 0 };
    }
    const start = Math.max(0, Math.floor(scrollTop / estimateRowHeight) - overscan);
    const visibleCount = Math.ceil(viewportHeight / estimateRowHeight) + overscan * 2;
    const end = Math.min(items.length, start + visibleCount);
    return {
      startIndex: start,
      endIndex: end,
      offsetTop: start * estimateRowHeight,
    };
  }, [items.length, scrollTop, viewportHeight, estimateRowHeight, overscan]);

  const visibleSlice = items.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className={`overflow-y-auto ${className}`}
      role="region"
      aria-label={ariaLabel}
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <ul
          className="divide-y divide-[#23304C]"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            transform: `translateY(${offsetTop}px)`,
          }}
        >
          {visibleSlice.map((item, localIdx) => {
            const index = startIndex + localIdx;
            return <React.Fragment key={getKey(item, index)}>{renderRow(item, index)}</React.Fragment>;
          })}
        </ul>
      </div>
    </div>
  );
}
