import { VeloxThemeId } from '../types';

export interface VeloxThemeOption {
  id: VeloxThemeId;
  name: string;
  subtitle: string;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
}

export const VELOX_THEME_STORAGE_KEY = 'velox_theme_id';
export const VELOX_EYE_COMFORT_KEY = 'velox_eye_comfort_dim';

export const VELOX_THEMES: VeloxThemeOption[] = [
  {
    id: 'cyber-dark',
    name: 'Cyber Dark (Built-in)',
    subtitle: 'Chamfered obsidian, cyan-magenta wash & balanced glow',
    swatchBg: '#07080D',
    swatchSurface: '#0C0F18',
    swatchAccent: '#00F0FF',
  },
  {
    id: 'eye-care-dark',
    name: 'Eye-Care Dark',
    subtitle: 'Anti-halation charcoal & soft sky blue',
    swatchBg: '#101218',
    swatchSurface: '#181C26',
    swatchAccent: '#60A5FA',
  },
  {
    id: 'amoled-oled',
    name: 'True OLED Black',
    subtitle: 'Pure #000 backdrop for OLED night use',
    swatchBg: '#000000',
    swatchSurface: '#0B0D14',
    swatchAccent: '#38BDF8',
  },
  {
    id: 'warm-amber',
    name: 'Warm Twilight',
    subtitle: 'Low-blue-light sepia & amber comfort',
    swatchBg: '#13110F',
    swatchSurface: '#1C1916',
    swatchAccent: '#F59E0B',
  },
  {
    id: 'forest-night',
    name: 'Phosphor Forest',
    subtitle: 'Calm deep moss & soothing emerald',
    swatchBg: '#070F0C',
    swatchSurface: '#0F1C17',
    swatchAccent: '#34D399',
  },
];

export function applyVeloxTheme(themeId: VeloxThemeId, eyeComfortDim: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', themeId);
  root.setAttribute('data-eye-comfort', eyeComfortDim ? 'true' : 'false');
}
