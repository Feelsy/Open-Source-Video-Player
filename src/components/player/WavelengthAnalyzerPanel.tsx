import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Download,
  FolderOpen,
  Pause,
  Play,
  Snowflake,
  X,
  ZoomIn,
} from 'lucide-react';
import { AudioDSPChain } from '../../utils/speedEngine';

type WavelengthViewMode = 'both' | 'waveform' | 'spectrum';

interface WavelengthAnalyzerPanelProps {
  sourceLabel: string;
  sourceType: string;
  mediaUrl: string;
  isEmbedSource: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  dspRef: React.RefObject<AudioDSPChain | null>;
  clipAnalyserRef?: React.RefObject<AnalyserNode | null>;
  hasCustomClip?: boolean;
  customClipName?: string;
  onSeek: (timeSec: number, options?: { fast?: boolean }) => void;
  onEnsureDSP: () => void;
  onClose: () => void;
}

interface AcousticMetrics {
  peakFreqHz: number;
  wavelengthMeters: number;
  periodMs: number;
  peakDb: number;
  rmsDb: number;
  hasSignal: boolean;
}

interface DecodedWaveform {
  mins: Float32Array;
  maxs: Float32Array;
  duration: number;
  sampleRate: number;
  channels: number;
  label: string;
}

const SPEED_OF_SOUND_M_S = 343; // ~20°C dry air
const MAX_OVERVIEW_BINS = 1200;
const MAX_AUTO_DECODE_BYTES = 180 * 1024 * 1024; // Avoid blowing memory on huge videos

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatFrequency(hz: number): { value: string; unit: string } {
  if (!Number.isFinite(hz) || hz <= 0) return { value: '—', unit: 'Hz' };
  if (hz >= 1000) return { value: (hz / 1000).toFixed(2), unit: 'kHz' };
  return { value: hz.toFixed(1), unit: 'Hz' };
}

function formatWavelength(meters: number): { value: string; unit: string } {
  if (!Number.isFinite(meters) || meters <= 0) return { value: '—', unit: 'm' };
  if (meters >= 1) return { value: meters.toFixed(2), unit: 'm' };
  return { value: (meters * 100).toFixed(1), unit: 'cm' };
}

function computeWaveformPeaks(buffer: AudioBuffer, binCount = MAX_OVERVIEW_BINS): DecodedWaveform {
  const channels = buffer.numberOfChannels;
  const totalSamples = buffer.length;
  const count = Math.max(120, Math.min(binCount, totalSamples));
  const blockSize = Math.max(1, Math.floor(totalSamples / count));
  const mins = new Float32Array(count);
  const maxs = new Float32Array(count);

  const chData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    chData.push(buffer.getChannelData(c));
  }

  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 64));
    let minVal = 0;
    let maxVal = 0;
    for (let j = start; j < end; j += step) {
      let mixed = 0;
      for (let c = 0; c < channels; c++) {
        mixed += chData[c][j];
      }
      mixed /= channels;
      if (mixed < minVal) minVal = mixed;
      if (mixed > maxVal) maxVal = mixed;
    }
    mins[i] = minVal;
    maxs[i] = maxVal;
  }

  return {
    mins,
    maxs,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels,
    label: '',
  };
}

function computeMetrics(
  timeSamples: Float32Array,
  freqByteBins: Uint8Array,
  sampleRate: number,
  fftSize: number
): AcousticMetrics {
  let sumSq = 0;
  let peakAbs = 0;
  for (let i = 0; i < timeSamples.length; i++) {
    const v = timeSamples[i];
    const a = Math.abs(v);
    if (a > peakAbs) peakAbs = a;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, timeSamples.length));
  const hasSignal = peakAbs > 0.002 || rms > 0.0008;

  // Find dominant FFT bin (skip DC / sub-20Hz rumble)
  const binHz = sampleRate / fftSize;
  const startBin = Math.max(1, Math.ceil(20 / binHz));
  let maxBinIdx = -1;
  let maxBinVal = 0;
  for (let i = startBin; i < freqByteBins.length; i++) {
    const val = freqByteBins[i];
    if (val > maxBinVal) {
      maxBinVal = val;
      maxBinIdx = i;
    }
  }

  // Quadratic interpolation around peak bin for smoother frequency readout
  let peakFreqHz = 0;
  if (hasSignal && maxBinIdx >= startBin && maxBinVal >= 12) {
    let offset = 0;
    if (maxBinIdx > 0 && maxBinIdx < freqByteBins.length - 1) {
      const alpha = freqByteBins[maxBinIdx - 1];
      const beta = freqByteBins[maxBinIdx];
      const gamma = freqByteBins[maxBinIdx + 1];
      const denom = alpha - 2 * beta + gamma;
      if (Math.abs(denom) > 1e-6) {
        offset = 0.5 * (alpha - gamma) / denom;
        offset = Math.max(-0.5, Math.min(0.5, offset));
      }
    }
    peakFreqHz = (maxBinIdx + offset) * binHz;
  }

  const peakDb = peakAbs > 1e-5 ? Math.max(-96, 20 * Math.log10(peakAbs)) : -96;
  const rmsDb = rms > 1e-5 ? Math.max(-96, 20 * Math.log10(rms)) : -96;

  return {
    peakFreqHz,
    wavelengthMeters: peakFreqHz > 0 ? SPEED_OF_SOUND_M_S / peakFreqHz : 0,
    periodMs: peakFreqHz > 0 ? 1000 / peakFreqHz : 0,
    peakDb,
    rmsDb,
    hasSignal,
  };
}

const EMPTY_METRICS: AcousticMetrics = {
  peakFreqHz: 0,
  wavelengthMeters: 0,
  periodMs: 0,
  peakDb: -96,
  rmsDb: -96,
  hasSignal: false,
};

export const WavelengthAnalyzerPanel: React.FC<WavelengthAnalyzerPanelProps> = ({
  sourceLabel,
  sourceType,
  mediaUrl,
  isEmbedSource,
  isPlaying,
  currentTime,
  duration,
  dspRef,
  clipAnalyserRef,
  hasCustomClip = false,
  customClipName = '',
  onSeek,
  onEnsureDSP,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<WavelengthViewMode>('both');
  const [frozen, setFrozen] = useState(false);
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
  const [metrics, setMetrics] = useState<AcousticMetrics>(EMPTY_METRICS);
  const [sampleRate, setSampleRate] = useState<number>(48000);
  const [liveHover, setLiveHover] = useState<{
    x: number;
    y: number;
    label: string;
  } | null>(null);
  const [overviewHover, setOverviewHover] = useState<{
    pct: number;
    timeSec: number;
  } | null>(null);

  // Full-track decoded overview (either auto-decoded from playable video or user-picked local file)
  const [decoded, setDecoded] = useState<DecodedWaveform | null>(null);
  const [decodeState, setDecodeState] = useState<'idle' | 'loading' | 'ready' | 'restricted' | 'error'>('idle');
  const [decodeNote, setDecodeNote] = useState('');

  // Optional standalone local file preview when inspecting an embedded video's companion file
  const [localFileUrl, setLocalFileUrl] = useState<string>('');
  const [localFileName, setLocalFileName] = useState<string>('');
  const [localPlaying, setLocalPlaying] = useState(false);
  const [localTime, setLocalTime] = useState(0);
  const [localDuration, setLocalDuration] = useState(0);

  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localAudioCtxRef = useRef<AudioContext | null>(null);
  const localSourceBoundRef = useRef<boolean>(false);

  const frozenTimeRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const frozenFreqRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const peakHoldRef = useRef<Float32Array | null>(null);
  const isDraggingOverviewRef = useRef<boolean>(false);
  const lastMetricsPushRef = useRef<number>(0);

  const usingLocalPreview = Boolean(localFileUrl);
  const canAutoTapVideo = !isEmbedSource && sourceType !== 'twitch';
  const hasLiveClipSource = Boolean(hasCustomClip && clipAnalyserRef?.current);

  // Keep onEnsureDSP ref-stable so parent re-renders on currentTime never re-trigger DSP attachment
  const onEnsureDSPRef = useRef(onEnsureDSP);
  useEffect(() => {
    onEnsureDSPRef.current = onEnsureDSP;
  }, [onEnsureDSP]);

  // Ensure DSP chain is attached when user opens this panel on a same-origin/blob source
  useEffect(() => {
    if (canAutoTapVideo) {
      onEnsureDSPRef.current();
    }
  }, [canAutoTapVideo, mediaUrl, sourceType]);

  // Revoke previous local object URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (localFileUrl) {
        URL.revokeObjectURL(localFileUrl);
      }
    };
  }, [localFileUrl]);

  // Close local preview AudioContext only when unmounting so swapping files reuses the bound element cleanly
  useEffect(() => {
    return () => {
      if (localAudioCtxRef.current) {
        localAudioCtxRef.current.close().catch(() => {});
        localAudioCtxRef.current = null;
      }
      localAnalyserRef.current = null;
      localSourceBoundRef.current = false;
    };
  }, []);

  const clearLocalFile = useCallback(() => {
    if (localAudioRef.current) {
      localAudioRef.current.pause();
    }
    if (localFileUrl) {
      URL.revokeObjectURL(localFileUrl);
    }
    setLocalFileUrl('');
    setLocalFileName('');
    setLocalPlaying(false);
    setLocalTime(0);
    setLocalDuration(0);
    setDecoded(null);
    setDecodeState('idle');
    setDecodeNote('');
  }, [localFileUrl]);

  const decodeAudioBufferFromUrl = useCallback(
    async (url: string, label: string, signal: AbortSignal) => {
      setDecodeState('loading');
      setDecodeNote('');

      try {
        const res = await fetch(url, { signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const contentLenHeader = res.headers.get('content-length');
        if (contentLenHeader) {
          const bytes = Number(contentLenHeader);
          if (Number.isFinite(bytes) && bytes > MAX_AUTO_DECODE_BYTES) {
            setDecodeState('error');
            setDecodeNote('File is too large for full-track waveform decoding (>180 MB). Live wavelength view remains active.');
            return;
          }
        }
        const arrayBuf = await res.arrayBuffer();
        if (signal.aborted) return;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          setDecodeState('error');
          setDecodeNote('Web Audio API is unavailable in this browser.');
          return;
        }
        const ctx = new AudioCtx();
        try {
          const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
          if (signal.aborted) return;
          const peaks = computeWaveformPeaks(audioBuf);
          peaks.label = label;
          setDecoded(peaks);
          setSampleRate(audioBuf.sampleRate);
          setDecodeState('ready');
        } finally {
          ctx.close().catch(() => {});
        }
      } catch (err) {
        if (signal.aborted) return;
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.toLowerCase().includes('failed to fetch') ||
          msg.toLowerCase().includes('network') ||
          msg.toLowerCase().includes('cors')
        ) {
          setDecodeState('restricted');
          setDecodeNote(
            'This remote stream blocks cross-origin waveform scanning. Load a local copy below to inspect the full-track waveform.'
          );
        } else {
          setDecodeState('error');
          setDecodeNote('Could not decode full-track audio peaks for this media source.');
        }
      }
    },
    []
  );

  // Auto-decode full-track waveform when playing a local/blob/same-origin/CORS-allowed source
  useEffect(() => {
    if (usingLocalPreview) return;
    if (!canAutoTapVideo || !mediaUrl) {
      setDecoded(null);
      setDecodeState('restricted');
      setDecodeNote(
        hasLiveClipSource
          ? `Live wavelength reading active from "${customClipName || 'custom audio clip'}".`
          : 'Embedded players (YouTube, Vimeo, BitChute, Odysee, Rumble) block browsers from reading their audio stream directly. Load a local copy below to inspect its real waveform.'
      );
      return;
    }

    const controller = new AbortController();
    void decodeAudioBufferFromUrl(mediaUrl, sourceLabel, controller.signal);
    return () => controller.abort();
  }, [
    usingLocalPreview,
    canAutoTapVideo,
    mediaUrl,
    sourceLabel,
    hasLiveClipSource,
    customClipName,
    decodeAudioBufferFromUrl,
  ]);

  // Handle user-picked local audio/video file for waveform inspection
  const handlePickLocalFile = async (file: File | undefined) => {
    if (!file) return;
    if (localAudioRef.current) {
      localAudioRef.current.pause();
    }
    if (localFileUrl) {
      URL.revokeObjectURL(localFileUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setLocalFileUrl(nextUrl);
    setLocalFileName(file.name);
    setLocalPlaying(false);
    setLocalTime(0);
    setLocalDuration(0);

    setDecodeState('loading');
    setDecodeNote('');
    try {
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio unavailable');
      const ctx = new AudioCtx();
      try {
        const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
        const peaks = computeWaveformPeaks(audioBuf);
        peaks.label = file.name;
        setDecoded(peaks);
        setSampleRate(audioBuf.sampleRate);
        setLocalDuration(audioBuf.duration);
        setDecodeState('ready');
      } finally {
        ctx.close().catch(() => {});
      }
    } catch {
      setDecodeState('error');
      setDecodeNote('Could not decode audio track from that file. Try MP3, WAV, M4A, OGG, MP4, or WebM.');
    }
  };

  const toggleLocalAudioPlay = async () => {
    const audio = localAudioRef.current;
    if (!audio || !localFileUrl) return;

    if (!localSourceBoundRef.current) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          localAudioCtxRef.current = ctx;
          localAnalyserRef.current = analyser;
          localSourceBoundRef.current = true;
          setSampleRate(ctx.sampleRate);
        }
      } catch {
        // Proceed with standard HTMLAudioElement playback if Web Audio fails
      }
    }

    if (localAudioCtxRef.current?.state === 'suspended') {
      localAudioCtxRef.current.resume().catch(() => {});
    }

    if (audio.paused) {
      try {
        await audio.play();
        setLocalPlaying(true);
      } catch {
        setLocalPlaying(false);
      }
    } else {
      audio.pause();
      setLocalPlaying(false);
    }
  };

  const getActiveAnalyser = useCallback((): { node: AnalyserNode; sampleRate: number } | null => {
    if (usingLocalPreview && localAnalyserRef.current && localAudioCtxRef.current) {
      return { node: localAnalyserRef.current, sampleRate: localAudioCtxRef.current.sampleRate };
    }
    if (hasCustomClip && clipAnalyserRef?.current) {
      return {
        node: clipAnalyserRef.current,
        sampleRate: clipAnalyserRef.current.context.sampleRate,
      };
    }
    if (dspRef.current?.wavelengthAnalyser) {
      return {
        node: dspRef.current.wavelengthAnalyser,
        sampleRate: dspRef.current.context.sampleRate,
      };
    }
    return null;
  }, [usingLocalPreview, hasCustomClip, clipAnalyserRef, dspRef]);

  // Active playback time & duration for overview timeline
  const activeTime = usingLocalPreview ? localTime : currentTime;
  const activeDuration = usingLocalPreview
    ? localDuration || decoded?.duration || 0
    : duration || decoded?.duration || 0;

  const zoomWindow = useMemo(() => {
    if (activeDuration <= 0 || zoom === 1) {
      return { start: 0, end: activeDuration || 1 };
    }
    const span = activeDuration / zoom;
    let start = activeTime - span / 2;
    if (start < 0) start = 0;
    if (start + span > activeDuration) start = Math.max(0, activeDuration - span);
    return { start, end: start + span };
  }, [activeDuration, activeTime, zoom]);

  // Render live oscilloscope waveform & FFT spectrum canvas
  useEffect(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    const drawFrame = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = Math.max(240, Math.round(rect.width));
      const cssH = Math.max(140, Math.round(rect.height));
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clean dark lab background
      ctx.fillStyle = '#070910';
      ctx.fillRect(0, 0, cssW, cssH);

      // Hairline calibrated graticule
      ctx.strokeStyle = 'rgba(35, 48, 76, 0.55)';
      ctx.lineWidth = 1;
      const vDivs = 8;
      for (let i = 1; i < vDivs; i++) {
        const x = Math.round((cssW / vDivs) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, cssH);
        ctx.stroke();
      }
      const hDivs = viewMode === 'both' ? 6 : 4;
      for (let i = 1; i < hDivs; i++) {
        const y = Math.round((cssH / hDivs) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cssW, y);
        ctx.stroke();
      }

      const active = getActiveAnalyser();
      let timeSamples: Float32Array<ArrayBuffer> | null = null;
      let freqBins: Uint8Array<ArrayBuffer> | null = null;
      let sr = sampleRate;
      let fftSize = 2048;

      if (frozen && frozenTimeRef.current && frozenFreqRef.current) {
        timeSamples = frozenTimeRef.current;
        freqBins = frozenFreqRef.current;
        fftSize = timeSamples.length;
      } else if (active) {
        fftSize = active.node.fftSize;
        sr = active.sampleRate;
        if (!frozenTimeRef.current || frozenTimeRef.current.length !== fftSize) {
          frozenTimeRef.current = new Float32Array(new ArrayBuffer(fftSize * 4));
        }
        const binCount = active.node.frequencyBinCount;
        if (!frozenFreqRef.current || frozenFreqRef.current.length !== binCount) {
          frozenFreqRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }
        active.node.getFloatTimeDomainData(frozenTimeRef.current);
        active.node.getByteFrequencyData(frozenFreqRef.current);
        timeSamples = frozenTimeRef.current;
        freqBins = frozenFreqRef.current;
      }

      const waveTop = 0;
      const waveH = viewMode === 'both' ? cssH * 0.52 : viewMode === 'waveform' ? cssH : 0;
      const specTop = viewMode === 'both' ? cssH * 0.56 : 0;
      const specH = viewMode === 'both' ? cssH * 0.44 : viewMode === 'spectrum' ? cssH : 0;

      // Divider rule when showing both
      if (viewMode === 'both') {
        const divY = Math.round(cssH * 0.535) + 0.5;
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.18)';
        ctx.beginPath();
        ctx.moveTo(0, divY);
        ctx.lineTo(cssW, divY);
        ctx.stroke();
      }

      // Draw Time-Domain Oscilloscope Waveform
      if (waveH > 0) {
        const midY = waveTop + waveH / 2;
        ctx.strokeStyle = 'rgba(138, 155, 184, 0.25)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(cssW, midY);
        ctx.stroke();
        ctx.setLineDash([]);

        if (timeSamples) {
          // Trigger stabilization on rising zero-crossing so the wave doesn't jitter wildly
          let triggerIdx = 0;
          for (let i = 1; i < Math.floor(timeSamples.length * 0.45); i++) {
            if (timeSamples[i - 1] <= 0 && timeSamples[i] > 0) {
              triggerIdx = i;
              break;
            }
          }
          const span = Math.min(1024, timeSamples.length - triggerIdx);

          ctx.strokeStyle = frozen ? '#F59E0B' : '#00F0FF';
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          for (let i = 0; i < span; i++) {
            const x = (i / Math.max(1, span - 1)) * cssW;
            const y = midY - Math.max(-1, Math.min(1, timeSamples[triggerIdx + i])) * (waveH * 0.43);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // Soft fill beneath trace
          ctx.lineTo(cssW, midY);
          ctx.lineTo(0, midY);
          ctx.closePath();
          ctx.fillStyle = frozen ? 'rgba(245, 158, 11, 0.08)' : 'rgba(0, 240, 255, 0.08)';
          ctx.fill();
        } else {
          ctx.fillStyle = '#6B7E9D';
          ctx.font = '500 12px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('Press play on a supported audio/video source to view live wavelength', cssW / 2, midY + 4);
        }

        // Subtle axis label
        ctx.fillStyle = '#8A9BB8';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('Time Domain · Amplitude', 10, waveTop + 14);
        ctx.textAlign = 'right';
        ctx.fillText('+1.0 / -1.0', cssW - 10, waveTop + 14);
      }

      // Draw Log-Scale FFT Frequency Spectrum (20 Hz – 16 kHz)
      if (specH > 0) {
        const minFreq = 20;
        const maxFreq = Math.min(16000, sr / 2);
        const logMin = Math.log10(minFreq);
        const logMax = Math.log10(maxFreq);
        const bars = Math.min(120, Math.max(48, Math.floor(cssW / 7)));

        if (!peakHoldRef.current || peakHoldRef.current.length !== bars) {
          peakHoldRef.current = new Float32Array(bars);
        }
        const peaks = peakHoldRef.current;

        if (freqBins) {
          const barSlot = cssW / bars;
          const barW = Math.max(2, barSlot - 2);
          const binHz = sr / fftSize;

          for (let i = 0; i < bars; i++) {
            const f0 = Math.pow(10, logMin + ((i / bars) * (logMax - logMin)));
            const f1 = Math.pow(10, logMin + (((i + 1) / bars) * (logMax - logMin)));
            const b0 = Math.max(0, Math.min(freqBins.length - 1, Math.floor(f0 / binHz)));
            const b1 = Math.max(b0, Math.min(freqBins.length - 1, Math.ceil(f1 / binHz)));
            let peak = 0;
            for (let b = b0; b <= b1; b++) {
              if (freqBins[b] > peak) peak = freqBins[b];
            }
            const norm = peak / 255;

            if (!frozen) {
              if (norm > peaks[i]) peaks[i] = norm;
              else peaks[i] = Math.max(norm, peaks[i] - 0.008);
            }

            const usableH = specH - 22;
            const barH = Math.max(norm > 0.01 ? 2 : 0, norm * usableH);
            const x = i * barSlot + 1;
            const y = specTop + specH - 16 - barH;

            ctx.fillStyle = norm > 0.72
              ? 'rgba(255, 42, 109, 0.8)'
              : frozen
                ? 'rgba(245, 158, 11, 0.55)'
                : 'rgba(0, 240, 255, 0.55)';
            if (barH > 0) {
              ctx.fillRect(x, y, barW, barH);
            }

            // Crisp peak-hold tick
            if (peaks[i] > 0.04) {
              const py = specTop + specH - 16 - peaks[i] * usableH;
              ctx.fillStyle = 'rgba(230, 241, 255, 0.55)';
              ctx.fillRect(x, py, barW, 1.5);
            }
          }
        }

        // Logarithmic frequency tick labels along bottom
        ctx.fillStyle = '#6B7E9D';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const ticks = [50, 100, 250, 500, 1000, 2000, 4000, 8000, 16000].filter((f) => f <= maxFreq);
        for (const freq of ticks) {
          const t = (Math.log10(freq) - logMin) / (logMax - logMin);
          const x = t * cssW;
          if (x < 22 || x > cssW - 22) continue;
          ctx.fillText(freq >= 1000 ? `${freq / 1000}k` : `${freq}`, x, specTop + specH - 4);
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#8A9BB8';
        ctx.fillText('Frequency Spectrum (Hz) · Peak Hold', 10, specTop + 13);
      }

      ctx.restore();

      // Throttled numeric telemetry readout (~12 Hz) to keep React lightweight
      if (!frozen && timeSamples && freqBins && now - lastMetricsPushRef.current > 85) {
        lastMetricsPushRef.current = now;
        const nextMetrics = computeMetrics(timeSamples, freqBins, sr, fftSize);
        setMetrics(nextMetrics);
        if (sr && sr !== sampleRate) setSampleRate(sr);
      }

      if (!prefersReduced && !frozen && (isPlaying || localPlaying || hasLiveClipSource)) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [viewMode, frozen, isPlaying, localPlaying, hasLiveClipSource, getActiveAnalyser, sampleRate]);

  // Render Full-Track Decoded Overview Waveform Canvas
  useEffect(() => {
    const canvas = overviewCanvasRef.current;
    if (!canvas || !decoded) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(240, Math.round(rect.width));
    const cssH = Math.max(68, Math.round(rect.height));
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#070910';
    ctx.fillRect(0, 0, cssW, cssH);

    const midY = cssH / 2;
    ctx.strokeStyle = 'rgba(35, 48, 76, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cssW, midY);
    ctx.stroke();

    const total = decoded.mins.length;
    const dur = decoded.duration || 1;
    const winStartPct = Math.max(0, Math.min(1, zoomWindow.start / dur));
    const winEndPct = Math.max(winStartPct + 0.01, Math.min(1, zoomWindow.end / dur));
    const startIdx = Math.floor(winStartPct * total);
    const endIdx = Math.min(total - 1, Math.ceil(winEndPct * total));
    const visibleBins = Math.max(1, endIdx - startIdx);

    const progressTimePct =
      activeDuration > 0
        ? (activeTime - zoomWindow.start) / Math.max(0.001, zoomWindow.end - zoomWindow.start)
        : 0;
    const progressX = Math.max(0, Math.min(cssW, progressTimePct * cssW));

    const barCount = Math.min(cssW, Math.max(80, Math.floor(cssW / 2.5)));
    const barW = Math.max(1.5, cssW / barCount - 0.8);

    for (let i = 0; i < barCount; i++) {
      const idx0 = startIdx + Math.floor((i / barCount) * visibleBins);
      const idx1 = Math.max(idx0, startIdx + Math.floor(((i + 1) / barCount) * visibleBins));
      let minV = 0;
      let maxV = 0;
      for (let j = idx0; j <= idx1 && j < total; j++) {
        if (decoded.mins[j] < minV) minV = decoded.mins[j];
        if (decoded.maxs[j] > maxV) maxV = decoded.maxs[j];
      }
      const x = (i / barCount) * cssW;
      const topY = midY - maxV * (cssH * 0.44);
      const botY = midY - minV * (cssH * 0.44);
      const h = Math.max(2, botY - topY);

      ctx.fillStyle = x <= progressX ? '#00F0FF' : '#2C3D5E';
      ctx.fillRect(x, topY, barW, h);
    }

    // Hover hairline
    if (overviewHover) {
      const hx = Math.max(0, Math.min(cssW, overviewHover.pct * cssW));
      ctx.strokeStyle = 'rgba(230, 241, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, cssH);
      ctx.stroke();
    }

    // Crisp playhead marker
    if (progressTimePct >= 0 && progressTimePct <= 1) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(progressX, 0);
      ctx.lineTo(progressX, cssH);
      ctx.stroke();
    }

    ctx.restore();
  }, [decoded, activeTime, activeDuration, zoomWindow, overviewHover]);

  const seekFromPointer = (clientX: number) => {
    const canvas = overviewCanvasRef.current;
    if (!canvas || activeDuration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const targetSec = zoomWindow.start + pct * (zoomWindow.end - zoomWindow.start);

    if (usingLocalPreview && localAudioRef.current) {
      localAudioRef.current.currentTime = targetSec;
      setLocalTime(targetSec);
    } else {
      onSeek(targetSec, { fast: true });
    }
  };

  const handleLivePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const normX = x / Math.max(1, rect.width);
    const normY = y / Math.max(1, rect.height);

    const isSpectrumZone = viewMode === 'spectrum' || (viewMode === 'both' && normY >= 0.535);
    if (isSpectrumZone) {
      const minFreq = 20;
      const maxFreq = Math.min(16000, sampleRate / 2);
      const freq = Math.pow(10, Math.log10(minFreq) + normX * (Math.log10(maxFreq) - Math.log10(minFreq)));
      const lambda = SPEED_OF_SOUND_M_S / freq;
      const fFmt = formatFrequency(freq);
      const lFmt = formatWavelength(lambda);
      setLiveHover({
        x,
        y,
        label: `${fFmt.value} ${fFmt.unit} · λ ${lFmt.value} ${lFmt.unit}`,
      });
    } else {
      const windowMs = (1024 / Math.max(8000, sampleRate)) * 1000;
      const timeMs = normX * windowMs;
      const localNormY = viewMode === 'both' ? normY / 0.52 : normY;
      const amp = (0.5 - localNormY) / 0.43;
      const clampedAmp = Math.max(-1, Math.min(1, amp));
      setLiveHover({
        x,
        y,
        label: `${timeMs.toFixed(1)} ms · ${clampedAmp >= 0 ? '+' : ''}${clampedAmp.toFixed(2)}`,
      });
    }
  };

  const handleExportSnapshot = () => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement('a');
      link.download = `velox-wavelength-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // Ignore canvas export failures
    }
  };

  const freqFmt = formatFrequency(metrics.peakFreqHz);
  const lambdaFmt = formatWavelength(metrics.wavelengthMeters);

  return (
    <section
      id="vx-toolbar-panel-wavelength"
      aria-label="Video Wavelength Analyzer"
      className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <AudioWaveform className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
              Video Wavelength
            </h3>
            {frozen && (
              <span className="text-xs font-medium text-[#F59E0B]">· Held</span>
            )}
          </div>
          <p className="text-xs text-[#8A9BB8] mt-0.5 truncate">
            {usingLocalPreview
              ? `Inspecting local file: ${localFileName}`
              : hasLiveClipSource
                ? `Live audio clip: ${customClipName || sourceLabel}`
                : sourceLabel}
            {` · ${(sampleRate / 1000).toFixed(1)} kHz`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Mode Segmented Control */}
          <div
            role="group"
            aria-label="Wavelength display mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#070910] border border-[#23304C]"
          >
            {(
              [
                { id: 'both', label: 'Both' },
                { id: 'waveform', label: 'Wave' },
                { id: 'spectrum', label: 'Spectrum' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={viewMode === opt.id}
                onClick={() => setViewMode(opt.id)}
                className={`rounded-md min-h-[32px] px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === opt.id
                    ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFrozen((prev) => !prev)}
            aria-pressed={frozen}
            title={frozen ? 'Resume live waveform trace' : 'Freeze current waveform trace'}
            className={`rounded-lg min-h-[34px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              frozen
                ? 'border-[#F59E0B]/55 bg-[#F59E0B]/12 text-[#F59E0B]'
                : 'border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50'
            }`}
          >
            <Snowflake className="w-3.5 h-3.5" />
            {frozen ? 'Resume' : 'Freeze'}
          </button>

          <button
            type="button"
            onClick={handleExportSnapshot}
            title="Download wavelength PNG snapshot"
            aria-label="Export wavelength snapshot"
            className="rounded-lg min-h-[34px] min-w-[34px] px-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PNG</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Video Wavelength"
            className="rounded-lg min-h-[34px] min-w-[34px] inline-flex items-center justify-center border border-[#23304C] bg-[#151B2B] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Calibrated Metric Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3 border-y border-[#1E2A42] py-3">
        <div>
          <p className="text-[11px] font-medium text-[#8A9BB8]">Peak Frequency</p>
          <p className="mt-0.5 font-mono-tabular text-lg font-bold text-[#00F0FF]">
            {freqFmt.value}
            <span className="ml-1 text-xs font-normal text-[#8A9BB8]">{freqFmt.unit}</span>
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[#8A9BB8]">Wavelength (λ)</p>
          <p className="mt-0.5 font-mono-tabular text-lg font-bold text-[#E6F1FF]">
            {lambdaFmt.value}
            <span className="ml-1 text-xs font-normal text-[#8A9BB8]">{lambdaFmt.unit}</span>
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[#8A9BB8]">Wave Period (T)</p>
          <p className="mt-0.5 font-mono-tabular text-lg font-bold text-[#E6F1FF]">
            {metrics.periodMs > 0 ? metrics.periodMs.toFixed(2) : '—'}
            <span className="ml-1 text-xs font-normal text-[#8A9BB8]">ms</span>
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-[#8A9BB8]">Level (Peak / RMS)</p>
          <p className="mt-0.5 font-mono-tabular text-lg font-bold text-[#E6F1FF]">
            {metrics.hasSignal ? metrics.peakDb.toFixed(1) : '—'}
            <span className="ml-1 text-xs font-normal text-[#8A9BB8]">
              {metrics.hasSignal ? `/ ${metrics.rmsDb.toFixed(1)} dB` : 'dBFS'}
            </span>
          </p>
        </div>
      </div>

      {/* Live Oscilloscope & Frequency Spectrum Canvas */}
      <div className="relative rounded-lg overflow-hidden border border-[#1E2A42] bg-[#070910]">
        <canvas
          ref={liveCanvasRef}
          onPointerMove={handleLivePointerMove}
          onPointerLeave={() => setLiveHover(null)}
          className={`w-full block cursor-crosshair ${
            viewMode === 'both' ? 'h-[230px] sm:h-[260px]' : 'h-[170px] sm:h-[200px]'
          }`}
        />
        {liveHover && (
          <div
            className="pointer-events-none absolute top-2 right-2 rounded-md bg-[#0D111C]/90 border border-[#293858] px-2 py-1 font-mono-tabular text-[11px] text-[#E6F1FF]"
          >
            {liveHover.label}
          </div>
        )}
      </div>

      {/* Hidden local file input for companion waveform analysis */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          void handlePickLocalFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {localFileUrl && (
        <audio
          ref={localAudioRef}
          src={localFileUrl}
          onTimeUpdate={(e) => setLocalTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setLocalDuration(e.currentTarget.duration);
            }
          }}
          onEnded={() => setLocalPlaying(false)}
          className="hidden"
        />
      )}

      {/* Full-Track Waveform Overview & Click-to-Seek */}
      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#E6F1FF]">
              Full-Track Waveform Timeline
            </p>
            <p className="text-[11px] text-[#8A9BB8] font-mono-tabular">
              {decoded
                ? `${formatClock(activeTime)} / ${formatClock(activeDuration)} · ${decoded.channels} ch · Click or drag to seek`
                : decodeState === 'loading'
                  ? 'Scanning audio track waveform...'
                  : 'λ = 343 m/s ÷ f (acoustic wavelength in air)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {decoded && (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#070910] border border-[#23304C]">
                <ZoomIn className="w-3.5 h-3.5 text-[#8A9BB8] mx-1.5" aria-hidden="true" />
                {([1, 2, 4] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    aria-pressed={zoom === z}
                    onClick={() => setZoom(z)}
                    className={`rounded-md min-h-[28px] px-2 font-mono-tabular text-[11px] font-semibold transition-colors ${
                      zoom === z
                        ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                        : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    {z}x
                  </button>
                ))}
              </div>
            )}

            {usingLocalPreview && (
              <>
                <button
                  type="button"
                  onClick={() => void toggleLocalAudioPlay()}
                  className="rounded-lg min-h-[34px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors whitespace-nowrap shrink-0"
                >
                  {localPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {localPlaying ? 'Pause' : 'Play File'}
                </button>
                <button
                  type="button"
                  onClick={clearLocalFile}
                  className="rounded-lg min-h-[34px] px-2.5 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#8A9BB8] hover:text-[#E6F1FF] transition-colors whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg min-h-[34px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#00F0FF]" />
              {usingLocalPreview ? 'Swap File' : 'Analyze Local File'}
            </button>
          </div>
        </div>

        {decoded ? (
          <div className="relative rounded-lg overflow-hidden border border-[#1E2A42] bg-[#070910]">
            <canvas
              ref={overviewCanvasRef}
              onPointerDown={(e) => {
                isDraggingOverviewRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seekFromPointer(e.clientX);
              }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                const timeSec = zoomWindow.start + pct * (zoomWindow.end - zoomWindow.start);
                setOverviewHover({ pct, timeSec });
                if (isDraggingOverviewRef.current) {
                  seekFromPointer(e.clientX);
                }
              }}
              onPointerUp={() => {
                isDraggingOverviewRef.current = false;
              }}
              onPointerCancel={() => {
                isDraggingOverviewRef.current = false;
              }}
              onPointerLeave={() => {
                isDraggingOverviewRef.current = false;
                setOverviewHover(null);
              }}
              aria-label="Full-track audio waveform scrubber"
              className="w-full h-[76px] sm:h-[84px] block cursor-pointer touch-none"
            />
            {overviewHover && (
              <div
                style={{ left: `${Math.max(4, Math.min(92, overviewHover.pct * 100))}%` }}
                className="pointer-events-none absolute top-1 -translate-x-1/2 rounded bg-[#0D111C]/95 border border-[#293858] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#E6F1FF]"
              >
                {formatClock(overviewHover.timeSec)}
              </div>
            )}
          </div>
        ) : decodeState === 'loading' ? (
          <div className="h-[76px] rounded-lg border border-[#1E2A42] vx-skeleton" role="status" aria-busy="true" />
        ) : (
          <p className="text-xs text-[#8A9BB8] leading-relaxed">
            {decodeNote ||
              'Load a local video or audio file to generate a clickable full-track waveform timeline.'}
          </p>
        )}
      </div>
    </section>
  );
};
