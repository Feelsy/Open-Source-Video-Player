import React from 'react';
import { ExternalLink, ShieldAlert, Upload, Youtube } from 'lucide-react';
import { YouTubeEmbedErrorInfo } from '../../types';

interface YouTubeRecoveryOverlayProps {
  errorInfo: YouTubeEmbedErrorInfo;
  youtubeUrl: string;
  usingNoCookieOrPrivate: boolean;
  youtubeSignedIn: boolean;
  onSwitchToStandardEmbed: () => void;
  onConnectYouTube?: () => void;
  onUploadLocalFile: () => void;
  onOpenBridge: () => void;
  onDismiss: () => void;
}

export const YouTubeRecoveryOverlay: React.FC<YouTubeRecoveryOverlayProps> = ({
  errorInfo,
  youtubeUrl,
  usingNoCookieOrPrivate,
  youtubeSignedIn,
  onSwitchToStandardEmbed,
  onConnectYouTube,
  onUploadLocalFile,
  onOpenBridge,
  onDismiss,
}) => {
  const isRestricted = errorInfo.reason === 'age-or-embed-restricted';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute inset-0 z-[32] flex items-start sm:items-center justify-center overflow-y-auto bg-black/88 backdrop-blur-sm p-3 sm:p-6"
    >
      <div className="w-full max-w-lg max-h-full overflow-y-auto rounded-xl bg-[#0D111C]/95 border border-[#293858] p-4 sm:p-6 space-y-3.5 sm:space-y-4 shadow-2xl my-auto">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#FF2A6D]/15 border border-[#FF2A6D]/45 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-[#FF6B9A]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
              {isRestricted
                ? 'YouTube Blocked Embedded Playback'
                : 'YouTube Video Could Not Play'}
            </h3>
            <p className="text-xs text-[#C7D4EA] mt-1 leading-relaxed">
              {errorInfo.message}
            </p>
            {isRestricted && (
              <p className="text-[11px] text-[#8A9BB8] mt-1.5 leading-relaxed">
                Note: YouTube does not expose age-restricted streams through OAuth tokens. Standard embeds allow your browser&apos;s own YouTube session cookie to apply when permitted; otherwise, open the video directly on YouTube.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {usingNoCookieOrPrivate && isRestricted && (
            <button
              type="button"
              onClick={onSwitchToStandardEmbed}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 text-xs font-bold text-[#07080D] hover:opacity-90 transition"
            >
              <Youtube className="w-4 h-4" />
              Switch to Standard Embed
            </button>
          )}
          <a
            href={youtubeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 transition"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#00F0FF]" />
            Open on YouTube
          </a>
          {!youtubeSignedIn && onConnectYouTube && isRestricted && (
            <button
              type="button"
              onClick={onConnectYouTube}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60 transition"
            >
              <Youtube className="w-3.5 h-3.5 text-[#FF6B9A]" />
              Connect YouTube
            </button>
          )}
          <button
            type="button"
            onClick={onUploadLocalFile}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60 transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Local File
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#23304C] text-[11px] text-[#8A9BB8]">
          <button
            type="button"
            onClick={onOpenBridge}
            className="text-[#00F0FF] hover:underline font-medium"
          >
            Use Velox Floating HUD on YouTube →
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="text-[#8A9BB8] hover:text-[#E6F1FF] font-medium"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
};
