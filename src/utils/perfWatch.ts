import type { TelemetryDeviceClass } from '../types';
import { reportPerfSample } from './telemetryClient';

let started = false;
let currentScreen = 'studio';
let clsValue = 0;
let maxInputDelayMs = 0;
let longTaskCount = 0;
let pageLoadMs: number | undefined;
let flushedScreen = '';

export function getDeviceClass(): TelemetryDeviceClass {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function flushCurrentPerf(screen: string): void {
  if (!screen) return;
  const hasAny =
    typeof pageLoadMs === 'number' ||
    maxInputDelayMs > 0 ||
    clsValue > 0 ||
    longTaskCount > 0;
  if (!hasAny) return;

  reportPerfSample({
    screen,
    deviceType: getDeviceClass(),
    pageLoadMs: typeof pageLoadMs === 'number' ? Math.round(pageLoadMs) : undefined,
    inputDelayMs: maxInputDelayMs > 0 ? Math.round(maxInputDelayMs) : undefined,
    cls: clsValue > 0 ? Math.round(clsValue * 1000) / 1000 : undefined,
    longTaskCount,
  });

  // Reset per-screen accumulators after sending
  if (flushedScreen === '' && typeof pageLoadMs === 'number') {
    pageLoadMs = undefined;
  }
  flushedScreen = screen;
  clsValue = 0;
  maxInputDelayMs = 0;
  longTaskCount = 0;
}

export function startPerfWatch(initialScreen: string): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  currentScreen = initialScreen || 'studio';

  // Initial page load duration from Navigation Timing
  try {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries[0];
    if (nav && nav.loadEventEnd > 0) {
      pageLoadMs = Math.min(120_000, nav.loadEventEnd - nav.startTime);
    } else {
      window.addEventListener(
        'load',
        () => {
          const entry = (performance.getEntriesByType('navigation') as PerformanceNavigationTiming[])[0];
          if (entry && entry.loadEventEnd > 0) {
            pageLoadMs = Math.min(120_000, entry.loadEventEnd - entry.startTime);
          }
        },
        { once: true }
      );
    }
  } catch {
    // Ignore unsupported browsers
  }

  if (typeof PerformanceObserver !== 'undefined') {
    // Layout shift (CLS)
    try {
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const e = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!e.hadRecentInput && typeof e.value === 'number') {
            clsValue += e.value;
          }
        }
      });
      clsObs.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // Unsupported
    }

    // Input delay (first-input / event)
    try {
      const fidObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const e = entry as PerformanceEntry & { processingStart?: number };
          if (typeof e.processingStart === 'number') {
            const delay = Math.max(0, e.processingStart - e.startTime);
            if (delay > maxInputDelayMs) maxInputDelayMs = delay;
          }
        }
      });
      fidObs.observe({ type: 'first-input', buffered: true });
    } catch {
      // Unsupported
    }

    // Long tasks (> 50ms)
    try {
      const ltObs = new PerformanceObserver((list) => {
        longTaskCount += list.getEntries().length;
      });
      ltObs.observe({ type: 'longtask', buffered: true });
    } catch {
      // Unsupported
    }
  }

  // Flush on page hide
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushCurrentPerf(currentScreen);
    }
  });
  window.setTimeout(() => flushCurrentPerf(currentScreen), 12_000);
}

export function notifyPerfScreenChange(nextScreen: string): void {
  if (!nextScreen || nextScreen === currentScreen) return;
  flushCurrentPerf(currentScreen);
  currentScreen = nextScreen;
}

export function recordVideoFirstFramePerf(screen: string, ttffMs: number): void {
  if (!Number.isFinite(ttffMs) || ttffMs <= 0 || ttffMs > 120_000) return;
  reportPerfSample({
    screen: screen || currentScreen,
    deviceType: getDeviceClass(),
    ttffMs: Math.round(ttffMs),
  });
}
