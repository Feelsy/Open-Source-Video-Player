import React, { useEffect } from 'react';

interface PointerGlowHostProps {
  enabled: boolean;
  reducedMotion: boolean;
}

const GLOW_SELECTOR = '.vx-glow-surface, article, .vx-btn-primary';

/**
 * Tracks cursor position with a single passive pointermove listener to paint a subtle
 * 1px accent edge highlight on cards and main buttons. Automatically disables on touch
 * screens and when reduced motion is preferred. Zero React re-renders.
 */
export const PointerGlowHost: React.FC<PointerGlowHostProps> = ({ enabled, reducedMotion }) => {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
    const osReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const active = enabled && isFinePointer && !reducedMotion && !osReduced;

    document.documentElement.dataset.pointerGlow = active ? 'true' : 'false';
    if (!active) return;

    let currentEl: HTMLElement | null = null;

    const clearCurrent = () => {
      if (currentEl) {
        currentEl.removeAttribute('data-glow-active');
        currentEl = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      const target = e.target;
      const host = target instanceof Element ? target.closest<HTMLElement>(GLOW_SELECTOR) : null;

      if (!host) {
        clearCurrent();
        return;
      }

      if (host !== currentEl) {
        clearCurrent();
        currentEl = host;
        currentEl.setAttribute('data-glow-active', 'true');
      }

      const rect = host.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      host.style.setProperty('--vx-mx', `${Math.round(mx)}px`);
      host.style.setProperty('--vx-my', `${Math.round(my)}px`);
    };

    const onPointerLeave = () => clearCurrent();

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', onPointerLeave);
    document.addEventListener('mouseleave', onPointerLeave);

    return () => {
      clearCurrent();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', onPointerLeave);
      document.removeEventListener('mouseleave', onPointerLeave);
    };
  }, [enabled, reducedMotion]);

  return null;
};
