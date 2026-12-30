import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const COMPRESSIBLE_CT =
  /^(text\/|application\/javascript|application\/json|application\/xml|application\/manifest\+json|image\/svg\+xml)/i;

const COMPRESSIBLE_EXT_CT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const SKIP_PATH_PREFIXES = [
  '/api/proxy-stream',
  '/api/proxy-download',
  '/api/hls-relay/segment',
  '/api/image-proxy',
  '/api/media/encode-clip',
  '/api/watch-room/events',
];

const MIN_COMPRESS_BYTES = 1024;
const MAX_STATIC_CACHE_BYTES = 32 * 1024 * 1024;

interface StaticCompressedEntry {
  br?: Buffer;
  gzip?: Buffer;
  raw: Buffer;
  contentType: string;
  mtimeMs: number;
}

const staticAssetCache = new Map<string, StaticCompressedEntry>();
let staticAssetCacheBytes = 0;

function chooseEncoding(req: Request): 'br' | 'gzip' | null {
  const accept = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (accept.includes('br')) return 'br';
  if (accept.includes('gzip')) return 'gzip';
  return null;
}

function compressBuffer(raw: Buffer, encoding: 'br' | 'gzip'): Buffer {
  if (encoding === 'br') {
    return zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
      },
    });
  }
  return zlib.gzipSync(raw, { level: 6 });
}

/**
 * Sets immutable 1-year caching for hashed build bundles (/assets/*) and safe
 * revalidation for HTML shell and service worker files.
 */
export function applyStaticCacheHeaders(res: Response, filePath: string): void {
  const normalized = filePath.replace(/\\/g, '/');
  if (/\/assets\/(v|c|a)-[A-Za-z0-9_-]+\.(js|mjs|css|woff2?|png|svg|webp|avif)$/i.test(normalized)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }
  if (/(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest)$/i.test(normalized)) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
}

/**
 * Zero-dependency Brotli/Gzip response compression for JSON/text API responses.
 */
export function createResponseCompressionMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (SKIP_PATH_PREFIXES.some((p) => req.path.startsWith(p))) {
      next();
      return;
    }
    const encoding = chooseEncoding(req);
    if (!encoding) {
      next();
      return;
    }

    const origSend = res.send.bind(res);
    res.send = ((body?: unknown) => {
      if (
        res.headersSent ||
        res.getHeader('Content-Encoding') ||
        req.method === 'HEAD'
      ) {
        return origSend(body);
      }

      let rawBuf: Buffer | null = null;
      if (Buffer.isBuffer(body)) {
        rawBuf = body;
      } else if (typeof body === 'string') {
        rawBuf = Buffer.from(body, 'utf8');
      } else if (body && typeof body === 'object') {
        const json = JSON.stringify(body);
        rawBuf = Buffer.from(json, 'utf8');
        if (!res.getHeader('Content-Type')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
      }

      const ct = String(res.getHeader('Content-Type') || '');
      if (!rawBuf || rawBuf.byteLength < MIN_COMPRESS_BYTES || !COMPRESSIBLE_CT.test(ct)) {
        return origSend(body);
      }

      try {
        const compressed = compressBuffer(rawBuf, encoding);
        if (compressed.byteLength >= rawBuf.byteLength) {
          return origSend(body);
        }
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.byteLength));
        return origSend(compressed);
      } catch {
        return origSend(body);
      }
    }) as typeof res.send;

    next();
  };
}

/**
 * Serves built static HTML, JS, CSS, JSON, and SVG files from distDir with
 * cached Brotli/Gzip compression and long-term immutable caching for hashed bundles.
 */
export function createCompressedStaticMiddleware(distDir: string) {
  const resolvedRoot = path.resolve(distDir);
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }

    const reqRel = decodeURIComponent(req.path === '/' ? '/index.html' : req.path);
    const candidate = path.resolve(resolvedRoot, '.' + reqRel);
    // Strict trailing-separator confinement check against path traversal
    if (!candidate.startsWith(resolvedRoot + path.sep)) {
      next();
      return;
    }
    const baseName = path.basename(candidate);
    if (baseName.startsWith('.')) {
      next();
      return;
    }

    const ext = path.extname(candidate).toLowerCase();
    const contentType = COMPRESSIBLE_EXT_CT[ext];
    if (!contentType) {
      next();
      return;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(candidate);
      if (!stat.isFile()) {
        next();
        return;
      }
    } catch {
      next();
      return;
    }

    const encoding = chooseEncoding(req);
    let entry = staticAssetCache.get(candidate);
    if (!entry || entry.mtimeMs !== stat.mtimeMs) {
      try {
        const raw = fs.readFileSync(candidate);
        entry = { raw, contentType, mtimeMs: stat.mtimeMs };
        if (staticAssetCacheBytes + raw.byteLength > MAX_STATIC_CACHE_BYTES) {
          staticAssetCache.clear();
          staticAssetCacheBytes = 0;
        }
        staticAssetCache.set(candidate, entry);
        staticAssetCacheBytes += raw.byteLength;
      } catch {
        next();
        return;
      }
    }

    applyStaticCacheHeaders(res, candidate);
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Vary', 'Accept-Encoding');

    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }

    if (encoding && entry.raw.byteLength >= MIN_COMPRESS_BYTES) {
      let compressed = encoding === 'br' ? entry.br : entry.gzip;
      if (!compressed) {
        try {
          const out = compressBuffer(entry.raw, encoding);
          if (out.byteLength < entry.raw.byteLength) {
            compressed = out;
            if (encoding === 'br') entry.br = out;
            else entry.gzip = out;
            staticAssetCacheBytes += out.byteLength;
          }
        } catch {
          compressed = undefined;
        }
      }
      if (compressed) {
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', String(compressed.byteLength));
        res.status(200).end(compressed);
        return;
      }
    }

    res.setHeader('Content-Length', String(entry.raw.byteLength));
    res.status(200).end(entry.raw);
  };
}
