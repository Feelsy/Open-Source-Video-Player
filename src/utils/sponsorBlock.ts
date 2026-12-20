import { SponsorCategory, SponsorSegment } from '../types';

export interface SponsorCategoryMeta {
  id: SponsorCategory;
  label: string;
  shortLabel: string;
  color: string;
}

export const SPONSOR_CATEGORY_META: SponsorCategoryMeta[] = [
  { id: 'sponsor', label: 'Paid Sponsors', shortLabel: 'Sponsor', color: '#00F0FF' },
  { id: 'selfpromo', label: 'Self-Promotion', shortLabel: 'Self-Promo', color: '#FACC15' },
  { id: 'interaction', label: 'Subscribe / Like', shortLabel: 'Interaction', color: '#C084FC' },
  { id: 'intro', label: 'Intro / Intermission', shortLabel: 'Intro', color: '#38BDF8' },
  { id: 'outro', label: 'Outro / Credits', shortLabel: 'Outro', color: '#94A3B8' },
  { id: 'preview', label: 'Preview / Recap', shortLabel: 'Recap', color: '#FB923C' },
  { id: 'filler', label: 'Filler / Tangent', shortLabel: 'Filler', color: '#F472B6' },
  { id: 'music_offtopic', label: 'Non-Music Section', shortLabel: 'Non-Music', color: '#34D399' },
];

export function getSponsorCategoryMeta(cat: SponsorCategory): SponsorCategoryMeta {
  return (
    SPONSOR_CATEGORY_META.find((m) => m.id === cat) || {
      id: cat,
      label: cat,
      shortLabel: cat,
      color: '#00F0FF',
    }
  );
}

export function formatSponsorDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

interface SponsorApiEntry {
  videoID: string;
  segments: Array<{
    UUID: string;
    segment: [number, number];
    category: SponsorCategory;
    actionType?: 'skip' | 'mute' | 'full' | 'poi';
    videoDuration?: number;
  }>;
}

const segmentCache = new Map<string, SponsorSegment[]>();

async function sha256Prefix4(input: string): Promise<string | null> {
  try {
    if (!globalThis.crypto?.subtle) return null;
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes.slice(0, 2))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export async function fetchSponsorSegments(
  videoId: string,
  categories: SponsorCategory[]
): Promise<SponsorSegment[]> {
  const cleanId = videoId.trim();
  if (!cleanId || categories.length === 0) return [];

  const sortedCats = [...categories].sort();
  const cacheKey = `${cleanId}:${sortedCats.join(',')}`;
  const cached = segmentCache.get(cacheKey);
  if (cached) return cached;

  const categoriesJson = encodeURIComponent(JSON.stringify(sortedCats));
  const actionTypesJson = encodeURIComponent(JSON.stringify(['skip', 'mute']));
  const prefix = await sha256Prefix4(cleanId);

  const url = prefix
    ? `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${categoriesJson}&actionTypes=${actionTypesJson}`
    : `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(cleanId)}&categories=${categoriesJson}&actionTypes=${actionTypesJson}`;

  const res = await fetch(url, { method: 'GET' });
  if (res.status === 404) {
    segmentCache.set(cacheKey, []);
    return [];
  }
  if (!res.ok) {
    throw new Error(`SponsorBlock lookup failed (${res.status}).`);
  }

  const raw = (await res.json()) as SponsorApiEntry[] | SponsorApiEntry['segments'];
  let segments: SponsorSegment[] = [];

  if (Array.isArray(raw) && raw.length > 0 && 'videoID' in raw[0]) {
    const match = (raw as SponsorApiEntry[]).find((entry) => entry.videoID === cleanId);
    if (match && Array.isArray(match.segments)) {
      segments = match.segments.map((s) => ({
        UUID: s.UUID,
        segment: s.segment,
        category: s.category,
        actionType: s.actionType || 'skip',
        videoDuration: s.videoDuration || 0,
      }));
    }
  } else if (Array.isArray(raw)) {
    segments = (raw as SponsorApiEntry['segments']).map((s) => ({
      UUID: s.UUID,
      segment: s.segment,
      category: s.category,
      actionType: s.actionType || 'skip',
      videoDuration: s.videoDuration || 0,
    }));
  }

  const valid = segments
    .filter(
      (s) =>
        Array.isArray(s.segment) &&
        s.segment.length === 2 &&
        Number.isFinite(s.segment[0]) &&
        Number.isFinite(s.segment[1]) &&
        s.segment[1] > s.segment[0]
    )
    .sort((a, b) => a.segment[0] - b.segment[0]);

  if (segmentCache.size > 50) {
    const firstKey = segmentCache.keys().next().value;
    if (firstKey) segmentCache.delete(firstKey);
  }
  segmentCache.set(cacheKey, valid);
  return valid;
}
