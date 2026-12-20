import { VideoQualityTier } from '../types';

export interface VideoQualityOption {
  id: VideoQualityTier;
  label: string;
  shortLabel: string;
  height: number | null;
  ytQuality: string;
  vimeoQuality: string;
}

export const VIDEO_QUALITY_OPTIONS: VideoQualityOption[] = [
  { id: 'auto', label: 'Auto', shortLabel: 'Auto', height: null, ytQuality: 'default', vimeoQuality: 'auto' },
  { id: '144', label: '144p', shortLabel: '144p', height: 144, ytQuality: 'tiny', vimeoQuality: '240p' },
  { id: '240', label: '240p', shortLabel: '240p', height: 240, ytQuality: 'small', vimeoQuality: '240p' },
  { id: '360', label: '360p', shortLabel: '360p', height: 360, ytQuality: 'medium', vimeoQuality: '360p' },
  { id: '480', label: '480p', shortLabel: '480p', height: 480, ytQuality: 'large', vimeoQuality: '540p' },
  { id: '720', label: '720p HD', shortLabel: '720p', height: 720, ytQuality: 'hd720', vimeoQuality: '720p' },
  { id: '1080', label: '1080p FHD', shortLabel: '1080p', height: 1080, ytQuality: 'hd1080', vimeoQuality: '1080p' },
  { id: '1440', label: '1440p QHD', shortLabel: '1440p', height: 1440, ytQuality: 'hd1440', vimeoQuality: '2k' },
  { id: '2160', label: '4K UHD', shortLabel: '4K', height: 2160, ytQuality: 'hd2160', vimeoQuality: '4k' },
];

const YT_LEVEL_LABELS: Record<string, string> = {
  tiny: '144p',
  small: '240p',
  medium: '360p',
  large: '480p',
  hd720: '720p',
  hd1080: '1080p',
  hd1440: '1440p',
  hd2160: '4K',
  highres: '4K+',
  auto: 'Auto',
  default: 'Auto',
};

const YT_ORDER = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160', 'highres'];

export function fromYouTubeQuality(ytLevel?: string | null): string {
  if (!ytLevel) return 'Auto';
  return YT_LEVEL_LABELS[ytLevel] || ytLevel;
}

export function toYouTubeQuality(
  tier: VideoQualityTier,
  availableLevels?: string[]
): string {
  const opt = VIDEO_QUALITY_OPTIONS.find((o) => o.id === tier);
  const desired = opt?.ytQuality || 'default';
  if (desired === 'default' || !availableLevels || availableLevels.length === 0) {
    return desired;
  }
  if (availableLevels.includes(desired)) return desired;
  if (desired === 'hd2160' && availableLevels.includes('highres')) return 'highres';

  const desiredIdx = YT_ORDER.indexOf(desired);
  if (desiredIdx === -1) return desired;

  let bestMatch = availableLevels[0];
  let bestDist = Infinity;
  for (const level of availableLevels) {
    const idx = YT_ORDER.indexOf(level);
    if (idx === -1) continue;
    const dist = Math.abs(idx - desiredIdx);
    if (dist < bestDist || (dist === bestDist && idx < desiredIdx)) {
      bestDist = dist;
      bestMatch = level;
    }
  }
  return bestMatch;
}

export function toVimeoQuality(tier: VideoQualityTier): string {
  return VIDEO_QUALITY_OPTIONS.find((o) => o.id === tier)?.vimeoQuality || 'auto';
}

export function formatHeightLabel(height: number): string {
  if (!Number.isFinite(height) || height <= 0) return 'Auto';
  if (height >= 2100) return '4K';
  if (height >= 1400) return '1440p';
  return `${Math.round(height)}p`;
}

export function findClosestHlsLevelIndex(
  levels: Array<{ height?: number }>,
  targetHeight: number
): number {
  if (!levels || levels.length === 0) return -1;
  let bestIdx = -1;
  let bestDiff = Infinity;

  levels.forEach((level, idx) => {
    const h = level.height || 0;
    if (h <= 0) return;
    const diff = Math.abs(h - targetHeight);
    if (
      diff < bestDiff ||
      (diff === bestDiff && bestIdx !== -1 && h <= targetHeight && (levels[bestIdx].height || 0) > targetHeight)
    ) {
      bestDiff = diff;
      bestIdx = idx;
    }
  });

  return bestIdx;
}
