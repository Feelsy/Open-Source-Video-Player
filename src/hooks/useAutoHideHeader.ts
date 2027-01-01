import { useEffect, useState } from 'react';

const MOBILE_MAX_WIDTH = 767;
const TOP_ALWAYS_VISIBLE_PX = 48;
const SCROLL_DIRECTION_THRESHOLD_PX = 10;

/**
 * Hides the top header while scrolling down on phones (< 768px) and reveals it
 * immediately on scroll up, near the top of the page, or when forced open.
 */
export function useAutoHideHeader(forceVisible: boolean): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_MAX_WIDTH}px)`);
    let lastY = window.scrollY;
    let rafId: number | null = null;

    const evaluate = () => {
      rafId = null;
      const currentY = Math.max(0, window.scrollY);
      if (!mq.matches || forceVisible || currentY <= TOP_ALWAYS_VISIBLE_PX) {
        setHidden(false);
        lastY = currentY;
        return;
      }
      const delta = currentY - lastY;
      if (Math.abs(delta) < SCROLL_DIRECTION_THRESHOLD_PX) return;
      setHidden(delta > 0);
      lastY = currentY;
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluate);
    };

    const onMediaChange = () => {
      if (!mq.matches) {
        setHidden(false);
      } else {
        lastY = Math.max(0, window.scrollY);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    if (mq.addEventListener) {
      mq.addEventListener('change', onMediaChange);
    }
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (mq.removeEventListener) {
        mq.removeEventListener('change', onMediaChange);
      }
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [forceVisible]);

  return forceVisible ? false : hidden;
}
