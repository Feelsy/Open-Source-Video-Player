import React from 'react';
import type { SubtitleDisplayMode, TranscriptCue } from '../types';
import type {
  SubtitleOverlayFont,
  SubtitleOverlayMaxWidth,
  SubtitleOverlaySize,
  TranscriptUiPrefs,
} from '../utils/transcriptVault';

interface SubtitleOverlayProps {
  cue: TranscriptCue | null;
  translatedText?: string;
  displayMode?: SubtitleDisplayMode;
  prefs: TranscriptUiPrefs;
  controlsVisible: boolean;
  isFullscreen?: boolean;
}

const SIZE_CLASSES: Record<SubtitleOverlaySize, string> = {
  sm: 'text-xs sm:text-sm leading-snug',
  md: 'text-sm sm:text-base leading-snug',
  lg: 'text-base sm:text-lg md:text-xl leading-snug',
  xl: 'text-lg sm:text-2xl md:text-[28px] leading-snug',
};

const TRANSLATION_SIZE_CLASSES: Record<SubtitleOverlaySize, string> = {
  sm: 'text-[11px] sm:text-xs leading-snug',
  md: 'text-xs sm:text-sm leading-snug',
  lg: 'text-sm sm:text-base leading-snug',
  xl: 'text-base sm:text-xl leading-snug',
};

const FONT_CLASSES: Record<SubtitleOverlayFont, string> = {
  sans: 'font-sans',
  mono: 'font-mono-tabular',
  serif: 'font-serif',
  display: 'font-display tracking-wide',
};

const MAX_WIDTH_CLASSES: Record<SubtitleOverlayMaxWidth, string> = {
  compact: 'max-w-[78%] sm:max-w-[64%]',
  standard: 'max-w-[92%] sm:max-w-[82%]',
  wide: 'max-w-[96%] sm:max-w-[94%]',
};

export function buildSubtitleSurfaceStyle(prefs: TranscriptUiPrefs): React.CSSProperties {
  const alpha = Math.max(0.2, Math.min(1, prefs.overlayBgOpacity / 100));
  if (prefs.overlayBackground === 'outline') {
    return {
      color: prefs.overlayTextColor,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      textShadow:
        '0 2px 3px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.9), 1px 1px 0 rgba(0,0,0,0.92), -1px -1px 0 rgba(0,0,0,0.92), 1px -1px 0 rgba(0,0,0,0.92), -1px 1px 0 rgba(0,0,0,0.92)',
    };
  }
  if (prefs.overlayBackground === 'solid') {
    return {
      color: prefs.overlayTextColor,
      backgroundColor: `rgba(0, 0, 0, ${alpha})`,
      borderColor: `rgba(255, 255, 255, ${Math.min(0.18, alpha * 0.16)})`,
    };
  }
  if (prefs.overlayBackground === 'accent-tint') {
    return {
      color: prefs.overlayTextColor,
      backgroundColor: `rgba(7, 16, 28, ${alpha})`,
      borderColor: `rgba(0, 240, 255, ${Math.min(0.55, 0.25 + alpha * 0.25)})`,
    };
  }
  return {
    color: prefs.overlayTextColor,
    backgroundColor: `rgba(4, 6, 13, ${alpha})`,
    borderColor: `rgba(255, 255, 255, ${Math.min(0.14, alpha * 0.12)})`,
  };
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  cue,
  translatedText,
  displayMode = 'both',
  prefs,
  controlsVisible,
  isFullscreen = false,
}) => {
  const original = cue?.text?.trim() || '';
  const translated = translatedText?.trim() || '';

  const showOriginal =
    Boolean(original) && (displayMode === 'original' || displayMode === 'both' || !translated);
  const showTranslation =
    Boolean(translated) && (displayMode === 'translated' || displayMode === 'both');

  if (!prefs.overlayEnabled || (!showOriginal && !showTranslation)) {
    return null;
  }

  let positionStyle: React.CSSProperties = {};
  let positionClass = '';
  if (prefs.overlayPosition === 'top') {
    positionClass = 'top-0';
    positionStyle = { top: `${(controlsVisible ? 56 : 18) + prefs.overlayVerticalOffsetPx}px` };
  } else if (prefs.overlayPosition === 'center') {
    positionClass = 'top-1/2 -translate-y-1/2';
  } else {
    const baseBottom = controlsVisible ? (isFullscreen ? 112 : 92) : isFullscreen ? 34 : 20;
    positionStyle = { bottom: `${baseBottom + prefs.overlayVerticalOffsetPx}px` };
  }

  const surfaceStyle = buildSubtitleSurfaceStyle(prefs);
  const backdropClass =
    prefs.overlayBackground === 'scrim' || prefs.overlayBackground === 'accent-tint'
      ? 'backdrop-blur-[3px] shadow-[0_6px_24px_rgba(0,0,0,0.6)] border'
      : prefs.overlayBackground === 'solid'
        ? 'shadow-[0_6px_20px_rgba(0,0,0,0.7)] border'
        : 'border-0';

  return (
    <div
      aria-live="polite"
      style={positionStyle}
      className={`pointer-events-none absolute inset-x-3 sm:inset-x-6 z-20 flex justify-center transition-[bottom,top] duration-200 ${positionClass}`}
    >
      <div
        style={surfaceStyle}
        className={`rounded-md px-3 py-1.5 sm:px-4 sm:py-2 text-center ${FONT_CLASSES[prefs.overlayFont]} ${MAX_WIDTH_CLASSES[prefs.overlayMaxWidth]} ${prefs.overlayBold ? 'font-bold' : 'font-medium'} ${backdropClass}`}
      >
        {showOriginal && (
          <div className={SIZE_CLASSES[prefs.overlaySize]}>{original}</div>
        )}
        {showTranslation && (
          <div
            className={
              showOriginal
                ? `mt-1 pt-1 border-t border-white/15 text-[#7DEEFF] ${TRANSLATION_SIZE_CLASSES[prefs.overlaySize]}`
                : SIZE_CLASSES[prefs.overlaySize]
            }
          >
            {translated}
          </div>
        )}
      </div>
    </div>
  );
};
