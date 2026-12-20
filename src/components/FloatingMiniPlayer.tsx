import React, { useRef, useState } from 'react';
import {
  Gauge,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PipControlId, PipCornerSnap } from '../types';
import { formatClockSec } from '../utils/appWatchHistory';

interface FloatingMiniPlayerProps {
  open: boolean;
  onClose: () => void;
  onExpand: () => void;
  title: string;
  isPlaying: boolean;
  isMuted: boolean;
  speed: number;
  currentTime: number;
  duration: number;
  controls: PipControlId[];
  defaultCorner: PipCornerSnap;
  onTogglePlay: () => void;
  onSeekDelta: (sec: number) => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onToggleMute: () => void;
  onToggleSubtitles: () => void;
  onCycleSpeed: () => void;
  subtitlesActive: boolean;
}

const CORNER_CLASS: Record<PipCornerSnap, string> = {
  'bottom-right': 'bottom-16 md:bottom-5 right-4',
  'bottom-left': 'bottom-16 md:bottom-5 left-4',
  'top-right': 'top-16 md:top-20 right-4',
  'top-left': 'top-16 md:top-20 left-4',
};

export const FloatingMiniPlayer: React.FC<FloatingMiniPlayerProps> = ({
  open,
  onClose,
  onExpand,
  title,
  isPlaying,
  isMuted,
  speed,
  currentTime,
  duration,
  controls,
  defaultCorner,
  onTogglePlay,
  onSeekDelta,
  onPrevTrack,
  onNextTrack,
  onToggleMute,
  onToggleSubtitles,
  onCycleSpeed,
  subtitlesActive,
}) => {
  const [corner, setCorner] = useState<PipCornerSnap>(defaultCorner);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const dragStartRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  if (!open) return null;

  const activeControls = controls.slice(0, 4);
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  const renderControl = (id: PipControlId) => {
    const baseBtn =
      'min-h-[38px] min-w-[38px] flex-1 flex items-center justify-center rounded-lg border text-xs font-semibold transition';
    switch (id) {
      case 'play-pause':
        return (
          <button
            key={id}
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`${baseBtn} bg-[#00F0FF] border-[#00F0FF] text-[#07080D] hover:bg-[#4DF5FF]`}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
        );
      case 'rewind-10':
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSeekDelta(-10)}
            aria-label="Rewind 10 seconds"
            className={`${baseBtn} bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        );
      case 'forward-10':
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSeekDelta(10)}
            aria-label="Forward 10 seconds"
            className={`${baseBtn} bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        );
      case 'prev-track':
        return (
          <button
            key={id}
            type="button"
            onClick={onPrevTrack}
            aria-label="Previous track"
            className={`${baseBtn} bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60`}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
        );
      case 'next-track':
        return (
          <button
            key={id}
            type="button"
            onClick={onNextTrack}
            aria-label="Next track"
            className={`${baseBtn} bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60`}
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        );
      case 'mute':
        return (
          <button
            key={id}
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            className={`${baseBtn} ${
              isMuted
                ? 'bg-[#FF2A6D]/20 border-[#FF2A6D] text-[#FF6B9A]'
                : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60'
            }`}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        );
      case 'subtitles':
        return (
          <button
            key={id}
            type="button"
            onClick={onToggleSubtitles}
            aria-label="Toggle subtitles"
            className={`${baseBtn} ${
              subtitlesActive
                ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
          </button>
        );
      case 'speed-cycle':
        return (
          <button
            key={id}
            type="button"
            onClick={onCycleSpeed}
            aria-label="Cycle playback speed"
            className={`${baseBtn} bg-[#151B2B] border-[#293858] text-[#00F0FF] font-mono-tabular gap-0.5`}
          >
            <Gauge className="w-3 h-3" />
            <span>{speed.toFixed(1)}x</span>
          </button>
        );
    }
  };

  return (
    <aside
      aria-label="Customizable Mini-Player"
      style={
        dragOffset
          ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }
          : undefined
      }
      className={`fixed z-50 w-[268px] max-w-[calc(100vw-32px)] rounded-xl bg-[#0D111C]/96 backdrop-blur-md border border-[#00F0FF]/45 shadow-[0_16px_40px_rgba(0,0,0,0.75)] overflow-hidden transition-transform ${
        dragOffset ? 'duration-0' : 'duration-200'
      } ${CORNER_CLASS[corner]}`}
    >
      {/* Draggable header — automatically snaps to nearest corner on release */}
      <div
        onPointerDown={(e) => {
          dragStartRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
          setDragOffset({ x: 0, y: 0 });
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const st = dragStartRef.current;
          if (!st || st.pointerId !== e.pointerId) return;
          setDragOffset({ x: e.clientX - st.x, y: e.clientY - st.y });
        }}
        onPointerUp={(e) => {
          const st = dragStartRef.current;
          if (!st || st.pointerId !== e.pointerId) return;
          const isLeft = e.clientX < window.innerWidth / 2;
          const isTop = e.clientY < window.innerHeight / 2;
          setCorner(
            isTop
              ? isLeft
                ? 'top-left'
                : 'top-right'
              : isLeft
                ? 'bottom-left'
                : 'bottom-right'
          );
          dragStartRef.current = null;
          setDragOffset(null);
        }}
        onPointerCancel={() => {
          dragStartRef.current = null;
          setDragOffset(null);
        }}
        className="px-3 py-2 bg-[#070910] border-b border-[#23304C] flex items-center justify-between gap-2 cursor-move select-none"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#E6F1FF] truncate">{title}</p>
          <p className="text-[10px] font-mono-tabular text-[#8A9BB8]">
            {formatClockSec(currentTime)} / {formatClockSec(duration)}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onExpand}
            aria-label="Return to player"
            className="min-h-[26px] min-w-[26px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mini-player"
            className="min-h-[26px] min-w-[26px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#FF6B9A] hover:border-[#FF4D7D]"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Slim Progress Line */}
      <div className="h-1 w-full bg-[#151B2B]">
        <div className="h-full bg-[#00F0FF]" style={{ width: `${progressPct}%` }} />
      </div>

      {/* 2–4 User-Selected Controls */}
      <div className="p-2.5 flex items-center gap-1.5">{activeControls.map(renderControl)}</div>
    </aside>
  );
};
