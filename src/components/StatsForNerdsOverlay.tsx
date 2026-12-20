import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Activity, Check, Copy, X } from 'lucide-react';
import { DvrRangeState } from '../utils/platformCompat';

interface StatsForNerdsOverlayProps {
  open: boolean;
  onClose: () => void;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  activeMediaUrl: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  hlsRef: React.RefObject<Hls | null>;
  activeQualityLabel: string;
  playbackSpeed: number;
  isLive: boolean;
  dvrRange: DvrRangeState;
  monoAudio: boolean;
  loudnessNormalized: boolean;
  currentTime: number;
  duration: number;
  bufferedAheadSec: number;
  threadPlanLabel?: string;
  lowLatencyLabel?: string;
  bgThrottled?: boolean;
}

interface TelemetrySnapshot {
  resolution: string;
  viewport: string;
  bitrateLabel: string;
  droppedFramesLabel: string;
  codecLabel: string;
  hwDecodeLabel: string;
  bufferLabel: string;
  sourceSummary: string;
}

function formatBitrate(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps) || bps <= 0) return '—';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

function inferCodecHintFromUrl(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) return 'HLS (adaptive)';
  if (lower.includes('.webm')) return 'VP9 / AV1 / Opus (WebM)';
  if (lower.includes('.mp4') || lower.includes('.m4v') || lower.includes('.mov')) {
    return 'H.264 / HEVC / AAC (MP4)';
  }
  if (lower.includes('.ogg') || lower.includes('.ogv')) return 'Theora / Vorbis (OGG)';
  if (lower.includes('.mp3')) return 'MP3 Audio';
  if (lower.includes('.wav')) return 'PCM WAV Audio';
  return 'Browser native decoder';
}

function inferMimeForProbe(codecLabel: string): string {
  const lower = codecLabel.toLowerCase();
  if (lower.includes('av01') || lower.includes('av1')) return 'video/mp4; codecs="av01.0.05M.08"';
  if (lower.includes('vp09') || lower.includes('vp9')) return 'video/webm; codecs="vp09.00.10.08"';
  if (lower.includes('hev1') || lower.includes('hvc1') || lower.includes('hevc')) {
    return 'video/mp4; codecs="hvc1.1.6.L93.B0"';
  }
  if (lower.includes('avc1') || lower.includes('h.264')) {
    return 'video/mp4; codecs="avc1.640028"';
  }
  return 'video/mp4; codecs="avc1.42E01E"';
}

export const StatsForNerdsOverlay: React.FC<StatsForNerdsOverlayProps> = ({
  open,
  onClose,
  sourceType,
  activeMediaUrl,
  videoRef,
  audioRef,
  hlsRef,
  activeQualityLabel,
  playbackSpeed,
  isLive,
  dvrRange,
  monoAudio,
  loudnessNormalized,
  currentTime,
  duration,
  bufferedAheadSec,
  threadPlanLabel,
  lowLatencyLabel,
  bgThrottled = false,
}) => {
  const [copied, setCopied] = useState(false);
  const hwProbeCacheRef = useRef<{ key: string; label: string } | null>(null);
  const lastResourceBytesRef = useRef<{ bytes: number; ts: number; bitrate: number | null }>({
    bytes: 0,
    ts: 0,
    bitrate: null,
  });

  const [snapshot, setSnapshot] = useState<TelemetrySnapshot>({
    resolution: '—',
    viewport: '—',
    bitrateLabel: '—',
    droppedFramesLabel: '—',
    codecLabel: '—',
    hwDecodeLabel: 'Probing...',
    bufferLabel: '0.0s',
    sourceSummary: sourceType,
  });

  useEffect(() => {
    if (!open) return;
    let alive = true;

    const sample = async () => {
      const vid = videoRef.current;
      const aud = audioRef.current;
      const hls = hlsRef.current;
      const isEmbed = sourceType === 'youtube' || sourceType === 'vimeo' || sourceType === 'twitch';

      let resolution = 'N/A (embed)';
      let viewport = '—';
      let bitrateLabel = isEmbed ? 'N/A (embed sandbox)' : '—';
      let droppedFramesLabel = isEmbed ? 'N/A (embed sandbox)' : '0 / 0 (0.0%)';
      let codecLabel = isEmbed
        ? `${sourceType.toUpperCase()} iframe player`
        : inferCodecHintFromUrl(activeMediaUrl);
      let probeWidth = 1920;
      let probeHeight = 1080;
      let probeBitrate = 5_000_000;

      if (!isEmbed && sourceType === 'sample' && aud) {
        resolution = 'Audio Deck';
        viewport = `${Math.round(aud.duration || 0)}s synthetic`;
        codecLabel = 'Web Audio / Sample PCM';
      } else if (!isEmbed && vid) {
        const vw = vid.videoWidth || 0;
        const vh = vid.videoHeight || 0;
        const rect = vid.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        resolution =
          vw > 0 && vh > 0
            ? `${vw}×${vh}${activeQualityLabel ? ` (${activeQualityLabel})` : ''}`
            : 'Pending metadata';
        viewport = `${Math.round(rect.width)}×${Math.round(rect.height)} @ ${dpr.toFixed(1)}x DPR`;
        if (vw > 0 && vh > 0) {
          probeWidth = vw;
          probeHeight = vh;
        }

        // Dropped frames telemetry via standard VideoPlaybackQuality API
        if (typeof vid.getVideoPlaybackQuality === 'function') {
          try {
            const q = vid.getVideoPlaybackQuality();
            const dropped = q.droppedVideoFrames || 0;
            const total = q.totalVideoFrames || 0;
            const pct = total > 0 ? ((dropped / total) * 100).toFixed(1) : '0.0';
            droppedFramesLabel = `${dropped} / ${total} (${pct}%)`;
          } catch {
            droppedFramesLabel = 'Unavailable';
          }
        } else {
          droppedFramesLabel = 'API unsupported';
        }

        // Live bitrate & codecs from HLS.js when active
        if (hls && hls.levels && hls.levels.length > 0) {
          const levelIdx =
            hls.currentLevel >= 0
              ? hls.currentLevel
              : hls.loadLevel >= 0
                ? hls.loadLevel
                : 0;
          const level = hls.levels[levelIdx];
          const bps =
            (hls as unknown as { bandwidthEstimate?: number }).bandwidthEstimate ||
            level?.bitrate ||
            null;
          if (bps && Number.isFinite(bps) && bps > 0) {
            bitrateLabel = `${formatBitrate(bps)}${level?.bitrate ? ` (lvl ${formatBitrate(level.bitrate)})` : ''}`;
            probeBitrate = bps;
          }
          const vCodec = level?.videoCodec || '';
          const aCodec = level?.audioCodec || '';
          if (vCodec || aCodec) {
            codecLabel = [vCodec, aCodec].filter(Boolean).join(' / ');
          }
        } else if (activeMediaUrl && typeof performance?.getEntriesByType === 'function') {
          // Real PerformanceResourceTiming measurement for same-origin/CORS-allowed MP4/WebM streams
          try {
            const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
            const match = entries.find((en) =>
              en.name && (en.name === activeMediaUrl || activeMediaUrl.startsWith(en.name))
            );
            if (match && match.transferSize > 0) {
              const now = performance.now();
              const prev = lastResourceBytesRef.current;
              if (prev.ts > 0 && now > prev.ts && match.transferSize > prev.bytes) {
                const deltaBps = ((match.transferSize - prev.bytes) * 8) / ((now - prev.ts) / 1000);
                lastResourceBytesRef.current = {
                  bytes: match.transferSize,
                  ts: now,
                  bitrate: deltaBps,
                };
              } else if (prev.ts === 0 && match.duration > 0) {
                lastResourceBytesRef.current = {
                  bytes: match.transferSize,
                  ts: now,
                  bitrate: (match.transferSize * 8) / (match.duration / 1000),
                };
              }
              if (lastResourceBytesRef.current.bitrate) {
                bitrateLabel = formatBitrate(lastResourceBytesRef.current.bitrate);
                probeBitrate = lastResourceBytesRef.current.bitrate;
              }
            } else if (duration > 0 && bitrateLabel === '—') {
              bitrateLabel = 'Cross-origin (hidden)';
            }
          } catch {
            bitrateLabel = 'Unavailable';
          }
        }
      }

      // Real Hardware Decoding probe via MediaCapabilities API
      const probeKey = `${codecLabel}|${probeWidth}x${probeHeight}`;
      let hwDecodeLabel = isEmbed ? 'Managed by embed iframe' : 'Unavailable';
      if (!isEmbed && sourceType === 'sample') {
        hwDecodeLabel = 'Audio only';
      } else if (!isEmbed && typeof navigator !== 'undefined' && navigator.mediaCapabilities?.decodingInfo) {
        if (hwProbeCacheRef.current?.key === probeKey) {
          hwDecodeLabel = hwProbeCacheRef.current.label;
        } else {
          try {
            const info = await navigator.mediaCapabilities.decodingInfo({
              type: 'media-source',
              video: {
                contentType: inferMimeForProbe(codecLabel),
                width: Math.max(160, probeWidth),
                height: Math.max(90, probeHeight),
                bitrate: Math.max(250_000, Math.round(probeBitrate)),
                framerate: 30,
              },
            });
            hwDecodeLabel = info.powerEfficient
              ? 'Hardware (power-efficient)'
              : info.smooth
                ? 'Software / Smooth'
                : info.supported
                  ? 'Supported (limited)'
                  : 'Unsupported codec';
            hwProbeCacheRef.current = { key: probeKey, label: hwDecodeLabel };
          } catch {
            hwDecodeLabel = 'Probe unsupported';
          }
        }
      }

      const bufferLabel = isLive
        ? dvrRange.behindLiveSec > 1
          ? `${bufferedAheadSec.toFixed(1)}s · -${Math.round(dvrRange.behindLiveSec)}s live`
          : `${bufferedAheadSec.toFixed(1)}s · Live Edge`
        : `${bufferedAheadSec.toFixed(1)}s ahead`;

      if (!alive) return;
      setSnapshot({
        resolution,
        viewport,
        bitrateLabel,
        droppedFramesLabel,
        codecLabel,
        hwDecodeLabel,
        bufferLabel,
        sourceSummary: `${sourceType.toUpperCase()} · ${playbackSpeed.toFixed(2)}x${
          monoAudio ? ' · Mono' : ''
        }${loudnessNormalized ? ' · Norm' : ''}`,
      });
    };

    void sample();
    const timer = window.setInterval(() => {
      void sample();
    }, 750);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [
    open,
    sourceType,
    activeMediaUrl,
    videoRef,
    audioRef,
    hlsRef,
    activeQualityLabel,
    playbackSpeed,
    isLive,
    dvrRange.behindLiveSec,
    monoAudio,
    loudnessNormalized,
    bufferedAheadSec,
    duration,
  ]);

  if (!open) return null;

  const handleCopy = async () => {
    const text = [
      `Velox Stats for Nerds`,
      `Source: ${snapshot.sourceSummary}`,
      `Resolution: ${snapshot.resolution}`,
      `Viewport: ${snapshot.viewport}`,
      `Live Bitrate: ${snapshot.bitrateLabel}`,
      `Dropped Frames: ${snapshot.droppedFramesLabel}`,
      `Active Codec: ${snapshot.codecLabel}`,
      `Hardware Decoding: ${snapshot.hwDecodeLabel}`,
      `Buffer Health: ${snapshot.bufferLabel}`,
      `Position: ${currentTime.toFixed(1)}s / ${duration.toFixed(1)}s`,
    ].join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard denials
    }
  };

  const rows: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: 'Source / Speed', value: snapshot.sourceSummary },
    { label: 'Resolution', value: snapshot.resolution, accent: true },
    { label: 'Viewport', value: snapshot.viewport },
    { label: 'Live Bitrate', value: snapshot.bitrateLabel, accent: true },
    { label: 'Dropped Frames', value: snapshot.droppedFramesLabel },
    { label: 'Active Codec', value: snapshot.codecLabel },
    { label: 'HW Decoding', value: snapshot.hwDecodeLabel, accent: true },
    { label: 'Buffer Health', value: snapshot.bufferLabel },
    ...(lowLatencyLabel ? [{ label: 'LL-HLS / DASH', value: lowLatencyLabel }] : []),
    ...(threadPlanLabel ? [{ label: 'Thread Pool', value: threadPlanLabel }] : []),
    ...(bgThrottled ? [{ label: 'Tab Throttle', value: 'Active (video paused)', accent: true }] : []),
  ];

  return (
    <aside
      aria-label="Stats for Nerds telemetry overlay"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute left-3 top-12 z-[46] w-[280px] sm:w-[310px] max-w-[calc(100%-24px)] rounded-xl bg-[#070910]/90 backdrop-blur-md border border-[#293858] shadow-[0_12px_36px_rgba(0,0,0,0.72)] p-3 text-[#E6F1FF] select-text"
    >
      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#23304C]">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#00F0FF]">
          <Activity className="w-3.5 h-3.5" />
          Stats for Nerds
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy diagnostics"
            aria-label="Copy telemetry diagnostics"
            className="min-h-[26px] min-w-[26px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition"
          >
            {copied ? <Check className="w-3 h-3 text-[#00F0FF]" /> : <Copy className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Stats for Nerds"
            aria-label="Close Stats for Nerds"
            className="min-h-[26px] min-w-[26px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#C7D4EA] hover:border-[#FF4D7D]/70 hover:text-[#FF6B9A] transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <dl className="space-y-1.5 text-[11px] font-mono-tabular">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[104px_1fr] gap-2 items-start">
            <dt className="text-[#8A9BB8] truncate">{r.label}</dt>
            <dd
              className={`text-right break-words leading-snug ${
                r.accent ? 'text-[#00F0FF] font-semibold' : 'text-[#E6F1FF]'
              }`}
            >
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </aside>
  );
};
