import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Hash,
  ListVideo,
  Loader2,
  ThumbsDown,
  ThumbsUp,
  Users,
} from 'lucide-react';
import { VideoChapter, VideoDetailsMetadata, YouTubeVideoEngagement } from '../types';
import { computeLikeDislikeRatio } from '../utils/youtubeAuth';
import { isSafeHttpUrl, sanitizeSafeMediaSrc } from '../utils/runtimeValidation';
import { formatClockSec } from '../utils/appWatchHistory';
import { ReactiveVideoTitle } from './player/ReactiveVideoTitle';

interface VideoDetailsPanelProps {
  details: VideoDetailsMetadata | null;
  isLoading: boolean;
  error: string;
  engagement: YouTubeVideoEngagement | null;
  fallbackTitle: string;
  originalUrl?: string | null;
  duration: number;
  chapters?: VideoChapter[];
  onSeek: (sec: number) => void;
}

function formatCompactCount(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return '—';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return val.toLocaleString();
}

function formatExactDate(raw?: string | null): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return raw;
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return raw;
  }
}

function parseTimestampSec(str: string): number | null {
  const m = str.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const sec = Number(m[3]);
  if (sec >= 60) return null;
  return h * 3600 + min * 60 + sec;
}

const TOKEN_RE = /(https?:\/\/[^\s<>()]+)|(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/g;

export const VideoDetailsPanel: React.FC<VideoDetailsPanelProps> = ({
  details,
  isLoading,
  error,
  engagement,
  fallbackTitle,
  originalUrl,
  duration,
  chapters = [],
  onSeek,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [copiedDesc, setCopiedDesc] = useState(false);

  const likes = engagement?.likes ?? details?.likeCount ?? null;
  const dislikes =
    engagement?.dislikeSource === 'ryd'
      ? engagement.dislikes
      : details?.dislikeSource === 'ryd'
        ? (details.dislikeCount ?? null)
        : null;
  const ratio =
    likes !== null && dislikes !== null ? computeLikeDislikeRatio(likes, dislikes) : null;

  const exactDate = formatExactDate(details?.publishDate || details?.uploadDate);
  const avatarSrc = sanitizeSafeMediaSrc(details?.channelAvatarUrl);
  const safeChannelUrl =
    details?.channelUrl && isSafeHttpUrl(details.channelUrl) ? details.channelUrl : undefined;
  const safeOriginalUrl = (() => {
    const candidate = originalUrl?.trim() || details?.url?.trim() || '';
    return candidate && !candidate.startsWith('blob:') && isSafeHttpUrl(candidate)
      ? candidate
      : null;
  })();

  const descriptionLines = useMemo(() => {
    const raw = details?.description?.trim() || '';
    if (!raw) return [];
    return raw.split(/\r?\n/);
  }, [details?.description]);

  const hasLongDescription = (details?.description?.length || 0) > 200 || descriptionLines.length > 4;

  const handleCopyDescription = async () => {
    const text = details?.description?.trim();
    if (!text || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDesc(true);
      window.setTimeout(() => setCopiedDesc(false), 2000);
    } catch {
      // Ignore clipboard denials
    }
  };

  const renderRichLine = (line: string, lineIdx: number) => {
    if (!line.trim()) return <div key={`ln-${lineIdx}`} className="h-2" />;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TOKEN_RE.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parts.push(line.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (match[1] && isSafeHttpUrl(token)) {
        parts.push(
          <a
            key={`lnk-${lineIdx}-${match.index}`}
            href={token}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#00F0FF] underline decoration-[#00F0FF]/40 hover:decoration-[#00F0FF] break-all"
          >
            {token}
          </a>
        );
      } else if (match[2]) {
        const sec = parseTimestampSec(token);
        if (sec !== null && (duration <= 0 || sec <= duration + 2)) {
          parts.push(
            <button
              key={`ts-${lineIdx}-${match.index}`}
              type="button"
              onClick={() => onSeek(sec)}
              title={`Jump to ${token}`}
              className="font-mono-tabular text-[#00F0FF] bg-[#00F0FF]/10 px-1.5 py-0.5 rounded hover:bg-[#00F0FF]/20 transition"
            >
              {token}
            </button>
          );
        } else {
          parts.push(token);
        }
      } else {
        parts.push(token);
      }
      lastIndex = match.index + token.length;
    }
    if (lastIndex < line.length) {
      parts.push(line.slice(lastIndex));
    }
    return (
      <p key={`ln-${lineIdx}`} className="text-xs sm:text-[13px] text-[#C7D4EA] leading-relaxed break-words">
        {parts}
      </p>
    );
  };

  if (isLoading && !details) {
    return (
      <div className="mt-3 rounded-xl bg-[#070910] border border-[#23304C] px-4 py-3.5 flex items-center gap-2.5 text-xs text-[#8A9BB8]">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F0FF]" />
        Loading video description, channel stats, and publish date...
      </div>
    );
  }

  if (!details && !error) return null;

  const previewChapters = chapters.slice(0, 6);
  const keywords = (details?.keywords || []).slice(0, 10);

  return (
    <section
      aria-label="Video description and details"
      className={`mt-3 rounded-xl bg-[#070910] border transition-colors overflow-hidden ${
        expanded ? 'border-[#00F0FF]/45 shadow-[0_0_24px_rgba(0,240,255,0.06)]' : 'border-[#23304C]'
      }`}
    >
      {/* Top Studio Header Rail: Channel identity + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0D111C] border-b border-[#23304C]">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt=""
              loading="lazy"
              className="w-10 h-10 rounded-full object-cover border border-[#00F0FF]/30 shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#151B2B] border border-[#293858] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-[#00F0FF]" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <ReactiveVideoTitle
              title={details?.title || fallbackTitle}
              href={safeOriginalUrl}
              variant="header"
            />
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
              {safeChannelUrl ? (
                <a
                  href={safeChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#C7D4EA] hover:text-[#00F0FF] inline-flex items-center gap-1 transition"
                >
                  {details?.channelName}
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              ) : (
                <span className="font-semibold text-[#C7D4EA]">
                  {details?.channelName || 'Local Media'}
                </span>
              )}
              {details?.subscriberCountText && (
                <span className="inline-flex items-center gap-1 text-[#8A9BB8] font-mono-tabular">
                  <Users className="w-3 h-3 text-[#00F0FF]" />
                  {details.subscriberCountText}
                </span>
              )}
              {details?.category && (
                <span className="text-[11px] text-[#8A9BB8]">· {details.category}</span>
              )}
              {details?.isLive && (
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#FF2A6D]">
                  · Live
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {details?.description?.trim() && (
            <button
              type="button"
              onClick={() => void handleCopyDescription()}
              title="Copy video description"
              aria-label="Copy video description"
              className="min-h-[36px] min-w-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#C7D4EA] hover:border-[#00F0FF]/50 hover:text-[#00F0FF] transition"
            >
              {copiedDesc ? <Check className="w-3.5 h-3.5 text-[#00F0FF]" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{copiedDesc ? 'Copied' : 'Copy'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-controls="velox-extracted-description-body"
            title={expanded ? 'Close extracted description' : 'Open extracted video description'}
            className={`min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold transition ${
              expanded
                ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                : 'bg-[#151B2B] border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/65'
            }`}
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>
              {expanded
                ? 'Hide Description'
                : descriptionLines.length > 0
                  ? `Open Description (${descriptionLines.length} lines)`
                  : 'Open Description'}
            </span>
          </button>
        </div>
      </div>

      {/* Extracted Video Description Section (opened via button above) */}
      {expanded && (
        <div
          id="velox-extracted-description-body"
          className="p-4 space-y-3 border-l-2 border-l-[#00F0FF]"
        >
          {/* Split Quick-Facts Bar (distinct from YouTube's inline text) */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-center rounded-lg bg-[#0D111C] border border-[#23304C] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {details?.viewCount !== null && details?.viewCount !== undefined && (
                <div className="inline-flex items-center gap-1.5 text-[#E6F1FF] font-mono-tabular font-semibold">
                  <Eye className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>{details.viewCount.toLocaleString()} views</span>
                </div>
              )}

            {(details?.relativeAgeText || exactDate) && (
              <div className="inline-flex items-center gap-1.5 text-[#C7D4EA]">
                <Calendar className="w-3.5 h-3.5 text-[#00F0FF]" />
                <span>
                  {details?.relativeAgeText || ''}
                  {details?.relativeAgeText && exactDate ? ' · ' : ''}
                  {exactDate || ''}
                </span>
              </div>
            )}

            {(details?.durationSec || duration > 0) && (
              <div className="inline-flex items-center gap-1.5 text-[#8A9BB8] font-mono-tabular">
                <Clock className="w-3.5 h-3.5 text-[#00F0FF]" />
                <span>{formatClockSec(details?.durationSec || duration)}</span>
              </div>
            )}
          </div>

          {(likes !== null || dislikes !== null) && (
            <div className="flex flex-col gap-1 min-w-[140px]">
              <div className="flex items-center justify-between gap-3 text-[11px] font-mono-tabular">
                {likes !== null && (
                  <span className="inline-flex items-center gap-1 text-[#E6F1FF]">
                    <ThumbsUp className="w-3 h-3 text-[#00F0FF]" />
                    {formatCompactCount(likes)}
                  </span>
                )}
                {dislikes !== null && (
                  <span className="inline-flex items-center gap-1 text-[#C7D4EA]">
                    <ThumbsDown className="w-3 h-3 text-[#FF2A6D]" />
                    {formatCompactCount(dislikes)}
                  </span>
                )}
                {ratio && ratio.total > 0 && (
                  <span className="text-[#8A9BB8]">{ratio.likePercent.toFixed(0)}%</span>
                )}
              </div>
              {ratio && ratio.total > 0 && (
                <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden flex">
                  <div
                    className="h-full bg-[#00F0FF]"
                    style={{ width: `${Math.max(2, Math.min(100, ratio.likePercent))}%` }}
                  />
                  <div
                    className="h-full bg-[#FF2A6D]"
                    style={{ width: `${Math.max(0, Math.min(100, 100 - ratio.likePercent))}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Description Content (preview when collapsed, full rich text when expanded) */}
        {descriptionLines.length > 0 ? (
          <div className="space-y-2">
            <div
              role={!expanded && hasLongDescription ? 'button' : undefined}
              tabIndex={!expanded && hasLongDescription ? 0 : undefined}
              aria-expanded={hasLongDescription ? expanded : undefined}
              onClick={() => {
                if (!expanded && hasLongDescription) setExpanded(true);
              }}
              onKeyDown={(e) => {
                if (!expanded && hasLongDescription && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  setExpanded(true);
                }
              }}
              className={
                expanded
                  ? 'space-y-1.5'
                  : `space-y-1 max-h-24 overflow-hidden relative ${hasLongDescription ? 'cursor-pointer' : ''}`
              }
            >
              {(expanded ? descriptionLines : descriptionLines.slice(0, 5)).map((line, i) =>
                renderRichLine(line, i)
              )}
              {!expanded && hasLongDescription && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#070910] to-transparent"
                />
              )}
            </div>
            {hasLongDescription && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="min-h-[34px] inline-flex items-center gap-1 text-xs font-semibold text-[#00F0FF] hover:underline"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    Show less
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    Read full description ({descriptionLines.length} lines)
                  </>
                )}
              </button>
            )}
          </div>
        ) : error ? (
          <p className="text-xs text-[#8A9BB8]">{error}</p>
        ) : (
          <p className="text-xs text-[#8A9BB8]">No description provided by this source.</p>
        )}

        {/* Quick Chapter Jump Strip inside expanded description */}
        {expanded && previewChapters.length > 1 && (
          <div className="pt-2 border-t border-[#23304C] space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8A9BB8] inline-flex items-center gap-1.5">
              <ListVideo className="w-3.5 h-3.5 text-[#00F0FF]" />
              Moments in This Video
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {previewChapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onSeek(ch.startSec)}
                  className="min-h-[38px] flex items-center justify-between gap-2 rounded-lg bg-[#0D111C] border border-[#23304C] px-2.5 py-1.5 text-left hover:border-[#00F0FF]/50 transition"
                >
                  <span className="text-xs text-[#E6F1FF] truncate">{ch.title}</span>
                  <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                    {formatClockSec(ch.startSec)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Extra Facts & Keywords */}
        {expanded &&
          ((details?.extraFacts && details.extraFacts.length > 0) || keywords.length > 0) && (
            <div className="pt-2 border-t border-[#23304C] space-y-2">
              {details?.extraFacts && details.extraFacts.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8A9BB8]">
                  {details.extraFacts.map((fact) => (
                    <span key={fact.label}>
                      <strong className="text-[#C7D4EA] font-semibold">{fact.label}:</strong>{' '}
                      {fact.value}
                    </span>
                  ))}
                </div>
              )}
              {keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {keywords.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-0.5 rounded bg-[#0D111C] border border-[#23304C] px-2 py-0.5 text-[11px] text-[#8A9BB8]"
                    >
                      <Hash className="w-2.5 h-2.5 text-[#00F0FF]" />
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
