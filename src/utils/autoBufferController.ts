import { BufferingPresetId } from '../types';
import { getBufferingPresetSpec } from './bufferingPresets';

export interface AutoBufferPlan {
  maxBufferLength: number;
  maxMaxBufferLength: number;
  maxBufferSize: number;
  startFragPrefetch: boolean;
  startLevel: number;
  modeLabel: string;
  autoAdjusted: boolean;
}

/**
 * Computes HLS buffer depth, starting quality level, and fragment prefetch from
 * measured real-world throughput and recent stall count while strictly respecting
 * the user's selected manual buffering preset as the upper ceiling.
 */
export function computeAutoBufferPlan(params: {
  enabled: boolean;
  presetId: BufferingPresetId;
  dataSaverEnabled: boolean;
  measuredBitrateBps: number;
  recentStallCount: number;
  playbackSpeed: number;
}): AutoBufferPlan {
  const ceiling = getBufferingPresetSpec(params.presetId, params.dataSaverEnabled);
  const ceilingMaxBytes = ceiling.maxBufferSizeMb * 1000 * 1000;

  if (!params.enabled || params.dataSaverEnabled) {
    return {
      maxBufferLength: ceiling.maxBufferLength,
      maxMaxBufferLength: ceiling.maxMaxBufferLength,
      maxBufferSize: ceilingMaxBytes,
      startFragPrefetch: ceiling.startFragPrefetch,
      startLevel: params.dataSaverEnabled || ceiling.id === 'low-data' ? 0 : -1,
      modeLabel: params.dataSaverEnabled ? 'Data Saver Cap' : ceiling.label,
      autoAdjusted: false,
    };
  }

  const bps = Number.isFinite(params.measuredBitrateBps) ? params.measuredBitrateBps : 0;
  const stalls = Math.max(0, Math.round(params.recentStallCount));
  const speed = Math.max(0.25, Math.min(20, params.playbackSpeed || 1));

  // Classify network speed tier
  const isSlowNet = bps > 0 && bps < 1_800_000;
  const isFastNet = bps >= 8_000_000;

  // Target buffer scales up when stalls happen or speed is high, never exceeding manual ceiling
  let desiredBuffer = ceiling.maxBufferLength;
  let desiredPrefetch = ceiling.startFragPrefetch;
  let startLevel = -1;
  let modeLabel = `Auto · ${ceiling.label}`;

  if (stalls >= 2 || isSlowNet) {
    // Give slow or stalling connections deeper cushion (within preset ceiling) and conservative start
    desiredBuffer = Math.min(ceiling.maxMaxBufferLength, Math.max(ceiling.maxBufferLength, 45));
    desiredPrefetch = ceiling.id !== 'low-data';
    startLevel = 0;
    modeLabel = stalls >= 2 ? 'Auto · Stall Cushion' : 'Auto · Slow Net';
  } else if (speed >= 4) {
    // High-speed viewing benefits from deep lookahead & prefetch up to preset ceiling
    desiredBuffer = Math.min(ceiling.maxMaxBufferLength, Math.max(ceiling.maxBufferLength, 60));
    desiredPrefetch = ceiling.id !== 'low-data';
    modeLabel = 'Auto · High-Speed';
  } else if (isFastNet) {
    // Fast network at normal speed starts fast without over-buffering memory
    desiredBuffer = Math.min(ceiling.maxBufferLength, 45);
    desiredPrefetch = true;
    modeLabel = 'Auto · Fast Net';
  }

  // Strictly clamp to manual preset ceiling
  const clampedMaxBuffer = Math.max(8, Math.min(ceiling.maxMaxBufferLength, Math.round(desiredBuffer)));
  const clampedMaxMax = Math.max(clampedMaxBuffer, ceiling.maxMaxBufferLength);

  return {
    maxBufferLength: clampedMaxBuffer,
    maxMaxBufferLength: clampedMaxMax,
    maxBufferSize: ceilingMaxBytes,
    startFragPrefetch: ceiling.id === 'low-data' ? false : desiredPrefetch,
    startLevel,
    modeLabel,
    autoAdjusted: true,
  };
}
