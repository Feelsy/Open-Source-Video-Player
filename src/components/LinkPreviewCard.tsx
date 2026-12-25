import React from 'react';
import {
  Ban,
  Clock,
  Film,
  ListPlus,
  Loader2,
  Play,
  ShieldAlert,
  User,
  Youtube,
} from 'lucide-react';
import { LinkPreviewData } from '../types';
import { assessAiContentLikelihood } from '../utils/aiContentDetector';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';

interface LinkPreviewCardProps {
  preview: LinkPreviewData | null;
  isLoading: boolean;
  animatedThumbnails: boolean;
  hiddenAiChannels: string[];
  onPlayNow: (url: string, title?: string) => void;
  onAddToQueue: (preview: LinkPreviewData) => void;
  onHideChannel?: (channelName: string) => void;
  onDismiss: () => void;
}

export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({
  preview,
  isLoading,
  animatedThumbnails,
  hiddenAiChannels,
  onPlayNow,
  onAddToQueue,
  onHideChannel,
  onDismiss,
}) => {
  if (!isLoading && !preview) return null;

  const assessment = preview
    ? assessAiContentLikelihood({
        title: preview.title,
        channelTitle: preview.channel,
        url: preview.url,
        descriptionSnippet: preview.descriptionSnippet,
        hiddenChannels: hiddenAiChannels,
      })
    : null;

  const aiScaleStyles =
    assessment?.tier === 'very-likely'
      ? 'bg-[#FF2A6D]/90 text-white'
      : assessment?.tier === 'likely'
        ? 'bg-[#D97706]/90 text-white'
        : assessment?.tier === 'possible'
          ? 'bg-[#1E293B]/90 text-[#FDE68A]'
          : 'bg-[#07080D]/85 text-[#00F0FF]';

  return (
    <div
      aria-label="Link preview before opening"
      className="mt-2.5 rounded-lg bg-[#070910] border border-[#00F0FF]/40 p-3 space-y-2.5"
    >
      {isLoading && !preview ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Fetching link preview"
          className="flex flex-col sm:flex-row sm:items-center gap-3 py-0.5"
        >
          <span className="sr-only">Fetching link preview (thumbnail, channel, length)...</span>
          <div className="vx-skeleton w-full sm:w-36 aspect-video rounded-md border border-[#22304A]/70 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="vx-skeleton h-4 w-4/5 rounded border border-[#22304A]/60" />
            <div className="flex items-center gap-2">
              <div className="vx-skeleton h-3 w-28 rounded border border-[#22304A]/50" />
              <div className="vx-skeleton h-3 w-14 rounded border border-[#22304A]/50" />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <div className="vx-skeleton-accent h-7 w-24 rounded-md border border-[#00F0FF]/25" />
              <div className="vx-skeleton h-7 w-24 rounded-md border border-[#22304A]/60" />
            </div>
          </div>
        </div>
      ) : (
        preview && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative shrink-0">
              <AnimatedVideoThumbnail
                animatedEnabled={animatedThumbnails}
                kind={preview.kind === 'youtube' ? 'youtube' : preview.kind === 'direct' ? 'video' : 'other'}
                videoId={preview.videoId}
                staticSrc={preview.thumbnailUrl || undefined}
                videoPreviewSrc={preview.kind === 'direct' ? preview.url : undefined}
                alt={preview.title}
                durationLabel={preview.durationLabel || undefined}
                fallbackIcon={
                  preview.kind === 'youtube' ? (
                    <Youtube className="w-5 h-5 text-[#FF2A6D]" />
                  ) : (
                    <Film className="w-5 h-5 text-[#00F0FF]" />
                  )
                }
                className="w-full sm:w-36 aspect-video rounded-md"
              />
              {assessment && (
                <div
                  className={`absolute top-1 left-1 rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold leading-none ${aiScaleStyles}`}
                >
                  {assessment.shortLabel}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF] line-clamp-2 leading-snug">
                  {preview.title}
                </p>
                {isLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F0FF] shrink-0 mt-0.5" />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#8A9BB8]">
                <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                  <User className="w-3 h-3 text-[#00F0FF]" />
                  {preview.channel}
                </span>
                {preview.durationLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono-tabular text-[#C7D4EA]">
                      <Clock className="w-3 h-3 text-[#00F0FF]" />
                      {preview.durationLabel}
                    </span>
                  </>
                )}
                {assessment && assessment.score >= 45 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#FF6B9A] font-medium">
                      <ShieldAlert className="w-3 h-3" />
                      {assessment.reasons[0]}
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onPlayNow(preview.url, preview.title)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-md bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Open &amp; Play
                </button>
                <button
                  type="button"
                  onClick={() => onAddToQueue(preview)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                >
                  <ListPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
                  + Queue
                </button>
                {onHideChannel &&
                  preview.channel &&
                  preview.channel !== 'YouTube' &&
                  preview.channel !== 'Vimeo' && (
                    <button
                      type="button"
                      onClick={() => onHideChannel(preview.channel)}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] text-[#8A9BB8] hover:text-[#FF6B9A] transition whitespace-nowrap"
                    >
                      <Ban className="w-3 h-3" />
                      Hide Channel
                    </button>
                  )}
                <button
                  type="button"
                  onClick={onDismiss}
                  className="min-h-[36px] px-2 text-[11px] text-[#8A9BB8] hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
};
