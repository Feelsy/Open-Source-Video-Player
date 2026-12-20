import React, { useEffect, useRef, useState } from 'react';
import { AudioWaveform, Film, Tv } from 'lucide-react';
import { SponsorSegment, VideoChapter } from '../types';
import { getSponsorCategoryMeta } from '../utils/sponsorBlock';
import { findChapterAtTime } from '../utils/videoChapters';

export interface ScrubberPreviewState {
  time: number;
  pct: number;
}

interface ScrubberPreviewProps {
  preview: ScrubberPreviewState | null;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo';
  activeMediaUrl: string;
  embedVideoId: string;
  duration: number;
  activeQualityLabel?: string;
  sponsorSegments: SponsorSegment[];
  chapters?: VideoChapter[];
}

function formatPreviewClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getYouTubeScrubberThumbUrl(videoId: string, pct: number): string {
  if (!videoId) return '';
  if (pct < 15) return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  if (pct < 42) return `https://i.ytimg.com/vi/${videoId}/1.jpg`;
  if (pct < 72) return `https://i.ytimg.com/vi/${videoId}/2.jpg`;
  return `https://i.ytimg.com/vi/${videoId}/3.jpg`;
}

export const ScrubberPreview: React.FC<ScrubberPreviewProps> = ({
  preview,
  sourceType,
  activeMediaUrl,
  embedVideoId,
  duration,
  activeQualityLabel,
  sponsorSegments,
  chapters = [],
}) => {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastSeekAtRef = useRef<number>(0);
  const [ytFallback, setYtFallback] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const canRenderVideoPreview =
    (sourceType === 'file' || sourceType === 'url') && Boolean(activeMediaUrl);

  const ytThumbUrl =
    sourceType === 'youtube' && embedVideoId && preview
      ? ytFallback
        ? `https://i.ytimg.com/vi/${embedVideoId}/mqdefault.jpg`
        : getYouTubeScrubberThumbUrl(embedVideoId, preview.pct)
      : '';

  useEffect(() => {
    setYtFallback(false);
  }, [embedVideoId, preview?.pct]);

  useEffect(() => {
    setVideoReady(false);
  }, [activeMediaUrl, sourceType]);

  // Throttle preview video seeking to keep timeline scrubbing responsive
  useEffect(() => {
    if (!canRenderVideoPreview || !preview || !previewVideoRef.current) return;
    const vid = previewVideoRef.current;
    if (vid.readyState < 1) return;

    const now = performance.now();
    if (now - lastSeekAtRef.current < 75) return;
    lastSeekAtRef.current = now;

    const clampedTime = Math.max(0, Math.min(preview.time, duration > 0 ? duration : preview.time));
    if (Math.abs(vid.currentTime - clampedTime) > 0.15) {
      try {
        vid.currentTime = clampedTime;
      } catch {
        // Ignore seek errors before metadata finishes
      }
    }
  }, [canRenderVideoPreview, preview, duration]);

  if (!preview) return null;

  const clampedPct = Math.max(12, Math.min(88, preview.pct));
  const hoveredSegment = sponsorSegments.find(
    (seg) => preview.time >= seg.segment[0] && preview.time <= seg.segment[1]
  );
  const sponsorMeta = hoveredSegment ? getSponsorCategoryMeta(hoveredSegment.category) : null;
  const hoveredChapter = findChapterAtTime(chapters, preview.time);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute bottom-full mb-2.5 z-30 w-44 rounded-lg bg-[#0D111C] border border-[#00F0FF]/55 shadow-[0_8px_28px_rgba(0,0,0,0.65)] overflow-hidden"
      style={{
        left: `${clampedPct}%`,
        transform: 'translateX(-50%)',
      }}
    >
      <div className="relative aspect-video w-full bg-[#070910] flex items-center justify-center overflow-hidden">
        {sourceType === 'youtube' && ytThumbUrl && (
          <img
            src={ytThumbUrl}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setYtFallback(true)}
            className="w-full h-full object-cover"
          />
        )}

        {canRenderVideoPreview && (
          <>
            <video
              ref={previewVideoRef}
              src={activeMediaUrl}
              muted
              playsInline
              preload="metadata"
              onLoadedData={() => setVideoReady(true)}
              onLoadedMetadata={(e) => {
                setVideoReady(true);
                if (preview) {
                  try {
                    e.currentTarget.currentTime = preview.time;
                  } catch {
                    // Ignore initial seek error
                  }
                }
              }}
              className={`w-full h-full object-cover ${videoReady ? 'opacity-100' : 'opacity-0'}`}
            />
            {!videoReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[#8A9BB8]">
                <Film className="w-5 h-5 text-[#00F0FF]" />
                <span className="text-[10px] font-mono-tabular">Seeking frame...</span>
              </div>
            )}
          </>
        )}

        {sourceType === 'hls' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#0D111C] to-[#070910] text-[#C7D4EA]">
            <Tv className="w-5 h-5 text-[#00F0FF]" />
            <span className="text-[10px] font-mono-tabular uppercase tracking-wider">
              HLS Stream {activeQualityLabel ? `· ${activeQualityLabel}` : ''}
            </span>
          </div>
        )}

        {sourceType === 'vimeo' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#0D111C] to-[#070910] text-[#C7D4EA]">
            <Film className="w-5 h-5 text-[#00F0FF]" />
            <span className="text-[10px] font-mono-tabular uppercase tracking-wider">
              Vimeo Timeline
            </span>
          </div>
        )}

        {sourceType === 'sample' && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#0D111C] to-[#070910] text-[#C7D4EA]">
            <AudioWaveform className="w-5 h-5 text-[#00F0FF]" />
            <span className="text-[10px] font-mono-tabular">Speech Cadence</span>
          </div>
        )}

        <div className="absolute bottom-1.5 right-1.5 rounded bg-[#07080D]/90 border border-[#00F0FF]/40 px-1.5 py-0.5 text-[11px] font-mono-tabular font-bold text-[#E6F1FF]">
          {formatPreviewClock(preview.time)}
        </div>
      </div>

      {hoveredChapter && (
        <div className="px-2 py-1.5 bg-[#070910] border-t border-[#23304C]">
          <p className="text-[11px] font-semibold text-[#E6F1FF] line-clamp-2 leading-snug">
            {hoveredChapter.title}
          </p>
          {hoveredChapter.isAutoGenerated && (
            <p className="text-[10px] text-[#8A9BB8] mt-0.5">Auto-generated chapter</p>
          )}
        </div>
      )}

      {sponsorMeta && (
        <div className="px-2 py-1 bg-[#070910] border-t border-[#23304C] flex items-center gap-1.5">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: sponsorMeta.color }}
          />
          <span className="text-[10px] font-medium text-[#E6F1FF] truncate">
            {sponsorMeta.label}
          </span>
        </div>
      )}
    </div>
  );
};
