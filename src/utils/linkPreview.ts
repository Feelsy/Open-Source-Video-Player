import { LinkPreviewData } from '../types';
import {
  detectKnownVideoSite,
  extractTelegramPostInfo,
  extractTikTokUrlInfo,
  extractTwitterTweetInfo,
  parseVideoLink,
} from './videoLinkParser';

const previewCache = new Map<string, LinkPreviewData>();
const inflightRequests = new Map<string, Promise<LinkPreviewData | null>>();

export function getInstantFallbackPreview(rawUrl: string): LinkPreviewData | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const parsed = parseVideoLink(trimmed);
  if ('error' in parsed) return null;

  let hostname = 'video';
  try {
    hostname = new URL(parsed.originalUrl).hostname.replace(/^www\./, '');
  } catch {
    hostname = 'video';
  }

  if (parsed.kind === 'youtube') {
    return {
      url: parsed.originalUrl,
      title: parsed.label,
      channel: 'YouTube',
      durationSec: null,
      durationLabel: '',
      thumbnailUrl: `https://i.ytimg.com/vi/${parsed.videoId}/mqdefault.jpg`,
      kind: 'youtube',
      videoId: parsed.videoId,
    };
  }

  if (parsed.kind === 'vimeo') {
    return {
      url: parsed.originalUrl,
      title: parsed.label,
      channel: 'Vimeo',
      durationSec: null,
      durationLabel: '',
      thumbnailUrl: '',
      kind: 'vimeo',
      videoId: parsed.videoId,
    };
  }

  let channelLabel = hostname;
  try {
    const u = new URL(parsed.originalUrl);
    if (extractTwitterTweetInfo(u)) channelLabel = 'X (Twitter)';
    else if (extractTelegramPostInfo(u)) channelLabel = 'Telegram';
    else if (extractTikTokUrlInfo(u)) channelLabel = 'TikTok';
    else {
      const known = detectKnownVideoSite(u);
      if (known) channelLabel = known.label;
    }
  } catch {
    channelLabel = hostname;
  }

  return {
    url: parsed.originalUrl,
    title: parsed.label,
    channel: channelLabel,
    durationSec: null,
    durationLabel: '',
    thumbnailUrl: '',
    kind: parsed.kind === 'hls' ? 'hls' : parsed.kind === 'direct' ? 'direct' : 'webpage',
  };
}

export function getCachedLinkPreview(rawUrl: string): LinkPreviewData | null {
  return previewCache.get(rawUrl.trim()) || null;
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreviewData | null> {
  const key = rawUrl.trim();
  if (!key) return null;

  const parsed = parseVideoLink(key);
  if ('error' in parsed) return null;

  const cached = previewCache.get(parsed.originalUrl) || previewCache.get(key);
  if (cached) return cached;

  const pending = inflightRequests.get(parsed.originalUrl);
  if (pending) return pending;

  const request = (async () => {
    try {
      const res = await fetch(`/api/link-preview?url=${encodeURIComponent(parsed.originalUrl)}`);
      if (!res.ok) {
        return getInstantFallbackPreview(parsed.originalUrl);
      }
      const data = (await res.json()) as LinkPreviewData;
      if (data && data.url) {
        previewCache.set(parsed.originalUrl, data);
        previewCache.set(key, data);
        return data;
      }
      return getInstantFallbackPreview(parsed.originalUrl);
    } catch {
      return getInstantFallbackPreview(parsed.originalUrl);
    } finally {
      inflightRequests.delete(parsed.originalUrl);
    }
  })();

  inflightRequests.set(parsed.originalUrl, request);
  return request;
}
