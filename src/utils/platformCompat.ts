import type { VideoAspectCropId, VideoClarityPreset } from '../types';

export interface DvrRangeState {
  isLive: boolean;
  isSeekable: boolean;
  start: number;
  end: number;
  windowSec: number;
  behindLiveSec: number;
  atLiveEdge: boolean;
}

export const DEFAULT_DVR_RANGE: DvrRangeState = {
  isLive: false,
  isSeekable: false,
  start: 0,
  end: 0,
  windowSec: 0,
  behindLiveSec: 0,
  atLiveEdge: true,
};

export const LIVE_EDGE_THRESHOLD_SEC = 6;
export const LIVE_EDGE_SAFETY_PAD_SEC = 0.75;

type WebKitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type WebKitElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type WebKitVideoElement = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitSupportsFullscreen?: boolean;
  fastSeek?: (time: number) => void;
};

export function isIosLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
}

export function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export function getFullscreenElement(videoFallback?: HTMLVideoElement | null): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as WebKitDocument;
  const active =
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.mozFullScreenElement ||
    doc.msFullscreenElement ||
    null;
  if (active) return active;
  const webkitVid = videoFallback as WebKitVideoElement | null | undefined;
  if (webkitVid?.webkitDisplayingFullscreen) return webkitVid;
  return null;
}

export function addFullscreenChangeListener(
  onChange: (active: boolean) => void,
  videoFallback?: HTMLVideoElement | null
): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => {
    onChange(Boolean(getFullscreenElement(videoFallback)));
  };
  const events = [
    'fullscreenchange',
    'webkitfullscreenchange',
    'mozfullscreenchange',
    'MSFullscreenChange',
  ];
  for (const ev of events) {
    document.addEventListener(ev, handler);
  }
  const webkitVid = videoFallback as WebKitVideoElement | null | undefined;
  const onWebkitBegin = () => onChange(true);
  const onWebkitEnd = () => onChange(false);
  webkitVid?.addEventListener?.('webkitbeginfullscreen', onWebkitBegin);
  webkitVid?.addEventListener?.('webkitendfullscreen', onWebkitEnd);

  return () => {
    for (const ev of events) {
      document.removeEventListener(ev, handler);
    }
    webkitVid?.removeEventListener?.('webkitbeginfullscreen', onWebkitBegin);
    webkitVid?.removeEventListener?.('webkitendfullscreen', onWebkitEnd);
  };
}

export async function requestElementFullscreen(
  containerEl: HTMLElement | null,
  videoFallback?: HTMLVideoElement | null
): Promise<boolean> {
  if (containerEl) {
    const el = containerEl as WebKitElement;
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        return true;
      }
      if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        return true;
      }
      if (typeof el.mozRequestFullScreen === 'function') {
        await el.mozRequestFullScreen();
        return true;
      }
      if (typeof el.msRequestFullscreen === 'function') {
        await el.msRequestFullscreen();
        return true;
      }
    } catch {
      // Fall through to native iOS <video> fullscreen fallback
    }
  }

  const webkitVid = videoFallback as WebKitVideoElement | null | undefined;
  if (
    webkitVid &&
    webkitVid.readyState >= 1 &&
    typeof webkitVid.webkitEnterFullscreen === 'function'
  ) {
    try {
      webkitVid.webkitEnterFullscreen();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function exitAnyFullscreen(videoFallback?: HTMLVideoElement | null): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const doc = document as WebKitDocument;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return true;
    }
    if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
      return true;
    }
    if (doc.mozFullScreenElement && typeof doc.mozCancelFullScreen === 'function') {
      await doc.mozCancelFullScreen();
      return true;
    }
    if (doc.msFullscreenElement && typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
      return true;
    }
  } catch {
    // Fall through
  }

  const webkitVid = videoFallback as WebKitVideoElement | null | undefined;
  if (webkitVid?.webkitDisplayingFullscreen && typeof webkitVid.webkitExitFullscreen === 'function') {
    try {
      webkitVid.webkitExitFullscreen();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getMediaDvrRange(
  media: HTMLMediaElement | null,
  currentTime: number,
  isLiveHint: boolean
): DvrRangeState {
  if (!media || !isLiveHint) return DEFAULT_DVR_RANGE;

  try {
    const seekable = media.seekable;
    if (!seekable || seekable.length === 0) {
      return {
        isLive: true,
        isSeekable: false,
        start: 0,
        end: Math.max(0, currentTime),
        windowSec: 0,
        behindLiveSec: 0,
        atLiveEdge: true,
      };
    }

    const start = seekable.start(0);
    const end = seekable.end(seekable.length - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return {
        isLive: true,
        isSeekable: false,
        start: 0,
        end: Math.max(0, currentTime),
        windowSec: 0,
        behindLiveSec: 0,
        atLiveEdge: true,
      };
    }

    const windowSec = Math.max(0, end - start);
    const safeCurrent = Number.isFinite(currentTime) ? currentTime : end;
    const behindLiveSec = Math.max(0, end - safeCurrent);
    return {
      isLive: true,
      isSeekable: windowSec >= 8,
      start,
      end,
      windowSec,
      behindLiveSec,
      atLiveEdge: behindLiveSec <= LIVE_EDGE_THRESHOLD_SEC,
    };
  } catch {
    return {
      isLive: true,
      isSeekable: false,
      start: 0,
      end: Math.max(0, currentTime),
      windowSec: 0,
      behindLiveSec: 0,
      atLiveEdge: true,
    };
  }
}

export function getEmbedLiveDvrRange(
  currentTime: number,
  duration: number,
  isLiveHint: boolean
): DvrRangeState {
  if (!isLiveHint) return DEFAULT_DVR_RANGE;
  if (!Number.isFinite(duration) || duration < 12) {
    return {
      isLive: true,
      isSeekable: false,
      start: 0,
      end: Math.max(0, Number.isFinite(duration) ? duration : currentTime),
      windowSec: 0,
      behindLiveSec: 0,
      atLiveEdge: true,
    };
  }

  const safeCurrent = Math.max(0, Math.min(duration, Number.isFinite(currentTime) ? currentTime : duration));
  const behindLiveSec = Math.max(0, duration - safeCurrent);
  return {
    isLive: true,
    isSeekable: true,
    start: 0,
    end: duration,
    windowSec: duration,
    behindLiveSec,
    atLiveEdge: behindLiveSec <= LIVE_EDGE_THRESHOLD_SEC,
  };
}

export function clampSeekTarget(
  targetSec: number,
  dvrRange: DvrRangeState,
  vodDuration: number
): number {
  if (!Number.isFinite(targetSec)) return 0;
  if (dvrRange.isLive && dvrRange.isSeekable && dvrRange.end > dvrRange.start) {
    const upper = Math.max(dvrRange.start, dvrRange.end - LIVE_EDGE_SAFETY_PAD_SEC);
    return Math.max(dvrRange.start, Math.min(upper, targetSec));
  }
  if (Number.isFinite(vodDuration) && vodDuration > 0) {
    return Math.max(0, Math.min(vodDuration, targetSec));
  }
  return Math.max(0, targetSec);
}

export function seekMediaElement(
  media: HTMLMediaElement | null,
  targetSec: number,
  options?: { fast?: boolean; isLive?: boolean }
): number | null {
  if (!media || !Number.isFinite(targetSec)) return null;
  let clamped = Math.max(0, targetSec);

  if (options?.isLive) {
    const dvr = getMediaDvrRange(media, media.currentTime || 0, true);
    if (dvr.isSeekable) {
      clamped = clampSeekTarget(clamped, dvr, 0);
    } else {
      return null;
    }
  } else if (Number.isFinite(media.duration) && media.duration > 0) {
    clamped = Math.min(media.duration, clamped);
  }

  try {
    const maybeFast = media as WebKitVideoElement;
    if (options?.fast && typeof maybeFast.fastSeek === 'function') {
      maybeFast.fastSeek(clamped);
    } else {
      media.currentTime = clamped;
    }
    return clamped;
  } catch {
    try {
      media.currentTime = clamped;
      return clamped;
    } catch {
      return null;
    }
  }
}

export function formatBehindLive(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `-${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `-${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildVideoClarityFilter(
  preset: VideoClarityPreset,
  brightness = 100,
  contrast = 100,
  saturation = 100,
  gamma = 1
): string {
  const safeB = Number.isFinite(brightness) ? Math.max(70, Math.min(140, brightness)) : 100;
  const safeC = Number.isFinite(contrast) ? Math.max(70, Math.min(140, contrast)) : 100;
  const safeS = Number.isFinite(saturation) ? Math.max(0, Math.min(200, saturation)) : 100;
  const safeG = Number.isFinite(gamma) ? Math.max(0.5, Math.min(2.2, gamma)) : 1;

  let baseB = 1;
  let baseC = 1;
  let baseS = 1;

  if (preset === 'crisp') {
    baseB = 1.02;
    baseC = 1.09;
    baseS = 1.07;
  } else if (preset === 'brighten') {
    baseB = 1.14;
    baseC = 1.05;
    baseS = 1.04;
  } else if (preset === 'cinema') {
    baseB = 0.96;
    baseC = 1.12;
    baseS = 1.06;
  }

  const finalB = baseB * (safeB / 100);
  const finalC = baseC * (safeC / 100);
  const finalS = baseS * (safeS / 100);
  const hasGamma = Math.abs(safeG - 1) >= 0.02;

  const parts: string[] = [];
  if (Math.abs(finalB - 1) >= 0.005) parts.push(`brightness(${finalB.toFixed(3)})`);
  if (Math.abs(finalC - 1) >= 0.005) parts.push(`contrast(${finalC.toFixed(3)})`);
  if (Math.abs(finalS - 1) >= 0.005) parts.push(`saturate(${finalS.toFixed(3)})`);
  if (hasGamma) parts.push('url(#velox-gamma-filter)');
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Returns a CSS clip-path inset() matching the chosen aspect-ratio crop inside a 16:9 stage.
 */
export function buildAspectCropClipPath(crop: VideoAspectCropId): string | undefined {
  const stageRatio = 16 / 9;
  let targetRatio: number | null = null;
  if (crop === '16:9') targetRatio = 16 / 9;
  else if (crop === '4:3') targetRatio = 4 / 3;
  else if (crop === '21:9') targetRatio = 21 / 9;
  else if (crop === '1:1') targetRatio = 1;
  else if (crop === '9:16') targetRatio = 9 / 16;

  if (!targetRatio || Math.abs(targetRatio - stageRatio) < 0.01) {
    return undefined;
  }
  if (targetRatio > stageRatio) {
    // Wider than 16:9 -> crop top & bottom
    const keepHeightPct = (stageRatio / targetRatio) * 100;
    const insetY = (100 - keepHeightPct) / 2;
    return `inset(${insetY.toFixed(2)}% 0% ${insetY.toFixed(2)}% 0%)`;
  }
  // Narrower than 16:9 -> crop left & right
  const keepWidthPct = (targetRatio / stageRatio) * 100;
  const insetX = (100 - keepWidthPct) / 2;
  return `inset(0% ${insetX.toFixed(2)}% 0% ${insetX.toFixed(2)}%)`;
}
