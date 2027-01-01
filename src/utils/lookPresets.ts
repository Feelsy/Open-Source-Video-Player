import {
  ThemeMode,
  UiBackdropStyleId,
  UiCornerStyleId,
  UiDensityId,
  UiFontScaleId,
  VeloxAppSettings,
  VeloxThemeId,
} from '../types';

export interface VeloxLookPreset {
  id: string;
  name: string;
  description: string;
  themeId: VeloxThemeId;
  themeMode: ThemeMode;
  accentColor: string;
  uiCornerStyle: UiCornerStyleId;
  uiFontScale: UiFontScaleId;
  uiDensity: UiDensityId;
  uiBackdropStyle: UiBackdropStyleId;
  calmModeEnabled: boolean;
  /** Preview palette used to render the live miniature player + panel card. */
  preview: {
    bg: string;
    surface: string;
    surfaceRaised: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentInk: string;
    radiusPx: number;
  };
}

export const VELOX_LOOK_PRESETS: VeloxLookPreset[] = [
  {
    id: 'neon-studio',
    name: 'Neon Studio',
    description: 'Signature dark grid, crisp cyan accent, chamfered edges',
    themeId: 'cyber-dark',
    themeMode: 'manual',
    accentColor: '#00F0FF',
    uiCornerStyle: 'chamfered',
    uiFontScale: 'default',
    uiDensity: 'comfortable',
    uiBackdropStyle: 'grid',
    calmModeEnabled: false,
    preview: {
      bg: '#07080D',
      surface: '#0D111C',
      surfaceRaised: '#151B2B',
      border: '#23304C',
      text: '#E6F1FF',
      muted: '#8A9BB8',
      accent: '#00F0FF',
      accentInk: '#07080D',
      radiusPx: 6,
    },
  },
  {
    id: 'paper-calm',
    name: 'Paper Calm',
    description: 'Light daylight canvas, quiet corners, zero glow',
    themeId: 'daylight',
    themeMode: 'manual',
    accentColor: '#0066CC',
    uiCornerStyle: 'rounded',
    uiFontScale: 'default',
    uiDensity: 'spacious',
    uiBackdropStyle: 'plain',
    calmModeEnabled: true,
    preview: {
      bg: '#F5F7FA',
      surface: '#FFFFFF',
      surfaceRaised: '#EEF2F6',
      border: '#CBD5E1',
      text: '#0F172A',
      muted: '#475569',
      accent: '#0066CC',
      accentInk: '#FFFFFF',
      radiusPx: 10,
    },
  },
  {
    id: 'terminal-green',
    name: 'Terminal Green',
    description: 'Forest night, sharp corners, compact phosphor green',
    themeId: 'forest-night',
    themeMode: 'manual',
    accentColor: '#4ADE80',
    uiCornerStyle: 'sharp',
    uiFontScale: 'compact',
    uiDensity: 'compact',
    uiBackdropStyle: 'grid',
    calmModeEnabled: false,
    preview: {
      bg: '#09120E',
      surface: '#101D16',
      surfaceRaised: '#17281F',
      border: '#274233',
      text: '#E6F5EC',
      muted: '#9AB8A6',
      accent: '#4ADE80',
      accentInk: '#09120E',
      radiusPx: 2,
    },
  },
  {
    id: 'cinema-obsidian',
    name: 'Cinema Obsidian',
    description: 'True black OLED, soft color wash, warm amber controls',
    themeId: 'amoled-oled',
    themeMode: 'manual',
    accentColor: '#F59E0B',
    uiCornerStyle: 'rounded',
    uiFontScale: 'default',
    uiDensity: 'comfortable',
    uiBackdropStyle: 'wash',
    calmModeEnabled: true,
    preview: {
      bg: '#000000',
      surface: '#0A0B0F',
      surfaceRaised: '#14171F',
      border: '#262B38',
      text: '#F4F4F5',
      muted: '#A1A1AA',
      accent: '#F59E0B',
      accentInk: '#0A0B0F',
      radiusPx: 10,
    },
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    description: 'Stark black & white contrast with large readable text',
    themeId: 'high-contrast',
    themeMode: 'manual',
    accentColor: '#00F5FF',
    uiCornerStyle: 'sharp',
    uiFontScale: 'large',
    uiDensity: 'spacious',
    uiBackdropStyle: 'plain',
    calmModeEnabled: true,
    preview: {
      bg: '#000000',
      surface: '#0A0A0A',
      surfaceRaised: '#141414',
      border: '#FFFFFF',
      text: '#FFFFFF',
      muted: '#E5E7EB',
      accent: '#00F5FF',
      accentInk: '#000000',
      radiusPx: 2,
    },
  },
];

export interface LookSnapshot {
  themeId: VeloxThemeId;
  themeMode: ThemeMode;
  accentColor: string;
  uiCornerStyle: UiCornerStyleId;
  uiFontScale: UiFontScaleId;
  uiDensity: UiDensityId;
  uiBackdropStyle: UiBackdropStyleId;
  calmModeEnabled: boolean;
}

export function captureLookSnapshot(
  themeId: VeloxThemeId,
  accentColor: string,
  settings: VeloxAppSettings
): LookSnapshot {
  return {
    themeId,
    themeMode: settings.themeMode,
    accentColor,
    uiCornerStyle: settings.uiCornerStyle,
    uiFontScale: settings.uiFontScale,
    uiDensity: settings.uiDensity,
    uiBackdropStyle: settings.uiBackdropStyle,
    calmModeEnabled: settings.calmModeEnabled,
  };
}

export function isLookPresetActive(
  preset: VeloxLookPreset,
  themeId: VeloxThemeId,
  accentColor: string,
  settings: VeloxAppSettings
): boolean {
  const normAccent = accentColor.trim().toUpperCase();
  const presetAccent = preset.accentColor.trim().toUpperCase();
  return (
    settings.themeMode === preset.themeMode &&
    themeId === preset.themeId &&
    (normAccent === presetAccent || (normAccent === '' && preset.id === 'neon-studio')) &&
    settings.uiCornerStyle === preset.uiCornerStyle &&
    settings.uiFontScale === preset.uiFontScale &&
    settings.uiDensity === preset.uiDensity &&
    settings.uiBackdropStyle === preset.uiBackdropStyle &&
    settings.calmModeEnabled === preset.calmModeEnabled
  );
}
