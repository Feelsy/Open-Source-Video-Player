import { LinkPreviewData, QueueItem } from '../types';
import { getOptimizedImageUrl } from './imageService';
import { fetchLinkPreview } from './linkPreview';
import { parseVideoLink } from './videoLinkParser';

export interface PreloadedNextItem {
  queueItemId: string;
  url: string;
  preview: LinkPreviewData | null;
  firstChunkWarmed: boolean;
  preloadedAt: number;
}

let activePreload: PreloadedNextItem | null = null;
let activeAbort: AbortController | null = null;

export function getPreloadedNextItem(queueItemId: string, url: string): PreloadedNextItem | null {
  if (!activePreload) return null;
  if (activePreload.queueItemId !== queueItemId || activePreload.url !== url) return null;
  if (Date.now() - activePreload.preloadedAt > 5 * 60 * 1000) return null;
  return activePreload;
}

export function clearPreloadedNextItem(): void {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  activePreload = null;
}

/**
 * Quietly fetches the next queue item's metadata, optimized thumbnail, and first
 * media part/manifest during the final 20–30s of playback so auto-next starts instantly.
 */
export async function preloadNextQueueItem(
  item: QueueItem,
  options: { dataSaverEnabled: boolean; allowStreamWarm: boolean }
): Promise<PreloadedNextItem | null> {
  if (!item?.url || options.dataSaverEnabled) return null;
  if (activePreload?.queueItemId === item.id && activePreload?.url === item.url) {
    return activePreload;
  }

  clearPreloadedNextItem();
  const controller = new AbortController();
  activeAbort = controller;

  let preview: LinkPreviewData | null = null;
  let firstChunkWarmed = false;

  try {
    preview = await fetchLinkPreview(item.url);
    if (controller.signal.aborted) return null;

    // Warm optimized thumbnail in browser cache
    const thumbSrc = getOptimizedImageUrl(preview?.thumbnailUrl || item.thumbnailUrl, 320);
    if (thumbSrc && typeof Image !== 'undefined') {
      const img = new Image();
      img.decoding = 'async';
      img.src = thumbSrc;
    }

    // Warm first media segment or byte range for direct/HLS streams
    if (options.allowStreamWarm) {
      const parsed = parseVideoLink(item.url);
      if (!('error' in parsed) && parsed.kind === 'direct') {
        const res = await fetch(item.url, {
          method: 'GET',
          headers: { Range: 'bytes=0-262143' },
          signal: controller.signal,
          mode: 'cors',
        }).catch(() => null);
        if (res && res.ok) {
          firstChunkWarmed = true;
        }
      } else if (!('error' in parsed) && parsed.kind === 'hls') {
        const res = await fetch(item.url, {
          method: 'GET',
          signal: controller.signal,
          mode: 'cors',
        }).catch(() => null);
        if (res && res.ok) {
          const text = await res.text().catch(() => '');
          firstChunkWarmed = text.includes('#EXTM3U');
          if (firstChunkWarmed) {
            // Best-effort warm of the first non-comment line if absolute/relative
            const firstUriLine = text
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l && !l.startsWith('#'));
            if (firstUriLine) {
              const abs = new URL(firstUriLine, item.url).toString();
              await fetch(abs, {
                method: 'GET',
                signal: controller.signal,
                mode: 'cors',
              }).catch(() => {});
            }
          }
        }
      }
    }
  } catch {
    if (controller.signal.aborted) return null;
  }

  if (controller.signal.aborted) return null;
  const entry: PreloadedNextItem = {
    queueItemId: item.id,
    url: item.url,
    preview,
    firstChunkWarmed,
    preloadedAt: Date.now(),
  };
  activePreload = entry;
  return entry;
}

if (typeof window !== 'undefined') {
  window.addEventListener('velox:session-reset', () => {
    clearPreloadedNextItem();
  });
}
