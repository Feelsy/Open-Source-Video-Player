import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Columns2,
  FolderOpen,
  LayoutGrid,
  Link2,
  Maximize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Rows2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isSafeHttpUrl } from '../utils/runtimeValidation';
import { extractYouTubeId } from '../utils/videoLinkParser';
import { formatClockSec } from '../utils/appWatchHistory';
import { loadYouTubeApi, YTPlayerInstance } from './EmbedPlayer';

type SplitLayoutMode = '2-side' | '2-stack' | '3-focus' | '4-grid';

interface SyncSlot {
  id: string;
  label: string;
  kind: 'empty' | 'file' | 'url' | 'youtube';
  src: string;
  youtubeId?: string;
  offsetSec: number;
  muted: boolean;
}

const LAYOUT_OPTIONS: Array<{
  id: SplitLayoutMode;
  label: string;
  count: number;
  icon: React.ReactNode;
}> = [
  { id: '2-side', label: '2 Side-by-Side', count: 2, icon: <Columns2 className="w-3.5 h-3.5" /> },
  { id: '2-stack', label: '2 Stacked', count: 2, icon: <Rows2 className="w-3.5 h-3.5" /> },
  { id: '3-focus', label: '3 Focus', count: 3, icon: <LayoutGrid className="w-3.5 h-3.5" /> },
  { id: '4-grid', label: '2×2 Quad', count: 4, icon: <LayoutGrid className="w-3.5 h-3.5" /> },
];

function createInitialSlots(): SyncSlot[] {
  return [
    { id: 'slot-1', label: 'Stream A', kind: 'empty', src: '', offsetSec: 0, muted: false },
    { id: 'slot-2', label: 'Stream B', kind: 'empty', src: '', offsetSec: 0, muted: true },
    { id: 'slot-3', label: 'Stream C', kind: 'empty', src: '', offsetSec: 0, muted: true },
    { id: 'slot-4', label: 'Stream D', kind: 'empty', src: '', offsetSec: 0, muted: true },
  ];
}

function clampYoutubeSpeed(rate: number): number {
  return Math.min(2, Math.max(0.25, rate));
}

interface YouTubeSyncSlotProps {
  slotId: string;
  videoId: string;
  label: string;
  muted: boolean;
  speed: number;
  onRegister: (slotId: string, player: YTPlayerInstance | null, ready: boolean) => void;
  onDuration: (duration: number) => void;
  onError: (msg: string) => void;
}

const YouTubeSyncSlot: React.FC<YouTubeSyncSlotProps> = ({
  slotId,
  videoId,
  label,
  muted,
  speed,
  onRegister,
  onDuration,
  onError,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const mutedRef = useRef(muted);
  const speedRef = useRef(speed);
  const onRegisterRef = useRef(onRegister);
  const onDurationRef = useRef(onDuration);
  const onErrorRef = useRef(onError);

  mutedRef.current = muted;
  speedRef.current = speed;
  onRegisterRef.current = onRegister;
  onDurationRef.current = onDuration;
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    let player: YTPlayerInstance | null = null;
    const container = outerRef.current;
    if (!container) return;

    const mountTarget = document.createElement('div');
    mountTarget.className = 'w-full h-full';
    container.replaceChildren();
    container.appendChild(mountTarget);

    loadYouTubeApi()
      .then(() => {
        if (cancelled || !window.YT?.Player) return;
        player = new window.YT.Player(mountTarget, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              const target = e.target;
              try {
                if (mutedRef.current) target.mute?.();
                else target.unMute?.();
                target.setPlaybackRate(clampYoutubeSpeed(speedRef.current));
                const dur = target.getDuration();
                if (Number.isFinite(dur) && dur > 0) {
                  onDurationRef.current(dur);
                }
              } catch {
                // Ignore early API race
              }
              onRegisterRef.current(slotId, target, true);
            },
            onStateChange: (e) => {
              if (cancelled) return;
              if (e.data === 1) {
                try {
                  const dur = e.target.getDuration();
                  if (Number.isFinite(dur) && dur > 0) {
                    onDurationRef.current(dur);
                  }
                } catch {
                  // Ignore
                }
              }
            },
            onError: () => {
              if (cancelled) return;
              onErrorRef.current(`Could not load YouTube slot "${label}" for synchronized playback.`);
            },
          },
        });
        onRegisterRef.current(slotId, player, false);
      })
      .catch(() => {
        if (!cancelled) {
          onErrorRef.current('Could not initialize the YouTube player API for Multi-Sync.');
        }
      });

    return () => {
      cancelled = true;
      onRegisterRef.current(slotId, null, false);
      try {
        player?.destroy();
      } catch {
        // Ignore destroy errors
      }
      if (container) {
        container.replaceChildren();
      }
    };
  }, [slotId, videoId, label]);

  return (
    <div
      ref={outerRef}
      aria-label={label}
      className="w-full h-full bg-black [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:border-0"
    />
  );
};

interface MultiVideoSyncViewProps {
  onOpenWatchRoom?: () => void;
}

export const MultiVideoSyncView: React.FC<MultiVideoSyncViewProps> = ({ onOpenWatchRoom }) => {
  const [layout, setLayout] = useState<SplitLayoutMode>('2-side');
  const [slots, setSlots] = useState<SyncSlot[]>(createInitialSlots);
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [isPlaying, setIsPlaying] = useState(false);
  const [masterTime, setMasterTime] = useState(0);
  const [masterDuration, setMasterDuration] = useState(60);
  const [masterSpeed, setMasterSpeed] = useState(1);
  const [syncLock, setSyncLock] = useState(true);
  const [syncError, setSyncError] = useState('');

  const gridRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const ytPlayersRef = useRef<Record<string, YTPlayerInstance | null>>({});
  const ytReadyRef = useRef<Record<string, boolean>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const blobUrlsRef = useRef<Record<string, string>>({});
  const masterSpeedRef = useRef(masterSpeed);
  masterSpeedRef.current = masterSpeed;

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      Object.values(urls).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      });
    };
  }, []);

  const handleRegisterYouTubePlayer = useCallback(
    (slotId: string, player: YTPlayerInstance | null, ready: boolean) => {
      if (!player) {
        delete ytPlayersRef.current[slotId];
        delete ytReadyRef.current[slotId];
        return;
      }
      ytPlayersRef.current[slotId] = player;
      ytReadyRef.current[slotId] = ready;
    },
    []
  );

  const handleSlotDuration = useCallback((dur: number) => {
    if (Number.isFinite(dur) && dur > 0) {
      setMasterDuration((prev) => Math.max(prev, dur));
    }
  }, []);

  const visibleCount = LAYOUT_OPTIONS.find((l) => l.id === layout)?.count ?? 2;
  const visibleSlots = slots.slice(0, visibleCount);
  const hasYouTubeSlot = visibleSlots.some((s) => s.kind === 'youtube' && Boolean(s.youtubeId));
  const hasAnyPlayable = visibleSlots.some(
    (s) =>
      ((s.kind === 'file' || s.kind === 'url') && Boolean(s.src)) ||
      (s.kind === 'youtube' && Boolean(s.youtubeId))
  );

  useEffect(() => {
    if (!hasAnyPlayable && isPlaying) {
      setIsPlaying(false);
    }
  }, [hasAnyPlayable, isPlaying]);

  const loadFileIntoSlot = (slotId: string, file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setSyncError('Choose a valid video file (.mp4, .webm, .mov).');
      return;
    }
    setSyncError('');
    if (blobUrlsRef.current[slotId]) {
      try {
        URL.revokeObjectURL(blobUrlsRef.current[slotId]);
      } catch {
        // Ignore
      }
    }
    const objUrl = URL.createObjectURL(file);
    blobUrlsRef.current[slotId] = objUrl;
    setSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? { ...s, kind: 'file', src: objUrl, label: file.name, youtubeId: undefined }
          : s
      )
    );
  };

  const loadUrlIntoSlot = (slotId: string) => {
    const raw = (urlDrafts[slotId] || '').trim();
    if (!raw) return;
    if (!isSafeHttpUrl(raw)) {
      setSyncError('Enter a valid http:// or https:// video URL.');
      return;
    }
    setSyncError('');
    let ytId: string | null = null;
    try {
      ytId = extractYouTubeId(new URL(raw));
    } catch {
      ytId = null;
    }
    if (blobUrlsRef.current[slotId]) {
      try {
        URL.revokeObjectURL(blobUrlsRef.current[slotId]);
      } catch {
        // Ignore
      }
      delete blobUrlsRef.current[slotId];
    }
    setSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? ytId
            ? { ...s, kind: 'youtube', src: raw, youtubeId: ytId, label: `YouTube (${ytId})` }
            : {
                ...s,
                kind: 'url',
                src: raw,
                youtubeId: undefined,
                label: (() => {
                  try {
                    return new URL(raw).hostname;
                  } catch {
                    return 'Direct stream';
                  }
                })(),
              }
          : s
      )
    );
  };

  const clearSlot = (slotId: string) => {
    if (blobUrlsRef.current[slotId]) {
      try {
        URL.revokeObjectURL(blobUrlsRef.current[slotId]);
      } catch {
        // Ignore
      }
      delete blobUrlsRef.current[slotId];
    }
    setSlots((prev) =>
      prev.map((s, idx) =>
        s.id === slotId
          ? {
              ...s,
              kind: 'empty',
              src: '',
              youtubeId: undefined,
              offsetSec: 0,
              label: `Stream ${String.fromCharCode(65 + idx)}`,
            }
          : s
      )
    );
  };

  // Apply master playback rate and mute state across native and YouTube slots
  useEffect(() => {
    const ytSpeed = clampYoutubeSpeed(masterSpeed);
    for (const slot of visibleSlots) {
      const vid = videoRefs.current[slot.id];
      if (vid) {
        vid.playbackRate = masterSpeed;
        vid.muted = slot.muted;
      }
      const yt = ytPlayersRef.current[slot.id];
      if (yt && ytReadyRef.current[slot.id]) {
        try {
          yt.setPlaybackRate(ytSpeed);
          if (slot.muted) yt.mute?.();
          else yt.unMute?.();
        } catch {
          // Ignore transient player state error
        }
      }
    }
  }, [masterSpeed, visibleSlots]);

  // Continuous drift-correction sync loop when Sync Lock is active
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const primaryNative = visibleSlots.find(
        (s) => (s.kind === 'file' || s.kind === 'url') && videoRefs.current[s.id]
      );
      const primaryYouTube = !primaryNative
        ? visibleSlots.find(
            (s) =>
              s.kind === 'youtube' &&
              ytPlayersRef.current[s.id] &&
              ytReadyRef.current[s.id]
          )
        : undefined;

      const primary = primaryNative || primaryYouTube;
      if (!primary) return;

      let baseTime = 0;
      if (primaryNative) {
        const pVid = videoRefs.current[primaryNative.id];
        if (!pVid) return;
        baseTime = Math.max(0, pVid.currentTime - primaryNative.offsetSec);
        if (Number.isFinite(pVid.duration) && pVid.duration > 0) {
          setMasterDuration(Math.max(1, pVid.duration));
        }
      } else if (primaryYouTube) {
        const pYt = ytPlayersRef.current[primaryYouTube.id];
        if (!pYt) return;
        try {
          const cur = pYt.getCurrentTime();
          const dur = pYt.getDuration();
          if (Number.isFinite(cur)) {
            baseTime = Math.max(0, cur - primaryYouTube.offsetSec);
          }
          if (Number.isFinite(dur) && dur > 0) {
            setMasterDuration((prev) => Math.max(1, Math.max(prev, dur)));
          }
        } catch {
          return;
        }
      }

      setMasterTime(baseTime);
      if (!syncLock) return;

      const currentSpeed = masterSpeedRef.current;
      for (const slot of visibleSlots) {
        if (slot.id === primary.id) continue;

        if (slot.kind === 'file' || slot.kind === 'url') {
          const vid = videoRefs.current[slot.id];
          if (!vid || vid.readyState < 1) continue;
          const target = Math.max(
            0,
            Math.min(
              Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 99999,
              baseTime + slot.offsetSec
            )
          );
          if (Math.abs(vid.currentTime - target) > 0.25) {
            vid.currentTime = target;
          }
        } else if (slot.kind === 'youtube') {
          // Skip drift correction while master speed exceeds YouTube's 2x ceiling
          if (currentSpeed > 2) continue;
          const yt = ytPlayersRef.current[slot.id];
          if (!yt || !ytReadyRef.current[slot.id]) continue;
          try {
            // Avoid interrupting buffering (state 3)
            if (yt.getPlayerState() === 3) continue;
            const dur = yt.getDuration();
            const cur = yt.getCurrentTime();
            const target = Math.max(
              0,
              Math.min(Number.isFinite(dur) && dur > 0 ? dur : 99999, baseTime + slot.offsetSec)
            );
            if (Number.isFinite(cur) && Math.abs(cur - target) > 0.5) {
              yt.seekTo(target, true);
            }
          } catch {
            // Ignore transient player API error
          }
        }
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [isPlaying, syncLock, visibleSlots]);

  const handleMasterPlayPause = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    const ytSpeed = clampYoutubeSpeed(masterSpeed);

    for (const slot of visibleSlots) {
      const vid = videoRefs.current[slot.id];
      if (vid) {
        if (next) {
          const target = Math.max(0, masterTime + slot.offsetSec);
          if (Math.abs(vid.currentTime - target) > 0.35) {
            try {
              vid.currentTime = target;
            } catch {
              // Ignore unready seeks
            }
          }
          vid.playbackRate = masterSpeed;
          vid.play().catch(() => {});
        } else {
          vid.pause();
        }
      }

      const yt = ytPlayersRef.current[slot.id];
      if (yt && ytReadyRef.current[slot.id]) {
        try {
          if (next) {
            const target = Math.max(0, masterTime + slot.offsetSec);
            const cur = yt.getCurrentTime();
            if (!Number.isFinite(cur) || Math.abs(cur - target) > 0.5) {
              yt.seekTo(target, true);
            }
            yt.setPlaybackRate(ytSpeed);
            yt.playVideo();
          } else {
            yt.pauseVideo();
          }
        } catch {
          // Ignore transient player API error
        }
      }
    }
  };

  const handleMasterSeek = (sec: number) => {
    setMasterTime(sec);
    for (const slot of visibleSlots) {
      const vid = videoRefs.current[slot.id];
      if (vid) {
        const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : sec + 10;
        vid.currentTime = Math.max(0, Math.min(maxDur, sec + slot.offsetSec));
      }

      const yt = ytPlayersRef.current[slot.id];
      if (yt && ytReadyRef.current[slot.id]) {
        try {
          const dur = yt.getDuration();
          const maxDur = Number.isFinite(dur) && dur > 0 ? dur : sec + 10;
          yt.seekTo(Math.max(0, Math.min(maxDur, sec + slot.offsetSec)), true);
        } catch {
          // Ignore transient player API error
        }
      }
    }
  };

  const handleResyncNow = () => {
    for (const slot of visibleSlots) {
      const vid = videoRefs.current[slot.id];
      if (vid) {
        const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : masterTime + 10;
        vid.currentTime = Math.max(0, Math.min(maxDur, masterTime + slot.offsetSec));
      }

      const yt = ytPlayersRef.current[slot.id];
      if (yt && ytReadyRef.current[slot.id]) {
        try {
          const dur = yt.getDuration();
          const maxDur = Number.isFinite(dur) && dur > 0 ? dur : masterTime + 10;
          yt.seekTo(Math.max(0, Math.min(maxDur, masterTime + slot.offsetSec)), true);
        } catch {
          // Ignore transient player API error
        }
      }
    }
  };

  const handleSoloAudio = (targetId: string) => {
    setSlots((prev) =>
      prev.map((s) => ({
        ...s,
        muted: s.id !== targetId,
      }))
    );
  };

  const gridClass =
    layout === '2-side'
      ? 'grid-cols-1 md:grid-cols-2'
      : layout === '2-stack'
        ? 'grid-cols-1'
        : layout === '3-focus'
          ? 'grid-cols-1 md:grid-cols-2'
          : 'grid-cols-1 sm:grid-cols-2';

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
            Multi-Video Sync &amp; Split-Screen
          </h1>
          <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
            Watch up to 4 angles or videos in sync with master seek, speed, per-slot offset, and
            audio soloing.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C] shrink-0">
          {LAYOUT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLayout(opt.id)}
              className={`min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                layout === opt.id
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {onOpenWatchRoom && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#0D111C] border border-[#23304C] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#E6F1FF]">
                Watch with friends across devices
              </p>
              <p className="text-[11px] text-[#8A9BB8] truncate">
                Start a Shared Watch Room so a host controls play, pause, and speed while guests suggest the next video.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenWatchRoom}
            className="min-h-[36px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5" />
            Open Watch Room
          </button>
        </div>
      )}

      {/* Master Sync Transport Bar */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!hasAnyPlayable}
            onClick={handleMasterPlayPause}
            className="min-h-[40px] px-4 inline-flex items-center gap-2 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] disabled:opacity-40 transition whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isPlaying ? 'Pause All' : 'Play All'}
          </button>

          <button
            type="button"
            disabled={!hasAnyPlayable}
            onClick={handleResyncNow}
            className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 disabled:opacity-40 transition whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#00F0FF]" />
            Re-Sync
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={syncLock}
            onClick={() => setSyncLock((prev) => !prev)}
            className="min-h-[40px] inline-flex items-center gap-2 px-2 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] transition whitespace-nowrap shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40"
          >
            <span>Sync Lock</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                syncLock ? 'bg-[#00F0FF] border-[#00F0FF]' : 'bg-[#070910] border-[#293858]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform ${
                  syncLock ? 'translate-x-[22px] bg-[#07080D]' : 'translate-x-1 bg-[#8A9BB8]'
                }`}
              />
            </span>
          </button>

          <div className="flex items-center gap-1.5 ml-auto flex-wrap">
            <span className="text-xs text-[#8A9BB8]">Speed</span>
            {[0.5, 1, 1.5, 2, 3].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setMasterSpeed(spd)}
                className={`min-h-[34px] px-2.5 rounded-md font-mono-tabular text-xs font-bold border transition ${
                  masterSpeed === spd
                    ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                    : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                }`}
              >
                {spd}x
              </button>
            ))}
            {hasYouTubeSlot && masterSpeed > 2 && (
              <span className="text-[11px] font-medium text-[#FFC857] whitespace-nowrap">
                YouTube: 2x max
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                void gridRef.current?.requestFullscreen?.().catch(() => {});
              }}
              title="Fullscreen split-screen"
              aria-label="Fullscreen split-screen grid"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60 transition"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono-tabular text-xs text-[#00F0FF] w-12">
            {formatClockSec(masterTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, masterDuration)}
            step={0.1}
            value={Math.min(masterTime, masterDuration)}
            onChange={(e) => handleMasterSeek(parseFloat(e.target.value))}
            disabled={!hasAnyPlayable}
            aria-label="Master synchronized timeline"
            className="flex-1 accent-[#00F0FF]"
          />
          <span className="font-mono-tabular text-xs text-[#8A9BB8] w-12 text-right">
            {formatClockSec(masterDuration)}
          </span>
        </div>

        {syncError && (
          <p role="alert" className="text-xs text-[#FF6B9A]">
            {syncError}
          </p>
        )}
      </section>

      {/* Split-Screen Video Grid */}
      <div ref={gridRef} className={`grid ${gridClass} gap-3 bg-[#07080D]`}>
        {visibleSlots.map((slot, idx) => (
          <article
            key={slot.id}
            className={`rounded-xl bg-[#0D111C] border border-[#23304C] overflow-hidden flex flex-col ${
              layout === '3-focus' && idx === 0 ? 'md:col-span-2' : ''
            }`}
          >
            {/* Video viewport */}
            <div className="relative w-full aspect-video bg-black flex items-center justify-center">
              {(slot.kind === 'file' || slot.kind === 'url') && slot.src ? (
                <video
                  ref={(el) => {
                    videoRefs.current[slot.id] = el;
                  }}
                  src={slot.src}
                  muted={slot.muted}
                  playsInline
                  controls
                  className="w-full h-full object-contain bg-black"
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setMasterDuration((prev) => Math.max(prev, dur));
                    }
                    e.currentTarget.playbackRate = masterSpeed;
                  }}
                />
              ) : slot.kind === 'youtube' && slot.youtubeId ? (
                <YouTubeSyncSlot
                  slotId={slot.id}
                  videoId={slot.youtubeId}
                  label={slot.label}
                  muted={slot.muted}
                  speed={masterSpeed}
                  onRegister={handleRegisterYouTubePlayer}
                  onDuration={handleSlotDuration}
                  onError={setSyncError}
                />
              ) : (
                <div className="p-4 text-center space-y-2">
                  <p className="text-xs font-semibold text-[#C7D4EA]">{slot.label}</p>
                  <button
                    type="button"
                    onClick={() => fileInputRefs.current[slot.id]?.click()}
                    className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/60 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Choose Video File
                  </button>
                </div>
              )}
              <input
                ref={(el) => {
                  fileInputRefs.current[slot.id] = el;
                }}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = '';
                  loadFileIntoSlot(slot.id, file);
                }}
              />
            </div>

            {/* Slot Controls */}
            <div className="p-2.5 space-y-2 border-t border-[#23304C]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-[#E6F1FF] truncate">
                    {slot.label}
                  </span>
                  {slot.kind === 'youtube' && masterSpeed > 2 && (
                    <span className="text-[10px] font-medium text-[#FFC857] shrink-0">
                      2x max
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setSlots((prev) =>
                        prev.map((s) => (s.id === slot.id ? { ...s, muted: !s.muted } : s))
                      )
                    }
                    title={slot.muted ? 'Unmute slot' : 'Mute slot'}
                    aria-label={slot.muted ? `Unmute ${slot.label}` : `Mute ${slot.label}`}
                    className={`min-h-[30px] min-w-[30px] flex items-center justify-center rounded border transition ${
                      slot.muted
                        ? 'bg-[#151B2B] border-[#293858] text-[#8A9BB8]'
                        : 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                    }`}
                  >
                    {slot.muted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSoloAudio(slot.id)}
                    className="min-h-[30px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60"
                  >
                    Solo
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRefs.current[slot.id]?.click()}
                    title="Load local file"
                    aria-label={`Load file into ${slot.label}`}
                    className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/60"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  {slot.kind !== 'empty' && (
                    <button
                      type="button"
                      onClick={() => clearSlot(slot.id)}
                      title="Clear slot"
                      aria-label={`Clear ${slot.label}`}
                      className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#FF6B9A] hover:border-[#FF4D7D]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  value={urlDrafts[slot.id] || ''}
                  onChange={(e) =>
                    setUrlDrafts((prev) => ({ ...prev, [slot.id]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadUrlIntoSlot(slot.id);
                  }}
                  placeholder="Paste MP4, WebM, or YouTube URL..."
                  aria-label={`URL for ${slot.label}`}
                  className="flex-1 min-h-[34px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-[11px] text-[#E6F1FF] placeholder-[#5E708F] focus:outline-none focus:border-[#00F0FF]/60"
                />
                <button
                  type="button"
                  onClick={() => loadUrlIntoSlot(slot.id)}
                  className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/60"
                >
                  <Link2 className="w-3 h-3" />
                  Load
                </button>
              </div>

              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-[#8A9BB8] shrink-0">Sync Offset</span>
                <input
                  type="range"
                  min={-5}
                  max={5}
                  step={0.1}
                  value={slot.offsetSec}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setSlots((prev) =>
                      prev.map((s) => (s.id === slot.id ? { ...s, offsetSec: val } : s))
                    );
                  }}
                  aria-label={`Time offset for ${slot.label}`}
                  className="flex-1 accent-[#00F0FF]"
                />
                <span className="font-mono-tabular text-[#00F0FF] w-11 text-right">
                  {slot.offsetSec >= 0 ? `+${slot.offsetSec.toFixed(1)}s` : `${slot.offsetSec.toFixed(1)}s`}
                </span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
