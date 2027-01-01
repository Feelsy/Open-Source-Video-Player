import React, { useRef, useState } from 'react';
import {
  Check,
  Compass,
  Download,
  Gauge,
  LayoutGrid,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  LandingTabId,
  SpeedPreset,
  UiBackdropStyleId,
  UiCornerStyleId,
  UiDensityId,
  UiFontScaleId,
  VeloxAppSettings,
  VeloxThemeId,
} from '../types';
import {
  safeJsonParse,
  sanitizePlainText,
  VeloxCustomizationBackupSchema,
} from '../utils/runtimeValidation';
import {
  ACCENT_COLOR_SWATCHES,
  sanitizeDefaultSpeed,
  sanitizeHexColor,
  SPEED_PRESET_PACKS,
} from '../utils/userCustomization';
import { VeloxLookPreset } from '../utils/lookPresets';
import { LookPresetsGallery } from './LookPresetsGallery';

export interface CustomizationBackupPayload {
  themeId?: VeloxThemeId;
  eyeComfortDim?: boolean;
  accentColor?: string;
  defaultSpeed?: number;
  settings?: Partial<VeloxAppSettings>;
  presets?: SpeedPreset[];
}

interface CustomizationStudioSectionProps {
  settings: VeloxAppSettings;
  onUpdateSettings: (next: VeloxAppSettings) => void;
  themeId: VeloxThemeId;
  eyeComfortDim: boolean;
  accentColor: string;
  defaultSpeed: number;
  onChangeAccentColor: (hex: string) => void;
  onChangeDefaultSpeed: (speed: number) => void;
  presets: SpeedPreset[];
  onUpdatePresets: (next: SpeedPreset[]) => void;
  onRestoreDefaultPresets: () => void;
  onImportBackup: (payload: CustomizationBackupPayload) => void;
  onResetAllCustomization: () => void;
  onApplyLookPreset?: (preset: VeloxLookPreset) => void;
}

const FONT_SCALE_OPTIONS: Array<{ id: UiFontScaleId; label: string; sample: string }> = [
  { id: 'compact', label: 'Compact', sample: '90%' },
  { id: 'default', label: 'Default', sample: '100%' },
  { id: 'large', label: 'Large', sample: '110%' },
  { id: 'xl', label: 'Extra Large', sample: '120%' },
];

const DENSITY_OPTIONS: Array<{ id: UiDensityId; label: string; detail: string }> = [
  { id: 'compact', label: 'Compact', detail: 'Tighter padding' },
  { id: 'comfortable', label: 'Comfortable', detail: 'Balanced spacing' },
  { id: 'spacious', label: 'Spacious', detail: 'Extra breathing room' },
];

const CORNER_OPTIONS: Array<{ id: UiCornerStyleId; label: string; previewClass: string }> = [
  { id: 'chamfered', label: 'Chamfered', previewClass: 'vx-chamfer-sm' },
  { id: 'rounded', label: 'Rounded', previewClass: 'rounded-lg' },
  { id: 'sharp', label: 'Sharp', previewClass: 'rounded-[2px]' },
];

const BACKDROP_OPTIONS: Array<{ id: UiBackdropStyleId; label: string; detail: string }> = [
  { id: 'grid', label: 'Grid', detail: 'Theme-tinted grid' },
  { id: 'wash', label: 'Soft wash', detail: 'Ambient color wash' },
  { id: 'plain', label: 'Plain', detail: 'Clean solid canvas' },
];

const LANDING_TAB_OPTIONS: Array<{ id: LandingTabId; label: string }> = [
  { id: 'studio', label: 'Speed Lab' },
  { id: 'multisync', label: 'Multi-Sync' },
  { id: 'history', label: 'History' },
  { id: 'bridge', label: 'Bridge' },
  { id: 'sites', label: 'Site Rules' },
  { id: 'guide', label: 'Setup Guide' },
  { id: 'settings', label: 'Settings' },
];

const DEFAULT_SPEED_QUICK_PICKS = [0.75, 1, 1.25, 1.5, 2, 3, 4];

const TogglePill: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    aria-hidden="true"
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
      checked
        ? 'bg-[#00F0FF] border-[#00F0FF]'
        : 'bg-[#070910] border-[#293858]'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 rounded-full transition-transform ${
        checked ? 'translate-x-[22px] bg-[#07080D]' : 'translate-x-1 bg-[#8A9BB8]'
      }`}
    />
  </span>
);

export const CustomizationStudioSection: React.FC<CustomizationStudioSectionProps> = ({
  settings,
  onUpdateSettings,
  themeId,
  eyeComfortDim,
  accentColor,
  defaultSpeed,
  onChangeAccentColor,
  onChangeDefaultSpeed,
  presets,
  onUpdatePresets,
  onRestoreDefaultPresets,
  onImportBackup,
  onResetAllCustomization,
  onApplyLookPreset,
}) => {
  const [newPresetSpeed, setNewPresetSpeed] = useState('2.5');
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [presetNotice, setPresetNotice] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddPreset = (e: React.FormEvent) => {
    e.preventDefault();
    setPresetNotice('');
    const numeric = Number(newPresetSpeed);
    if (!Number.isFinite(numeric) || numeric < 0.25 || numeric > 20) {
      setPresetNotice('Enter a speed between 0.25x and 20x.');
      return;
    }
    const rounded = Math.round(numeric * 100) / 100;
    if (presets.some((p) => Math.abs(p.speed - rounded) < 0.01)) {
      setPresetNotice(`${rounded}x is already in your preset bar.`);
      return;
    }
    if (presets.length >= 24) {
      setPresetNotice('You can save up to 24 speed presets. Remove one first.');
      return;
    }
    const cleanedLabel = sanitizePlainText(newPresetLabel, 16);
    const label = cleanedLabel || (rounded >= 10 ? `${rounded.toFixed(0)}x` : `${rounded}x`);
    const next = [...presets, { id: `p-${Date.now()}`, label, speed: rounded }].sort(
      (a, b) => a.speed - b.speed
    );
    onUpdatePresets(next);
    setNewPresetLabel('');
    setPresetNotice(`Added ${label} (${rounded}x) to your Speed Lab presets.`);
  };

  const handleDeletePreset = (id: string) => {
    if (presets.length <= 2) {
      setPresetNotice('Keep at least 2 speed presets.');
      return;
    }
    onUpdatePresets(presets.filter((p) => p.id !== id));
    setPresetNotice('');
  };

  const handleExportBackup = () => {
    setBackupError('');
    setBackupNotice('');
    try {
      const payload = {
        app: 'velox' as const,
        version: 1 as const,
        exportedAt: Date.now(),
        themeId,
        eyeComfortDim,
        accentColor: sanitizeHexColor(accentColor),
        defaultSpeed: sanitizeDefaultSpeed(defaultSpeed),
        settings,
        presets,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `velox-customization-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupNotice('Exported customization & settings backup.');
    } catch {
      setBackupError('Could not create backup file on this browser.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError('');
    setBackupNotice('');
    if (file.size > 256_000) {
      setBackupError('Backup file is too large (max 256 KB).');
      return;
    }
    try {
      const text = await file.text();
      const parsed = safeJsonParse(text, VeloxCustomizationBackupSchema, 256_000);
      if (!parsed) {
        setBackupError('Invalid backup format. Choose a Velox customization JSON file.');
        return;
      }
      onImportBackup({
        themeId: parsed.themeId,
        eyeComfortDim: parsed.eyeComfortDim,
        accentColor: parsed.accentColor !== undefined ? sanitizeHexColor(parsed.accentColor) : undefined,
        defaultSpeed:
          parsed.defaultSpeed !== undefined ? sanitizeDefaultSpeed(parsed.defaultSpeed) : undefined,
        settings: parsed.settings as Partial<VeloxAppSettings> | undefined,
        presets: parsed.presets,
      });
      setBackupNotice('Customization backup imported and applied.');
    } catch {
      setBackupError('Unable to read the selected file.');
    }
  };

  const cleanAccent = sanitizeHexColor(accentColor);

  return (
    <div className="p-5 sm:p-6 space-y-8">
      {/* Appearance & Accent Studio */}
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="text-xs text-[#8A9BB8] max-w-2xl leading-relaxed">
            Pick a ready-made look preset or fine-tune accent color, text scale, spacing, corner
            style, and visual atmosphere. Saves automatically on this device and syncs when signed
            in.
          </p>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50 hover:text-[#E6F1FF] transition whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
              Reset Look
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onResetAllCustomization();
                  setConfirmReset(false);
                  setBackupNotice('Appearance, navigation, and accent reset to defaults.');
                }}
                className="min-h-[38px] px-3 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[38px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs text-[#8A9BB8] hover:text-[#E6F1FF]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* Ready-Made Look Presets */}
        {onApplyLookPreset && (
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-xs sm:text-sm font-bold text-[#E6F1FF]">
                Look Presets
              </h3>
              <span className="text-[11px] text-[#8A9BB8]">
                Apply theme, accent, corners, density &amp; backdrop in one click
              </span>
            </div>
            <LookPresetsGallery
              themeId={themeId}
              accentColor={cleanAccent}
              settings={settings}
              onApplyPreset={onApplyLookPreset}
            />
          </div>
        )}

        {/* Live Preview Strip */}
        <div className="rounded-lg bg-[#070910] border border-[#1E2A42] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <p className="text-[11px] font-medium text-[#8A9BB8]">
              Live preview · {settings.uiFontScale} text · {settings.uiDensity} · {settings.uiCornerStyle} corners
            </p>
            <p className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
              Playback controls adapt instantly
            </p>
            <p className="text-xs text-[#8A9BB8]">
              Default launch speed:{' '}
              <span className="font-mono-tabular font-semibold text-[#00F0FF]">
                {defaultSpeed.toFixed(defaultSpeed >= 10 ? 0 : defaultSpeed % 1 === 0 ? 1 : 2)}x
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-lg bg-[#00F0FF] min-h-[36px] inline-flex items-center px-3.5 text-xs font-bold text-[#07080D] whitespace-nowrap">
              Accent
            </span>
            <span className="rounded-lg min-h-[36px] inline-flex items-center px-3 bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] whitespace-nowrap">
              Surface
            </span>
          </div>
        </div>

        {/* Accent Color Picker (available signed out & signed in) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#00F0FF]" />
              Accent Color
            </p>
            {cleanAccent && (
              <button
                type="button"
                onClick={() => onChangeAccentColor('')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#8A9BB8] hover:text-[#E6F1FF] transition"
              >
                <RotateCcw className="w-3 h-3" />
                Use theme default
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {ACCENT_COLOR_SWATCHES.map((sw) => {
              const active = cleanAccent === sw.hex;
              return (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => onChangeAccentColor(sw.hex)}
                  title={sw.label}
                  aria-label={`Set accent color to ${sw.label}`}
                  aria-pressed={active}
                  style={{ backgroundColor: sw.hex }}
                  className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-transform ${
                    active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                  }`}
                >
                  {active && <Check className="w-4 h-4 text-[#07080D]" />}
                </button>
              );
            })}
            <label className="min-h-[38px] inline-flex items-center gap-2 rounded-lg bg-[#070910] border border-[#293858] px-3 text-xs text-[#C7D4EA] cursor-pointer hover:border-[#00F0FF]/50 transition">
              <span>Custom</span>
              <input
                type="color"
                value={cleanAccent || '#00F0FF'}
                onChange={(e) => onChangeAccentColor(e.target.value.toUpperCase())}
                aria-label="Pick custom accent color"
                className="w-6 h-6 bg-transparent border-0 cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-[#23304C]">
          {/* Text Size */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-[#00F0FF]" />
              Text Size
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Text size">
              {FONT_SCALE_OPTIONS.map((opt) => {
                const active = settings.uiFontScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, uiFontScale: opt.id })}
                    className={`min-h-[48px] px-2.5 py-2 rounded-lg border text-center transition ${
                      active
                        ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <span className="block text-xs font-semibold whitespace-nowrap">{opt.label}</span>
                    <span className="block font-mono-tabular text-[11px] text-[#8A9BB8]">{opt.sample}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Layout Density */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 text-[#00F0FF]" />
              Layout Density
            </p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Layout density">
              {DENSITY_OPTIONS.map((opt) => {
                const active = settings.uiDensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, uiDensity: opt.id })}
                    className={`min-h-[48px] px-2.5 py-2 rounded-lg border text-left transition ${
                      active
                        ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <span className="block text-xs font-semibold truncate">{opt.label}</span>
                    <span className="block text-[11px] text-[#8A9BB8] truncate">{opt.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Corner Style */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF]">Panel Corner Style</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Panel corner style">
              {CORNER_OPTIONS.map((opt) => {
                const active = settings.uiCornerStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, uiCornerStyle: opt.id })}
                    className={`min-h-[48px] px-3 py-2 border flex items-center justify-center gap-2 transition ${
                      opt.previewClass
                    } ${
                      active
                        ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <span className="text-xs font-semibold whitespace-nowrap">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Backdrop & Glow */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#00F0FF]" />
              Background Grid &amp; Glow
            </p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Background grid and glow">
              {BACKDROP_OPTIONS.map((opt) => {
                const active = settings.uiBackdropStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, uiBackdropStyle: opt.id })}
                    className={`min-h-[48px] px-2.5 py-2 rounded-lg border text-left transition ${
                      active
                        ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <span className="block text-xs font-semibold truncate">{opt.label}</span>
                    <span className="block text-[11px] text-[#8A9BB8] truncate">{opt.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Navigation & Accessibility Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-[#23304C]">
          <div className="space-y-2.5">
            <label htmlFor="velox-landing-tab" className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#00F0FF]" />
              Start Page on Launch
            </label>
            <select
              id="velox-landing-tab"
              value={settings.defaultLandingTab}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  defaultLandingTab: e.target.value as LandingTabId,
                })
              }
              className="w-full min-h-[44px] rounded-lg bg-[#070910] border border-[#293858] px-3 text-xs font-medium text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
            >
              {LANDING_TAB_OPTIONS.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#8A9BB8]">
              Choose which tab opens first whenever you launch Velox.
            </p>
          </div>

          <div className="divide-y divide-[var(--vx-border)]">
            <button
              type="button"
              role="switch"
              aria-checked={settings.themeMode === 'system'}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  themeMode: settings.themeMode === 'system' ? 'manual' : 'system',
                })
              }
              className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left first:pt-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-focus-ring)] rounded-md"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--vx-text)]">Follow System Theme</p>
                <p className="text-xs text-[var(--vx-text-muted)]">
                  Switches automatically between Cyber Dark and Daylight.
                </p>
              </div>
              <TogglePill checked={settings.themeMode === 'system'} />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.calmModeEnabled}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  calmModeEnabled: !settings.calmModeEnabled,
                })
              }
              className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-focus-ring)] rounded-md"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--vx-text)]">Calm Look</p>
                <p className="text-xs text-[var(--vx-text-muted)]">
                  Turns off glow, corner brackets, and extra color badges so main controls stand out.
                </p>
              </div>
              <TogglePill checked={settings.calmModeEnabled} />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.uiReducedMotion}
              onClick={() =>
                onUpdateSettings({ ...settings, uiReducedMotion: !settings.uiReducedMotion })
              }
              className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vx-focus-ring)] rounded-md"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--vx-text)]">Reduce Animations</p>
                <p className="text-xs text-[var(--vx-text-muted)]">
                  Minimize transitions and shimmer motion across the app.
                </p>
              </div>
              <TogglePill checked={settings.uiReducedMotion} />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.compactHeaderEnabled}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  compactHeaderEnabled: !settings.compactHeaderEnabled,
                })
              }
              className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E6F1FF]">Compact Top Header</p>
                <p className="text-[11px] text-[#8A9BB8]">
                  Use a slimmer desktop navigation bar for more video height.
                </p>
              </div>
              <TogglePill checked={settings.compactHeaderEnabled} />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.showMobileNavLabels}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  showMobileNavLabels: !settings.showMobileNavLabels,
                })
              }
              className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E6F1FF]">Mobile Nav Labels</p>
                <p className="text-[11px] text-[#8A9BB8]">
                  Show short captions beneath bottom navigation icons on phones.
                </p>
              </div>
              <TogglePill checked={settings.showMobileNavLabels} />
            </button>
          </div>
        </div>
      </div>

      {/* Default Speed & Custom Speed Presets Manager */}
      <div className="pt-6 border-t border-[#1E2A42] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2">
              <Gauge className="w-4 h-4 text-[#00F0FF] shrink-0" />
              Default Speed &amp; Custom Preset Bar
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Set your starting playback speed and personalize the quick-speed buttons shown in Speed Lab.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onRestoreDefaultPresets();
              setPresetNotice('Restored default speed presets.');
            }}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
            Default Presets
          </button>
        </div>

        {/* Default Startup Speed */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#C7D4EA]">Default Playback Speed</p>
            <span className="font-mono-tabular text-xs font-bold text-[#00F0FF]">
              {defaultSpeed.toFixed(defaultSpeed >= 10 ? 0 : defaultSpeed % 1 === 0 ? 1 : 2)}x
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {DEFAULT_SPEED_QUICK_PICKS.map((spd) => {
              const active = Math.abs(defaultSpeed - spd) < 0.01;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChangeDefaultSpeed(spd)}
                  className={`min-h-[38px] px-3 rounded-md font-mono-tabular text-xs font-bold border transition whitespace-nowrap ${
                    active
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                  }`}
                >
                  {spd}x
                </button>
              );
            })}
          </div>
          <input
            type="range"
            min={0.25}
            max={20}
            step={0.25}
            value={defaultSpeed}
            onChange={(e) => onChangeDefaultSpeed(sanitizeDefaultSpeed(Number(e.target.value)))}
            aria-label="Default startup playback speed"
            className="studio-slider"
          />
        </div>

        {/* Quick Preset Packs */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#E6F1FF]">One-Tap Preset Packs</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {SPEED_PRESET_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => {
                  onUpdatePresets(pack.presets);
                  setPresetNotice(`Applied the ${pack.name} preset pack.`);
                }}
                className="min-h-[68px] rounded-lg bg-[#070910] border border-[#23304C] p-3 text-left hover:border-[#00F0FF]/55 transition flex flex-col justify-between gap-1"
              >
                <span className="text-xs font-semibold text-[#E6F1FF]">{pack.name}</span>
                <span className="text-[11px] text-[#8A9BB8] leading-snug">{pack.description}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Current Presets & Add Custom */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-[#E6F1FF]">
            Your Saved Speeds ({presets.length}/24)
          </p>
          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center gap-1 rounded-lg bg-[#070910] border border-[#23304C] pl-3 pr-1 py-1"
              >
                <span className="font-mono-tabular text-xs font-semibold text-[#E6F1FF]">
                  {preset.label}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(preset.id)}
                  aria-label={`Remove speed preset ${preset.label}`}
                  className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddPreset} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="number"
              min={0.25}
              max={20}
              step={0.05}
              value={newPresetSpeed}
              onChange={(e) => setNewPresetSpeed(e.target.value)}
              aria-label="Custom preset speed multiplier"
              placeholder="2.5"
              className="w-24 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 font-mono-tabular text-xs text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]"
            />
            <input
              type="text"
              value={newPresetLabel}
              onChange={(e) => setNewPresetLabel(e.target.value)}
              maxLength={16}
              aria-label="Custom preset label"
              placeholder="Optional label (e.g. Lecture)"
              className="flex-1 min-w-[180px] min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            <button
              type="submit"
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-4 text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/55 transition whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Preset
            </button>
          </form>

          {presetNotice && (
            <p className="text-xs text-[#00F0FF] font-mono-tabular">{presetNotice}</p>
          )}
        </div>
      </div>

      {/* Export / Import Settings Backup */}
      <div className="pt-6 border-t border-[#1E2A42] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF]">
              Export &amp; Import Preferences
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Save your theme, accent color, layout style, shortcuts, speed presets, and preferences as a JSON file.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportBackup}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
              Export Backup
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#00F0FF]" />
              Import Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="sr-only"
              aria-label="Import Velox customization backup JSON file"
            />
          </div>
        </div>
        {backupNotice && (
          <p className="text-xs text-[#00F0FF] font-mono-tabular">{backupNotice}</p>
        )}
        {backupError && (
          <p role="alert" className="text-xs text-[#FF6B9A] font-mono-tabular">{backupError}</p>
        )}
      </div>
    </div>
  );
};
