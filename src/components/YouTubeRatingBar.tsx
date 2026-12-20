import React, { useState } from 'react';
import { Loader2, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react';
import { YouTubeRatingValue, YouTubeVideoEngagement } from '../types';
import { computeLikeDislikeRatio } from '../utils/youtubeAuth';

interface YouTubeRatingBarProps {
  engagement: YouTubeVideoEngagement | null;
  isLoading: boolean;
  isSubmitting: boolean;
  isSignedIn: boolean;
  isSigningIn: boolean;
  error: string;
  onRate: (rating: YouTubeRatingValue) => void;
  onSignIn: () => void;
  onRefresh: () => void;
}

function formatCompactVotes(count: number): string {
  if (!Number.isFinite(count) || count < 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(count));
}

export const YouTubeRatingBar: React.FC<YouTubeRatingBarProps> = ({
  engagement,
  isLoading,
  isSubmitting,
  isSignedIn,
  isSigningIn,
  error,
  onRate,
  onSignIn,
  onRefresh,
}) => {
  const [authPromptOpen, setAuthPromptOpen] = useState(false);

  const likes = engagement?.likes ?? 0;
  const dislikes = engagement?.dislikes ?? 0;
  const userRating = engagement?.userRating ?? 'none';
  const hasDislikes = engagement?.dislikeSource === 'ryd';
  const ratio = computeLikeDislikeRatio(likes, dislikes);

  const handleVoteClick = (target: 'like' | 'dislike') => {
    if (!isSignedIn) {
      setAuthPromptOpen(true);
      return;
    }
    setAuthPromptOpen(false);
    const nextRating: YouTubeRatingValue = userRating === target ? 'none' : target;
    onRate(nextRating);
  };

  return (
    <div className="mt-3 rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleVoteClick('like')}
            aria-pressed={userRating === 'like'}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition whitespace-nowrap disabled:opacity-60 ${
              userRating === 'like'
                ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
            }`}
          >
            <ThumbsUp className="w-3.5 h-3.5" />
            <span>Like</span>
            <span className="font-mono-tabular">
              {isLoading && !engagement ? '—' : formatCompactVotes(likes)}
            </span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleVoteClick('dislike')}
            aria-pressed={userRating === 'dislike'}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition whitespace-nowrap disabled:opacity-60 ${
              userRating === 'dislike'
                ? 'bg-[#FF2A6D] border-[#FF2A6D] text-white'
                : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#FF2A6D]/50'
            }`}
          >
            <ThumbsDown className="w-3.5 h-3.5" />
            <span>Dislike</span>
            <span className="font-mono-tabular">
              {isLoading && !engagement ? '—' : hasDislikes ? formatCompactVotes(dislikes) : 'N/A'}
            </span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            aria-label="Refresh YouTube likes and dislikes"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#00F0FF] transition disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F0FF]" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="text-right">
          {ratio.total > 0 ? (
            <div className="text-xs font-mono-tabular">
              <span className="font-bold text-[#00F0FF]">{ratio.likePercent.toFixed(1)}%</span>
              <span className="text-[#8A9BB8]"> liked</span>
              <span className="text-[#8A9BB8]">
                {' '}
                · {formatCompactVotes(likes)} / {hasDislikes ? formatCompactVotes(dislikes) : '—'}
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-[#8A9BB8]">
              {isLoading ? 'Loading engagement...' : 'No vote breakdown yet'}
            </span>
          )}
        </div>
      </div>

      {/* Dual-tone Like vs Dislike ratio bar */}
      {ratio.total > 0 && (
        <div className="space-y-1">
          <div
            role="img"
            aria-label={`Like to dislike ratio: ${ratio.likePercent.toFixed(1)}% likes to ${ratio.dislikePercent.toFixed(1)}% dislikes`}
            className="w-full h-2 rounded-full bg-[#151B2B] overflow-hidden flex"
          >
            <div
              className="h-full bg-[#00F0FF] transition-all duration-300"
              style={{ width: `${ratio.likePercent}%` }}
            />
            {hasDislikes && (
              <div
                className="h-full bg-[#FF2A6D] transition-all duration-300"
                style={{ width: `${ratio.dislikePercent}%` }}
              />
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#8A9BB8]">
            <span>
              {isSignedIn
                ? 'Official YouTube Likes · Community Dislike Estimate'
                : 'Public Vote Breakdown · Sign in with Google to rate'}
            </span>
            <span className="font-mono-tabular">
              {likes.toLocaleString()} likes · {hasDislikes ? `${dislikes.toLocaleString()} dislikes` : 'dislikes unavailable'}
            </span>
          </div>
        </div>
      )}

      {authPromptOpen && !isSignedIn && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#0D111C] border border-[#00F0FF]/40 px-3 py-2 text-xs">
          <span className="text-[#C7D4EA]">
            Connect your Google account to send real YouTube Likes and Dislikes.
          </span>
          <button
            type="button"
            disabled={isSigningIn}
            onClick={onSignIn}
            className="min-h-[36px] px-3 rounded bg-[#00F0FF] text-[#07080D] text-xs font-bold hover:bg-[#4DF5FF] transition whitespace-nowrap disabled:opacity-60"
          >
            {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] text-[#FF6B9A]">
          {error}
        </p>
      )}
    </div>
  );
};
