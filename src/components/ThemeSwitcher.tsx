import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Feather, Monitor, Palette, RotateCcw, Sun } from 'lucide-react';
import { ThemeMode, VeloxAppSettings, VeloxThemeId } from '../types';
import { getVeloxThemeMeta, VELOX_THEMES } from '../utils/themes';
import { VeloxLookPreset } from '../utils/lookPresets';
import { ACCENT_COLOR_SWATCHES, sanitizeHexColor } from '../utils/userCustomization';
import { LookPresetsGallery } from './LookPresetsGallery';

interface ThemeSwitcherProps {
  themeId: VeloxThemeId;
  themeMode: ThemeMode;
  eyeComfortDim: boolean;
  calmModeEnabled: boolean;
  appSettings?: VeloxAppSettings;
  onSelectTheme: (id: VeloxThemeId) => void;
  onSelectThemeMode: (mode: ThemeMode) => void;
  onToggleEyeComfort: () => void;
  onToggleCalmMode: () => void;
  onApplyLookPreset?: (preset: VeloxLookPreset) => void;
  accentColor?: string;
  onChangeAccentColor?: (hex: string) => void;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  themeId,
  themeMode,
  eyeComfortDim,
  calmModeEnabled,
  appSettings,
  onSelectTheme,
  onSelectThemeMode,
  onToggleEyeComfort,
  onToggleCalmMode,
  onApplyLookPreset,
  accentColor = '',
  onChangeAccentColor,
}) => {
  const [open, setOpen] = useState(false);
  const [hoveredThemeId, setHoveredThemeId] = useState<VeloxThemeId | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setHoveredThemeId(null);
      return;
    }

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeTheme = getVeloxThemeMeta(themeId);
  const previewTheme = getVeloxThemeMeta(hoveredThemeId || themeId);
  const cleanAccent = sanitizeHexColor(accentColor);
  const previewAccent = hoveredThemeId ? previewTheme.swatchAccent : cleanAccent || previewTheme.swatchAccent;
  const triggerLabel =
    themeMode === 'system' ? 'Auto' : activeTheme.name.replace(' (Built-in)', '');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-vx-tip="Themes & Look presets"
        aria-label="Choose theme, look presets, follow system, calm look, and eye comfort"
        className="vx-glow-surface rounded-lg min-h-[40px] inline-flex items-center gap-2 bg-[var(--vx-surface-raised)] border border-[var(--vx-border-soft)] px-3 py-1.5 text-xs font-medium text-[var(--vx-text)] hover:border-[var(--vx-accent-border)] transition-colors whitespace-nowrap shrink-0"
      >
        {themeMode === 'system' ? (
          <Monitor className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />
        ) : activeTheme.isLight ? (
          <Sun className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />
        ) : (
          <Palette className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />
        )}
        <span className="hidden sm:inline max-w-[110px] truncate">{triggerLabel}</span>
        {eyeComfortDim && !activeTheme.isLight && (
          <Eye className="w-3.5 h-3.5 text-[var(--vx-accent)] shrink-0" aria-label="Eye-comfort dimmer active" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Theme and display preferences"
          className="vx-panel-reveal rounded-xl fixed inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[22.5rem] max-h-[82dvh] overflow-y-auto bg-[var(--vx-surface)] border border-[var(--vx-border-soft)] p-3 shadow-2xl z-[90]"
        >
          <div className="pb-2.5 mb-2.5 border-b border-[var(--vx-border)]">
            <p className="vx-type-heading text-sm text-[var(--vx-text)]">Themes &amp; Look</p>
            <p className="text-xs text-[var(--vx-text-muted)]">
              Hover or focus a theme to preview it live
            </p>
          </div>

          {/* Live Theme Preview Card */}
          <div
            aria-label={`Live preview: ${previewTheme.name}`}
            className="mb-3 overflow-hidden rounded-lg border p-2.5 transition-colors duration-150"
            style={{
              backgroundColor: previewTheme.swatchBg,
              borderColor: previewTheme.isLight ? '#CBD5E1' : 'rgba(255,255,255,0.14)',
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span
                className="text-[11px] font-semibold truncate"
                style={{ color: previewTheme.isLight ? '#0F172A' : '#F1F5F9' }}
              >
                {previewTheme.name}
                {hoveredThemeId ? ' · Preview' : ' · Active'}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums"
                style={{
                  backgroundColor: previewAccent,
                  color: previewTheme.isLight ? '#FFFFFF' : '#07080D',
                }}
              >
                2.0×
              </span>
            </div>
            <div
              className="rounded-md border p-2 space-y-2"
              style={{
                backgroundColor: previewTheme.swatchSurface,
                borderColor: previewTheme.isLight ? '#CBD5E1' : 'rgba(255,255,255,0.1)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-1 flex-1 min-w-0">
                  <div
                    className="h-1.5 w-3/4 rounded-full"
                    style={{
                      backgroundColor: previewTheme.isLight ? '#0F172A' : '#E6F1FF',
                      opacity: 0.85,
                    }}
                  />
                  <div
                    className="h-1 w-1/2 rounded-full"
                    style={{
                      backgroundColor: previewTheme.isLight ? '#475569' : '#8A9BB8',
                      opacity: 0.7,
                    }}
                  />
                </div>
                <span
                  className="rounded px-2 py-1 text-[10px] font-bold shrink-0"
                  style={{
                    backgroundColor: previewAccent,
                    color: previewTheme.isLight ? '#FFFFFF' : '#07080D',
                  }}
                >
                  Play
                </span>
              </div>
              {/* Mini player progress track */}
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{
                  backgroundColor: previewTheme.isLight ? '#E2E8F0' : 'rgba(255,255,255,0.12)',
                }}
              >
                <div
                  className="h-full w-2/3 rounded-full transition-colors duration-150"
                  style={{ backgroundColor: previewAccent }}
                />
              </div>
            </div>
          </div>

          {/* Look Presets Quick Gallery */}
          {appSettings && onApplyLookPreset && (
            <div className="mb-3 pb-3 border-b border-[var(--vx-border)] space-y-2">
              <p className="text-xs font-semibold text-[var(--vx-text)]">Look Presets</p>
              <LookPresetsGallery
                themeId={themeId}
                accentColor={accentColor}
                settings={appSettings}
                onApplyPreset={onApplyLookPreset}
                compact
              />
            </div>
          )}

          {/* Follow system quick choice */}
          <button
            type="button"
            onClick={() => onSelectThemeMode(themeMode === 'system' ? 'manual' : 'system')}
            aria-pressed={themeMode === 'system'}
            className={`w-full min-h-[44px] mb-2 flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left border transition ${
              themeMode === 'system'
                ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)] text-[var(--vx-text)]'
                : 'bg-[var(--vx-surface-deep)] border-[var(--vx-border)] text-[var(--vx-text-soft)] hover:border-[var(--vx-border-soft)]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Monitor className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--vx-text)] truncate">Follow system</p>
                <p className="text-xs text-[var(--vx-text-muted)] truncate">
                  Cyber Dark in dark, Daylight in light
                </p>
              </div>
            </div>
            {themeMode === 'system' && <Check className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />}
          </button>

          <div
            className="space-y-1.5"
            onMouseLeave={() => setHoveredThemeId(null)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setHoveredThemeId(null);
              }
            }}
          >
            {VELOX_THEMES.map((option) => {
              const selected = themeMode === 'manual' && option.id === themeId;
              return (
                <button
                  key={option.id}
                  type="button"
                  onMouseEnter={() => setHoveredThemeId(option.id)}
                  onFocus={() => setHoveredThemeId(option.id)}
                  onClick={() => onSelectTheme(option.id)}
                  className={`w-full min-h-[42px] flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left border transition ${
                    selected
                      ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)] text-[var(--vx-text)]'
                      : 'bg-[var(--vx-surface-deep)] border-[var(--vx-border)] text-[var(--vx-text-soft)] hover:border-[var(--vx-border-soft)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div aria-hidden="true" className="flex items-center -space-x-1 shrink-0">
                      <span
                        className="w-4 h-4 rounded-full border border-black/20 dark:border-white/20"
                        style={{ backgroundColor: option.swatchBg }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/20 dark:border-white/20"
                        style={{ backgroundColor: option.swatchSurface }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/20 dark:border-white/20"
                        style={{ backgroundColor: option.swatchAccent }}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--vx-text)] truncate">
                        {option.name}
                      </p>
                      <p className="text-[11px] text-[var(--vx-text-muted)] truncate">{option.subtitle}</p>
                    </div>
                  </div>
                  {selected && <Check className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />}
                </button>
              );
            })}
          </div>

          {onChangeAccentColor && (
            <div className="mt-3 pt-2.5 border-t border-[var(--vx-border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--vx-text)]">Accent Color</p>
                {cleanAccent && (
                  <button
                    type="button"
                    onClick={() => onChangeAccentColor('')}
                    className="inline-flex items-center gap-1 text-xs text-[var(--vx-text-muted)] hover:text-[var(--vx-text)]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {ACCENT_COLOR_SWATCHES.map((sw) => {
                  const active = cleanAccent === sw.hex;
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => onChangeAccentColor(sw.hex)}
                      data-vx-tip={sw.label}
                      aria-label={`Accent color ${sw.label}`}
                      aria-pressed={active}
                      style={{ backgroundColor: sw.hex }}
                      className={`w-6 h-6 rounded-full border flex items-center justify-center transition-transform ${
                        active
                          ? 'border-[var(--vx-text)] scale-110'
                          : 'border-black/20 dark:border-white/25 hover:scale-105'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-[#07080D]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-3 pt-2.5 border-t border-[var(--vx-border)] space-y-2">
            <button
              type="button"
              role="switch"
              aria-checked={calmModeEnabled}
              onClick={onToggleCalmMode}
              className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 border transition ${
                calmModeEnabled
                  ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)] text-[var(--vx-text)]'
                  : 'bg-[var(--vx-surface-deep)] border-[var(--vx-border)] text-[var(--vx-text-soft)] hover:border-[var(--vx-border-soft)]'
              }`}
            >
              <div className="flex items-center gap-2 text-left">
                <Feather
                  className={`w-4 h-4 shrink-0 ${
                    calmModeEnabled ? 'text-[var(--vx-accent)]' : 'text-[var(--vx-text-muted)]'
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-[var(--vx-text)]">Calm look</p>
                  <p className="text-xs text-[var(--vx-text-muted)]">Turns off glow &amp; extra color badges</p>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  calmModeEnabled
                    ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)]'
                    : 'bg-[var(--vx-surface-raised)] border-[var(--vx-border-soft)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    calmModeEnabled
                      ? 'translate-x-4 bg-[var(--vx-accent)]'
                      : 'translate-x-0.5 bg-[var(--vx-text-muted)]'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={eyeComfortDim}
              onClick={onToggleEyeComfort}
              className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 border transition ${
                eyeComfortDim
                  ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)] text-[var(--vx-text)]'
                  : 'bg-[var(--vx-surface-deep)] border-[var(--vx-border)] text-[var(--vx-text-soft)] hover:border-[var(--vx-border-soft)]'
              }`}
            >
              <div className="flex items-center gap-2 text-left">
                <Eye
                  className={`w-4 h-4 shrink-0 ${
                    eyeComfortDim ? 'text-[var(--vx-accent)]' : 'text-[var(--vx-text-muted)]'
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-[var(--vx-text)]">Eye-Comfort Dimmer</p>
                  <p className="text-xs text-[var(--vx-text-muted)]">Softens white glare &amp; blue light</p>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  eyeComfortDim
                    ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)]'
                    : 'bg-[var(--vx-surface-raised)] border-[var(--vx-border-soft)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    eyeComfortDim
                      ? 'translate-x-4 bg-[var(--vx-accent)]'
                      : 'translate-x-0.5 bg-[var(--vx-text-muted)]'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
