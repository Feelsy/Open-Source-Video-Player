import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Film } from 'lucide-react';
import { SponsorSegment, VideoChapter } from '../types';
import { getSponsorCategoryMeta } from '../utils/sponsorBlock';
import { findChapterAtTime } from '../utils/videoChapters';

export interface ScrubberPreviewState {
  time: number;
  pct: number;
}

interface YouTubeStoryboardSpec {
  baseUrl: string;
  levelIndex: number;
  width: number;
  height: number;
  frameCount: number;
  cols: number;
  rows: number;
  intervalMs: number;
  name: string;
  sigh: string;
  durationSec: number | null;
}

interface ScrubberPreviewProps {
  preview: ScrubberPreviewState | null;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo';
  activeMediaUrl: string;
  embedVideoId: string;
  duration: number;
  activeQualityLabel?: string;
  sponsorSegments: SponsorSegment[];
  chapters?: VideoChapter[];
  sampleCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  mainVideoRef?: React.RefObject<HTMLVideoElement | null>;
  isPlaying?: boolean;
  fallbackPosterUrl?: string;
}

const PREVIEW_W = 176;
const PREVIEW_H = 99;
const MAX_CACHED_FRAMES = 72;
const PREWARM_FRAME_COUNT = 16;
const MAX_PRELOADED_SHEETS = 24;
const FAST_SEEK_THRESHOLD_SEC = 1.5;
const EXACT_REFINE_DELAY_MS = 85;
const SEEK_WATCHDOG_MS = 1600;
const HLS_IDLE_PAUSE_MS = 1500;
const SAFE_SIGH_PATTERN = /^[A-Za-z0-9_$.=-]{1,180}$/;

const storyboardCache = new Map<string, YouTubeStoryboardSpec | null>();

type CachedFrame = ImageBitmap | HTMLCanvasElement;

function releaseCachedFrame(frame: CachedFrame): void {
  if (typeof ImageBitmap !== 'undefined' && frame instanceof ImageBitmap) {
    try {
      frame.close();
    } catch {
      // Ignore already closed bitmap
    }
  }
}

function getBucketStepSec(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  if (durationSec <= 120) return 0.5;
  if (durationSec <= 600) return 1;
  if (durationSec <= 1800) return 2;
  return 4;
}

function canCaptureToBitmap(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('/')) return true;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function formatPreviewClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Generates an accurate procedural preview frame for the built-in sample visualizer
 * at the hovered timestamp (instead of copying the paused main frame).
 */
function drawSampleFrameAtTime(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
  durationSec: number
): void {
  const safeDur = Math.max(1, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 24);
  const t = Math.max(0, Math.min(safeDur, timeSec));

  ctx.fillStyle = '#070910';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(0, 240, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Deterministic timestamp-reactive bars so scrubbing visually tracks the timeline
  const barCount = 24;
  const barW = (w - 16) / barCount;
  for (let i = 0; i < barCount; i += 1) {
    const wave =
      0.5 +
      0.32 * Math.sin(t * 2.8 + i * 0.55) +
      0.18 * Math.cos(t * 4.9 - i * 0.9);
    const val = Math.max(0.08, Math.min(1, wave));
    const barH = Math.max(2, val * (h * 0.34));
    ctx.fillStyle = val > 0.72 ? 'rgba(255, 42, 109, 0.78)' : 'rgba(0, 240, 255, 0.48)';
    ctx.fillRect(8 + i * barW, h - 6 - barH, Math.max(2, barW - 2), barH);
  }

  // Rotating cadence ring matching the main sample player's angle formula
  const cx = w / 2;
  const cy = h * 0.42;
  const radius = Math.min(w, h) * 0.24;
  ctx.strokeStyle = '#182238';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  const angle = ((t * 1.4) % 1) * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = '#00F0FF';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, angle - 0.95, angle);
  ctx.stroke();

  // Timeline progress indicator along top edge
  ctx.fillStyle = 'rgba(0, 240, 255, 0.85)';
  ctx.fillRect(0, 0, w * (t / safeDur), 2);
}

/**
 * Uses YouTube's true 16:9 auto-extracted in-video frames (mq1.jpg, mq2.jpg, mq3.jpg)
 * instead of the custom cover thumbnail (mqdefault.jpg) when full storyboard sheets
 * are unavailable.
 */
export function getYouTubeScrubberThumbUrl(videoId: string, pct: number, legacy = false): string {
  if (!videoId) return '';
  const idx = pct < 33 ? '1' : pct < 67 ? '2' : '3';
  return legacy
    ? `https://i.ytimg.com/vi/${videoId}/${idx}.jpg`
    : `https://i.ytimg.com/vi/${videoId}/mq${idx}.jpg`;
}

function buildSheetUrl(spec: YouTubeStoryboardSpec, sheetIdx: number): string | null {
  if (sheetIdx < 0) return null;
  const maxSheets = Math.max(1, Math.ceil(spec.frameCount / Math.max(1, spec.cols * spec.rows)));
  if (sheetIdx >= maxSheets) return null;

  const rawSheetUrl = spec.baseUrl
    .replace('$L', String(spec.levelIndex))
    .replace('$N', spec.name.replace('$M', String(sheetIdx)));

  // Validate protocol + ytimg.com domain WITHOUT re-encoding query chars (`==`, `$`),
  // because YouTube's storyboard CDN validates the exact literal `sqp` and `sigh` strings.
  try {
    const parsed = new URL(rawSheetUrl);
    if (
      parsed.protocol !== 'https:' ||
      !(parsed.hostname === 'i.ytimg.com' || parsed.hostname.endsWith('.ytimg.com'))
    ) {
      return null;
    }
  } catch {
    return null;
  }

  if (spec.sigh && SAFE_SIGH_PATTERN.test(spec.sigh)) {
    const sep = rawSheetUrl.includes('?') ? '&' : '?';
    return `${rawSheetUrl}${sep}sigh=${spec.sigh}`;
  }
  return rawSheetUrl;
}

function buildStoryboardFrame(
  spec: YouTubeStoryboardSpec,
  timeSec: number,
  fallbackDuration: number
): { url: string; sheetIdx: number; col: number; row: number; cols: number; rows: number } | null {
  const effectiveDur =
    spec.durationSec && spec.durationSec > 0 ? spec.durationSec : fallbackDuration;
  const maxIdx = Math.max(0, spec.frameCount - 1);
  let frameIdx = 0;

  if (spec.intervalMs > 0) {
    frameIdx = Math.floor((Math.max(0, timeSec) * 1000) / spec.intervalMs);
  } else if (effectiveDur > 0) {
    frameIdx = Math.floor((Math.max(0, timeSec) / effectiveDur) * spec.frameCount);
  }
  frameIdx = Math.min(maxIdx, Math.max(0, frameIdx));

  const framesPerSheet = spec.cols * spec.rows;
  if (framesPerSheet <= 0) return null;

  const sheetIdx = Math.floor(frameIdx / framesPerSheet);
  const indexInSheet = frameIdx % framesPerSheet;
  const col = indexInSheet % spec.cols;
  const row = Math.floor(indexInSheet / spec.cols);
  const url = buildSheetUrl(spec, sheetIdx);
  if (!url) return null;

  return { url, sheetIdx, col, row, cols: spec.cols, rows: spec.rows };
}

const ScrubberPreviewInner: React.FC<ScrubberPreviewProps> = ({
  preview,
  sourceType,
  activeMediaUrl,
  embedVideoId,
  duration,
  sponsorSegments,
  chapters = [],
  mainVideoRef,
  isPlaying = false,
  fallbackPosterUrl = '',
}) => {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const samplePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hlsPreviewRef = useRef<Hls | null>(null);
  const hlsActivatedUrlRef = useRef<string>('');
  const hlsIdleTimerRef = useRef<number | null>(null);
  const hlsStoppedRef = useRef<boolean>(false);

  const seekingRef = useRef<boolean>(false);
  const seekWatchdogRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<{ time: number; exact: boolean } | null>(null);
  const lastRequestedSeekTimeRef = useRef<number>(-1);
  const lastExactSeekTimeRef = useRef<number>(-1);
  const exactRefineTimerRef = useRef<number | null>(null);
  const initialDecodeRequestedRef = useRef<boolean>(false);
  const sampleRafRef = useRef<number | null>(null);
  const cacheCaptureInFlightRef = useRef<boolean>(false);
  const frameCacheRef = useRef<Map<number, CachedFrame>>(new Map());
  const failedSheetUrlsRef = useRef<Set<string>>(new Set());
  const preloadedSheetUrlsRef = useRef<Set<string>>(new Set());
  const sourceGenerationRef = useRef<number>(0);

  // Background pre-warming queue (runs while paused on local/same-origin videos; yields immediately to hover)
  const prewarmQueueRef = useRef<number[]>([]);
  const prewarmActiveRef = useRef<boolean>(false);
  const prewarmStartedForRef = useRef<string>('');
  const isHoveringRef = useRef<boolean>(false);
  isHoveringRef.current = Boolean(preview);

  const [ytFallbackTier, setYtFallbackTier] = useState<0 | 1 | 2>(0);
  const [storyboardSpec, setStoryboardSpec] = useState<YouTubeStoryboardSpec | null>(null);
  const [storyboardLoaded, setStoryboardLoaded] = useState(false);
  const [failedSheetVersion, setFailedSheetVersion] = useState(0);
  const [hasDecodedFrame, setHasDecodedFrame] = useState(false);
  const [showingCachedCanvas, setShowingCachedCanvas] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [previewMetaReady, setPreviewMetaReady] = useState(false);

  const isDirectVideoSource =
    (sourceType === 'file' || sourceType === 'url') && Boolean(activeMediaUrl);
  const isHlsVideoSource = sourceType === 'hls' && Boolean(activeMediaUrl);
  const usesVideoElement = isDirectVideoSource || isHlsVideoSource;
  const cacheAllowed = isDirectVideoSource && canCaptureToBitmap(activeMediaUrl);
  const bucketStepSec = getBucketStepSec(duration);

  const clearFrameCache = () => {
    for (const frame of frameCacheRef.current.values()) {
      releaseCachedFrame(frame);
    }
    frameCacheRef.current.clear();
  };

  const clearTimers = () => {
    if (exactRefineTimerRef.current !== null) {
      window.clearTimeout(exactRefineTimerRef.current);
      exactRefineTimerRef.current = null;
    }
    if (seekWatchdogRef.current !== null) {
      window.clearTimeout(seekWatchdogRef.current);
      seekWatchdogRef.current = null;
    }
    if (hlsIdleTimerRef.current !== null) {
      window.clearTimeout(hlsIdleTimerRef.current);
      hlsIdleTimerRef.current = null;
    }
    if (sampleRafRef.current !== null) {
      window.cancelAnimationFrame(sampleRafRef.current);
      sampleRafRef.current = null;
    }
  };

  const drawFrameToOverlayCanvas = (frame: CachedFrame | HTMLVideoElement): boolean => {
    const canvas = cacheCanvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    try {
      ctx.drawImage(frame, 0, 0, PREVIEW_W, PREVIEW_H);
      return true;
    } catch {
      return false;
    }
  };

  const storeFrameInCache = (bucketKey: number, vid: HTMLVideoElement): Promise<void> => {
    if (!cacheAllowed || cacheCaptureInFlightRef.current || vid.readyState < 2) {
      return Promise.resolve();
    }
    const gen = sourceGenerationRef.current;

    const put = (frame: CachedFrame) => {
      if (gen !== sourceGenerationRef.current) {
        releaseCachedFrame(frame);
        return;
      }
      const cache = frameCacheRef.current;
      const existing = cache.get(bucketKey);
      if (existing) {
        cache.delete(bucketKey);
        releaseCachedFrame(existing);
      } else if (cache.size >= MAX_CACHED_FRAMES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
          const oldest = cache.get(oldestKey);
          cache.delete(oldestKey);
          if (oldest) releaseCachedFrame(oldest);
        }
      }
      cache.set(bucketKey, frame);
    };

    if (typeof createImageBitmap === 'function') {
      cacheCaptureInFlightRef.current = true;
      return createImageBitmap(vid, {
        resizeWidth: PREVIEW_W,
        resizeHeight: PREVIEW_H,
        resizeQuality: 'medium',
      })
        .then((bitmap) => put(bitmap))
        .catch(() => {
          // Ignore tainted/busy decode failures
        })
        .finally(() => {
          cacheCaptureInFlightRef.current = false;
        });
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = PREVIEW_W;
    offscreen.height = PREVIEW_H;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return Promise.resolve();
    try {
      ctx.drawImage(vid, 0, 0, PREVIEW_W, PREVIEW_H);
      put(offscreen);
    } catch {
      // Ignore capture errors
    }
    return Promise.resolve();
  };

  const getCachedFrame = (bucketKey: number): CachedFrame | null => {
    const cache = frameCacheRef.current;
    const hit = cache.get(bucketKey);
    if (!hit) return null;
    cache.delete(bucketKey);
    cache.set(bucketKey, hit);
    return hit;
  };

  const stepPrewarmQueue = () => {
    if (isHoveringRef.current || seekingRef.current || !cacheAllowed || videoFailed) {
      prewarmActiveRef.current = false;
      return;
    }
    const vid = previewVideoRef.current;
    if (!vid || vid.readyState < 1 || prewarmQueueRef.current.length === 0) {
      prewarmActiveRef.current = false;
      return;
    }

    const nextTime = prewarmQueueRef.current.shift()!;
    const bucketKey = Math.round(nextTime / bucketStepSec);
    if (frameCacheRef.current.has(bucketKey)) {
      stepPrewarmQueue();
      return;
    }

    prewarmActiveRef.current = true;
    seekingRef.current = true;
    lastRequestedSeekTimeRef.current = nextTime;
    try {
      vid.currentTime = nextTime;
    } catch {
      seekingRef.current = false;
      prewarmActiveRef.current = false;
    }
  };

  // Pre-warm evenly spaced frames across local/same-origin videos while paused
  useEffect(() => {
    if (!cacheAllowed || !previewMetaReady || isPlaying || videoFailed || !duration || duration <= 0) {
      return;
    }
    const key = `${activeMediaUrl}|${Math.round(duration)}`;
    if (prewarmStartedForRef.current === key) return;
    prewarmStartedForRef.current = key;

    const times: number[] = [];
    for (let i = 0; i < PREWARM_FRAME_COUNT; i += 1) {
      const frac = i / (PREWARM_FRAME_COUNT - 1);
      const t = Math.max(0.05, Math.min(duration - 0.05, frac * duration));
      const b = Math.round(t / bucketStepSec);
      if (!frameCacheRef.current.has(b)) times.push(t);
    }
    prewarmQueueRef.current = times;
    if (!isHoveringRef.current && !seekingRef.current) {
      stepPrewarmQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheAllowed, previewMetaReady, isPlaying, videoFailed, activeMediaUrl, duration, bucketStepSec]);

  // Resume background pre-warming if the user leaves the scrubber while still paused
  useEffect(() => {
    if (!preview && !isPlaying && cacheAllowed && previewMetaReady && prewarmQueueRef.current.length > 0 && !seekingRef.current) {
      stepPrewarmQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, isPlaying]);

  // Fetch timestamp-accurate YouTube storyboard sprite sheet once per video ID
  useEffect(() => {
    failedSheetUrlsRef.current.clear();
    preloadedSheetUrlsRef.current.clear();
    setFailedSheetVersion((v) => v + 1);
    setYtFallbackTier(0);
    setStoryboardLoaded(false);
    if (sourceType !== 'youtube' || !embedVideoId) {
      setStoryboardSpec(null);
      return;
    }

    if (storyboardCache.has(embedVideoId)) {
      setStoryboardSpec(storyboardCache.get(embedVideoId) ?? null);
      setStoryboardLoaded(true);
      return;
    }

    let cancelled = false;
    setStoryboardSpec(null);
    fetch(`/api/youtube-storyboard?videoId=${encodeURIComponent(embedVideoId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { storyboard?: YouTubeStoryboardSpec | null } | null) => {
        if (cancelled) return;
        const spec = data?.storyboard ?? null;
        if (storyboardCache.size >= 80) {
          const oldest = storyboardCache.keys().next().value;
          if (oldest) storyboardCache.delete(oldest);
        }
        storyboardCache.set(embedVideoId, spec);
        setStoryboardSpec(spec);
        setStoryboardLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setStoryboardSpec(null);
          setStoryboardLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceType, embedVideoId]);

  // Preload YouTube's true 16:9 in-video frames (mq1/mq2/mq3.jpg) when storyboard isn't available
  useEffect(() => {
    if (sourceType !== 'youtube' || !embedVideoId || !storyboardLoaded || storyboardSpec) return;
    for (const idx of ['1', '2', '3']) {
      const url = `https://i.ytimg.com/vi/${embedVideoId}/mq${idx}.jpg`;
      if (preloadedSheetUrlsRef.current.has(url)) continue;
      preloadedSheetUrlsRef.current.add(url);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = url;
    }
  }, [sourceType, embedVideoId, storyboardLoaded, storyboardSpec]);

  // Reset fallback tier when crossing across YouTube's extracted frame segments
  useEffect(() => {
    setYtFallbackTier(0);
  }, [embedVideoId, preview ? Math.floor(preview.pct / 33) : -1]);

  // Reset preview decoder & bounded LRU cache whenever active source changes
  useEffect(() => {
    sourceGenerationRef.current += 1;
    clearTimers();
    clearFrameCache();
    setHasDecodedFrame(false);
    setShowingCachedCanvas(false);
    setVideoFailed(false);
    setPosterFailed(false);
    setPreviewMetaReady(false);
    seekingRef.current = false;
    pendingSeekRef.current = null;
    lastRequestedSeekTimeRef.current = -1;
    lastExactSeekTimeRef.current = -1;
    initialDecodeRequestedRef.current = false;
    prewarmQueueRef.current = [];
    prewarmActiveRef.current = false;
    prewarmStartedForRef.current = '';
    hlsActivatedUrlRef.current = '';
    hlsStoppedRef.current = false;

    if (hlsPreviewRef.current) {
      hlsPreviewRef.current.destroy();
      hlsPreviewRef.current = null;
    }

    const vid = previewVideoRef.current;
    if (vid && !isDirectVideoSource) {
      vid.removeAttribute('src');
      vid.load();
    }
  }, [activeMediaUrl, sourceType, isDirectVideoSource]);

  // Cleanup timers, bitmaps, and HLS instance on unmount
  useEffect(() => {
    return () => {
      sourceGenerationRef.current += 1;
      clearTimers();
      clearFrameCache();
      if (hlsPreviewRef.current) {
        hlsPreviewRef.current.destroy();
        hlsPreviewRef.current = null;
      }
    };
  }, []);

  // Lazily attach a low-bandwidth HLS instance on first hover, and pause fetching when idle
  useEffect(() => {
    if (!isHlsVideoSource || !previewVideoRef.current) return;

    if (!preview) {
      if (hlsPreviewRef.current && !hlsStoppedRef.current) {
        if (hlsIdleTimerRef.current !== null) window.clearTimeout(hlsIdleTimerRef.current);
        hlsIdleTimerRef.current = window.setTimeout(() => {
          if (hlsPreviewRef.current) {
            hlsPreviewRef.current.stopLoad();
            hlsStoppedRef.current = true;
          }
        }, HLS_IDLE_PAUSE_MS);
      }
      return;
    }

    if (hlsIdleTimerRef.current !== null) {
      window.clearTimeout(hlsIdleTimerRef.current);
      hlsIdleTimerRef.current = null;
    }

    if (hlsActivatedUrlRef.current === activeMediaUrl) {
      if (hlsPreviewRef.current && hlsStoppedRef.current) {
        hlsPreviewRef.current.startLoad(Math.max(0, preview.time - 1));
        hlsStoppedRef.current = false;
      }
      return;
    }

    hlsActivatedUrlRef.current = activeMediaUrl;
    hlsStoppedRef.current = false;
    const vid = previewVideoRef.current;
    vid.preload = 'auto';

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        capLevelToPlayerSize: true,
        startLevel: 0,
        maxBufferLength: 4,
        maxMaxBufferLength: 8,
        maxBufferSize: 8 * 1000 * 1000,
        fragLoadingMaxRetry: 1,
        manifestLoadingMaxRetry: 1,
      });
      hls.autoLevelCapping = 0;
      hls.loadSource(activeMediaUrl);
      hls.attachMedia(vid);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setVideoFailed(true);
          hls.destroy();
          if (hlsPreviewRef.current === hls) hlsPreviewRef.current = null;
        }
      });
      hlsPreviewRef.current = hls;
    } else if (vid.canPlayType('application/vnd.apple.mpegurl')) {
      vid.src = activeMediaUrl;
    } else {
      setVideoFailed(true);
    }
  }, [isHlsVideoSource, preview, activeMediaUrl]);

  const startSeekWatchdog = () => {
    if (seekWatchdogRef.current !== null) {
      window.clearTimeout(seekWatchdogRef.current);
    }
    seekWatchdogRef.current = window.setTimeout(() => {
      seekingRef.current = false;
      prewarmActiveRef.current = false;
      seekWatchdogRef.current = null;
      if (pendingSeekRef.current) {
        flushPendingSeek();
      }
    }, SEEK_WATCHDOG_MS);
  };

  const flushPendingSeek = () => {
    const vid = previewVideoRef.current;
    const req = pendingSeekRef.current;
    if (!vid || !req || vid.readyState < 1) return;

    const needsInitialPaint = !initialDecodeRequestedRef.current;
    const targetTime =
      needsInitialPaint && req.time < 0.05 && duration > 0.2 ? 0.05 : req.time;

    if (!needsInitialPaint && Math.abs(vid.currentTime - targetTime) <= 0.1) {
      pendingSeekRef.current = null;
      return;
    }

    const distance = Math.abs(vid.currentTime - targetTime);
    prewarmActiveRef.current = false;
    initialDecodeRequestedRef.current = true;
    seekingRef.current = true;
    pendingSeekRef.current = null;
    lastRequestedSeekTimeRef.current = targetTime;
    if (req.exact) {
      lastExactSeekTimeRef.current = targetTime;
    }
    startSeekWatchdog();

    try {
      const supportsFastSeek = typeof vid.fastSeek === 'function';
      if (!req.exact && supportsFastSeek && distance > FAST_SEEK_THRESHOLD_SEC) {
        vid.fastSeek(targetTime);
      } else {
        vid.currentTime = targetTime;
      }
    } catch {
      seekingRef.current = false;
      if (seekWatchdogRef.current !== null) {
        window.clearTimeout(seekWatchdogRef.current);
        seekWatchdogRef.current = null;
      }
    }
  };

  // Drive LRU lookup + two-stage adaptive seeking (always generates real frames even while paused)
  useEffect(() => {
    if (!usesVideoElement || !preview || !previewVideoRef.current || videoFailed) {
      if (exactRefineTimerRef.current !== null) {
        window.clearTimeout(exactRefineTimerRef.current);
        exactRefineTimerRef.current = null;
      }
      return;
    }

    const vid = previewVideoRef.current;
    if (vid.preload !== 'auto') {
      vid.preload = 'auto';
    }

    const clampedTime = Math.max(
      0,
      Math.min(preview.time, duration > 0 ? duration : preview.time)
    );
    const bucketKey = Math.round(clampedTime / bucketStepSec);

    // 1) Instant 0ms LRU cache hit for local/same-origin videos
    if (cacheAllowed) {
      const cached = getCachedFrame(bucketKey);
      if (cached && drawFrameToOverlayCanvas(cached)) {
        setShowingCachedCanvas(true);
        setHasDecodedFrame(true);
        if (exactRefineTimerRef.current !== null) window.clearTimeout(exactRefineTimerRef.current);
        if (Math.abs(bucketKey * bucketStepSec - clampedTime) > 0.25) {
          exactRefineTimerRef.current = window.setTimeout(() => {
            exactRefineTimerRef.current = null;
            pendingSeekRef.current = { time: clampedTime, exact: true };
            if (vid.readyState >= 1 && !seekingRef.current) flushPendingSeek();
          }, EXACT_REFINE_DELAY_MS);
        }
        return;
      }
    }

    // 2) Only mirror main video's frame if hovering right next to its current timestamp;
    //    never show a stale paused frame for a different part of the video.
    const mainVid = mainVideoRef?.current;
    if (
      !hasDecodedFrame &&
      mainVid &&
      mainVid.readyState >= 2 &&
      Math.abs(mainVid.currentTime - clampedTime) <= 0.6
    ) {
      if (drawFrameToOverlayCanvas(mainVid)) {
        setShowingCachedCanvas(true);
      }
    } else if (!hasDecodedFrame) {
      setShowingCachedCanvas(false);
    }

    // 3) Stage-1 fast seek (keyframe jump when sweeping far) + Stage-2 exact settle refine
    pendingSeekRef.current = { time: clampedTime, exact: false };
    if (vid.readyState >= 1 && !seekingRef.current) {
      flushPendingSeek();
    }

    if (exactRefineTimerRef.current !== null) window.clearTimeout(exactRefineTimerRef.current);
    exactRefineTimerRef.current = window.setTimeout(() => {
      exactRefineTimerRef.current = null;
      if (Math.abs(lastExactSeekTimeRef.current - clampedTime) > 0.08) {
        pendingSeekRef.current = { time: clampedTime, exact: true };
        if (vid.readyState >= 1 && !seekingRef.current) {
          flushPendingSeek();
        }
      }
    }, EXACT_REFINE_DELAY_MS);
  }, [usesVideoElement, preview, duration, videoFailed, cacheAllowed, bucketStepSec, hasDecodedFrame, mainVideoRef]);

  // Render an accurate timestamp-specific sample frame via rAF (even when paused)
  useEffect(() => {
    if (sourceType !== 'sample' || !preview) return;
    if (sampleRafRef.current !== null) window.cancelAnimationFrame(sampleRafRef.current);
    sampleRafRef.current = window.requestAnimationFrame(() => {
      sampleRafRef.current = null;
      const dstCanvas = samplePreviewCanvasRef.current;
      if (!dstCanvas) return;
      const ctx = dstCanvas.getContext('2d');
      if (!ctx) return;
      drawSampleFrameAtTime(ctx, dstCanvas.width, dstCanvas.height, preview.time, duration);
    });
  }, [sourceType, preview, duration]);

  const storyboardFrame = useMemo(() => {
    if (sourceType !== 'youtube' || !storyboardSpec || !preview) {
      return null;
    }
    const candidate = buildStoryboardFrame(storyboardSpec, preview.time, duration);
    if (!candidate) return null;
    if (failedSheetUrlsRef.current.has(candidate.url)) return null;
    return candidate;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceType, storyboardSpec, preview, duration, failedSheetVersion]);

  // Silently preload adjacent YouTube storyboard sheets so crossing boundaries has zero stall
  useEffect(() => {
    if (!storyboardSpec || !storyboardFrame) return;
    for (const neighborIdx of [storyboardFrame.sheetIdx + 1, storyboardFrame.sheetIdx - 1]) {
      const url = buildSheetUrl(storyboardSpec, neighborIdx);
      if (
        !url ||
        preloadedSheetUrlsRef.current.has(url) ||
        failedSheetUrlsRef.current.has(url) ||
        preloadedSheetUrlsRef.current.size >= MAX_PRELOADED_SHEETS
      ) {
        continue;
      }
      preloadedSheetUrlsRef.current.add(url);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = url;
    }
  }, [storyboardSpec, storyboardFrame]);

  const ytThumbUrl =
    sourceType === 'youtube' && embedVideoId && preview && !storyboardFrame
      ? ytFallbackTier === 2
        ? `https://i.ytimg.com/vi/${embedVideoId}/mqdefault.jpg`
        : getYouTubeScrubberThumbUrl(embedVideoId, preview.pct, ytFallbackTier === 1)
      : '';

  const isVisible = Boolean(preview);
  const clampedPct = preview ? Math.max(12, Math.min(88, preview.pct)) : 50;
  const hoveredSegment = preview
    ? sponsorSegments.find(
        (seg) => preview.time >= seg.segment[0] && preview.time <= seg.segment[1]
      )
    : undefined;
  const sponsorMeta = hoveredSegment ? getSponsorCategoryMeta(hoveredSegment.category) : null;
  const hoveredChapter = preview ? findChapterAtTime(chapters, preview.time) : null;

  if (!isVisible && !usesVideoElement) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute bottom-full mb-2.5 z-30 w-44 rounded-lg bg-[#0D111C] border border-[#00F0FF]/55 shadow-[0_8px_28px_rgba(0,0,0,0.65)] overflow-hidden transition-opacity duration-100 ${
        isVisible ? 'opacity-100 visible' : 'opacity-0 invisible'
      }`}
      style={{
        left: `${clampedPct}%`,
        transform: 'translateX(-50%)',
      }}
    >
      <div className="relative aspect-video w-full bg-[#070910] flex items-center justify-center overflow-hidden">
        {/* YouTube: GPU-composited storyboard sprite sheet crop */}
        {sourceType === 'youtube' && storyboardFrame && (
          <img
            src={storyboardFrame.url}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              failedSheetUrlsRef.current.add(storyboardFrame.url);
              setFailedSheetVersion((v) => v + 1);
            }}
            className="absolute top-0 left-0 max-w-none pointer-events-none will-change-transform"
            style={{
              width: `${storyboardFrame.cols * 100}%`,
              height: `${storyboardFrame.rows * 100}%`,
              transform: `translate3d(-${(storyboardFrame.col / storyboardFrame.cols) * 100}%, -${(storyboardFrame.row / storyboardFrame.rows) * 100}%, 0)`,
            }}
          />
        )}

        {/* YouTube fallback: crisp 16:9 auto-extracted in-video frames (mq1/mq2/mq3.jpg) */}
        {sourceType === 'youtube' && !storyboardFrame && ytThumbUrl && (
          <img
            src={ytThumbUrl}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setYtFallbackTier((t) => (t < 2 ? ((t + 1) as 0 | 1 | 2) : 2))}
            className="w-full h-full object-cover"
          />
        )}

        {/* Local file, direct URL, or HLS: persistent decoder + pre-warmed LRU bitmap canvas */}
        {usesVideoElement && (
          <>
            <video
              ref={previewVideoRef}
              src={isDirectVideoSource ? activeMediaUrl : undefined}
              muted
              playsInline
              preload="auto"
              onLoadedMetadata={() => {
                setPreviewMetaReady(true);
                if (pendingSeekRef.current && !seekingRef.current) {
                  flushPendingSeek();
                }
              }}
              onLoadedData={() => {
                setHasDecodedFrame(true);
              }}
              onCanPlay={() => {
                setHasDecodedFrame(true);
              }}
              onSeeked={(e) => {
                seekingRef.current = false;
                if (seekWatchdogRef.current !== null) {
                  window.clearTimeout(seekWatchdogRef.current);
                  seekWatchdogRef.current = null;
                }
                const vid = e.currentTarget;
                const wasPrewarm = prewarmActiveRef.current;
                prewarmActiveRef.current = false;

                const bucketKey = Math.round(vid.currentTime / bucketStepSec);
                const storePromise = cacheAllowed ? storeFrameInCache(bucketKey, vid) : Promise.resolve();

                if (!wasPrewarm) {
                  setHasDecodedFrame(true);
                  setShowingCachedCanvas(false);
                }

                if (pendingSeekRef.current) {
                  flushPendingSeek();
                } else if (wasPrewarm && !isHoveringRef.current && prewarmQueueRef.current.length > 0) {
                  void storePromise.finally(() => {
                    if (!isHoveringRef.current && !seekingRef.current) {
                      window.setTimeout(stepPrewarmQueue, 24);
                    }
                  });
                }
              }}
              onError={() => {
                seekingRef.current = false;
                prewarmActiveRef.current = false;
                if (seekWatchdogRef.current !== null) {
                  window.clearTimeout(seekWatchdogRef.current);
                  seekWatchdogRef.current = null;
                }
                setVideoFailed(true);
              }}
              className={`w-full h-full object-cover ${
                hasDecodedFrame && !showingCachedCanvas && !videoFailed ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas
              ref={cacheCanvasRef}
              width={PREVIEW_W}
              height={PREVIEW_H}
              className={`absolute inset-0 w-full h-full object-cover ${
                showingCachedCanvas && !videoFailed ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {!hasDecodedFrame && !showingCachedCanvas && !videoFailed && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[#8A9BB8]">
                <Film className="w-4 h-4 text-[#00F0FF]" />
                <span className="text-[10px] font-mono-tabular">Loading frame...</span>
              </div>
            )}
            {videoFailed &&
              (fallbackPosterUrl && !posterFailed ? (
                <img
                  src={fallbackPosterUrl}
                  alt=""
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setPosterFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[#8A9BB8]">
                  <Film className="w-4 h-4 text-[#00F0FF]" />
                  <span className="text-[10px] font-mono-tabular">Preview unavailable</span>
                </div>
              ))}
          </>
        )}

        {/* Vimeo: use actual video poster thumbnail when available */}
        {sourceType === 'vimeo' &&
          (fallbackPosterUrl && !posterFailed ? (
            <img
              src={fallbackPosterUrl}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setPosterFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#8A9BB8]">
              <Film className="w-4 h-4 text-[#00F0FF]" />
              <span className="text-[10px] font-mono-tabular">Preview unavailable</span>
            </div>
          ))}

        {/* Sample: timestamp-accurate procedural visualizer frame */}
        {sourceType === 'sample' && (
          <canvas
            ref={samplePreviewCanvasRef}
            width={PREVIEW_W}
            height={PREVIEW_H}
            className="w-full h-full object-cover"
          />
        )}

        {preview && (
          <div className="absolute bottom-1.5 right-1.5 rounded bg-[#07080D]/90 border border-[#00F0FF]/40 px-1.5 py-0.5 text-[11px] font-mono-tabular font-bold text-[#E6F1FF]">
            {formatPreviewClock(preview.time)}
          </div>
        )}
      </div>

      {hoveredChapter && (
        <div className="px-2 py-1.5 bg-[#070910] border-t border-[#23304C]">
          <p className="text-[11px] font-semibold text-[#E6F1FF] line-clamp-2 leading-snug">
            {hoveredChapter.title}
          </p>
          {hoveredChapter.isAutoGenerated && (
            <p className="text-[10px] text-[#8A9BB8] mt-0.5">Auto-generated chapter</p>
          )}
        </div>
      )}

      {sponsorMeta && (
        <div className="px-2 py-1 bg-[#070910] border-t border-[#23304C] flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: sponsorMeta.color }}
          />
          <span className="text-[10px] font-medium text-[#E6F1FF] truncate">
            {sponsorMeta.label}
          </span>
        </div>
      )}
    </div>
  );
};

export const ScrubberPreview = React.memo(ScrubberPreviewInner);
