import type { Request, Response } from 'express';
import sharp from 'sharp';
import { checkMediaDomainPolicy } from './mediaAuth.ts';

type SafePublicFetchFn = (
  rawUrl: string,
  options: {
    method?: 'GET' | 'HEAD' | 'POST';
    headers?: Record<string, string>;
    timeoutMs: number;
    maxRedirects?: number;
  }
) => Promise<{ response: globalThis.Response; finalUrl: URL }>;

const ALLOWED_WIDTHS = [120, 160, 240, 320, 480, 640, 960];
const MAX_SOURCE_IMAGE_BYTES = 6 * 1024 * 1024;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 250;
const CACHE_MAX_TOTAL_BYTES = 40 * 1024 * 1024;

interface CachedImage {
  buffer: Buffer;
  contentType: string;
  cachedAt: number;
}

const imageCache = new Map<string, CachedImage>();
let imageCacheBytes = 0;

function evictExpiredAndOverflow(incomingBytes: number) {
  const now = Date.now();
  for (const [k, entry] of imageCache.entries()) {
    if (now - entry.cachedAt > CACHE_TTL_MS) {
      imageCacheBytes -= entry.buffer.byteLength;
      imageCache.delete(k);
    }
  }
  while (
    imageCache.size >= CACHE_MAX_ENTRIES ||
    imageCacheBytes + incomingBytes > CACHE_MAX_TOTAL_BYTES
  ) {
    const oldestKey = imageCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = imageCache.get(oldestKey);
    if (oldest) imageCacheBytes -= oldest.buffer.byteLength;
    imageCache.delete(oldestKey);
  }
}

function snapWidth(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 320;
  for (const w of ALLOWED_WIDTHS) {
    if (num <= w) return w;
  }
  return ALLOWED_WIDTHS[ALLOWED_WIDTHS.length - 1];
}

function chooseOutputFormat(
  reqFormat: unknown,
  acceptHeader: string
): 'avif' | 'webp' | 'jpeg' {
  const explicit = String(reqFormat || '').toLowerCase();
  if (explicit === 'avif') return 'avif';
  if (explicit === 'webp') return 'webp';
  if (explicit === 'jpeg' || explicit === 'jpg') return 'jpeg';
  const accept = acceptHeader.toLowerCase();
  if (accept.includes('image/avif')) return 'avif';
  if (accept.includes('image/webp')) return 'webp';
  return 'jpeg';
}

function isRasterMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return true;
  }
  // GIF
  if (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return true;
  }
  // WebP (RIFF....WEBP)
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  // AVIF / HEIF (....ftypavif / ftypavis / ftypmif1)
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1' || brand === 'heic') {
      return true;
    }
  }
  return false;
}

const SAFE_IMAGE_CT = /^image\/(jpeg|jpg|png|webp|avif|gif)\b/i;

async function readBoundedBuffer(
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

export function createImageOptimizerHandler(safePublicFetch: SafePublicFetchFn) {
  return async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Provide a valid image URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Only http:// and https:// images are allowed.' });
      return;
    }

    const policy = checkMediaDomainPolicy(parsed.hostname);
    if (!policy.ok) {
      res.status(403).json({ error: policy.error });
      return;
    }

    const width = snapWidth(req.query.w);
    const format = chooseOutputFormat(req.query.f, String(req.headers.accept || ''));
    const cacheKey = `${parsed.toString()}|w=${width}|f=${format}`;

    const cached = imageCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt <= CACHE_TTL_MS) {
      // Touch LRU position
      imageCache.delete(cacheKey);
      imageCache.set(cacheKey, cached);
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.setHeader('Vary', 'Accept');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Velox-Image-Cache', 'HIT');
      res.status(200).send(cached.buffer);
      return;
    }

    try {
      const { response } = await safePublicFetch(parsed.toString(), {
        method: 'GET',
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5',
          'User-Agent': 'VeloxImageService/1.0',
        },
        timeoutMs: 8000,
        maxRedirects: 4,
      });

      if (!response.ok) {
        res.status(response.status >= 400 && response.status < 600 ? response.status : 502).end();
        return;
      }

      const upstreamCt = (response.headers.get('content-type') || '').trim();
      if (upstreamCt && !SAFE_IMAGE_CT.test(upstreamCt)) {
        res.status(415).json({ error: 'Remote resource is not a supported raster image.' });
        return;
      }

      const sourceBuf = await readBoundedBuffer(response, MAX_SOURCE_IMAGE_BYTES);
      if (!sourceBuf || !isRasterMagicBytes(sourceBuf)) {
        res.status(415).json({ error: 'Invalid or oversized image response.' });
        return;
      }

      let outBuf: Buffer = sourceBuf;
      let outCt = upstreamCt.split(';')[0] || 'image/jpeg';

      try {
        let pipeline = sharp(sourceBuf, {
          failOn: 'none',
          limitInputPixels: 36_000_000,
          animated: false,
        })
          .rotate()
          .resize({
            width,
            withoutEnlargement: true,
            fit: 'inside',
          });

        if (format === 'avif') {
          pipeline = pipeline.avif({ quality: 52, effort: 2 });
          outCt = 'image/avif';
        } else if (format === 'webp') {
          pipeline = pipeline.webp({ quality: 76, effort: 3 });
          outCt = 'image/webp';
        } else {
          pipeline = pipeline.jpeg({ quality: 78, mozjpeg: true });
          outCt = 'image/jpeg';
        }

        const transformed = await pipeline.toBuffer();
        if (transformed.byteLength > 0 && transformed.byteLength <= MAX_SOURCE_IMAGE_BYTES) {
          outBuf = transformed;
        }
      } catch {
        // Safe raster fallback when sharp cannot decode an edge-case image
        outBuf = sourceBuf;
        outCt = SAFE_IMAGE_CT.test(upstreamCt) ? upstreamCt.split(';')[0] : 'image/jpeg';
      }

      evictExpiredAndOverflow(outBuf.byteLength);
      if (outBuf.byteLength <= CACHE_MAX_TOTAL_BYTES / 4) {
        imageCache.set(cacheKey, {
          buffer: outBuf,
          contentType: outCt,
          cachedAt: Date.now(),
        });
        imageCacheBytes += outBuf.byteLength;
      }

      res.setHeader('Content-Type', outCt);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.setHeader('Vary', 'Accept');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Velox-Image-Cache', 'MISS');
      res.status(200).send(outBuf);
    } catch {
      res.status(502).json({ error: 'Unable to fetch thumbnail image.' });
    }
  };
}
