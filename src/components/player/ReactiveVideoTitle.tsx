import React from 'react';
import { ExternalLink } from 'lucide-react';
import { isSafeHttpUrl } from '../../utils/runtimeValidation';
import { requestSafeLinkOpen } from '../../utils/safeLinkGuard';

export interface ResolveOriginalVideoUrlInput {
  sourceType: string;
  activeOriginalUrl?: string | null;
  activeMediaUrl?: string | null;
  embedVideoId?: string | null;
  detailsUrl?: string | null;
}

/**
 * Resolves a safe external watch/source URL for the active video, returning null
 * for local files, blob URLs, built-in samples, or unsafe protocols.
 */
export function resolveOriginalVideoUrl({
  sourceType,
  activeOriginalUrl,
  activeMediaUrl,
  embedVideoId,
  detailsUrl,
}: ResolveOriginalVideoUrlInput): string | null {
  if (sourceType === 'sample' || sourceType === 'file') {
    return null;
  }

  const trimmedOrig = activeOriginalUrl?.trim() || '';
  if (trimmedOrig && !trimmedOrig.startsWith('blob:') && isSafeHttpUrl(trimmedOrig)) {
    return trimmedOrig;
  }

  const trimmedId = embedVideoId?.trim() || '';
  if (trimmedId) {
    if (sourceType === 'youtube') {
      const candidate = `https://www.youtube.com/watch?v=${encodeURIComponent(trimmedId)}`;
      if (isSafeHttpUrl(candidate)) return candidate;
    } else if (sourceType === 'vimeo') {
      const candidate = `https://vimeo.com/${encodeURIComponent(trimmedId)}`;
      if (isSafeHttpUrl(candidate)) return candidate;
    } else if (sourceType === 'twitch') {
      const candidate = `https://www.twitch.tv/${encodeURIComponent(trimmedId)}`;
      if (isSafeHttpUrl(candidate)) return candidate;
    }
  }

  const trimmedDetails = detailsUrl?.trim() || '';
  if (trimmedDetails && !trimmedDetails.startsWith('blob:') && isSafeHttpUrl(trimmedDetails)) {
    return trimmedDetails;
  }

  if (sourceType === 'url' || sourceType === 'hls') {
    const trimmedMedia = activeMediaUrl?.trim() || '';
    if (trimmedMedia && !trimmedMedia.startsWith('blob:') && isSafeHttpUrl(trimmedMedia)) {
      return trimmedMedia;
    }
  }

  return null;
}

export interface ReactiveVideoTitleProps {
  title: string;
  href?: string | null;
  variant: 'hud' | 'hud-fullscreen' | 'header';
  className?: string;
}

/**
 * Enlarged video title with safe external linking and reactive cyan glow,
 * animated underline, and external-link icon reveal on hover/focus.
 */
export const ReactiveVideoTitle: React.FC<ReactiveVideoTitleProps> = ({
  title,
  href,
  variant,
  className = '',
}) => {
  const safeHref =
    href && !href.startsWith('blob:') && isSafeHttpUrl(href.trim()) ? href.trim() : null;

  const isHud = variant === 'hud' || variant === 'hud-fullscreen';
  const isFullscreenHud = variant === 'hud-fullscreen';
  const typographyClass = isFullscreenHud
    ? 'text-base sm:text-lg font-semibold leading-tight max-w-[260px] sm:max-w-[500px] md:max-w-[620px]'
    : isHud
      ? 'text-sm sm:text-[15px] font-semibold leading-tight max-w-[240px] sm:max-w-[440px] md:max-w-[540px]'
      : 'font-display text-lg sm:text-[21px] font-bold leading-snug text-[#E6F1FF]';

  const textClass = isHud ? 'truncate' : 'line-clamp-2 [text-wrap:balance]';

  if (!safeHref) {
    if (isHud) {
      return (
        <span className={`${typographyClass} ${textClass} inline-block min-w-0 ${className}`}>
          {title}
        </span>
      );
    }
    return (
      <h3 className={`${typographyClass} ${textClass} min-w-0 ${className}`}>
        {title}
      </h3>
    );
  }

  const linkContent = (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        requestSafeLinkOpen({
          url: safeHref,
          source: 'external',
          label: title,
        });
      }}
      onPointerDown={(e) => e.stopPropagation()}
      title="Open original video in a new tab"
      aria-label={`Open ${title} in a new tab`}
      className={`vx-title-link group relative inline-flex items-center gap-1.5 min-w-0 max-w-full pb-0.5 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${typographyClass} ${className}`}
    >
      <span className={`relative min-w-0 ${textClass}`}>
        {title}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[#00F0FF] shadow-[0_0_8px_rgba(0,240,255,0.65)] origin-left scale-x-0 group-hover:scale-x-100 group-focus-visible:scale-x-100 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
        />
      </span>
      <ExternalLink
        aria-hidden="true"
        className={`${
          isFullscreenHud ? 'w-4 h-4' : isHud ? 'w-3.5 h-3.5' : 'w-4 h-4'
        } shrink-0 text-[#00F0FF] opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 motion-reduce:transition-none`}
      />
    </a>
  );

  if (isHud) {
    return linkContent;
  }

  return <h3 className="min-w-0 max-w-full">{linkContent}</h3>;
};
