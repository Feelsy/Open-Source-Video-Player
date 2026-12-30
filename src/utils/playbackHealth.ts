import { BufferingPresetId, PlaybackHealthReport } from '../types';
import { BUFFERING_PRESETS } from './bufferingPresets';

export const PLAYBACK_HEALTH_STORAGE_KEY = 'velox_playback_health_reports_v1';
const MAX_HEALTH_REPORTS = 30;

export function loadPlaybackHealthReports(): PlaybackHealthReport[] {
  try {
    const raw = localStorage.getItem(PLAYBACK_HEALTH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_HEALTH_REPORTS) as PlaybackHealthReport[];
  } catch {
    return [];
  }
}

export function savePlaybackHealthReport(report: PlaybackHealthReport): PlaybackHealthReport[] {
  const existing = loadPlaybackHealthReports();
  const next = [report, ...existing.filter((r) => r.id !== report.id)].slice(0, MAX_HEALTH_REPORTS);
  try {
    localStorage.setItem(PLAYBACK_HEALTH_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('velox:health-reports-updated', { detail: next }));
  }
  return next;
}

export function clearPlaybackHealthReports(): void {
  try {
    localStorage.removeItem(PLAYBACK_HEALTH_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('velox:health-reports-updated', { detail: [] }));
  }
}

export function recommendBufferingPreset(params: {
  totalStallMs: number;
  stallCount: number;
  avgSpeed: number;
  durationSec: number;
  avgBitrateBps: number;
  currentPresetId: BufferingPresetId;
}): { presetId: BufferingPresetId; reason: string } {
  const stallSec = params.totalStallMs / 1000;
  const stallRatio = params.durationSec > 10 ? stallSec / params.durationSec : 0;

  if ((params.stallCount >= 3 || stallSec >= 6 || stallRatio >= 0.08) && params.avgSpeed >= 4) {
    return {
      presetId: 'max-preload',
      reason: 'Frequent stalling at high speed — a deeper preload cushion keeps fast playback smooth.',
    };
  }
  if (params.stallCount >= 2 || stallSec >= 3 || stallRatio >= 0.04) {
    return {
      presetId: params.avgSpeed >= 2.5 ? 'smooth-20x' : 'balanced',
      reason:
        params.avgSpeed >= 2.5
          ? 'Detected stalls above 2.5x — Smooth 10x–20x gives more lookahead buffer.'
          : 'Detected noticeable stalling — Balanced builds a safer ahead buffer.',
    };
  }
  if (params.avgSpeed >= 6 && params.currentPresetId === 'low-data') {
    return {
      presetId: 'smooth-20x',
      reason: 'High-speed playback works best with a deeper lookahead preset than Low Data.',
    };
  }
  if (
    params.stallCount === 0 &&
    params.avgBitrateBps > 0 &&
    params.avgBitrateBps < 1_500_000 &&
    params.avgSpeed <= 2
  ) {
    return {
      presetId: 'low-data',
      reason: 'Smooth session on a modest connection — Low Data saves bandwidth with minimal risk.',
    };
  }
  if (params.stallCount === 0 && params.avgSpeed <= 2) {
    return {
      presetId: 'balanced',
      reason: 'Clean playback with zero stalls — Balanced keeps memory light and responsive.',
    };
  }
  return {
    presetId: params.currentPresetId,
    reason: 'Your current buffering preset handled this session smoothly.',
  };
}

export function getPresetLabel(id: BufferingPresetId): string {
  return BUFFERING_PRESETS.find((p) => p.id === id)?.label || id;
}

if (typeof window !== 'undefined') {
  window.addEventListener('velox:session-reset', () => {
    clearPlaybackHealthReports();
  });
}
