import { VeloxThemeId } from '../types';

export interface VeloxThemeOption {
  id: VeloxThemeId;
  name: string;
  subtitle: string;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
  isLight: boolean;
  metaThemeColor: string;
}

export const VELOX_THEME_STORAGE_KEY = 'velox_theme_id';
export const VELOX_EYE_COMFORT_KEY = 'velox_eye_comfort_dim';
export const VELOX_THEME_MODE_KEY = 'velox_theme_mode';

export const VELOX_THEMES: VeloxThemeOption[] = [
  {
    id: 'cyber-dark',
    name: 'Cyber Dark (Built-in)',
    subtitle: 'Chamfered obsidian, balanced glow & cyan accent',
    swatchBg: '#07080D',
    swatchSurface: '#0C0F18',
    swatchAccent: '#00F0FF',
    isLight: false,
    metaThemeColor: '#07080D',
  },
  {
    id: 'daylight',
    name: 'Daylight',
    subtitle: 'Crisp light canvas with clear slate text & blue accent',
    swatchBg: '#F5F7FA',
    swatchSurface: '#FFFFFF',
    swatchAccent: '#0284C7',
    isLight: true,
    metaThemeColor: '#F5F7FA',
  },
  {
    id: 'high-contrast',
    name: 'High-Contrast',
    subtitle: 'Pure black, stark white borders & zero glow for clarity',
    swatchBg: '#000000',
    swatchSurface: '#0A0A0A',
    swatchAccent: '#00F5FF',
    isLight: false,
    metaThemeColor: '#000000',
  },
  {
    id: 'eye-care-dark',
    name: 'Eye-Care Dark',
    subtitle: 'Anti-halation charcoal & soft sky blue',
    swatchBg: '#101218',
    swatchSurface: '#181C26',
    swatchAccent: '#60A5FA',
    isLight: false,
    metaThemeColor: '#101218',
  },
  {
    id: 'amoled-oled',
    name: 'True OLED Black',
    subtitle: 'Pure #000 backdrop for OLED night use',
    swatchBg: '#000000',
    swatchSurface: '#0B0D14',
    swatchAccent: '#38BDF8',
    isLight: false,
    metaThemeColor: '#000000',
  },
  {
    id: 'warm-amber',
    name: 'Warm Twilight',
    subtitle: 'Low-blue-light sepia & amber comfort',
    swatchBg: '#13110F',
    swatchSurface: '#1C1916',
    swatchAccent: '#F59E0B',
    isLight: false,
    metaThemeColor: '#13110F',
  },
  {
    id: 'forest-night',
    name: 'Phosphor Forest',
    subtitle: 'Calm deep moss & soothing emerald',
    swatchBg: '#070F0C',
    swatchSurface: '#0F1C17',
    swatchAccent: '#34D399',
    isLight: false,
    metaThemeColor: '#070F0C',
  },
];

export function getVeloxThemeMeta(themeId: VeloxThemeId): VeloxThemeOption {
  return VELOX_THEMES.find((t) => t.id === themeId) ?? VELOX_THEMES[0];
}

export function isLightVeloxTheme(themeId: VeloxThemeId): boolean {
  return getVeloxThemeMeta(themeId).isLight;
}

export function resolveSystemTheme(isDark: boolean): VeloxThemeId {
  return isDark ? 'cyber-dark' : 'daylight';
}

export function applyVeloxTheme(themeId: VeloxThemeId, eyeComfortDim: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const meta = getVeloxThemeMeta(themeId);
  root.setAttribute('data-theme', meta.id);
  root.setAttribute('data-eye-comfort', eyeComfortDim && !meta.isLight ? 'true' : 'false');
  root.classList.toggle('light', meta.isLight);
  root.classList.toggle('dark', !meta.isLight);

  const metaTag = document.querySelector('meta[name="theme-color"]');
  if (metaTag) {
    metaTag.setAttribute('content', meta.metaThemeColor);
  }
}
