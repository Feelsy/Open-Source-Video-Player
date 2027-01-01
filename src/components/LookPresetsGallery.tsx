import React from 'react';
import { Check } from 'lucide-react';
import { VeloxAppSettings, VeloxThemeId } from '../types';
import {
  isLookPresetActive,
  VELOX_LOOK_PRESETS,
  VeloxLookPreset,
} from '../utils/lookPresets';

interface LookPresetsGalleryProps {
  themeId: VeloxThemeId;
  accentColor: string;
  settings: VeloxAppSettings;
  onApplyPreset: (preset: VeloxLookPreset) => void;
  compact?: boolean;
}

/**
 * Renders the curated gallery of ready-made Look Presets (Neon Studio, Paper Calm,
 * Terminal Green, Cinema Obsidian, High Contrast), each with a live miniature preview
 * showing both a player frame and a sample panel using the preset's exact palette & corners.
 */
export const LookPresetsGallery: React.FC<LookPresetsGalleryProps> = ({
  themeId,
  accentColor,
  settings,
  onApplyPreset,
  compact = false,
}) => {
  return (
    <div
      className={
        compact
          ? 'grid grid-cols-2 gap-2'
          : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
      }
    >
      {VELOX_LOOK_PRESETS.map((preset) => {
        const active = isLookPresetActive(preset, themeId, accentColor, settings);
        const p = preset.preview;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onApplyPreset(preset)}
            aria-pressed={active}
            className={`vx-glow-surface group flex flex-col overflow-hidden text-left border transition ${
              active
                ? 'border-[var(--vx-accent)] bg-[var(--vx-accent-soft)]'
                : 'border-[var(--vx-border)] bg-[var(--vx-surface-deep)] hover:border-[var(--vx-border-strong)]'
            }`}
            style={{ borderRadius: `${p.radiusPx}px` }}
          >
            {/* Live mini preview: player bar + sample panel */}
            <div
              aria-hidden="true"
              className="w-full p-2 space-y-1.5 border-b"
              style={{
                backgroundColor: p.bg,
                borderColor: p.border,
              }}
            >
              {/* Mini player frame */}
              <div
                className="relative overflow-hidden border p-1.5 flex flex-col justify-between"
                style={{
                  backgroundColor: p.surface,
                  borderColor: p.border,
                  borderRadius: `${Math.max(2, p.radiusPx - 2)}px`,
                  height: compact ? '38px' : '54px',
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="block h-1.5 w-10 rounded-full opacity-80"
                    style={{ backgroundColor: p.text }}
                  />
                  <span
                    className="block px-1 py-[1px] font-mono text-[8px] font-bold leading-none"
                    style={{
                      backgroundColor: p.accent,
                      color: p.accentInk,
                      borderRadius: `${Math.max(2, p.radiusPx - 4)}px`,
                    }}
                  >
                    2.0×
                  </span>
                </div>
                {/* Scrubber bar */}
                <div
                  className="h-1 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: p.surfaceRaised }}
                >
                  <div
                    className="h-full w-3/5 rounded-full"
                    style={{ backgroundColor: p.accent }}
                  />
                </div>
              </div>

              {/* Mini sample panel */}
              {!compact && (
                <div
                  className="flex items-center justify-between gap-2 border px-2 py-1.5"
                  style={{
                    backgroundColor: p.surface,
                    borderColor: p.border,
                    borderRadius: `${Math.max(2, p.radiusPx - 3)}px`,
                  }}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <span
                      className="block h-1.5 w-3/4 rounded-full opacity-85"
                      style={{ backgroundColor: p.text }}
                    />
                    <span
                      className="block h-1 w-1/2 rounded-full opacity-55"
                      style={{ backgroundColor: p.muted }}
                    />
                  </div>
                  <span
                    className="h-3.5 w-7 shrink-0"
                    style={{
                      backgroundColor: p.accent,
                      borderRadius: `${Math.max(2, p.radiusPx - 4)}px`,
                    }}
                  />
                </div>
              )}
            </div>

            {/* Preset title & unboxed description */}
            <div className={compact ? 'px-2 py-1.5 space-y-0.5' : 'px-3 py-2.5 space-y-1'}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-[var(--vx-text-primary)] truncate">
                  {preset.name}
                </span>
                {active && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--vx-accent)]" />
                )}
              </div>
              {!compact && (
                <p className="text-[11px] leading-snug text-[var(--vx-text-muted)] line-clamp-2">
                  {preset.description}
                </p>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};
