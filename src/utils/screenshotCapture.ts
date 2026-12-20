export interface CapturedScreenshot {
  dataUrl: string;
  width: number;
  height: number;
  timeSec: number;
  sourceTitle: string;
  createdAt: number;
}

export class ScreenshotCorsError extends Error {
  constructor(
    message = 'Remote stream blocked direct canvas export due to CORS. Use Capture Tab Frame below to take a full-resolution PNG.'
  ) {
    super(message);
    this.name = 'ScreenshotCorsError';
  }
}

export function formatScreenshotFilename(title: string, timeSec: number): string {
  const safeBase = (title || 'velox-frame')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'velox-frame';

  const totalSec = Math.max(0, Math.floor(Number.isFinite(timeSec) ? timeSec : 0));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const stamp = `${String(mins).padStart(2, '0')}m${String(secs).padStart(2, '0')}s`;
  return `velox-${safeBase}-${stamp}.png`;
}

export function captureElementFramePng(
  el: HTMLVideoElement | HTMLCanvasElement,
  sourceTitle: string,
  timeSec: number
): CapturedScreenshot {
  const isVideo = typeof HTMLVideoElement !== 'undefined' && el instanceof HTMLVideoElement;
  const width = isVideo ? el.videoWidth : el.width;
  const height = isVideo ? el.videoHeight : el.height;

  if (!width || !height) {
    throw new Error('Video frame is not ready yet. Start playback or wait for metadata to load.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize high-resolution capture canvas.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(el, 0, 0, width, height);

  try {
    const dataUrl = canvas.toDataURL('image/png');
    return {
      dataUrl,
      width,
      height,
      timeSec,
      sourceTitle,
      createdAt: Date.now(),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new ScreenshotCorsError();
    }
    throw err;
  }
}

export async function captureDisplayFramePng(
  sourceTitle: string,
  timeSec: number
): Promise<CapturedScreenshot> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    throw new Error('Tab/screen frame capture is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 30 } },
    audio: false,
  });

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => reject(new Error('Timed out reading tab frame.')), 4000);
      video.onloadeddata = () => {
        window.clearTimeout(timeoutId);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeoutId);
        reject(new Error('Unable to read captured display frame.'));
      };
      void video.play().catch(() => {});
    });

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return captureElementFramePng(video, sourceTitle, timeSec);
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }
}
