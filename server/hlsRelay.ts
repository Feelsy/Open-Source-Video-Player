import type { Response } from 'express';
import {
  AuthenticatedMediaRequest,
  checkMediaDomainPolicy,
  checkMediaQuota,
  issueMediaTicket,
} from './mediaAuth.ts';

type SafePublicFetchFn = (
  rawUrl: string,
  options: {
    method?: 'GET' | 'HEAD' | 'POST';
    headers?: Record<string, string>;
    timeoutMs: number;
    maxRedirects?: number;
  }
) => Promise<{ response: globalThis.Response; finalUrl: URL }>;

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const MAX_SEGMENT_BYTES = 24 * 1024 * 1024;
const SEGMENT_CACHE_TTL_MS = 3 * 60 * 1000;
const SEGMENT_CACHE_MAX_ENTRIES = 60;
const SEGMENT_CACHE_MAX_BYTES = 48 * 1024 * 1024;

interface CachedSegment {
  buffer: Buffer;
  contentType: string;
  cachedAt: number;
}

const segmentCache = new Map<string, CachedSegment>();
let segmentCacheBytes = 0;

function pruneSegmentCache(incomingBytes: number) {
  const now = Date.now();
  for (const [k, entry] of segmentCache.entries()) {
    if (now - entry.cachedAt > SEGMENT_CACHE_TTL_MS) {
      segmentCacheBytes -= entry.buffer.byteLength;
      segmentCache.delete(k);
    }
  }
  while (
    segmentCache.size >= SEGMENT_CACHE_MAX_ENTRIES ||
    segmentCacheBytes + incomingBytes > SEGMENT_CACHE_MAX_BYTES
  ) {
    const oldestKey = segmentCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = segmentCache.get(oldestKey);
    if (oldest) segmentCacheBytes -= oldest.buffer.byteLength;
    segmentCache.delete(oldestKey);
  }
}

function resolveSafeHttpUrl(candidate: string, baseUrl: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  // Block non-http(s) schemes explicitly
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    if (!checkMediaDomainPolicy(resolved.hostname).ok) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function looksLikePlaylist(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return /\.m3u8?$/i.test(u.pathname) || /format=m3u8|m3u8/i.test(u.search);
  } catch {
    return /\.m3u8?/i.test(urlStr);
  }
}

function buildRelayLink(
  kind: 'playlist' | 'segment',
  targetUrl: string,
  uid: string,
  authTime?: number
): string {
  const { ticket } = issueMediaTicket(uid, targetUrl, 'hls-relay', authTime);
  return `/api/hls-relay/${kind}?url=${encodeURIComponent(targetUrl)}&ticket=${encodeURIComponent(
    ticket
  )}`;
}

export function rewriteHlsPlaylistContent(params: {
  playlistText: string;
  baseUrl: string;
  uid: string;
  authTime?: number;
}): string {
  const { playlistText, baseUrl, uid, authTime } = params;
  const lines = playlistText.split(/\r?\n/);
  const out: string[] = [];
  let nextLineIsVariantPlaylist = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      out.push('');
      continue;
    }

    if (line.startsWith('#')) {
      if (line.startsWith('#EXT-X-STREAM-INF')) {
        nextLineIsVariantPlaylist = true;
        out.push(line);
        continue;
      }
      // Rewrite URI="..." attributes inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.
      if (line.includes('URI="')) {
        const isMediaTag =
          line.startsWith('#EXT-X-MEDIA') || line.startsWith('#EXT-X-I-FRAME-STREAM-INF');
        const rewritten = line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
          const safeAbs = resolveSafeHttpUrl(rawUri, baseUrl);
          if (!safeAbs) return 'URI=""';
          const kind: 'playlist' | 'segment' =
            isMediaTag || looksLikePlaylist(safeAbs) ? 'playlist' : 'segment';
          return `URI="${buildRelayLink(kind, safeAbs, uid, authTime)}"`;
        });
        out.push(rewritten);
        continue;
      }
      out.push(line);
      continue;
    }

    const safeAbs = resolveSafeHttpUrl(line, baseUrl);
    if (!safeAbs) {
      nextLineIsVariantPlaylist = false;
      continue;
    }
    const kind: 'playlist' | 'segment' =
      nextLineIsVariantPlaylist || looksLikePlaylist(safeAbs) ? 'playlist' : 'segment';
    nextLineIsVariantPlaylist = false;
    out.push(buildRelayLink(kind, safeAbs, uid, authTime));
  }

  return out.join('\n');
}

async function readBoundedResponse(
  res: globalThis.Response,
  maxBytes: number
): Promise<Buffer | null> {
  const clHeader = res.headers.get('content-length');
  if (clHeader) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) return null;
  }
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function createHlsRelayHandlers(safePublicFetch: SafePublicFetchFn) {
  const handlePlaylist = async (req: AuthenticatedMediaRequest, res: Response) => {
    const uid = req.mediaUser?.uid || '';
    const authTime = req.mediaUser?.authTime;
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';

    if (!uid || !rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Valid playlist URL and sign-in are required.' });
      return;
    }

    const quota = checkMediaQuota(uid, 'hls-relay');
    if (!quota.ok) {
      res.status(429).json({ error: quota.error });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid HLS playlist URL.' });
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Only http:// and https:// playlists are supported.' });
      return;
    }
    const policy = checkMediaDomainPolicy(parsed.hostname);
    if (!policy.ok) {
      res.status(403).json({ error: policy.error });
      return;
    }

    try {
      const { response, finalUrl } = await safePublicFetch(parsed.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, text/plain, */*',
          'User-Agent': 'VeloxHlsRelay/1.0',
        },
        timeoutMs: 12_000,
        maxRedirects: 5,
      });

      if (!response.ok) {
        res.status(response.status >= 400 && response.status < 600 ? response.status : 502).json({
          error: `Remote HLS playlist returned HTTP ${response.status}.`,
        });
        return;
      }

      const buf = await readBoundedResponse(response, MAX_PLAYLIST_BYTES);
      if (!buf) {
        res.status(413).json({ error: 'HLS playlist exceeded the maximum allowed size.' });
        return;
      }

      const text = buf.toString('utf8');
      if (!text.includes('#EXTM3U')) {
        res.status(415).json({ error: 'Remote URL did not return a valid HLS playlist.' });
        return;
      }

      const rewritten = rewriteHlsPlaylistContent({
        playlistText: text,
        baseUrl: finalUrl ? finalUrl.toString() : parsed.toString(),
        uid,
        authTime,
      });

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(rewritten);
    } catch {
      res.status(502).json({ error: 'HLS relay could not reach that playlist.' });
    }
  };

  const handleSegment = async (req: AuthenticatedMediaRequest, res: Response) => {
    const uid = req.mediaUser?.uid || '';
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';

    if (!uid || !rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Valid segment URL and sign-in are required.' });
      return;
    }

    const quota = checkMediaQuota(uid, 'hls-relay');
    if (!quota.ok) {
      res.status(429).json({ error: quota.error });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid HLS segment URL.' });
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Only http:// and https:// segments are supported.' });
      return;
    }
    const policy = checkMediaDomainPolicy(parsed.hostname);
    if (!policy.ok) {
      res.status(403).json({ error: policy.error });
      return;
    }

    const cacheKey = parsed.toString();
    const cached = segmentCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt <= SEGMENT_CACHE_TTL_MS) {
      segmentCache.delete(cacheKey);
      segmentCache.set(cacheKey, cached);
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'private, max-age=180');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Velox-Relay-Cache', 'HIT');
      res.status(200).send(cached.buffer);
      return;
    }

    try {
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const { response } = await safePublicFetch(parsed.toString(), {
        method: 'GET',
        headers: {
          Accept: '*/*',
          'User-Agent': 'VeloxHlsRelay/1.0',
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
        timeoutMs: 15_000,
        maxRedirects: 5,
      });

      if (!response.ok) {
        res.status(response.status >= 400 && response.status < 600 ? response.status : 502).end();
        return;
      }

      const buf = await readBoundedResponse(response, MAX_SEGMENT_BYTES);
      if (!buf) {
        res.status(413).json({ error: 'HLS segment exceeded maximum relay size.' });
        return;
      }

      const rawCt = (response.headers.get('content-type') || 'video/mp2t')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const isAllowedSegmentCt =
        rawCt.startsWith('video/') ||
        rawCt.startsWith('audio/') ||
        rawCt === 'application/octet-stream' ||
        rawCt === 'binary/octet-stream' ||
        rawCt === 'application/vnd.apple.mpegurl' ||
        rawCt === 'application/x-mpegurl' ||
        rawCt === 'application/mp4' ||
        rawCt === 'application/dash+xml';
      if (!isAllowedSegmentCt) {
        res.status(415).json({ error: 'Upstream HLS segment returned an unsupported content type.' });
        return;
      }
      const ct = rawCt;
      if (!rangeHeader && response.status === 200 && buf.byteLength <= SEGMENT_CACHE_MAX_BYTES / 3) {
        pruneSegmentCache(buf.byteLength);
        segmentCache.set(cacheKey, {
          buffer: buf,
          contentType: ct,
          cachedAt: Date.now(),
        });
        segmentCacheBytes += buf.byteLength;
      }

      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'private, max-age=180');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Velox-Relay-Cache', 'MISS');
      res.status(response.status === 206 ? 206 : 200).send(buf);
    } catch {
      res.status(502).json({ error: 'HLS relay could not load media segment.' });
    }
  };

  return { handlePlaylist, handleSegment };
}
