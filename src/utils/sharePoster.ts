export interface SharePosterOptions {
  title?: string | null;
  startSec?: number | null;
  speed?: number | null;
  accentHex?: string | null;
  themeBg?: 'dark' | 'light' | null;
}

const HEX_6_RE = /^#?[0-9a-fA-F]{6}$/;

export function normalizePosterAccentHex(raw?: string | null): string {
  const value = (raw ?? '').trim();
  if (!HEX_6_RE.test(value)) return '#00F0FF';
  return value.startsWith('#') ? value.toUpperCase() : `#${value.toUpperCase()}`;
}

export function normalizePosterTitle(raw?: string | null): string {
  const cleaned = (raw ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Velox Shared Video';
  return cleaned.slice(0, 120);
}

export function clampPosterStartSec(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(86400, Math.round(raw)));
}

export function clampPosterSpeed(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.max(0.25, Math.min(20, Math.round(raw * 100) / 100));
}

export function formatPosterTimecode(seconds: number): string {
  const total = clampPosterStartSec(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function buildSharePosterUrl(options: SharePosterOptions): string {
  const title = normalizePosterTitle(options.title);
  const t = clampPosterStartSec(options.startSec);
  const speed = clampPosterSpeed(options.speed);
  const accent = normalizePosterAccentHex(options.accentHex).replace('#', '');
  const bg = options.themeBg === 'light' ? 'light' : 'dark';

  const params = new URLSearchParams();
  params.set('title', title);
  params.set('t', String(t));
  params.set('speed', speed.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'));
  params.set('accent', accent);
  params.set('bg', bg);

  return `/api/share-poster?${params.toString()}`;
}

export function readLiveDocumentAccentHex(fallback = '#00F0FF'): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return normalizePosterAccentHex(fallback);
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue('--vx-accent').trim();
  if (HEX_6_RE.test(value)) {
    return normalizePosterAccentHex(value);
  }
  return normalizePosterAccentHex(fallback);
}

export function readLiveDocumentThemeBg(): 'dark' | 'light' {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('light') ? 'light' : 'dark';
}
