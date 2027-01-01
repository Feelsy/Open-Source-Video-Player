import React from 'react';

interface VeloxBrandMarkProps {
  size?: number;
  framed?: boolean;
  className?: string;
  accentColor?: string;
  showWordmark?: boolean;
  wordmarkClassName?: string;
}

/**
 * Unified geometric play-chevron brand mark for Velox.
 * Inherits the active theme accent variable (--vx-accent) by default so every
 * theme, Daylight, High-Contrast, Calm look, and custom accent recolor it live.
 */
export const VeloxBrandMark: React.FC<VeloxBrandMarkProps> = ({
  size = 32,
  framed = true,
  className = '',
  accentColor = 'var(--vx-accent)',
  showWordmark = false,
  wordmarkClassName = '',
}) => {
  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={framed ? 'shrink-0' : `shrink-0 ${className}`}
      aria-hidden="true"
    >
      {framed && (
        <rect
          x="1.25"
          y="1.25"
          width="29.5"
          height="29.5"
          rx="7"
          fill="var(--vx-surface)"
          stroke={accentColor}
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
      )}
      <path d="M10.2 9.2L19 16L10.2 22.8V9.2Z" fill={accentColor} />
      <path
        d="M17.8 10.6L23.8 16L17.8 21.4"
        stroke={accentColor}
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.74"
      />
    </svg>
  );

  if (!showWordmark) {
    return framed && className ? <span className={`inline-flex shrink-0 ${className}`}>{svg}</span> : svg;
  }

  // Match the visual width of VELOX by trimming the trailing letter-spacing after "X".
  const trailingTrackingClass = wordmarkClassName.includes('tracking-[0.12em]')
    ? 'right-[0.12em]'
    : 'right-[0.08em]';

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 ${className}`}>
      {svg}
      <span
        className={`relative inline-flex flex-col font-display font-bold tracking-[0.08em] text-[var(--vx-text)] leading-none ${wordmarkClassName}`}
      >
        <span>VELOX</span>
        <span
          aria-hidden="true"
          className={`vx-brand-glow-line absolute left-0 ${trailingTrackingClass} -bottom-[4px]`}
        />
      </span>
    </span>
  );
};
