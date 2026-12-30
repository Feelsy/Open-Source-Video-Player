import { VideoQualityTier } from '../types';

export const SITE_QUALITY_MEMORY_KEY = 'velox_site_quality_memory_v1';
const MAX_STORED_SITES = 80;

export interface SiteQualityRecord {
  host: string;
  lastGoodHeight: number;
  lastGoodQualityId: VideoQualityTier;
  lastBitrateBps: number;
  sampleCount: number;
  updatedAt: number;
}

type MemoryStore = Record<string, SiteQualityRecord>;

function normalizeSiteHost(rawUrl: string | undefined | null): string | null {
  if (!rawUrl) return null;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    return host || null;
  } catch {
    return null;
  }
}

export function heightToQualityTier(height: number): VideoQualityTier {
  if (height >= 2000) return '2160';
  if (height >= 1300) return '1440';
  if (height >= 900) return '1080';
  if (height >= 640) return '720';
  if (height >= 420) return '480';
  if (height >= 310) return '360';
  if (height >= 210) return '240';
  if (height > 0) return '144';
  return 'auto';
}

function loadStore(): MemoryStore {
  try {
    const raw = localStorage.getItem(SITE_QUALITY_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as MemoryStore;
  } catch {
    return {};
  }
}

function saveStore(store: MemoryStore): void {
  try {
    const entries = Object.values(store)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_STORED_SITES);
    const trimmed: MemoryStore = {};
    for (const e of entries) trimmed[e.host] = e;
    localStorage.setItem(SITE_QUALITY_MEMORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSiteQualityRecord(rawUrl: string | undefined | null): SiteQualityRecord | null {
  const host = normalizeSiteHost(rawUrl);
  if (!host) return null;
  const store = loadStore();
  return store[host] || null;
}

export function recordSiteQualityObservation(params: {
  url: string;
  height?: number;
  bitrateBps?: number;
}): SiteQualityRecord | null {
  const host = normalizeSiteHost(params.url);
  if (!host) return null;
  const store = loadStore();
  const prev = store[host];
  const validBps =
    typeof params.bitrateBps === 'number' &&
    Number.isFinite(params.bitrateBps) &&
    params.bitrateBps >= 50_000 &&
    params.bitrateBps <= 200_000_000
      ? params.bitrateBps
      : 0;
  const nextBitrateBps =
    validBps > 0
      ? prev && prev.lastBitrateBps > 0
        ? Math.round(prev.lastBitrateBps * 0.65 + validBps * 0.35)
        : Math.round(validBps)
      : prev?.lastBitrateBps || 0;

  const validHeight =
    typeof params.height === 'number' && Number.isFinite(params.height) && params.height > 0
      ? Math.round(params.height)
      : 0;
  const nextHeight = validHeight || prev?.lastGoodHeight || 0;

  const updated: SiteQualityRecord = {
    host,
    lastGoodHeight: nextHeight,
    lastGoodQualityId: nextHeight > 0 ? heightToQualityTier(nextHeight) : prev?.lastGoodQualityId || 'auto',
    lastBitrateBps: nextBitrateBps,
    sampleCount: (prev?.sampleCount || 0) + 1,
    updatedAt: Date.now(),
  };
  store[host] = updated;
  saveStore(store);
  return updated;
}

export function clearSiteQualityMemory(): void {
  try {
    localStorage.removeItem(SITE_QUALITY_MEMORY_KEY);
  } catch {
    // Ignore storage error
  }
}

export function getInitialAbrEstimateBps(params: {
  url: string;
  dataSaverEnabled: boolean;
  fallbackBps?: number;
}): number {
  if (params.dataSaverEnabled) return 400_000;
  const rec = getSiteQualityRecord(params.url);
  if (rec && rec.lastBitrateBps >= 100_000) {
    return Math.min(25_000_000, Math.max(250_000, rec.lastBitrateBps));
  }
  if (typeof navigator !== 'undefined' && 'connection' in navigator) {
    const conn = (navigator as unknown as { connection?: { downlink?: number } }).connection;
    if (conn?.downlink && Number.isFinite(conn.downlink) && conn.downlink > 0) {
      return Math.min(25_000_000, Math.max(300_000, Math.round(conn.downlink * 1_000_000 * 0.75)));
    }
  }
  return params.fallbackBps || 1_800_000;
}

if (typeof window !== 'undefined') {
  window.addEventListener('velox:session-reset', () => {
    clearSiteQualityMemory();
  });
}
