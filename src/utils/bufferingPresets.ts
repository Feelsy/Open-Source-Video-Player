import { BufferingPresetId, VideoQualityTier } from '../types';

export interface BufferingPresetSpec {
  id: BufferingPresetId;
  label: string;
  summary: string;
  maxBufferLength: number;
  maxMaxBufferLength: number;
  maxBufferSizeMb: number;
  startFragPrefetch: boolean;
  preloadAttr: 'metadata' | 'auto';
}

export const BUFFERING_PRESETS: BufferingPresetSpec[] = [
  {
    id: 'low-data',
    label: 'Low Data',
    summary: 'Minimal 8s ahead buffer and metadata-only preload to conserve mobile bandwidth.',
    maxBufferLength: 8,
    maxMaxBufferLength: 15,
    maxBufferSizeMb: 12,
    startFragPrefetch: false,
    preloadAttr: 'metadata',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    summary: 'Standard 30s buffer depth suited for 1x–6x everyday viewing.',
    maxBufferLength: 30,
    maxMaxBufferLength: 60,
    maxBufferSizeMb: 60,
    startFragPrefetch: false,
    preloadAttr: 'auto',
  },
  {
    id: 'smooth-20x',
    label: 'Smooth 10x–20x',
    summary: '90s pre-buffer and 150 MB cache to prevent stalls during high-speed playback & scrubbing.',
    maxBufferLength: 90,
    maxMaxBufferLength: 180,
    maxBufferSizeMb: 150,
    startFragPrefetch: true,
    preloadAttr: 'auto',
  },
  {
    id: 'max-preload',
    label: 'Max Preload',
    summary: '180s lookahead buffer and 250 MB memory cap for offline-like scrubbing stability.',
    maxBufferLength: 180,
    maxMaxBufferLength: 600,
    maxBufferSizeMb: 250,
    startFragPrefetch: true,
    preloadAttr: 'auto',
  },
];

export const DATA_SAVER_QUALITY_OPTIONS: Array<{ id: VideoQualityTier; label: string }> = [
  { id: '144', label: '144p Ultra-Light' },
  { id: '240', label: '240p Compact' },
  { id: '360', label: '360p Standard Saver' },
  { id: '480', label: '480p SD Saver' },
];

export function getBufferingPresetSpec(
  presetId: BufferingPresetId,
  dataSaverEnabled = false
): BufferingPresetSpec {
  const effectiveId: BufferingPresetId = dataSaverEnabled ? 'low-data' : presetId;
  return BUFFERING_PRESETS.find((p) => p.id === effectiveId) || BUFFERING_PRESETS[1];
}

export function getHlsBufferSettings(
  presetId: BufferingPresetId,
  dataSaverEnabled: boolean
): {
  maxBufferLength: number;
  maxMaxBufferLength: number;
  maxBufferSize: number;
  startFragPrefetch: boolean;
  startLevel: number;
} {
  const spec = getBufferingPresetSpec(presetId, dataSaverEnabled);
  return {
    maxBufferLength: spec.maxBufferLength,
    maxMaxBufferLength: spec.maxMaxBufferLength,
    maxBufferSize: spec.maxBufferSizeMb * 1000 * 1000,
    startFragPrefetch: spec.startFragPrefetch,
    startLevel: dataSaverEnabled || spec.id === 'low-data' ? 0 : -1,
  };
}

export function resolveEffectiveStreamQuality(
  selectedQuality: VideoQualityTier,
  dataSaverEnabled: boolean,
  dataSaverMaxQuality: VideoQualityTier
): VideoQualityTier {
  if (!dataSaverEnabled) return selectedQuality;
  const capNum = Number(dataSaverMaxQuality) || 360;
  if (selectedQuality === 'auto') return dataSaverMaxQuality || '360';
  const selNum = Number(selectedQuality);
  if (Number.isFinite(selNum) && selNum > capNum) {
    return dataSaverMaxQuality || '360';
  }
  return selectedQuality;
}
