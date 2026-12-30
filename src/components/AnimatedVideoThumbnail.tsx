import React, { useEffect, useState } from 'react';
import { Film, Play } from 'lucide-react';
import { getOptimizedImageUrl } from '../utils/imageService';

interface AnimatedVideoThumbnailProps {
  animatedEnabled: boolean;
  kind: 'youtube' | 'video' | 'other';
  videoId?: string;
  staticSrc?: string;
  videoPreviewSrc?: string;
  alt: string;
  durationLabel?: string;
  progressPercent?: number;
  fallbackIcon?: React.ReactNode;
  className?: string;
}

const YT_CYCLE_FRAMES = ['1.jpg', '2.jpg', '3.jpg', 'mqdefault.jpg'] as const;

export const AnimatedVideoThumbnail: React.FC<AnimatedVideoThumbnailProps> = ({
  animatedEnabled,
  kind,
  videoId,
  staticSrc,
  videoPreviewSrc,
  alt,
  durationLabel,
  progressPercent = 0,
  fallbackIcon,
  className = '',
}) => {
  const [isHovering, setIsHovering] = useState(false);
  const [frameIndex, setFrameIndex] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [useRawFallback, setUseRawFallback] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  const shouldAnimate = animatedEnabled && isHovering;

  useEffect(() => {
    if (!shouldAnimate || kind !== 'youtube' || !videoId) {
      setFrameIndex(0);
      return;
    }

    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % YT_CYCLE_FRAMES.length);
    }, 650);

    return () => window.clearInterval(timer);
  }, [shouldAnimate, kind, videoId]);

  useEffect(() => {
    setImgFailed(false);
    setUseRawFallback(false);
    setVideoFailed(false);
  }, [staticSrc, videoId, videoPreviewSrc]);

  const encodedYtId = videoId ? encodeURIComponent(videoId) : '';
  const rawImgSrc =
    shouldAnimate && kind === 'youtube' && encodedYtId && !imgFailed
      ? `https://i.ytimg.com/vi/${encodedYtId}/${YT_CYCLE_FRAMES[frameIndex]}`
      : staticSrc;
  const activeImgSrc = useRawFallback
    ? rawImgSrc
    : getOptimizedImageUrl(rawImgSrc, 320) || rawImgSrc;

  const canPlayHoverVideo =
    shouldAnimate && kind === 'video' && Boolean(videoPreviewSrc) && !videoFailed;

  return (
    <div
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      onFocus={() => setIsHovering(true)}
      onBlur={() => setIsHovering(false)}
      className={`relative overflow-hidden bg-[#070910] border border-[#23304C] shrink-0 ${className}`}
    >
      {canPlayHoverVideo ? (
        <video
          src={videoPreviewSrc}
          muted
          loop
          playsInline
          autoPlay
          preload="metadata"
          onError={() => setVideoFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : activeImgSrc && (!imgFailed || (shouldAnimate && kind === 'youtube' && Boolean(staticSrc))) ? (
        <img
          src={imgFailed && staticSrc ? staticSrc : activeImgSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!useRawFallback && activeImgSrc?.startsWith('/api/image-proxy')) {
              setUseRawFallback(true);
              return;
            }
            if (!imgFailed) setImgFailed(true);
          }}
          className={`w-full h-full object-cover transition-transform duration-300 ${
            shouldAnimate ? 'scale-[1.05]' : 'scale-100'
          }`}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#101626]">
          {fallbackIcon || <Film className="w-5 h-5 text-[#00F0FF]/80" />}
        </div>
      )}

      {shouldAnimate && (kind === 'youtube' || canPlayHoverVideo) && (
        <>
          <span className="pointer-events-none absolute top-1 right-1 inline-flex items-center gap-1 rounded bg-[#07080D]/85 border border-[#00F0FF]/45 px-1.5 py-0.5 text-[9px] font-mono-tabular font-bold text-[#00F0FF] leading-none">
            <Play className="w-2.5 h-2.5" />
            Preview
          </span>
          {kind === 'youtube' && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 right-0 h-0.5 bg-[#151B2B]"
            >
              <div
                className="h-full bg-[#00F0FF] transition-all duration-300"
                style={{ width: `${((frameIndex + 1) / YT_CYCLE_FRAMES.length) * 100}%` }}
              />
            </div>
          )}
        </>
      )}

      {durationLabel && (
        <span className="absolute bottom-1.5 right-1 px-1 py-0.5 rounded bg-[#07080D]/90 border border-[#23304C] font-mono-tabular text-[10px] font-semibold text-[#E6F1FF] leading-none">
          {durationLabel}
        </span>
      )}

      {progressPercent > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#151B2B]">
          <div className="h-full bg-[#00F0FF]" style={{ width: `${progressPercent}%` }} />
        </div>
      )}
    </div>
  );
};
