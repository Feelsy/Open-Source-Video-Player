import { SavedVideoClip, VideoClipCaptureMethod } from '../types';
import { requestMediaTicket } from './mediaAuthClient';
import { downloadRemoteMediaToBlob, triggerDeviceFileDownload } from './offlineVault';

const CLIP_DB_NAME = 'velox_clip_vault';
const CLIP_DB_VERSION = 1;
const CLIP_STORE_NAME = 'clips';

interface StoredClipItem {
  id: string;
  record: SavedVideoClip;
  blob: Blob;
}

let cachedClipDbPromise: Promise<IDBDatabase> | null = null;

function openClipDb(): Promise<IDBDatabase> {
  if (cachedClipDbPromise) {
    return cachedClipDbPromise;
  }

  cachedClipDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedClipDbPromise = null;
      reject(new Error('IndexedDB clip storage is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(CLIP_DB_NAME, CLIP_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CLIP_STORE_NAME)) {
        db.createObjectStore(CLIP_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedClipDbPromise = null;
      };
      db.onclose = () => {
        cachedClipDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedClipDbPromise = null;
      reject(req.error || new Error('Failed to open clip storage.'));
    };
  });

  return cachedClipDbPromise;
}

export async function listSavedClips(): Promise<SavedVideoClip[]> {
  try {
    const db = await openClipDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(CLIP_STORE_NAME, 'readonly');
      const store = tx.objectStore(CLIP_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredClipItem[] | undefined) || [];
        resolve(items.map((i) => i.record).sort((a, b) => b.createdAt - a.createdAt));
      };
      req.onerror = () => reject(req.error || new Error('Failed to load saved clips.'));
    });
  } catch {
    return [];
  }
}

export async function getSavedClipBlob(id: string): Promise<Blob | null> {
  const db = await openClipDb();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(CLIP_STORE_NAME, 'readonly');
    const store = tx.objectStore(CLIP_STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const item = req.result as StoredClipItem | undefined;
      resolve(item?.blob || null);
    };
    req.onerror = () => reject(req.error || new Error('Failed to read clip binary data.'));
  });
}

export async function saveVideoClip(record: SavedVideoClip, blob: Blob): Promise<void> {
  const db = await openClipDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CLIP_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CLIP_STORE_NAME);
    const payload: StoredClipItem = { id: record.id, record, blob };
    const req = store.put(payload);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to save clip locally.'));
  });
}

export async function deleteSavedClip(id: string): Promise<void> {
  const db = await openClipDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CLIP_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CLIP_STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to delete saved clip.'));
  });
}

export async function clearAllSavedClips(): Promise<void> {
  const db = await openClipDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CLIP_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CLIP_STORE_NAME);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to clear clips.'));
  });
}

export type ClipQualityPreset = 'compact' | 'balanced' | 'high';

export interface ClipTransformOptions {
  zoom?: number;
  rotateDeg?: 0 | 90 | 180 | 270;
  flipH?: boolean;
  flipV?: boolean;
}

export interface MediaBackendCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  encoders: {
    h264: boolean;
    vp9: boolean;
    aac: boolean;
    opus: boolean;
  };
  maxInputBytes: number;
}

export interface ProbedMediaInfo {
  formatName: string;
  durationSec: number | null;
  sizeBytes: number | null;
  bitRate: number | null;
  video?: {
    codec: string;
    width: number;
    height: number;
    fps: number | null;
    pixelFormat?: string;
  };
  audio?: {
    codec: string;
    channels: number;
    sampleRate: number | null;
    channelLayout?: string;
  };
}

const CLIP_QUALITY_SPEC: Record<
  ClipQualityPreset,
  { videoBps: number; audioBps: number; maxDim: number }
> = {
  compact: { videoBps: 1_800_000, audioBps: 96_000, maxDim: 854 },
  balanced: { videoBps: 4_000_000, audioBps: 128_000, maxDim: 1280 },
  high: { videoBps: 7_500_000, audioBps: 192_000, maxDim: 1920 },
};

export function pickBestClipMimeType(preferFormat: 'auto' | 'mp4' | 'webm' = 'auto'): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return preferFormat === 'mp4' ? 'video/mp4' : 'video/webm';
  }
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=av01,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
  ];
  const mp4Candidates = [
    'video/mp4;codecs=avc1.4d002a,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  const candidates =
    preferFormat === 'mp4'
      ? [...mp4Candidates, ...webmCandidates]
      : [...webmCandidates, ...mp4Candidates];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

export async function fetchMediaCapabilities(): Promise<MediaBackendCapabilities | null> {
  try {
    const res = await fetch('/api/media/capabilities');
    if (!res.ok) return null;
    return (await res.json()) as MediaBackendCapabilities;
  } catch {
    return null;
  }
}

export async function probeMediaViaBackend(url: string): Promise<ProbedMediaInfo> {
  const res = await fetch('/api/media/probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const data = (await res.json()) as { info?: ProbedMediaInfo; error?: string };
  if (!res.ok || !data.info) {
    throw new Error(data.error || 'Could not inspect media metadata.');
  }
  return data.info;
}

export async function transcodeClipViaBackend(params: {
  blob: Blob;
  format: 'mp4' | 'webm';
  quality?: ClipQualityPreset;
  speed?: number;
  transform?: ClipTransformOptions;
  monoAudio?: boolean;
  normalizeLoudness?: boolean;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string; encoder: string }> {
  const qs = new URLSearchParams({
    format: params.format,
    quality: params.quality || 'balanced',
    speed: String(Math.max(0.25, Math.min(4, params.speed || 1))),
    rotateDeg: String(params.transform?.rotateDeg || 0),
    flipH: params.transform?.flipH ? '1' : '0',
    flipV: params.transform?.flipV ? '1' : '0',
    zoom: String(Math.max(1, Math.min(3, params.transform?.zoom || 1))),
    mono: params.monoAudio ? '1' : '0',
    normalize: params.normalizeLoudness ? '1' : '0',
  });
  let authHeaders: Record<string, string>;
  try {
    const issued = await requestMediaTicket('encode-clip', 'encode');
    authHeaders = issued.headers;
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message
        ? err.message
        : 'Sign in to your Velox account to use server-side clip encoding.'
    );
  }
  const rawMime = (params.blob.type || 'video/webm').split(';')[0] || 'video/webm';
  const res = await fetch(`/api/media/encode-clip?${qs.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': rawMime, ...authHeaders },
    body: params.blob,
    signal: params.signal,
  });
  if (!res.ok) {
    let errMsg = 'Server encoding failed.';
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) errMsg = json.error;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new Error(errMsg);
  }
  const outBlob = await res.blob();
  const outMime = (res.headers.get('content-type') || outBlob.type || `video/${params.format}`).split(';')[0];
  return {
    blob: outBlob,
    mimeType: outMime,
    encoder: res.headers.get('x-velox-encoder') || 'ffmpeg',
  };
}

export function formatClipFilename(title: string, mimeType: string): string {
  const slug =
    (title || 'velox-clip')
      .toLowerCase()
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'velox-clip';
  const ext = (mimeType || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm';
  return `${slug}.${ext}`;
}

export function formatClipClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const secs = sec % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

export function buildClipExportFile(blob: Blob, title: string, mimeType: string): File {
  const cleanMime = (mimeType || blob.type || 'video/webm').split(';')[0] || 'video/webm';
  const filename = formatClipFilename(title, cleanMime);
  return new File([blob], filename, { type: cleanMime });
}

export function canShareFilesInBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  return typeof navigator.canShare === 'function';
}

export async function shareClipFileOrDownload(
  clip: SavedVideoClip,
  blob: Blob
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = buildClipExportFile(blob, clip.title, clip.mimeType);

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: clip.title,
          text: `Clipped with Velox (${formatClipClock(clip.startSec)} - ${formatClipClock(clip.endSec)})`,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to direct file download if Web Share rejects inside iframe/permissions
    }
  }

  triggerDeviceFileDownload(blob, file.name);
  return 'downloaded';
}

export function downloadClipFile(clip: SavedVideoClip, blob: Blob): string {
  const filename = formatClipFilename(clip.title, clip.mimeType);
  triggerDeviceFileDownload(blob, filename);
  return filename;
}

function captureThumbnailFromVisualSource(
  source: HTMLVideoElement | HTMLCanvasElement
): string | undefined {
  try {
    const w =
      source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const h =
      source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!w || !h) return undefined;
    const targetW = Math.min(480, w);
    const targetH = Math.max(1, Math.round((targetW / w) * h));
    const c = document.createElement('canvas');
    c.width = targetW;
    c.height = targetH;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(source, 0, 0, targetW, targetH);
    return c.toDataURL('image/jpeg', 0.8);
  } catch {
    return undefined;
  }
}

export interface RenderedClipResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  thumbnailDataUrl?: string;
  captureMethod: VideoClipCaptureMethod;
}

export async function renderRangeClipFromVideoUrl(params: {
  mediaUrl: string;
  startSec: number;
  endSec: number;
  speed?: number;
  quality?: ClipQualityPreset;
  transform?: ClipTransformOptions;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<RenderedClipResult> {
  const {
    mediaUrl,
    startSec,
    endSec,
    speed = 1,
    quality = 'balanced',
    transform,
    signal,
    onProgress,
  } = params;
  if (!mediaUrl) {
    throw new Error('Load a playable video file or stream first.');
  }
  const clipSpan = Math.max(0.5, endSec - startSec);
  const clampedSpeed = Math.max(0.25, Math.min(4, speed));
  const spec = CLIP_QUALITY_SPEC[quality] || CLIP_QUALITY_SPEC.balanced;

  let resolvedObjectUrl: string | null = null;
  let playableSrc = mediaUrl;

  if (!mediaUrl.startsWith('blob:') && !mediaUrl.startsWith(window.location.origin)) {
    onProgress?.(5);
    const downloaded = await downloadRemoteMediaToBlob({
      url: mediaUrl,
      signal,
    });
    resolvedObjectUrl = URL.createObjectURL(downloaded.blob);
    playableSrc = resolvedObjectUrl;
  }

  const video = document.createElement('video');
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.src = playableSrc;
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '0';
  video.style.width = '16px';
  video.style.height = '9px';
  video.style.opacity = '0.001';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);

  let audioCtx: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let rafId = 0;
  let mixedStream: MediaStream | null = null;

  try {
    if (signal?.aborted) throw new Error('Clip export cancelled.');

    await new Promise<void>((resolve, reject) => {
      const cleanupListeners = () => {
        video.onloadedmetadata = null;
        video.onerror = null;
      };
      const t = window.setTimeout(() => {
        cleanupListeners();
        reject(new Error('Timed out loading video metadata for clipping.'));
      }, 15_000);

      video.onloadedmetadata = () => {
        window.clearTimeout(t);
        cleanupListeners();
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(t);
        cleanupListeners();
        reject(new Error('Unable to decode video stream for clipping.'));
      };
    });

    const boundedStart = Math.max(0, Math.min(startSec, Math.max(0, (video.duration || endSec) - 0.5)));
    const boundedEnd = Math.min(video.duration || endSec, Math.max(boundedStart + 0.5, endSec));
    const effectiveSpan = Math.max(0.5, boundedEnd - boundedStart);

    await new Promise<void>((resolve) => {
      let seekTimer = 0;
      const onSeeked = () => {
        window.clearTimeout(seekTimer);
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = boundedStart;
      seekTimer = window.setTimeout(() => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      }, 2500);
    });

    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;
    const rot = transform?.rotateDeg || 0;
    const swapped = rot === 90 || rot === 270;
    const logicalW = swapped ? rawH : rawW;
    const logicalH = swapped ? rawW : rawH;
    const largest = Math.max(logicalW, logicalH);
    const scale = largest > spec.maxDim ? spec.maxDim / largest : 1;
    const outW = Math.max(2, Math.round((logicalW * scale) / 2) * 2);
    const outH = Math.max(2, Math.round((logicalH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) {
      throw new Error('Could not create video clip rendering context.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const drawTransformedFrame = () => {
      const z = Math.max(1, Math.min(3, transform?.zoom || 1));
      const fh = transform?.flipH ? -1 : 1;
      const fv = transform?.flipV ? -1 : 1;
      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outW, outH);
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(fh * z, fv * z);
      const drawW = swapped ? outH : outW;
      const drawH = swapped ? outW : outH;
      ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    };

    drawTransformedFrame();
    const thumbnailDataUrl = captureThumbnailFromVisualSource(canvas);

    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const sourceNode = audioCtx.createMediaElementSource(video);
        const destNode = audioCtx.createMediaStreamDestination();
        sourceNode.connect(destNode);
        const audioTracks = destNode.stream.getAudioTracks();
        tracks.push(...audioTracks);
      }
    } catch {
      // Proceed with video-only clip if Web Audio track extraction is blocked
    }

    mixedStream = new MediaStream(tracks);
    const mimeType = pickBestClipMimeType('auto');
    recorder = new MediaRecorder(mixedStream, {
      mimeType,
      videoBitsPerSecond: spec.videoBps,
      audioBitsPerSecond: spec.audioBps,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const stoppedPromise = new Promise<Blob>((resolve, reject) => {
      if (!recorder) return;
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' }));
      };
      recorder.onerror = () => {
        reject(new Error('MediaRecorder failed while encoding video clip.'));
      };
    });

    video.playbackRate = clampedSpeed;
    recorder.start(200);

    await video.play().catch(() => {
      throw new Error('Playback permission was blocked while generating clip.');
    });

    type VideoWithRVFC = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    const rVfcVideo = video as VideoWithRVFC;
    let vfcId = 0;

    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const checkAbort = () => {
        if (signal?.aborted) {
          finished = true;
          reject(new Error('Clip export cancelled.'));
          return true;
        }
        return false;
      };

      const scheduleNext = () => {
        if (finished) return;
        if (typeof rVfcVideo.requestVideoFrameCallback === 'function') {
          vfcId = rVfcVideo.requestVideoFrameCallback(drawTick);
        } else {
          rafId = requestAnimationFrame(drawTick);
        }
      };

      const drawTick = () => {
        if (finished || checkAbort()) return;
        drawTransformedFrame();
        const elapsed = Math.max(0, video.currentTime - boundedStart);
        const pct = Math.min(98, Math.max(8, Math.round((elapsed / effectiveSpan) * 95)));
        onProgress?.(pct);

        if (video.currentTime >= boundedEnd || video.ended) {
          finished = true;
          resolve();
          return;
        }
        scheduleNext();
      };

      scheduleNext();
    }).finally(() => {
      if (vfcId && typeof rVfcVideo.cancelVideoFrameCallback === 'function') {
        try {
          rVfcVideo.cancelVideoFrameCallback(vfcId);
        } catch {
          // Ignore cancel error
        }
      }
    });

    cancelAnimationFrame(rafId);
    video.pause();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const blob = await stoppedPromise;
    onProgress?.(100);

    return {
      blob,
      mimeType: blob.type || mimeType.split(';')[0] || 'video/webm',
      durationSec: Math.round((clipSpan / clampedSpeed) * 10) / 10,
      thumbnailDataUrl,
      captureMethod: 'range-render',
    };
  } finally {
    cancelAnimationFrame(rafId);
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop error
      }
    }
    mixedStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    document.body.removeChild(video);
    if (resolvedObjectUrl) {
      URL.revokeObjectURL(resolvedObjectUrl);
    }
  }
}

export interface LiveClipRecorderController {
  stop: () => Promise<RenderedClipResult>;
  cancel: () => void;
  captureMethod: VideoClipCaptureMethod;
}

export async function startLiveClipRecording(params: {
  sourceEl: HTMLVideoElement | HTMLCanvasElement | null;
  preferTabCapture: boolean;
  onAutoStop?: () => void;
}): Promise<LiveClipRecorderController> {
  const { sourceEl, preferTabCapture, onAutoStop } = params;
  const mimeType = pickBestClipMimeType();

  let stream: MediaStream;
  let captureMethod: VideoClipCaptureMethod = 'live-stream';
  let ownsStreamTracks = false;

  if (!preferTabCapture && sourceEl) {
    try {
      const capEl = sourceEl as (HTMLVideoElement | HTMLCanvasElement) & {
        captureStream?: (fps?: number) => MediaStream;
        mozCaptureStream?: (fps?: number) => MediaStream;
      };
      const captured =
        typeof capEl.captureStream === 'function'
          ? capEl.captureStream(30)
          : typeof capEl.mozCaptureStream === 'function'
            ? capEl.mozCaptureStream(30)
            : null;
      if (captured && captured.getVideoTracks().length > 0) {
        stream = captured;
        captureMethod = 'live-stream';
      } else {
        throw new Error('captureStream returned no video track');
      }
    } catch {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('Direct stream capture is blocked by CORS and tab capture is unavailable.');
      }
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      captureMethod = 'tab-capture';
      ownsStreamTracks = true;
    }
  } else {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Tab/screen video clipping is not supported in this browser.');
    }
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 } },
      audio: true,
    });
    captureMethod = 'tab-capture';
    ownsStreamTracks = true;
  }

  const startedAt = Date.now();
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  if (ownsStreamTracks) {
    const vTrack = stream.getVideoTracks()[0];
    if (vTrack) {
      vTrack.onended = () => {
        if (recorder.state !== 'inactive') {
          onAutoStop?.();
        }
      };
    }
  }

  recorder.start(250);

  return {
    captureMethod,
    stop: async () => {
      const thumb = sourceEl ? captureThumbnailFromVisualSource(sourceEl) : undefined;
      const stoppedBlob = await new Promise<Blob>((resolve, reject) => {
        if (recorder.state === 'inactive') {
          resolve(new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' }));
          return;
        }
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' }));
        };
        recorder.onerror = () => reject(new Error('Failed to finalize recorded clip.'));
        recorder.stop();
      });

      if (ownsStreamTracks) {
        stream.getTracks().forEach((t) => t.stop());
      }

      const elapsedSec = Math.max(0.5, Math.round(((Date.now() - startedAt) / 1000) * 10) / 10);
      return {
        blob: stoppedBlob,
        mimeType: stoppedBlob.type || mimeType.split(';')[0] || 'video/webm',
        durationSec: elapsedSec,
        thumbnailDataUrl: thumb,
        captureMethod,
      };
    },
    cancel: () => {
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors
        }
      }
      if (ownsStreamTracks) {
        stream.getTracks().forEach((t) => t.stop());
      }
    },
  };
}
