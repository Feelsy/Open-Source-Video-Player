/**
 * Shared-element View Transitions helper with strict reduced-motion respect.
 * Falls back synchronously when View Transitions API is unavailable or when
 * the user enabled reduced motion in Velox or the OS.
 */
export function prefersReducedMotionNow(inAppReducedMotion = false): boolean {
  if (inAppReducedMotion) return true;
  if (typeof window === 'undefined') return true;
  try {
    if (document.documentElement.getAttribute('data-reduced-motion') === 'true') {
      return true;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

type DocWithViewTransition = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

export function runSharedElementTransition(
  update: () => void,
  inAppReducedMotion = false
): void {
  if (prefersReducedMotionNow(inAppReducedMotion) || typeof document === 'undefined') {
    update();
    return;
  }
  const doc = document as DocWithViewTransition;
  if (typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(() => {
        update();
      });
      return;
    } catch {
      // Fallback below if browser refuses transition
    }
  }
  update();
}
