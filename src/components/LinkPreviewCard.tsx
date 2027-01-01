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
import { VideoCard } from './VideoCard';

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
    <div aria-label="Link preview before opening" className="mt-2.5">
      {isLoading && !preview ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Fetching link preview"
          className="rounded-[var(--vx-radius)] border border-[var(--vx-accent-border)] bg-[var(--vx-surface)] p-3 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          <span className="sr-only">Fetching link preview (thumbnail, channel, length)...</span>
          <div className="vx-skeleton w-full sm:w-36 aspect-video rounded-[var(--vx-radius-sm)] border border-[var(--vx-border)] shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="vx-skeleton h-4 w-4/5 rounded border border-[var(--vx-border)]" />
            <div className="flex items-center gap-2">
              <div className="vx-skeleton h-3 w-28 rounded border border-[var(--vx-border)]" />
              <div className="vx-skeleton h-3 w-14 rounded border border-[var(--vx-border)]" />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <div className="vx-skeleton-accent h-7 w-24 rounded-md border border-[var(--vx-accent-border)]" />
              <div className="vx-skeleton h-7 w-24 rounded-md border border-[var(--vx-border)]" />
            </div>
          </div>
        </div>
      ) : (
        preview && (
          <VideoCard
            className="vx-content-reveal border-[var(--vx-accent-border)]"
            vtThumbnail
            thumbnailWidthClass="w-full sm:w-36"
            onPrimaryClick={() => onPlayNow(preview.url, preview.title)}
            primaryAriaLabel={`Open and play ${preview.title}`}
            thumbnail={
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
                    <Youtube className="w-5 h-5 text-[var(--vx-status-danger)]" />
                  ) : (
                    <Film className="w-5 h-5 text-[var(--vx-accent)]" />
                  )
                }
                className="w-full h-full"
              />
            }
            overlayTopLeft={
              assessment && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-bold leading-none ${aiScaleStyles}`}
                >
                  {assessment.shortLabel}
                </span>
              )
            }
            title={
              <span className="inline-flex items-start gap-1.5">
                <span className="line-clamp-2">{preview.title}</span>
                {isLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--vx-accent)] shrink-0 mt-0.5" />
                )}
              </span>
            }
            meta={
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                  <User className="w-3 h-3 text-[var(--vx-accent)]" />
                  {preview.channel}
                </span>
                {preview.durationLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--vx-text-secondary)]">
                      <Clock className="w-3 h-3 text-[var(--vx-accent)]" />
                      {preview.durationLabel}
                    </span>
                  </>
                )}
                {assessment && assessment.score >= 45 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--vx-status-danger)] font-medium">
                      <ShieldAlert className="w-3 h-3" />
                      {assessment.reasons[0]}
                    </span>
                  </>
                )}
              </span>
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={() => onPlayNow(preview.url, preview.title)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-md bg-[var(--vx-accent)] px-3 vx-type-label font-bold text-[var(--vx-accent-contrast)] hover:opacity-90 transition whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Open &amp; Play
                </button>
                <button
                  type="button"
                  onClick={() => onAddToQueue(preview)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] px-2.5 vx-type-label font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] transition whitespace-nowrap"
                >
                  <ListPlus className="w-3.5 h-3.5 text-[var(--vx-accent)]" />
                  + Queue
                </button>
                {onHideChannel &&
                  preview.channel &&
                  preview.channel !== 'YouTube' &&
                  preview.channel !== 'Vimeo' && (
                    <button
                      type="button"
                      onClick={() => onHideChannel(preview.channel)}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] px-2.5 vx-type-label text-[var(--vx-text-muted)] hover:text-[var(--vx-status-danger)] transition whitespace-nowrap"
                    >
                      <Ban className="w-3 h-3" />
                      Hide Channel
                    </button>
                  )}
                <button
                  type="button"
                  onClick={onDismiss}
                  className="min-h-[36px] px-2 vx-type-label text-[var(--vx-text-muted)] hover:text-[var(--vx-text-primary)]"
                >
                  Dismiss
                </button>
              </>
            }
          />
        )
      )}
    </div>
  );
};
