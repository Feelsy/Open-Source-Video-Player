import { PitchMode } from '../types';

export interface AudioDSPChain {
  context: AudioContext;
  source: MediaElementAudioSourceNode;
  highPass: BiquadFilterNode;
  vocalPresence: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  normCompressor: DynamicsCompressorNode;
  normMakeupGain: GainNode;
  splitter: ChannelSplitterNode;
  merger: ChannelMergerNode;
  stereoLL: GainNode;
  stereoRR: GainNode;
  monoL: GainNode;
  monoR: GainNode;
  monoActive: boolean;
  normActive: boolean;
  gain: GainNode;
  limiter: DynamicsCompressorNode;
  analyser: AnalyserNode;
  wavelengthAnalyser: AnalyserNode;
  timeDomainBuf: Float32Array<ArrayBuffer>;
}

/**
 * Safely probes the host browser's upper HTMLMediaElement.playbackRate ceiling
 * without mutating active playback elements.
 */
export function detectBrowserMaxPlaybackRate(): number {
  const probe = document.createElement('video');
  const candidates = [20, 16, 12, 8, 4];
  for (const rate of candidates) {
    try {
      probe.playbackRate = rate;
      if (Math.abs(probe.playbackRate - rate) < 0.01) {
        return rate;
      }
    } catch {
      // Browser threw NotSupportedError for this rate
    }
  }
  return 4;
}

/**
 * Applies pitch-preservation flags across Chromium, WebKit/Safari, and Gecko.
 */
export function applyPitchPreservation(
  media: HTMLMediaElement,
  preserve: boolean
): void {
  const el = media as HTMLMediaElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  if ('preservesPitch' in el) el.preservesPitch = preserve;
  if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = preserve;
  if ('mozPreservesPitch' in el) el.mozPreservesPitch = preserve;
}

/**
 * Attaches a Web Audio API voice-clarity, mono downmix, loudness normalization,
 * and anti-clipping DSP chain to keep audio balanced at any playback speed.
 */
export function attachAudioDSP(media: HTMLMediaElement): AudioDSPChain | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const context = new AudioCtx();
    const source = context.createMediaElementSource(media);

    // 1. Cut low-end rumble that smears rapid consonant transients
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 95;

    // 2. Vocal formant presence boost (1.8 kHz - 3.2 kHz)
    const vocalPresence = context.createBiquadFilter();
    vocalPresence.type = 'peaking';
    vocalPresence.frequency.value = 2350;
    vocalPresence.Q.value = 1.1;
    vocalPresence.gain.value = 4.5;

    // 3. Soft high-shelf roll-off to tame metallic artifacts above 6.5 kHz
    const deEsser = context.createBiquadFilter();
    deEsser.type = 'highshelf';
    deEsser.frequency.value = 6800;
    deEsser.gain.value = -3.5;

    // 4. Dynamics compressor to level fast syllables smoothly
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.09;

    // 5. Dedicated loudness normalization stage (bypassed cleanly when off)
    const normCompressor = context.createDynamicsCompressor();
    normCompressor.threshold.value = 0;
    normCompressor.knee.value = 0;
    normCompressor.ratio.value = 1;
    normCompressor.attack.value = 0.015;
    normCompressor.release.value = 0.28;

    const normMakeupGain = context.createGain();
    normMakeupGain.gain.value = 1.0;

    // 6. True Stereo / Mono L+R summing matrix (zero-pop crossfade)
    const splitter = context.createChannelSplitter(2);
    const merger = context.createChannelMerger(2);
    const stereoLL = context.createGain();
    const stereoRR = context.createGain();
    const monoL = context.createGain();
    const monoR = context.createGain();
    stereoLL.gain.value = 1;
    stereoRR.gain.value = 1;
    monoL.gain.value = 0;
    monoR.gain.value = 0;

    const gain = context.createGain();
    gain.gain.value = 1.0;

    // 7. Anti-clipping brickwall safety limiter after volume boost & normalization
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 2;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.06;

    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;
    const wavelengthAnalyser = context.createAnalyser();
    wavelengthAnalyser.fftSize = 2048;
    wavelengthAnalyser.smoothingTimeConstant = 0.72;
    const timeDomainBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

    source
      .connect(highPass)
      .connect(vocalPresence)
      .connect(deEsser)
      .connect(compressor)
      .connect(normCompressor)
      .connect(normMakeupGain)
      .connect(splitter);

    // Stereo direct paths
    splitter.connect(stereoLL, 0);
    stereoLL.connect(merger, 0, 0);
    splitter.connect(stereoRR, 1);
    stereoRR.connect(merger, 0, 1);

    // Mono summed paths (0.5 * L + 0.5 * R into both output channels)
    splitter.connect(monoL, 0);
    monoL.connect(merger, 0, 0);
    monoL.connect(merger, 0, 1);
    splitter.connect(monoR, 1);
    monoR.connect(merger, 0, 0);
    monoR.connect(merger, 0, 1);

    merger
      .connect(gain)
      .connect(limiter)
      .connect(analyser)
      .connect(context.destination);

    limiter.connect(wavelengthAnalyser);

    return {
      context,
      source,
      highPass,
      vocalPresence,
      deEsser,
      compressor,
      normCompressor,
      normMakeupGain,
      splitter,
      merger,
      stereoLL,
      stereoRR,
      monoL,
      monoR,
      monoActive: false,
      normActive: false,
      gain,
      limiter,
      analyser,
      wavelengthAnalyser,
      timeDomainBuf,
    };
  } catch {
    return null;
  }
}

export function updateVolumeBoost(
  dsp: AudioDSPChain | null,
  boostPercent: number,
  isMuted: boolean
): void {
  if (!dsp) return;
  const clamped = Math.max(0, Math.min(400, Number.isFinite(boostPercent) ? boostPercent : 100));
  const targetGain = isMuted ? 0 : clamped / 100;
  dsp.gain.gain.setTargetAtTime(targetGain, dsp.context.currentTime, 0.025);
}

export function updateMonoAudio(dsp: AudioDSPChain | null, enabled: boolean): void {
  if (!dsp) return;
  dsp.monoActive = enabled;
  const now = dsp.context.currentTime;
  if (enabled) {
    dsp.stereoLL.gain.setTargetAtTime(0, now, 0.02);
    dsp.stereoRR.gain.setTargetAtTime(0, now, 0.02);
    dsp.monoL.gain.setTargetAtTime(0.5, now, 0.02);
    dsp.monoR.gain.setTargetAtTime(0.5, now, 0.02);
  } else {
    dsp.stereoLL.gain.setTargetAtTime(1, now, 0.02);
    dsp.stereoRR.gain.setTargetAtTime(1, now, 0.02);
    dsp.monoL.gain.setTargetAtTime(0, now, 0.02);
    dsp.monoR.gain.setTargetAtTime(0, now, 0.02);
  }
}

export function updateLoudnessNormalization(dsp: AudioDSPChain | null, enabled: boolean): void {
  if (!dsp) return;
  dsp.normActive = enabled;
  const now = dsp.context.currentTime;
  if (enabled) {
    dsp.normCompressor.threshold.setTargetAtTime(-26, now, 0.04);
    dsp.normCompressor.knee.setTargetAtTime(24, now, 0.04);
    dsp.normCompressor.ratio.setTargetAtTime(6.5, now, 0.04);
    dsp.normCompressor.attack.setTargetAtTime(0.012, now, 0.04);
    dsp.normCompressor.release.setTargetAtTime(0.28, now, 0.04);
    dsp.normMakeupGain.gain.setTargetAtTime(1.65, now, 0.08);
  } else {
    dsp.normCompressor.threshold.setTargetAtTime(0, now, 0.04);
    dsp.normCompressor.knee.setTargetAtTime(0, now, 0.04);
    dsp.normCompressor.ratio.setTargetAtTime(1, now, 0.04);
    dsp.normMakeupGain.gain.setTargetAtTime(1.0, now, 0.05);
  }
}

/**
 * Gently adjusts makeup gain toward a consistent target RMS (~ -16 LUFS equivalent)
 * whenever loudness normalization is enabled.
 */
export function tickLoudnessNormalizer(dsp: AudioDSPChain | null): void {
  if (!dsp || !dsp.normActive || dsp.context.state !== 'running') return;
  dsp.analyser.getFloatTimeDomainData(dsp.timeDomainBuf);
  let sumSq = 0;
  for (let i = 0; i < dsp.timeDomainBuf.length; i++) {
    const s = dsp.timeDomainBuf[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / dsp.timeDomainBuf.length);
  if (rms < 0.004) return; // Ignore silence so noise floor isn't boosted
  const targetRms = 0.16;
  const currentNorm = dsp.normMakeupGain.gain.value || 1;
  const desired = Math.max(0.55, Math.min(2.8, (targetRms / rms) * Math.min(currentNorm, 1.8) * 0.55 + currentNorm * 0.45));
  dsp.normMakeupGain.gain.setTargetAtTime(desired, dsp.context.currentTime, 0.25);
}

export function updateDSPProfile(
  dsp: AudioDSPChain | null,
  mode: PitchMode,
  speed: number,
  clarityBoost: number
): void {
  if (!dsp) return;
  const now = dsp.context.currentTime;

  if (mode === 'raw-rate') {
    dsp.highPass.frequency.setTargetAtTime(20, now, 0.03);
    dsp.vocalPresence.gain.setTargetAtTime(0, now, 0.03);
    dsp.deEsser.gain.setTargetAtTime(0, now, 0.03);
    dsp.compressor.ratio.setTargetAtTime(1.5, now, 0.03);
    return;
  }

  // Dynamically scale vocal formant lift as playback accelerates past 2x
  const speedScale = Math.min(1.6, Math.max(0.8, 0.75 + speed * 0.08));
  const boostDb = mode === 'vocal-boost' ? (clarityBoost / 100) * 6.5 * speedScale : 1.5;
  const deEssDb = speed > 4 ? -5.0 : -2.5;

  dsp.highPass.frequency.setTargetAtTime(mode === 'vocal-boost' ? 115 : 80, now, 0.03);
  dsp.vocalPresence.gain.setTargetAtTime(boostDb, now, 0.03);
  dsp.deEsser.gain.setTargetAtTime(deEssDb, now, 0.03);
  dsp.compressor.ratio.setTargetAtTime(mode === 'vocal-boost' ? 5.5 : 3.2, now, 0.03);
}

/**
 * Generates a 24-second 16-bit PCM WAV Blob containing rhythmic speech-like
 * formant syllables and harmonic markers so users can immediately hear
 * preservesPitch & Web Audio vocal clarity DSP across 0.25x to 20.00x.
 */
export function createSpeechCadenceWavUrl(): string {
  const sampleRate = 22050;
  const durationSec = 24;
  const numSamples = sampleRate * durationSec;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Rhythmic cadence: 2.5 syllables/sec with shifting fundamental + formant harmonics
  const syllableDur = 0.4;
  const fundamentals = [138.59, 146.83, 164.81, 146.83, 130.81, 155.56, 174.61, 146.83];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sylIndex = Math.floor(t / syllableDur);
    const localT = t - sylIndex * syllableDur;
    const f0 = fundamentals[sylIndex % fundamentals.length];

    // Smooth syllable envelope with brief pause
    const env =
      localT < 0.03
        ? localT / 0.03
        : localT < 0.28
          ? 1 - (localT - 0.03) * 0.65
          : localT < 0.34
            ? Math.max(0, 1 - (localT - 0.28) / 0.06) * 0.84
            : 0;

    // Fundamental + 2nd/3rd/5th formant-weighted harmonics
    const w = 2 * Math.PI * f0 * t;
    const wave =
      Math.sin(w) * 0.48 +
      Math.sin(w * 2) * 0.26 +
      Math.sin(w * 3) * 0.14 +
      Math.sin(w * 5) * 0.07;

    // Gentle 1-second timecode tick pulse for ultra-speed rhythm verification
    const secPhase = t - Math.floor(t);
    const tick = secPhase < 0.018 ? Math.sin(2 * Math.PI * 880 * secPhase) * (1 - secPhase / 0.018) * 0.22 : 0;

    const sample = Math.max(-1, Math.min(1, (wave * env * 0.62) + tick));
    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}
