import React from 'react';
import {
  FlipHorizontal2,
  FlipVertical2,
  Maximize2,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface VideoTransformState {
  zoom: number;
  panX: number;
  panY: number;
  rotateDeg: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
}

export const DEFAULT_VIDEO_TRANSFORM: VideoTransformState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotateDeg: 0,
  flipH: false,
  flipV: false,
};

export function isDefaultVideoTransform(t: VideoTransformState): boolean {
  return (
    Math.abs(t.zoom - 1) < 0.01 &&
    Math.abs(t.panX) < 1 &&
    Math.abs(t.panY) < 1 &&
    t.rotateDeg === 0 &&
    !t.flipH &&
    !t.flipV
  );
}

export function buildVideoTransformCss(t: VideoTransformState): string {
  // When rotated 90/270 inside a 16:9 box, apply a gentle fit scale so video corners stay visible
  const rotateFitScale = t.rotateDeg === 90 || t.rotateDeg === 270 ? 0.5625 : 1;
  const effScale = t.zoom * rotateFitScale;
  const sx = t.flipH ? -effScale : effScale;
  const sy = t.flipV ? -effScale : effScale;
  return `translate(${t.panX}px, ${t.panY}px) rotate(${t.rotateDeg}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
}

interface VideoTransformPanelProps {
  transform: VideoTransformState;
  onChange: (next: VideoTransformState) => void;
  onReset: () => void;
}

const ZOOM_PRESETS = [1, 1.25, 1.5, 2, 2.5];
const ROTATION_STEPS: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];

export const VideoTransformPanel: React.FC<VideoTransformPanelProps> = ({
  transform,
  onChange,
  onReset,
}) => {
  const modified = !isDefaultVideoTransform(transform);

  const stepRotate = (dir: -1 | 1) => {
    const next = (((transform.rotateDeg + dir * 90) % 360) + 360) % 360;
    onChange({ ...transform, rotateDeg: next as 0 | 90 | 180 | 270 });
  };

  return (
    <div
      role="region"
      aria-label="Video zoom, rotation, and mirror controls"
      className="mt-3 rounded-xl bg-[#070910] border border-[#23304C] p-3.5 sm:p-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Maximize2 className="w-4 h-4 text-[#00F0FF]" />
          <span className="text-xs font-bold text-[#E6F1FF]">
            Video Zoom, Rotation &amp; Mirroring
          </span>
          <span className="font-mono-tabular text-[11px] text-[#00F0FF]">
            {Math.round(transform.zoom * 100)}% · {transform.rotateDeg}°
            {transform.flipH ? ' · H-Flip' : ''}
            {transform.flipV ? ' · V-Flip' : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={onReset}
          disabled={!modified}
          title="Reset zoom, pan, rotation, and mirroring"
          className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50 hover:text-[#00F0FF] disabled:opacity-40 transition"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      {/* Zoom Control */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#8A9BB8] font-medium">
            Zoom {transform.zoom > 1 ? '(drag video to pan)' : ''}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...transform,
                  zoom: Math.max(0.5, Math.round((transform.zoom - 0.1) * 100) / 100),
                })
              }
              title="Zoom out 10%"
              aria-label="Zoom out 10%"
              className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...transform,
                  zoom: Math.min(3, Math.round((transform.zoom + 0.1) * 100) / 100),
                })
              }
              title="Zoom in 10%"
              aria-label="Zoom in 10%"
              className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0.5}
          max={3}
          step={0.05}
          value={transform.zoom}
          onChange={(e) => {
            const nextZoom = parseFloat(e.target.value);
            onChange({
              ...transform,
              zoom: nextZoom,
              panX: nextZoom <= 1 ? 0 : transform.panX,
              panY: nextZoom <= 1 ? 0 : transform.panY,
            });
          }}
          aria-label="Video zoom factor"
          className="studio-slider"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {ZOOM_PRESETS.map((z) => {
            const active = Math.abs(transform.zoom - z) < 0.02;
            return (
              <button
                key={z}
                type="button"
                onClick={() =>
                  onChange({
                    ...transform,
                    zoom: z,
                    panX: z <= 1 ? 0 : transform.panX,
                    panY: z <= 1 ? 0 : transform.panY,
                  })
                }
                className={`min-h-[32px] px-2.5 rounded-md font-mono-tabular text-[11px] font-bold border transition ${
                  active
                    ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                    : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                }`}
              >
                {z}x
              </button>
            );
          })}
          {(transform.panX !== 0 || transform.panY !== 0) && (
            <button
              type="button"
              onClick={() => onChange({ ...transform, panX: 0, panY: 0 })}
              className="min-h-[32px] px-2.5 rounded-md text-[11px] font-medium bg-[#0D111C] border border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]"
            >
              Center Pan
            </button>
          )}
        </div>
      </div>

      {/* Rotation & Mirroring Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#23304C]">
        <div className="space-y-1.5">
          <p className="text-[11px] text-[#8A9BB8] font-medium">Rotation</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepRotate(-1)}
              title="Rotate 90° counter-clockwise"
              aria-label="Rotate 90 degrees left"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
            </button>
            {ROTATION_STEPS.map((deg) => {
              const active = transform.rotateDeg === deg;
              return (
                <button
                  key={deg}
                  type="button"
                  onClick={() => onChange({ ...transform, rotateDeg: deg })}
                  className={`min-h-[36px] px-2.5 rounded-md font-mono-tabular text-[11px] font-bold border transition ${
                    active
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                  }`}
                >
                  {deg}°
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => stepRotate(1)}
              title="Rotate 90° clockwise"
              aria-label="Rotate 90 degrees right"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#00F0FF]" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] text-[#8A9BB8] font-medium">Mirroring</p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChange({ ...transform, flipH: !transform.flipH })}
              aria-pressed={transform.flipH}
              title="Mirror video horizontally"
              className={`flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold border transition ${
                transform.flipH
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              Mirror H
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...transform, flipV: !transform.flipV })}
              aria-pressed={transform.flipV}
              title="Mirror video vertically"
              className={`flex-1 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold border transition ${
                transform.flipV
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
              }`}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              Mirror V
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
