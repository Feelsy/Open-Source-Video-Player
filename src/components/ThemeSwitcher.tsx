import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Palette, RotateCcw } from 'lucide-react';
import { VeloxThemeId } from '../types';
import { VELOX_THEMES } from '../utils/themes';
import { ACCENT_COLOR_SWATCHES, sanitizeHexColor } from '../utils/userCustomization';

interface ThemeSwitcherProps {
  themeId: VeloxThemeId;
  eyeComfortDim: boolean;
  onSelectTheme: (id: VeloxThemeId) => void;
  onToggleEyeComfort: () => void;
  accentColor?: string;
  onChangeAccentColor?: (hex: string) => void;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  themeId,
  eyeComfortDim,
  onSelectTheme,
  onToggleEyeComfort,
  accentColor = '',
  onChangeAccentColor,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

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

  const activeTheme = VELOX_THEMES.find((t) => t.id === themeId) || VELOX_THEMES[0];
  const cleanAccent = sanitizeHexColor(accentColor);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Choose dark theme and eye-comfort mode"
        className="rounded-lg min-h-[40px] inline-flex items-center gap-2 bg-[#121726] border border-[#2A3A5C] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/55 transition-colors whitespace-nowrap shrink-0"
      >
        <Palette className="w-4 h-4 text-[#00F0FF] shrink-0" />
        <span className="hidden sm:inline max-w-[110px] truncate">{activeTheme.name.replace(' (Built-in)', '')}</span>
        {eyeComfortDim && (
          <Eye className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" aria-label="Eye-comfort dimmer active" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Dark themes and eye comfort settings"
          className="rounded-xl fixed right-3 top-14 sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[min(20rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-5rem)] overflow-y-auto bg-[#0C0F18] border border-[#2A3A5C] p-3 shadow-2xl z-50"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#23304C]">
            <div>
              <p className="font-display text-xs font-bold text-[#E6F1FF]">
                Eye-Friendly Dark Themes
              </p>
              <p className="text-[11px] text-[#8A9BB8]">
                Built-in Cyber Dark + low-glare palettes
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            {VELOX_THEMES.map((option) => {
              const selected = option.id === themeId;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onSelectTheme(option.id)}
                  className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left border transition ${
                    selected
                      ? 'bg-[#00F0FF]/10 border-[#00F0FF]/50 text-[#E6F1FF]'
                      : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      aria-hidden="true"
                      className="flex items-center -space-x-1 shrink-0"
                    >
                      <span
                        className="w-4 h-4 rounded-full border border-white/20"
                        style={{ backgroundColor: option.swatchBg }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-white/20"
                        style={{ backgroundColor: option.swatchSurface }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-white/20"
                        style={{ backgroundColor: option.swatchAccent }}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#E6F1FF] truncate">
                        {option.name}
                      </p>
                      <p className="text-[11px] text-[#8A9BB8] truncate">{option.subtitle}</p>
                    </div>
                  </div>
                  {selected && <Check className="w-4 h-4 text-[#00F0FF] shrink-0" />}
                </button>
              );
            })}
          </div>

          {onChangeAccentColor && (
            <div className="mt-3 pt-2.5 border-t border-[#23304C] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#E6F1FF]">Accent Color</p>
                {cleanAccent && (
                  <button
                    type="button"
                    onClick={() => onChangeAccentColor('')}
                    className="inline-flex items-center gap-1 text-[11px] text-[#8A9BB8] hover:text-[#E6F1FF]"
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
                      title={sw.label}
                      aria-label={`Accent color ${sw.label}`}
                      aria-pressed={active}
                      style={{ backgroundColor: sw.hex }}
                      className={`w-6 h-6 rounded-full border flex items-center justify-center transition-transform ${
                        active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-[#07080D]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-3 pt-2.5 border-t border-[#23304C]">
            <button
              type="button"
              role="switch"
              aria-checked={eyeComfortDim}
              onClick={onToggleEyeComfort}
              className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 border transition ${
                eyeComfortDim
                  ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45 text-[#E6F1FF]'
                  : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
              }`}
            >
              <div className="flex items-center gap-2 text-left">
                <Eye className={`w-4 h-4 shrink-0 ${eyeComfortDim ? 'text-[#00F0FF]' : 'text-[#8A9BB8]'}`} />
                <div>
                  <p className="text-xs font-semibold text-[#E6F1FF]">Eye-Comfort Dimmer</p>
                  <p className="text-[11px] text-[#8A9BB8]">Softens white glare &amp; blue light</p>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  eyeComfortDim
                    ? 'bg-[#00F0FF]/25 border-[#00F0FF]/60'
                    : 'bg-[#151B2B] border-[#293858]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    eyeComfortDim ? 'translate-x-4 bg-[#00F0FF]' : 'translate-x-0.5 bg-[#6B7E9D]'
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
