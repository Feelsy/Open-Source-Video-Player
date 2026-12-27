import React, { useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Film,
  ImagePlus,
  Lock,
  Maximize2,
  Minimize2,
  PenTool,
  Trash2,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';

interface StrokePoint {
  x: number;
  y: number;
}

interface DrawStroke {
  points: StrokePoint[];
  color: string;
  size: number;
  eraser: boolean;
}

export interface TempOverlayImage {
  url: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  opacity: number;
  isGif?: boolean;
  fileName?: string;
}

export interface DrawStencilImage {
  url: string;
  opacity: number;
  fileName?: string;
}

export const MAX_OVERLAY_WIDTH_PCT = 92;
export const MIN_OVERLAY_WIDTH_PCT = 8;
export const MAX_OVERLAY_HEIGHT_PCT = 82;

interface FullscreenAnnotationOverlayProps {
  isFullscreen: boolean;
  drawMode: boolean;
  onCloseDrawMode: () => void;
  drawStencil?: DrawStencilImage | null;
  onChangeDrawStencil?: React.Dispatch<React.SetStateAction<DrawStencilImage | null>>;
  onRemoveDrawStencil?: () => void;
  overlayImage: TempOverlayImage | null;
  onChangeOverlayImage: React.Dispatch<React.SetStateAction<TempOverlayImage | null>>;
  onRemoveOverlayImage: () => void;
  onTriggerInsertImage?: () => void;
  onTriggerInsertGif?: () => void;
  controlsVisible: boolean;
}

const PEN_COLORS = ['#00F0FF', '#FF4D7D', '#FACC15', '#34D399', '#FFFFFF', '#07080D'];

function clampImageBounds(
  xPct: number,
  yPct: number,
  widthPct: number
): { xPct: number; yPct: number; widthPct: number } {
  const safeW = Math.max(MIN_OVERLAY_WIDTH_PCT, Math.min(MAX_OVERLAY_WIDTH_PCT, widthPct));
  const maxX = Math.max(0, 100 - safeW);
  // Keep vertical position clamped so top/bottom player controls remain reachable
  const maxY = safeW >= 65 ? 16 : 78;
  return {
    widthPct: safeW,
    xPct: Math.max(0, Math.min(maxX, xPct)),
    yPct: Math.max(2, Math.min(maxY, yPct)),
  };
}

export const FullscreenAnnotationOverlay: React.FC<FullscreenAnnotationOverlayProps> = ({
  isFullscreen,
  drawMode,
  onCloseDrawMode,
  drawStencil,
  onChangeDrawStencil,
  onRemoveDrawStencil,
  overlayImage,
  onChangeOverlayImage,
  onRemoveOverlayImage,
  onTriggerInsertImage,
  onTriggerInsertGif,
  controlsVisible,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [penColor, setPenColor] = useState<string>('#00F0FF');
  const [brushSize, setBrushSize] = useState<number>(4);
  const [isEraser, setIsEraser] = useState<boolean>(false);
  const [imageLocked, setImageLocked] = useState<boolean>(false);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const dragImgRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originXPct: number;
    originYPct: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  // Automatically clear temporary drawings & lock state when leaving fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      setStrokes([]);
      setImageLocked(false);
      activeStrokeRef.current = null;
    }
  }, [isFullscreen]);

  // Unlock if image is removed or replaced
  useEffect(() => {
    if (!overlayImage) {
      setImageLocked(false);
    }
  }, [overlayImage]);

  const redraw = (list: DrawStroke[], liveStroke: DrawStroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const drawOne = (s: DrawStroke) => {
      if (s.points.length < 1) return;
      ctx.save();
      ctx.globalCompositeOperation = s.eraser ? 'destination-out' : 'source-over';
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0].x * rect.width, s.points[0].y * rect.height, s.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x * rect.width, s.points[0].y * rect.height);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * rect.width, s.points[i].y * rect.height);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const s of list) drawOne(s);
    if (liveStroke) drawOne(liveStroke);
  };

  useEffect(() => {
    if (!isFullscreen) return;
    redraw(strokes, activeStrokeRef.current);
  }, [strokes, isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onResize = () => redraw(strokes, activeStrokeRef.current);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [strokes, isFullscreen]);

  if (!isFullscreen) return null;

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const hasContent = strokes.length > 0 || Boolean(overlayImage) || drawMode;
  if (!hasContent) return null;

  const applyScale = (nextWidth: number) => {
    onChangeOverlayImage((prev) => {
      if (!prev) return null;
      const centerX = prev.xPct + prev.widthPct / 2;
      const clampedW = Math.max(MIN_OVERLAY_WIDTH_PCT, Math.min(MAX_OVERLAY_WIDTH_PCT, nextWidth));
      const next = clampImageBounds(centerX - clampedW / 2, prev.yPct, clampedW);
      // Automatically keep large overlays slightly translucent only if user hasn't lowered opacity
      return { ...prev, ...next };
    });
  };

  const safeOverlayPct = overlayImage ? Math.round(overlayImage.widthPct) : 0;
  const isLargeOverlay = safeOverlayPct >= 65;

  return (
    <div className="pointer-events-none absolute inset-0 z-[26] overflow-hidden">
      {/* Temporary Draggable Image / Animated GIF Layer (bounded to protect playback & controls) */}
      {overlayImage && (
        <div
          style={{
            left: `${overlayImage.xPct}%`,
            top: `${overlayImage.yPct}%`,
            width: `${Math.min(MAX_OVERLAY_WIDTH_PCT, overlayImage.widthPct)}%`,
            maxHeight: `${MAX_OVERLAY_HEIGHT_PCT}%`,
            opacity: overlayImage.opacity,
          }}
          onPointerDown={(e) => {
            if (drawMode || imageLocked) return;
            e.stopPropagation();
            const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
            if (!parentRect) return;
            dragImgRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originXPct: overlayImage.xPct,
              originYPct: overlayImage.yPct,
              rectW: parentRect.width,
              rectH: parentRect.height,
            };
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            const drag = dragImgRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            e.stopPropagation();
            const dxPct = ((e.clientX - drag.startX) / Math.max(1, drag.rectW)) * 100;
            const dyPct = ((e.clientY - drag.startY) / Math.max(1, drag.rectH)) * 100;
            onChangeOverlayImage((prev) => {
              if (!prev) return null;
              const bounded = clampImageBounds(
                drag.originXPct + dxPct,
                drag.originYPct + dyPct,
                prev.widthPct
              );
              return { ...prev, ...bounded };
            });
          }}
          onPointerUp={() => {
            dragImgRef.current = null;
          }}
          onPointerCancel={() => {
            dragImgRef.current = null;
          }}
          className={`absolute select-none flex items-start justify-center ${
            drawMode || imageLocked ? 'pointer-events-none' : 'pointer-events-auto cursor-move'
          }`}
        >
          <img
            src={overlayImage.url}
            alt={overlayImage.isGif ? 'Temporary GIF overlay' : 'Temporary video overlay'}
            draggable={false}
            style={{ maxHeight: `${MAX_OVERLAY_HEIGHT_PCT}vh` }}
            className="w-full h-auto max-h-full object-contain rounded-lg shadow-[0_8px_28px_rgba(0,0,0,0.65)] ring-1 ring-white/25"
            referrerPolicy="no-referrer"
          />
        </div>
      )}

      {/* Draw Stencil Reference Background (strictly underneath strokes) */}
      {drawStencil && (
        <div
          style={{ opacity: drawStencil.opacity }}
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
        >
          <img
            src={drawStencil.url}
            alt={drawStencil.fileName || 'Draw stencil reference background'}
            draggable={false}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-full object-contain select-none"
          />
        </div>
      )}

      {/* Temporary Drawing Canvas */}
      <canvas
        ref={canvasRef}
        aria-label="Temporary fullscreen drawing layer"
        onPointerDown={(e) => {
          if (!drawMode) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const stroke: DrawStroke = {
            points: [getNormPoint(e)],
            color: penColor,
            size: isEraser ? brushSize * 3 : brushSize,
            eraser: isEraser,
          };
          activeStrokeRef.current = stroke;
          redraw(strokes, stroke);
        }}
        onPointerMove={(e) => {
          if (!drawMode || !activeStrokeRef.current) return;
          e.stopPropagation();
          activeStrokeRef.current.points.push(getNormPoint(e));
          redraw(strokes, activeStrokeRef.current);
        }}
        onPointerUp={(e) => {
          if (!drawMode || !activeStrokeRef.current) return;
          e.stopPropagation();
          const completed = activeStrokeRef.current;
          activeStrokeRef.current = null;
          setStrokes((prev) => [...prev, completed]);
        }}
        onPointerCancel={() => {
          activeStrokeRef.current = null;
          redraw(strokes, null);
        }}
        className={`absolute inset-0 w-full h-full touch-none ${
          drawMode ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
        }`}
      />

      {/* Compact Floating Toolbar (Draw + Image / GIF overlay controls) */}
      {(drawMode || (overlayImage && controlsVisible)) && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute right-3 top-14 z-[45] w-[276px] max-w-[calc(100vw-24px)] rounded-xl bg-[#0D111C]/95 backdrop-blur-md border border-[#293858] shadow-[0_12px_36px_rgba(0,0,0,0.7)] p-2.5 space-y-2.5 text-[#E6F1FF]"
        >
          {drawMode && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                  <PenTool className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Temporary Draw
                </span>
                <button
                  type="button"
                  onClick={onCloseDrawMode}
                  aria-label="Done drawing"
                  className="min-h-[26px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:text-white"
                >
                  Done
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {PEN_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      setIsEraser(false);
                      setPenColor(hex);
                    }}
                    aria-label={`Pen color ${hex}`}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      !isEraser && penColor === hex
                        ? 'border-[#00F0FF] scale-110'
                        : 'border-white/25'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setIsEraser((prev) => !prev)}
                  title="Eraser"
                  aria-label="Toggle eraser"
                  className={`min-h-[26px] px-2 rounded inline-flex items-center gap-1 text-[10px] font-semibold border ${
                    isEraser
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA]'
                  }`}
                >
                  <Eraser className="w-3 h-3" />
                  Erase
                </button>
              </div>

              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-[#8A9BB8] shrink-0">Size</span>
                <input
                  type="range"
                  min={2}
                  max={14}
                  step={1}
                  value={brushSize}
                  onChange={(e) => setBrushSize(parseInt(e.target.value, 10))}
                  aria-label="Brush size"
                  className="flex-1 accent-[#00F0FF]"
                />
                <span className="font-mono-tabular w-6 text-right">{brushSize}px</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={strokes.length === 0}
                  onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                  className="flex-1 min-h-[30px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold disabled:opacity-35 hover:border-[#00F0FF]/50"
                >
                  <Undo2 className="w-3 h-3" />
                  Undo
                </button>
                <button
                  type="button"
                  disabled={strokes.length === 0}
                  onClick={() => setStrokes([])}
                  className="flex-1 min-h-[30px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#FF6B9A] disabled:opacity-35 hover:border-[#FF4D7D]/60"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </div>

              {drawStencil && (
                <div className="pt-1.5 border-t border-[#1E2A42] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-[#8A9BB8] truncate">
                      Stencil: {drawStencil.fileName || 'Reference'}
                    </span>
                    {onRemoveDrawStencil && (
                      <button
                        type="button"
                        onClick={onRemoveDrawStencil}
                        className="text-[#FF6B9A] hover:underline shrink-0"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {onChangeDrawStencil && (
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="text-[#8A9BB8] shrink-0">Opacity</span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={Math.round(drawStencil.opacity * 100)}
                        onChange={(e) =>
                          onChangeDrawStencil((prev) =>
                            prev ? { ...prev, opacity: parseInt(e.target.value, 10) / 100 } : null
                          )
                        }
                        aria-label="Stencil opacity"
                        className="flex-1 accent-[#00F0FF]"
                      />
                      <span className="font-mono-tabular w-8 text-right">
                        {Math.round(drawStencil.opacity * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              )}

              {(onTriggerInsertImage || onTriggerInsertGif) && (
                <div className="flex items-center gap-1.5 pt-1">
                  {onTriggerInsertImage && (
                    <button
                      type="button"
                      onClick={onTriggerInsertImage}
                      className="flex-1 min-h-[28px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60 hover:text-[#00F0FF]"
                    >
                      <ImagePlus className="w-3 h-3" />
                      Image
                    </button>
                  )}
                  {onTriggerInsertGif && (
                    <button
                      type="button"
                      onClick={onTriggerInsertGif}
                      className="flex-1 min-h-[28px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60 hover:text-[#00F0FF]"
                    >
                      <Film className="w-3 h-3" />
                      GIF
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {overlayImage && (
            <div className={`${drawMode ? 'pt-2 border-t border-[#23304C]' : ''} space-y-2`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold truncate">
                  {overlayImage.isGif ? (
                    <Film className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                  )}
                  <span className="truncate">
                    {overlayImage.isGif ? 'GIF Overlay' : 'Image Overlay'}
                  </span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setImageLocked((prev) => !prev)}
                    title={
                      imageLocked
                        ? 'Unlock overlay to drag again'
                        : 'Click-through lock so clicks control video playback'
                    }
                    aria-label={imageLocked ? 'Unlock overlay' : 'Lock overlay for click-through'}
                    className={`min-h-[24px] px-1.5 inline-flex items-center gap-1 rounded border text-[10px] font-semibold transition ${
                      imageLocked
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    {imageLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {imageLocked ? 'Locked' : 'Lock'}
                  </button>
                  <button
                    type="button"
                    onClick={onRemoveOverlayImage}
                    aria-label="Remove overlay image"
                    className="min-h-[24px] px-1.5 inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] text-[#FF6B9A] hover:border-[#FF4D7D]"
                  >
                    <X className="w-3 h-3" />
                    Remove
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-[#8A9BB8] w-11 shrink-0">Scale</span>
                <input
                  type="range"
                  min={MIN_OVERLAY_WIDTH_PCT}
                  max={MAX_OVERLAY_WIDTH_PCT}
                  step={1}
                  value={safeOverlayPct}
                  onChange={(e) => applyScale(parseInt(e.target.value, 10))}
                  aria-label="Overlay image scale"
                  className="flex-1 accent-[#00F0FF]"
                />
                <span className="font-mono-tabular w-9 text-right">{safeOverlayPct}%</span>
              </div>

              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => applyScale(28)}
                  className="min-h-[26px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                >
                  <Minimize2 className="w-2.5 h-2.5" />
                  28%
                </button>
                <button
                  type="button"
                  onClick={() => applyScale(70)}
                  className="min-h-[26px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                >
                  Fit 70%
                </button>
                <button
                  type="button"
                  onClick={() => applyScale(MAX_OVERLAY_WIDTH_PCT)}
                  className="min-h-[26px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]"
                >
                  <Maximize2 className="w-2.5 h-2.5" />
                  Max {MAX_OVERLAY_WIDTH_PCT}%
                </button>
              </div>

              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-[#8A9BB8] w-11 shrink-0">Opacity</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={Math.round(overlayImage.opacity * 100)}
                  onChange={(e) =>
                    onChangeOverlayImage((prev) =>
                      prev ? { ...prev, opacity: parseInt(e.target.value, 10) / 100 } : null
                    )
                  }
                  aria-label="Overlay image opacity"
                  className="flex-1 accent-[#00F0FF]"
                />
                <span className="font-mono-tabular w-9 text-right">
                  {Math.round(overlayImage.opacity * 100)}%
                </span>
              </div>

              {(onTriggerInsertImage || onTriggerInsertGif) && (
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  {onTriggerInsertImage && (
                    <button
                      type="button"
                      onClick={onTriggerInsertImage}
                      className="min-h-[26px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                    >
                      <ImagePlus className="w-3 h-3" />
                      Replace Img
                    </button>
                  )}
                  {onTriggerInsertGif && (
                    <button
                      type="button"
                      onClick={onTriggerInsertGif}
                      className="min-h-[26px] inline-flex items-center justify-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                    >
                      <Film className="w-3 h-3" />
                      Upload GIF
                    </button>
                  )}
                </div>
              )}

              <p className="text-[10px] text-[#8A9BB8] leading-snug">
                {isLargeOverlay
                  ? `Capped at ${MAX_OVERLAY_WIDTH_PCT}% width × ${MAX_OVERLAY_HEIGHT_PCT}% height so playback controls stay safe. Use Lock to click through to the video.`
                  : 'Drag to move inside safe bounds. Cleared automatically on exiting fullscreen.'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
