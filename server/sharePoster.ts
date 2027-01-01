import type { Request, Response } from 'express';
import sharp from 'sharp';
import {
  clampPosterSpeed,
  clampPosterStartSec,
  formatPosterTimecode,
  normalizePosterAccentHex,
  normalizePosterTitle,
} from '../src/utils/sharePoster.ts';

export const SHARE_POSTER_WIDTH = 1200;
export const SHARE_POSTER_HEIGHT = 630;
const MAX_CACHE_ENTRIES = 60;

const posterCache = new Map<string, Buffer>();

export function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapTitleTwoLines(title: string, maxCharsPerLine = 32): [string, string | null] {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Velox Shared Video', null];

  const line1Parts: string[] = [];
  const line2Parts: string[] = [];

  for (const word of words) {
    const candidate1 = [...line1Parts, word].join(' ');
    if (line2Parts.length === 0 && (line1Parts.length === 0 || candidate1.length <= maxCharsPerLine)) {
      line1Parts.push(word);
      continue;
    }
    const candidate2 = [...line2Parts, word].join(' ');
    if (candidate2.length <= maxCharsPerLine) {
      line2Parts.push(word);
    } else {
      const trimmed = candidate2.slice(0, Math.max(1, maxCharsPerLine - 1)).trimEnd();
      line2Parts.length = 0;
      line2Parts.push(`${trimmed}\u2026`);
      break;
    }
  }

  let l1 = line1Parts.join(' ');
  if (l1.length > maxCharsPerLine + 2) {
    l1 = `${l1.slice(0, maxCharsPerLine).trimEnd()}\u2026`;
  }
  const l2 = line2Parts.length > 0 ? line2Parts.join(' ') : null;
  return [l1, l2];
}

export interface ParsedPosterParams {
  title: string;
  startSec: number;
  speed: number;
  accentHex: string;
  themeBg: 'dark' | 'light';
}

export function parseSharePosterParams(query: Record<string, unknown>): ParsedPosterParams {
  const rawTitle = typeof query.title === 'string' ? query.title : '';
  const rawT = typeof query.t === 'string' ? Number(query.t) : 0;
  const rawSpeed = typeof query.speed === 'string' ? Number(query.speed) : 1;
  const rawAccent = typeof query.accent === 'string' ? query.accent : '#00F0FF';
  const rawBg = typeof query.bg === 'string' ? query.bg.toLowerCase() : 'dark';

  return {
    title: normalizePosterTitle(rawTitle),
    startSec: clampPosterStartSec(rawT),
    speed: clampPosterSpeed(rawSpeed),
    accentHex: normalizePosterAccentHex(rawAccent),
    themeBg: rawBg === 'light' ? 'light' : 'dark',
  };
}

export function buildSharePosterSvg(params: ParsedPosterParams): string {
  const isLight = params.themeBg === 'light';
  const bg = isLight ? '#F5F7FA' : '#07080D';
  const surface = isLight ? '#FFFFFF' : '#0D111C';
  const border = isLight ? '#CBD5E1' : '#23304C';
  const ink = isLight ? '#0F172A' : '#E6F1FF';
  const muted = isLight ? '#475569' : '#8A9BB8';
  const accent = escapeXml(params.accentHex);

  const [line1, line2] = wrapTitleTwoLines(params.title, 30);
  const safeLine1 = escapeXml(line1);
  const safeLine2 = line2 ? escapeXml(line2) : null;
  const timecode = escapeXml(formatPosterTimecode(params.startSec));
  const speedText = escapeXml(
    `${params.speed.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}x`
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SHARE_POSTER_WIDTH}" height="${SHARE_POSTER_HEIGHT}" viewBox="0 0 ${SHARE_POSTER_WIDTH} ${SHARE_POSTER_HEIGHT}">
  <defs>
    <radialGradient id="vxGlow" cx="88%" cy="14%" r="60%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="${isLight ? '0.14' : '0.22'}" />
      <stop offset="100%" stop-color="${bg}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="vxAccentBar" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="1" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.2" />
    </linearGradient>
  </defs>

  <rect width="${SHARE_POSTER_WIDTH}" height="${SHARE_POSTER_HEIGHT}" fill="${bg}" />
  <rect width="${SHARE_POSTER_WIDTH}" height="${SHARE_POSTER_HEIGHT}" fill="url(#vxGlow)" />

  <rect x="48" y="48" width="1104" height="534" rx="28" fill="${surface}" stroke="${border}" stroke-width="2" />
  <rect x="48" y="48" width="1104" height="6" rx="3" fill="url(#vxAccentBar)" />

  <!-- Unified Geometric Play-Chevron Brand Mark -->
  <g transform="translate(104, 108)">
    <rect width="68" height="68" rx="18" fill="${bg}" stroke="${accent}" stroke-width="2.5" />
    <path d="M23 19L43 34L23 49V39.5L30.5 34L23 28.5V19Z" fill="${accent}" />
    <path d="M37 24.5L49 34L37 43.5V37.2L41.2 34L37 30.8V24.5Z" fill="${accent}" fill-opacity="0.62" />
    <text x="88" y="44" font-family="'Space Grotesk', 'Segoe UI', Arial, sans-serif" font-size="30" font-weight="700" letter-spacing="5" fill="${ink}">VELOX</text>
  </g>

  <!-- Video Title (max 2 lines) -->
  <text x="104" y="292" font-family="'Space Grotesk', 'Segoe UI', Arial, sans-serif" font-size="58" font-weight="700" fill="${ink}">${safeLine1}</text>
  ${
    safeLine2
      ? `<text x="104" y="366" font-family="'Space Grotesk', 'Segoe UI', Arial, sans-serif" font-size="58" font-weight="700" fill="${ink}">${safeLine2}</text>`
      : ''
  }

  <!-- Divider -->
  <line x1="104" y1="436" x2="1096" y2="436" stroke="${border}" stroke-width="1.5" />

  <!-- Start Time & Speed -->
  <g transform="translate(104, 488)">
    <text x="0" y="0" font-family="'JetBrains Mono', monospace" font-size="18" letter-spacing="2" fill="${muted}">START TIME</text>
    <text x="0" y="42" font-family="'JetBrains Mono', monospace" font-size="38" font-weight="700" fill="${accent}">${timecode}</text>

    <text x="276" y="0" font-family="'JetBrains Mono', monospace" font-size="18" letter-spacing="2" fill="${muted}">PLAYBACK SPEED</text>
    <text x="276" y="42" font-family="'JetBrains Mono', monospace" font-size="38" font-weight="700" fill="${ink}">${speedText}</text>

    <text x="992" y="36" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="20" letter-spacing="1.5" fill="${muted}">SHARED VIDEO LINK</text>
  </g>
</svg>`;
}

export async function renderSharePosterPng(params: ParsedPosterParams): Promise<Buffer> {
  const cacheKey = `${params.themeBg}|${params.accentHex}|${params.startSec}|${params.speed}|${params.title}`;
  const cached = posterCache.get(cacheKey);
  if (cached) {
    // Refresh LRU position
    posterCache.delete(cacheKey);
    posterCache.set(cacheKey, cached);
    return cached;
  }

  const svg = buildSharePosterSvg(params);
  const pngBuffer = await sharp(Buffer.from(svg, 'utf8'))
    .png({ compressionLevel: 8 })
    .toBuffer();

  if (posterCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = posterCache.keys().next().value;
    if (oldestKey !== undefined) posterCache.delete(oldestKey);
  }
  posterCache.set(cacheKey, pngBuffer);
  return pngBuffer;
}

export async function handleSharePosterRequest(req: Request, res: Response): Promise<void> {
  try {
    const params = parseSharePosterParams(req.query as Record<string, unknown>);
    const png = await renderSharePosterPng(params);
    res.status(200);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'Unable to render share preview image.' });
  }
}

export function injectBrandedShareOgMeta(
  html: string,
  reqOrigin: string,
  query: Record<string, unknown>
): string {
  const hasShareHint =
    typeof query.vxshare === 'string' ||
    (typeof query.vtitle === 'string' && query.vtitle.trim().length > 0);
  if (!hasShareHint) return html;

  const title = normalizePosterTitle(typeof query.vtitle === 'string' ? query.vtitle : '');
  const t = clampPosterStartSec(typeof query.vt === 'string' ? Number(query.vt) : 0);
  const speed = clampPosterSpeed(typeof query.vs === 'string' ? Number(query.vs) : 1);
  const accent = normalizePosterAccentHex(typeof query.va === 'string' ? query.va : '#00F0FF').replace('#', '');
  const bg = typeof query.vbg === 'string' && query.vbg.toLowerCase() === 'light' ? 'light' : 'dark';

  const posterParams = new URLSearchParams({
    title,
    t: String(t),
    speed: speed.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'),
    accent,
    bg,
  });

  const safeOrigin = /^https?:\/\/[A-Za-z0-9.:-]+$/i.test(reqOrigin) ? reqOrigin : '';
  const imageUrl = `${safeOrigin}/api/share-poster?${posterParams.toString()}`;
  const desc = `Watch "${title}" in Velox starting at ${formatPosterTimecode(t)} at ${speed
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1')}x speed.`;

  const eTitle = escapeXml(title);
  const eDesc = escapeXml(desc);
  const eImage = escapeXml(imageUrl);

  const injectedTags = [
    `<meta property="og:title" content="${eTitle}" />`,
    `<meta property="og:description" content="${eDesc}" />`,
    `<meta property="og:image" content="${eImage}" />`,
    `<meta property="og:image:width" content="${SHARE_POSTER_WIDTH}" />`,
    `<meta property="og:image:height" content="${SHARE_POSTER_HEIGHT}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${eTitle}" />`,
    `<meta name="twitter:description" content="${eDesc}" />`,
    `<meta name="twitter:image" content="${eImage}" />`,
  ].join('\n    ');

  let updated = html
    .replace(/<meta\s+property=["']og:title["'][^>]*>/i, '')
    .replace(/<meta\s+property=["']og:description["'][^>]*>/i, '')
    .replace(/<meta\s+property=["']og:image["'][^>]*>/i, '')
    .replace(/<meta\s+name=["']twitter:card["'][^>]*>/i, '')
    .replace(/<meta\s+name=["']twitter:title["'][^>]*>/i, '')
    .replace(/<meta\s+name=["']twitter:description["'][^>]*>/i, '')
    .replace(/<meta\s+name=["']twitter:image["'][^>]*>/i, '');

  updated = updated.replace('</head>', `    ${injectedTags}\n  </head>`);
  return updated;
}
