import React, { useEffect, useRef } from 'react';

interface AmbilightBackdropProps {
  enabled: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isEmbedSource: boolean;
  blurPx: number;
  brightness: number;
  saturation: number;
  throttled?: boolean;
  fallbackColor?: string;
}

/**
 * Dynamic ambient lighting (Ambilight) that samples edge pixels from the active video
 * onto a tiny 16x9 canvas at ~10fps for minimal CPU overhead. Gracefully falls back
 * on cross-origin/embed players so playback is never disrupted.
 */
export const AmbilightBackdrop: React.FC<AmbilightBackdropProps> = ({
  enabled,
  videoRef,
  isEmbedSource,
  blurPx,
  brightness,
  saturation,
  throttled = false,
  fallbackColor = '#00F0FF',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const taintedRef = useRef(false);

  useEffect(() => {
    taintedRef.current = false;
  }, [isEmbedSource, enabled]);

  useEffect(() => {
    if (!enabled || throttled || isEmbedSource) return;
    let alive = true;
    const draw = () => {
      if (!alive) return;
      const vid = videoRef.current;
      const canvas = canvasRef.current;
      if (!vid || !canvas || vid.readyState < 2 || vid.videoWidth === 0 || taintedRef.current) {
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      try {
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        // Probe one pixel once to detect CORS canvas taint cleanly
        ctx.getImageData(0, 0, 1, 1);
      } catch {
        taintedRef.current = true;
      }
    };
    draw();
    const timer = window.setInterval(draw, 100);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled, throttled, isEmbedSource, videoRef]);

  if (!enabled) return null;

  const filterCss = `blur(${Math.max(12, Math.min(96, blurPx))}px) brightness(${Math.max(
    40,
    Math.min(180, brightness)
  )}%) saturate(${Math.max(50, Math.min(250, saturation))}%)`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -inset-6 sm:-inset-10 z-0 overflow-visible opacity-85 transition-opacity duration-300"
      style={{ filter: filterCss }}
    >
      {isEmbedSource ? (
        <div
          className="w-full h-full rounded-3xl opacity-55"
          style={{
            background: `radial-gradient(circle at 20% 30%, ${fallbackColor}99, transparent 58%), radial-gradient(circle at 80% 70%, #FF2A6D77, transparent 58%)`,
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          width={16}
          height={9}
          className="w-full h-full rounded-3xl"
        />
      )}
    </div>
  );
};
