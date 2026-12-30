import React from 'react';
import {
  ExternalLink,
  Headphones,
  Pause,
  Play,
  Scissors,
  SkipForward,
  Video,
  X
} from 'lucide-react';
import { RecommendedVideoItem, YouTubeEndScreenElement } from '../types';
import { isSafeHttpUrl, sanitizeSafeMediaSrc } from '../utils/runtimeValidation';
import { formatClockSec } from '../utils/appWatchHistory';
import { requestSafeLinkOpen } from '../utils/safeLinkGuard';

interface AudioOnlyDeckProps {
  title: string;
  channelName: string;
  thumbnailUrl?: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  monoAudio: boolean;
  loudnessNormalized: boolean;
  onTogglePlay: () => void;
  onSwitchToVideo: () => void;
}

export const AudioOnlyDeck: React.FC<AudioOnlyDeckProps> = ({
  title,
  channelName,
  thumbnailUrl,
  isPlaying,
  currentTime,
  duration,
  speed,
  monoAudio,
  loudnessNormalized,
  onTogglePlay,
  onSwitchToVideo,
}) => {
  const safeThumb = sanitizeSafeMediaSrc(thumbnailUrl);
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  return (
    <div className="absolute inset-0 z-[15] bg-[#070910] flex flex-col justify-between p-5 sm:p-7 overflow-hidden">
      {safeThumb && (
        <img
          src={safeThumb}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-15 blur-xl scale-110"
          referrerPolicy="no-referrer"
        />
      )}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-xs font-mono-tabular text-[#00F0FF]">
          <Headphones className="w-4 h-4" />
          <span>Audio-Only Listening Mode</span>
          {monoAudio && <span className="text-[#C7D4EA]">· Mono</span>}
          {loudnessNormalized && <span className="text-[#C7D4EA]">· Normalized</span>}
        </div>
        <button
          type="button"
          onClick={onSwitchToVideo}
          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B]/90 border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
        >
          <Video className="w-3.5 h-3.5 text-[#00F0FF]" />
          Show Video
        </button>
      </div>

      <div className="relative z-10 flex flex-col sm:flex-row items-center gap-5 my-auto">
        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden bg-[#0D111C] border border-[#00F0FF]/35 shrink-0 flex items-center justify-center shadow-lg">
          {safeThumb ? (
            <img src={safeThumb} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <Headphones className="w-10 h-10 text-[#00F0FF]" />
          )}
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h3 className="text-base sm:text-lg font-bold text-[#E6F1FF] line-clamp-2">{title}</h3>
          <p className="text-xs text-[#8A9BB8] mt-1">{channelName || 'Velox Audio Stream'}</p>
          <div className="mt-4 flex items-end justify-center sm:justify-start gap-1 h-7" aria-hidden="true">
            {Array.from({ length: 18 }).map((_, i) => (
              <span
                key={`bar-${i}`}
                className={`w-1.5 rounded-full bg-[#00F0FF] transition-all duration-300 ${
                  isPlaying ? 'opacity-85' : 'opacity-25'
                }`}
                style={{
                  height: isPlaying ? `${28 + ((i * 37) % 68)}%` : '20%',
                }}
              />
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
          className="min-h-[56px] min-w-[56px] rounded-full bg-[#00F0FF] text-[#07080D] flex items-center justify-center hover:bg-[#4DF5FF] transition-colors shrink-0"
        >
          {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
        </button>
      </div>

      <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-tabular text-[#8A9BB8]">
        <span>{formatClockSec(currentTime)}</span>
        <span className="text-[#00F0FF]">{speed.toFixed(2)}x · {Math.round(progressPct)}%</span>
        <span>{formatClockSec(duration)}</span>
      </div>
    </div>
  );
};

interface EndScreenAnnotationsOverlayProps {
  elements: YouTubeEndScreenElement[];
  currentTimeMs: number;
  forcePreview: boolean;
  onDismiss: () => void;
  onPlayVideoId: (videoId: string, title: string) => void;
}

export const EndScreenAnnotationsOverlay: React.FC<EndScreenAnnotationsOverlayProps> = ({
  elements,
  currentTimeMs,
  forcePreview,
  onDismiss,
  onPlayVideoId,
}) => {
  const active = forcePreview
    ? elements.slice(0, 4)
    : elements.filter((el) => currentTimeMs >= el.startMs && currentTimeMs <= el.endMs).slice(0, 4);

  if (active.length === 0) return null;

  return (
    <div
      aria-label="YouTube end-screen annotations"
      className="pointer-events-none absolute inset-0 z-[18]"
    >
      {active.map((el) => {
        const thumb = sanitizeSafeMediaSrc(el.thumbnailUrl);
        const safeUrl = el.targetUrl && isSafeHttpUrl(el.targetUrl) ? el.targetUrl : undefined;
        const leftPct = Math.max(2, Math.min(72, el.left * 100));
        const topPct = Math.max(6, Math.min(70, el.top * 100));
        const widthPct = Math.max(18, Math.min(34, el.width * 100));

        const cardContent = (
          <div className="w-full h-full rounded-lg overflow-hidden bg-[#070910]/90 border border-[#00F0FF]/55 shadow-xl backdrop-blur-sm flex flex-col">
            {thumb && (
              <div className={`relative w-full ${el.style === 'CHANNEL' ? 'h-16 sm:h-20' : 'aspect-video'} bg-black overflow-hidden`}>
                <img
                  src={thumb}
                  alt=""
                  className={`w-full h-full ${el.style === 'CHANNEL' ? 'object-contain p-1 rounded-full' : 'object-cover'}`}
                  referrerPolicy="no-referrer"
                />
              </div>
            )}
            <div className="p-2 min-w-0">
              <p className="text-[11px] font-bold text-[#E6F1FF] line-clamp-2 leading-tight">
                {el.title}
              </p>
              {el.subtitle && (
                <p className="text-[10px] text-[#8A9BB8] truncate mt-0.5">{el.subtitle}</p>
              )}
            </div>
          </div>
        );

        return (
          <div
            key={el.id}
            className="pointer-events-auto absolute transition hover:scale-[1.03]"
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              maxWidth: '240px',
            }}
          >
            {el.style === 'VIDEO' && el.videoId ? (
              <button
                type="button"
                onClick={() => onPlayVideoId(el.videoId!, el.title)}
                className="w-full text-left cursor-pointer"
              >
                {cardContent}
              </button>
            ) : safeUrl ? (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  requestSafeLinkOpen({
                    url: safeUrl,
                    source: 'external',
                    label: el.title,
                  });
                }}
                className="block"
              >
                <div className="relative">
                  {cardContent}
                  <ExternalLink className="w-3 h-3 text-[#00F0FF] absolute top-1.5 right-1.5" />
                </div>
              </a>
            ) : (
              cardContent
            )}
          </div>
        );
      })}
      {forcePreview && (
        <button
          type="button"
          onClick={onDismiss}
          className="pointer-events-auto absolute top-3 right-3 min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#070910]/90 border border-[#293858] px-2.5 text-xs text-[#E6F1FF] hover:border-[#00F0FF]"
        >
          <X className="w-3.5 h-3.5" />
          Hide End Screen
        </button>
      )}
    </div>
  );
};

interface UpNextOutroCardProps {
  item: RecommendedVideoItem;
  onPlayNow: (item: RecommendedVideoItem) => void;
  onDismiss: () => void;
}

export const UpNextOutroCard: React.FC<UpNextOutroCardProps> = ({
  item,
  onPlayNow,
  onDismiss,
}) => {
  const thumb = sanitizeSafeMediaSrc(item.thumbnailUrl);
  return (
    <div
      role="status"
      aria-label="Up Next video preview"
      className="absolute bottom-3 right-3 z-[22] w-[260px] sm:w-[300px] rounded-xl bg-[#070910]/95 border border-[#00F0FF]/55 p-2.5 shadow-2xl backdrop-blur-md space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#00F0FF] inline-flex items-center gap-1">
          <SkipForward className="w-3.5 h-3.5" />
          Up Next
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss Up Next card"
          className="min-h-[26px] min-w-[26px] flex items-center justify-center text-[#8A9BB8] hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-2.5">
        <div className="w-20 aspect-video rounded-md overflow-hidden bg-black shrink-0">
          {thumb ? (
            <img src={thumb} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#151B2B]">
              <Play className="w-4 h-4 text-[#00F0FF]" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#E6F1FF] line-clamp-2 leading-snug">
            {item.title}
          </p>
          <p className="text-[11px] text-[#8A9BB8] truncate mt-0.5">{item.channelTitle}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onPlayNow(item)}
        className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
      >
        <Play className="w-3.5 h-3.5" />
        Play Next Now
      </button>
    </div>
  );
};

interface AutoplayCountdownOverlayProps {
  nextItem: RecommendedVideoItem;
  secondsLeft: number;
  totalSeconds: number;
  posterUrl?: string;
  onPlayNow: () => void;
  onCancel: () => void;
}

export const AutoplayCountdownOverlay: React.FC<AutoplayCountdownOverlayProps> = ({
  nextItem,
  secondsLeft,
  totalSeconds,
  posterUrl,
  onPlayNow,
  onCancel,
}) => {
  const safePoster = sanitizeSafeMediaSrc(posterUrl || nextItem.thumbnailUrl);
  const safeNextThumb = sanitizeSafeMediaSrc(nextItem.thumbnailUrl);
  const pct = totalSeconds > 0 ? Math.max(0, Math.min(100, ((totalSeconds - secondsLeft) / totalSeconds) * 100)) : 100;

  return (
    <div
      role="dialog"
      aria-label="Autoplay preview countdown"
      className="absolute inset-0 z-[25] bg-black/85 flex items-center justify-center pt-14 sm:pt-16 pb-[96px] sm:pb-[104px] px-4 sm:px-6 overflow-y-auto"
    >
      {safePoster && (
        <img
          src={safePoster}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-25 blur-sm"
          referrerPolicy="no-referrer"
        />
      )}
      <div className="relative z-10 w-full max-w-md rounded-xl bg-[#0D111C]/95 border border-[#00F0FF]/55 p-4 sm:p-5 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#00F0FF]">
            Up Next in {secondsLeft}s
          </span>
          <span className="text-[#8A9BB8]">Autoplay Preview</span>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-28 sm:w-36 aspect-video rounded-lg overflow-hidden bg-black border border-[#293858] shrink-0 relative">
            {safeNextThumb ? (
              <img src={safeNextThumb} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#151B2B]">
                <Play className="w-5 h-5 text-[#00F0FF]" />
              </div>
            )}
            {nextItem.durationLabel && (
              <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-mono-tabular text-white">
                {nextItem.durationLabel}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-bold text-[#E6F1FF] line-clamp-2 leading-snug">
              {nextItem.title}
            </h4>
            <p className="text-xs text-[#8A9BB8] truncate mt-1">{nextItem.channelTitle}</p>
          </div>
        </div>

        <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden">
          <div
            className="h-full bg-[#00F0FF] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#FF2A6D]/60 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onPlayNow}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
          >
            <Play className="w-4 h-4" />
            Play Now
          </button>
        </div>
      </div>
    </div>
  );
};

interface EndedRecommendationsOverlayProps {
  posterUrl?: string;
  title: string;
  recommendations: RecommendedVideoItem[];
  showRecommendations: boolean;
  isFullscreen?: boolean;
  clipRange?: { start: number; end: number; isClipping: boolean } | null;
  onReplay: () => void;
  onReplayClip?: () => void;
  onSelectRecommendation: (item: RecommendedVideoItem) => void;
}

export const EndedRecommendationsOverlay: React.FC<EndedRecommendationsOverlayProps> = ({
  posterUrl,
  recommendations,
  showRecommendations,
  isFullscreen = false,
  clipRange = null,
  onReplayClip,
  onSelectRecommendation,
}) => {
  const safePoster = sanitizeSafeMediaSrc(posterUrl);
  const capped = showRecommendations ? recommendations.slice(0, 6) : [];
  const hasActiveClip = Boolean(
    clipRange && clipRange.isClipping && clipRange.end > clipRange.start && onReplayClip
  );

  return (
    <div
      role="region"
      aria-label="Finished video end screen"
      className={`absolute inset-0 z-[25] bg-black/82 flex flex-col justify-between overflow-y-auto ${
        isFullscreen
          ? 'pt-16 sm:pt-20 pb-[100px] sm:pb-[108px] px-4 sm:px-6'
          : 'pt-12 sm:pt-14 pb-[96px] sm:pb-[104px] px-3 sm:px-5'
      }`}
    >
      {safePoster && (
        <img
          src={safePoster}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-25"
          referrerPolicy="no-referrer"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/75" />

      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#00F0FF]">
            Finished
          </p>
        </div>
        {hasActiveClip && clipRange && onReplayClip && (
          <button
            type="button"
            onClick={onReplayClip}
            title={`Replay selected clip (${formatClockSec(clipRange.start)}–${formatClockSec(clipRange.end)})`}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition shrink-0 whitespace-nowrap font-mono-tabular shadow-md"
          >
            <Scissors className="w-3.5 h-3.5" />
            Replay Clip {formatClockSec(clipRange.start)}–{formatClockSec(clipRange.end)}
          </button>
        )}
      </div>

      {capped.length > 0 ? (
        <div className="relative z-10 flex flex-col gap-3 my-auto pt-2">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
            {capped.map((rec) => {
              const thumb = sanitizeSafeMediaSrc(rec.thumbnailUrl);
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onSelectRecommendation(rec)}
                  className="group rounded-lg bg-[#0D111C]/90 border border-[#293858] hover:border-[#00F0FF] overflow-hidden text-left transition flex flex-col"
                >
                  <div className="relative w-full aspect-video bg-black overflow-hidden">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#151B2B]">
                        <Play className="w-4 h-4 text-[#00F0FF]" />
                      </div>
                    )}
                    {rec.durationLabel && (
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-mono-tabular text-white">
                        {rec.durationLabel}
                      </span>
                    )}
                  </div>
                  <div className="p-2 min-w-0">
                    <p className="text-[11px] font-semibold text-[#E6F1FF] line-clamp-2 leading-tight">
                      {rec.title}
                    </p>
                    <p className="text-[10px] text-[#8A9BB8] truncate mt-0.5">{rec.channelTitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="relative z-10 my-auto text-center space-y-1 px-4">
          <p className="text-sm sm:text-base font-semibold text-[#E6F1FF]">
            Video finished
          </p>
          <p className="text-xs text-[#A8B8D4]">
            Use Replay below to watch from 0:00 or drag the bar back to review a moment.
          </p>
        </div>
      )}
    </div>
  );
};
