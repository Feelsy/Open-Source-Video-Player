import React, { useEffect, useRef } from 'react';
import { AudioWaveform, Headphones, Pause, Play, Video } from 'lucide-react';
import { sanitizeSafeMediaSrc } from '../../utils/runtimeValidation';
import { formatClockSec } from '../../utils/appWatchHistory';

interface CyberAudioVisualizerDeckProps {
  title: string;
  channelName: string;
  thumbnailUrl?: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  monoAudio: boolean;
  loudnessNormalized: boolean;
  hasCustomClip: boolean;
  customClipName?: string;
  customClipMode?: 'replace' | 'layer';
  analyserRef?: React.RefObject<AnalyserNode | null>;
  onTogglePlay: () => void;
  onOpenAudioSheet: () => void;
  onSwitchToVideo: () => void;
}

const BAR_COUNT = 36;

export const CyberAudioVisualizerDeck: React.FC<CyberAudioVisualizerDeckProps> = ({
  title,
  channelName,
  thumbnailUrl,
  isPlaying,
  currentTime,
  duration,
  speed,
  monoAudio,
  loudnessNormalized,
  hasCustomClip,
  customClipName,
  customClipMode,
  analyserRef,
  onTogglePlay,
  onOpenAudioSheet,
  onSwitchToVideo,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const safeThumb = sanitizeSafeMediaSrc(thumbnailUrl);
  const progressPct =
    duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const freqData = new Uint8Array(64);
    let phase = 0;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const gap = 4;
      const barWidth = Math.max(3, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      let hasLiveFreq = false;

      const analyser = analyserRef?.current;
      if (analyser && isPlaying && !prefersReduced) {
        analyser.getByteFrequencyData(freqData);
        for (let i = 0; i < 24; i++) {
          if (freqData[i] > 4) {
            hasLiveFreq = true;
            break;
          }
        }
      }

      if (isPlaying && !prefersReduced) {
        phase += 0.065 * Math.min(2.2, Math.max(0.6, speed * 0.45));
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        let energy = 0.14;
        if (hasLiveFreq) {
          const bin = Math.min(freqData.length - 1, Math.floor((i / BAR_COUNT) * 32));
          energy = 0.12 + (freqData[bin] / 255) * 0.88;
        } else if (isPlaying && !prefersReduced) {
          const waveA = Math.sin(phase + i * 0.42) * 0.5 + 0.5;
          const waveB = Math.sin(phase * 1.45 - i * 0.24) * 0.5 + 0.5;
          const envelope = 0.55 + 0.45 * Math.sin((i / (BAR_COUNT - 1)) * Math.PI);
          energy = 0.16 + (waveA * 0.55 + waveB * 0.45) * 0.72 * envelope;
        } else {
          const staticArch = 0.2 + 0.24 * Math.sin((i / (BAR_COUNT - 1)) * Math.PI);
          energy = staticArch;
        }

        const barHeight = Math.max(6, Math.round(energy * (height - 8)));
        const x = i * (barWidth + gap);
        const y = height - barHeight;

        const isPeakZone = energy > 0.72;
        ctx.fillStyle = isPeakZone
          ? '#FF2A6D'
          : i % 3 === 0
            ? 'rgba(0, 240, 255, 0.92)'
            : 'rgba(0, 240, 255, 0.62)';

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, [2, 2, 0, 0]);
        ctx.fill();
      }

      if (isPlaying && !prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, speed, analyserRef]);

  const modeSummary = hasCustomClip
    ? customClipMode === 'replace'
      ? `Clip Audio · ${customClipName || 'Custom Track'}`
      : `Layered Clip · ${customClipName || 'Custom Track'}`
    : channelName || 'Velox Audio Stream';

  return (
    <div
      role="region"
      aria-label="Audio-only CyberCore visualizer"
      className="absolute inset-0 z-[15] bg-[#07080D] flex flex-col justify-between p-5 sm:p-8 pb-24 sm:pb-28 overflow-hidden"
    >
      {/* Ambient backdrop wash */}
      {safeThumb && (
        <img
          src={safeThumb}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-12 blur-2xl scale-110"
          referrerPolicy="no-referrer"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_30%,rgba(0,240,255,0.12),transparent_48%),radial-gradient(circle_at_80%_70%,rgba(255,42,109,0.10),transparent_48%)]"
      />

      {/* Top clean bar: metadata + Clip & Show Video actions */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#00F0FF] min-w-0">
          <Headphones className="w-4 h-4 shrink-0" />
          <span className="truncate">
            Audio-Only
            {monoAudio ? ' · Mono' : ''}
            {loudnessNormalized ? ' · Normalized' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAudioSheet}
            className="vx-chamfer-sm min-h-[40px] inline-flex items-center gap-1.5 bg-[#111624]/95 border border-[#00F0FF]/45 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/15 transition whitespace-nowrap"
          >
            <AudioWaveform className="w-3.5 h-3.5" />
            {hasCustomClip ? 'Edit Clip' : 'Add Audio Clip'}
          </button>
          <button
            type="button"
            onClick={onSwitchToVideo}
            className="vx-chamfer-sm min-h-[40px] inline-flex items-center gap-1.5 bg-[#151B2B]/90 border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition whitespace-nowrap"
          >
            <Video className="w-3.5 h-3.5 text-[#00F0FF]" />
            Show Video
          </button>
        </div>
      </div>

      {/* Center focal deck: Track info + Reactive CyberCore Canvas Visualizer + Play/Pause */}
      <div className="relative z-10 my-auto w-full max-w-3xl mx-auto flex flex-col items-center text-center gap-5">
        <div className="space-y-1.5 max-w-xl">
          <h3 className="font-display text-lg sm:text-2xl font-bold tracking-wide text-[#E6F1FF] line-clamp-2">
            {title}
          </h3>
          <p className="text-xs sm:text-sm text-[#8A9BB8] truncate">
            {modeSummary}
          </p>
        </div>

        <div className="w-full vx-chamfer-sm bg-[#0B0F1A]/85 border border-[#22304C] px-4 sm:px-6 py-4 flex items-center gap-4 shadow-[0_14px_38px_rgba(0,0,0,0.48)]">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="vx-chamfer-sm min-h-[54px] min-w-[54px] bg-[#00F0FF] text-[#07080D] flex items-center justify-center hover:opacity-90 transition shrink-0 shadow-[0_0_22px_rgba(0,240,255,0.28)]"
          >
            {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
          </button>

          <canvas
            ref={canvasRef}
            width={520}
            height={88}
            aria-hidden="true"
            className="w-full h-[72px] sm:h-[88px] block"
          />
        </div>

        <div className="flex items-center gap-3 text-xs font-mono-tabular text-[#8A9BB8]">
          <span>{formatClockSec(currentTime)}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#00F0FF]">{speed.toFixed(2)}x</span>
          <span aria-hidden="true">·</span>
          <span>{Math.round(progressPct)}%</span>
          <span aria-hidden="true">·</span>
          <span>{formatClockSec(duration)}</span>
        </div>
      </div>

      {/* Bottom spacer preserves clean headroom above auto-hiding player controls */}
      <div className="h-2" aria-hidden="true" />
    </div>
  );
};
