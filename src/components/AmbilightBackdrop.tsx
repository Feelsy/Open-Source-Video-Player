import React, { useEffect, useRef } from 'react';

interface AmbilightBackdropProps {
  enabled: boolean;
  cinematicEnabled?: boolean;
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
 *
 * When `cinematicEnabled` is true, also updates CSS variables `--vx-cinema-c1` /
 * `--vx-cinema-c2` (~3fps) for the subtle page-wide cinema wash.
 */
export const AmbilightBackdrop: React.FC<AmbilightBackdropProps> = ({
  enabled,
  cinematicEnabled = false,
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
  const lastWashUpdateRef = useRef(0);

  useEffect(() => {
    taintedRef.current = false;
  }, [isEmbedSource, enabled, cinematicEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    const clearWash = () => {
      root.style.setProperty('--vx-cinema-c1', 'transparent');
      root.style.setProperty('--vx-cinema-c2', 'transparent');
      delete root.dataset.cinemaActive;
    };

    const shouldSample = (enabled || cinematicEnabled) && !throttled && !isEmbedSource;
    if (!shouldSample) {
      clearWash();
      return;
    }

    if (cinematicEnabled) {
      root.dataset.cinemaActive = 'true';
    } else {
      clearWash();
    }

    let alive = true;
    const draw = () => {
      if (!alive) return;
      const vid = videoRef.current;
      const canvas = canvasRef.current;
      if (!vid || !canvas || vid.readyState < 2 || vid.videoWidth === 0 || taintedRef.current) {
        return;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: cinematicEnabled });
      if (!ctx) return;
      try {
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        if (cinematicEnabled) {
          const now = performance.now();
          if (now - lastWashUpdateRef.current >= 340) {
            lastWashUpdateRef.current = now;
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let lr = 0;
            let lg = 0;
            let lb = 0;
            let lc = 0;
            let rr = 0;
            let rg = 0;
            let rb = 0;
            let rc = 0;
            const midX = canvas.width / 2;
            for (let y = 0; y < canvas.height; y++) {
              for (let x = 0; x < canvas.width; x++) {
                const i = (y * canvas.width + x) * 4;
                if (x < midX) {
                  lr += img[i];
                  lg += img[i + 1];
                  lb += img[i + 2];
                  lc++;
                } else {
                  rr += img[i];
                  rg += img[i + 1];
                  rb += img[i + 2];
                  rc++;
                }
              }
            }
            if (lc > 0 && rc > 0) {
              root.style.setProperty(
                '--vx-cinema-c1',
                `rgba(${Math.round(lr / lc)}, ${Math.round(lg / lc)}, ${Math.round(lb / lc)}, 0.55)`
              );
              root.style.setProperty(
                '--vx-cinema-c2',
                `rgba(${Math.round(rr / rc)}, ${Math.round(rg / rc)}, ${Math.round(rb / rc)}, 0.55)`
              );
            }
          }
        } else {
          // Probe one pixel once to detect CORS canvas taint cleanly
          ctx.getImageData(0, 0, 1, 1);
        }
      } catch {
        taintedRef.current = true;
        clearWash();
      }
    };
    draw();
    const timer = window.setInterval(draw, enabled ? 100 : 350);
    return () => {
      alive = false;
      window.clearInterval(timer);
      clearWash();
    };
  }, [enabled, cinematicEnabled, throttled, isEmbedSource, videoRef]);

  if (!enabled && !cinematicEnabled) return null;

  if (!enabled && cinematicEnabled) {
    if (isEmbedSource) return null;
    return (
      <canvas
        ref={canvasRef}
        width={16}
        height={9}
        aria-hidden="true"
        className="pointer-events-none fixed opacity-0 w-px h-px -left-10 -top-10"
      />
    );
  }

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
