import React, { useMemo } from 'react';
import {
  AlertCircle,
  Ban,
  ListPlus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { UpNextVideoItem } from '../types';
import { assessAiContentLikelihood, shouldHideAiItem } from '../utils/aiContentDetector';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { GoogleSignInButton } from './GoogleSignInButton';

interface UpNextFeedPanelProps {
  isCheckingAuth: boolean;
  needsAuth: boolean;
  isSigningIn: boolean;
  authError: string;
  channelTitle?: string;
  videos: UpNextVideoItem[];
  isLoading: boolean;
  feedFilter: 'all' | 'subscriptions' | 'account';
  autoPlayUpNext: boolean;
  animatedThumbnails?: boolean;
  hideAiContent?: boolean;
  aiHideThreshold?: number;
  hiddenAiChannels?: string[];
  activeVideoId: string | null;
  onSignIn: () => void;
  onRefresh: () => void;
  onChangeFilter: (filter: 'all' | 'subscriptions' | 'account') => void;
  onToggleAutoPlay: () => void;
  onPlayVideo: (item: UpNextVideoItem) => void;
  onAddToQueue: (item: UpNextVideoItem) => void;
  onQueueAll: (items: UpNextVideoItem[]) => void;
  onHideChannel?: (channelName: string) => void;
}

export const UpNextFeedPanel: React.FC<UpNextFeedPanelProps> = ({
  isCheckingAuth,
  needsAuth,
  isSigningIn,
  authError,
  channelTitle,
  videos,
  isLoading,
  feedFilter,
  autoPlayUpNext,
  animatedThumbnails = true,
  hideAiContent = false,
  aiHideThreshold = 45,
  hiddenAiChannels = [],
  activeVideoId,
  onSignIn,
  onRefresh,
  onChangeFilter,
  onToggleAutoPlay,
  onPlayVideo,
  onAddToQueue,
  onQueueAll,
  onHideChannel,
}) => {
  const assessedVideos = useMemo(
    () =>
      videos.map((item) => ({
        item,
        assessment: assessAiContentLikelihood({
          title: item.title,
          channelTitle: item.channelTitle,
          url: item.url,
          hiddenChannels: hiddenAiChannels,
        }),
      })),
    [videos, hiddenAiChannels]
  );

  const filteredEntries = useMemo(
    () =>
      assessedVideos.filter(
        ({ assessment }) => !shouldHideAiItem(assessment, hideAiContent, aiHideThreshold)
      ),
    [assessedVideos, hideAiContent, aiHideThreshold]
  );

  const hiddenCount = videos.length - filteredEntries.length;
  const visibleVideos = useMemo(() => filteredEntries.map((e) => e.item), [filteredEntries]);

  const nextUpEntry = filteredEntries[0] || null;
  const remainingEntries = filteredEntries.slice(1);

  const filterTabs: Array<{ id: 'all' | 'subscriptions' | 'account'; label: string }> = [
    { id: 'all', label: 'All Feed' },
    { id: 'subscriptions', label: 'Subscriptions' },
    { id: 'account', label: 'Liked Videos' },
  ];

  const getBadgeTone = (tier: string) => {
    if (tier === 'very-likely') return 'bg-[#FF2A6D]/90 text-white';
    if (tier === 'likely') return 'bg-[#D97706]/90 text-white';
    if (tier === 'possible') return 'bg-[#1E293B]/90 text-[#FDE68A]';
    return 'bg-[#07080D]/85 text-[#00F0FF]';
  };

  return (
    <section
      aria-label="YouTube Up Next Account Feed"
      className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <h2 className="font-display text-base font-bold text-[#E6F1FF]">
              YouTube Up Next Feed
            </h2>
          </div>
          <p className="text-xs text-[#8A9BB8] mt-0.5 truncate">
            {needsAuth
              ? 'Sign in to load videos from your YouTube feed'
              : channelTitle
                ? `Feed for ${channelTitle}`
                : 'Drawn from your YouTube subscriptions & likes'}
          </p>
        </div>

        {!needsAuth && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleAutoPlay}
              aria-pressed={autoPlayUpNext}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                autoPlayUpNext
                  ? 'bg-[#00F0FF]/10 border-[#00F0FF]/50 text-[#00F0FF]'
                  : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {autoPlayUpNext ? 'Autoplay: ON' : 'Autoplay: OFF'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh YouTube Up Next feed"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#00F0FF] hover:border-[#00F0FF]/40 transition disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#00F0FF]' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {isCheckingAuth ? (
        <div className="space-y-2.5 py-2" role="status" aria-busy="true" aria-label="Checking YouTube session">
          <div className="vx-skeleton h-24 rounded-lg border border-[#23304C]" />
          <div className="vx-skeleton h-14 rounded-lg border border-[#23304C]" />
        </div>
      ) : needsAuth ? (
        <div className="space-y-3 rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
          <p className="text-xs text-[#8A9BB8] leading-relaxed">
            Connect your Google account once to pull fresh uploads from your YouTube subscriptions
            and liked videos straight into an auto-advancing Up Next feed.
          </p>
          <GoogleSignInButton
            onClick={onSignIn}
            disabled={isSigningIn}
            label={isSigningIn ? 'Connecting YouTube...' : 'Sign in with Google'}
          />
          {authError && (
            <div role="alert" className="flex items-start gap-2 text-xs text-[#FF6B9A]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Feed Filter Bar & Queue All */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C] flex-1 min-w-[220px]">
              {filterTabs.map((tab) => {
                const active = feedFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onChangeFilter(tab.id)}
                    className={`min-h-[36px] rounded-md px-2 text-[11px] font-semibold transition whitespace-nowrap ${
                      active
                        ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/40'
                        : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {visibleVideos.length > 0 && (
              <button
                type="button"
                onClick={() => onQueueAll(visibleVideos)}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
              >
                <ListPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
                Queue All ({visibleVideos.length})
              </button>
            )}
          </div>

          {hideAiContent && hiddenCount > 0 && (
            <p className="text-[11px] text-[#FF6B9A] font-mono-tabular">
              Filtered {hiddenCount} likely AI or hidden-channel {hiddenCount === 1 ? 'item' : 'items'}
            </p>
          )}

          {authError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-lg bg-[#070910] border border-[#FF2A6D]/40 p-3 text-xs text-[#FF6B9A]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
              <button
                type="button"
                onClick={onRefresh}
                className="text-[11px] font-semibold text-[#00F0FF] hover:underline whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2.5" role="status" aria-busy="true" aria-label="Loading Up Next feed">
              <div className="vx-skeleton h-28 rounded-lg border border-[#23304C]" />
              <div className="vx-skeleton h-16 rounded-lg border border-[#23304C]" />
              <div className="vx-skeleton h-16 rounded-lg border border-[#23304C]" />
            </div>
          ) : !nextUpEntry ? (
            <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 text-center space-y-2">
              <p className="text-xs text-[#8A9BB8]">
                {hiddenCount > 0
                  ? 'All returned feed videos were hidden by your AI content & channel filter.'
                  : 'No playable Up Next videos were returned for this filter on your YouTube account.'}
              </p>
              <button
                type="button"
                onClick={onRefresh}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-medium text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Feed
              </button>
            </div>
          ) : (
            <>
              {/* Spotlight Next Up Card */}
              <div className="rounded-lg bg-[#070910] border border-[#00F0FF]/40 p-3 space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono-tabular font-bold uppercase tracking-wider text-[#00F0FF]">
                    Next Up
                  </span>
                  <span className="text-[#8A9BB8] uppercase tracking-wide font-mono-tabular">
                    {nextUpEntry.item.source === 'subscription' ? 'Subscription' : 'Liked Feed'}
                  </span>
                </div>

                <div className="flex items-start gap-3">
                  <div className="relative shrink-0">
                    <AnimatedVideoThumbnail
                      animatedEnabled={animatedThumbnails}
                      kind="youtube"
                      videoId={nextUpEntry.item.videoId}
                      staticSrc={nextUpEntry.item.thumbnailUrl}
                      alt={nextUpEntry.item.title}
                      durationLabel={nextUpEntry.item.durationLabel}
                      fallbackIcon={<Youtube className="w-5 h-5 text-[#FF2A6D]/80" />}
                      className="w-32 aspect-video rounded-md"
                    />
                    <span
                      className={`pointer-events-none absolute top-1 left-1 rounded px-1.5 py-0.5 text-[9px] font-mono-tabular font-bold leading-none ${getBadgeTone(
                        nextUpEntry.assessment.tier
                      )}`}
                    >
                      {nextUpEntry.assessment.shortLabel}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF] line-clamp-2 leading-snug">
                      {nextUpEntry.item.title}
                    </p>
                    <p className="text-[11px] text-[#8A9BB8] truncate mt-1">
                      {nextUpEntry.item.channelTitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayVideo(nextUpEntry.item)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-3 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] active:scale-[0.98] transition whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Play Next Up
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToQueue(nextUpEntry.item)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
                    Queue
                  </button>
                  {onHideChannel && nextUpEntry.item.channelTitle && (
                    <button
                      type="button"
                      onClick={() => onHideChannel(nextUpEntry.item.channelTitle)}
                      aria-label={`Hide channel ${nextUpEntry.item.channelTitle}`}
                      title={`Hide channel ${nextUpEntry.item.channelTitle}`}
                      className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A] transition shrink-0"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Up Next List */}
              {remainingEntries.length > 0 && (
                <ul className="max-h-80 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
                  {remainingEntries.map(({ item, assessment }) => {
                    const isActive = activeVideoId === item.videoId;
                    return (
                      <li
                        key={item.videoId}
                        className={`flex items-center gap-3 p-2.5 transition ${
                          isActive ? 'bg-[#00F0FF]/8' : 'hover:bg-[#101626]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPlayVideo(item)}
                          className="flex items-start gap-2.5 min-w-0 flex-1 text-left group"
                        >
                          <div className="relative shrink-0">
                            <AnimatedVideoThumbnail
                              animatedEnabled={animatedThumbnails}
                              kind="youtube"
                              videoId={item.videoId}
                              staticSrc={item.thumbnailUrl}
                              alt={item.title}
                              durationLabel={item.durationLabel}
                              fallbackIcon={<Youtube className="w-5 h-5 text-[#FF2A6D]/80" />}
                              className="w-24 aspect-video rounded"
                            />
                            <span
                              className={`pointer-events-none absolute top-1 left-1 rounded px-1 py-0.5 text-[8px] font-mono-tabular font-bold leading-none ${getBadgeTone(
                                assessment.tier
                              )}`}
                            >
                              {assessment.score}% AI
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#E6F1FF] group-hover:text-[#00F0FF] line-clamp-2 leading-snug transition">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-[#8A9BB8] truncate mt-1">
                              {item.channelTitle}
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono-tabular">
                                {item.source === 'subscription' ? 'Sub' : 'Liked'}
                              </span>
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {onHideChannel && item.channelTitle && (
                            <button
                              type="button"
                              onClick={() => onHideChannel(item.channelTitle)}
                              aria-label={`Hide channel ${item.channelTitle}`}
                              title={`Hide channel ${item.channelTitle}`}
                              className="min-h-[40px] min-w-[34px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPlayVideo(item)}
                            aria-label={`Play ${item.title}`}
                            className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddToQueue(item)}
                            aria-label={`Queue ${item.title}`}
                            className="min-h-[40px] px-2.5 flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                          >
                            + Queue
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
};
