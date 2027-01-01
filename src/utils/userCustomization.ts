import {
  SpeedPreset,
  UiBackdropStyleId,
  UiCornerStyleId,
  UiDensityId,
  UiFontScaleId,
  UserAvatarPresetId,
  UserCustomization,
} from '../types';

export const USER_CUSTOMIZATION_STORAGE_KEY = 'velox_user_customization';

export interface AvatarPresetOption {
  id: UserAvatarPresetId;
  label: string;
  gradient: string;
  ring: string;
  textColor: string;
}

export const AVATAR_PRESETS: AvatarPresetOption[] = [
  {
    id: 'cyan-orbit',
    label: 'Cyan',
    gradient: 'linear-gradient(135deg, #00F0FF 0%, #0284C7 100%)',
    ring: '#00F0FF',
    textColor: '#07080D',
  },
  {
    id: 'violet-pulse',
    label: 'Violet',
    gradient: 'linear-gradient(135deg, #A78BFA 0%, #6D28D9 100%)',
    ring: '#A78BFA',
    textColor: '#F5F3FF',
  },
  {
    id: 'emerald-grid',
    label: 'Emerald',
    gradient: 'linear-gradient(135deg, #34D399 0%, #047857 100%)',
    ring: '#34D399',
    textColor: '#052E16',
  },
  {
    id: 'amber-flare',
    label: 'Amber',
    gradient: 'linear-gradient(135deg, #FBBF24 0%, #D97706 100%)',
    ring: '#FBBF24',
    textColor: '#1C1917',
  },
  {
    id: 'rose-prism',
    label: 'Rose',
    gradient: 'linear-gradient(135deg, #FB7185 0%, #E11D48 100%)',
    ring: '#FB7185',
    textColor: '#FFF1F2',
  },
  {
    id: 'slate-mono',
    label: 'Slate',
    gradient: 'linear-gradient(135deg, #94A3B8 0%, #334155 100%)',
    ring: '#94A3B8',
    textColor: '#F8FAFC',
  },
];

export const VALID_AVATAR_PRESET_IDS = new Set<UserAvatarPresetId>([
  'none',
  'cyan-orbit',
  'violet-pulse',
  'emerald-grid',
  'amber-flare',
  'rose-prism',
  'slate-mono',
]);

export interface AccentColorSwatch {
  hex: string;
  label: string;
}

export const ACCENT_COLOR_SWATCHES: AccentColorSwatch[] = [
  { hex: '#00F0FF', label: 'Velox Cyan' },
  { hex: '#38BDF8', label: 'Sky Blue' },
  { hex: '#60A5FA', label: 'Soft Azure' },
  { hex: '#818CF8', label: 'Indigo' },
  { hex: '#A78BFA', label: 'Violet' },
  { hex: '#34D399', label: 'Emerald' },
  { hex: '#F59E0B', label: 'Amber' },
  { hex: '#FB7185', label: 'Coral Rose' },
];

export const DEFAULT_USER_CUSTOMIZATION: UserCustomization = {
  displayName: '',
  photoURL: '',
  avatarPresetId: 'none',
  accentColor: '',
  defaultSpeed: 1,
};

export function sanitizeHexColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : '';
}

export function sanitizeAvatarPreset(raw: unknown): UserAvatarPresetId {
  if (typeof raw === 'string' && VALID_AVATAR_PRESET_IDS.has(raw as UserAvatarPresetId)) {
    return raw as UserAvatarPresetId;
  }
  return 'none';
}

export function sanitizeDefaultSpeed(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  const clamped = Math.max(0.25, Math.min(20, raw));
  return Math.round(clamped * 100) / 100;
}

export function hexToRgbString(hex: string): string {
  const clean = sanitizeHexColor(hex);
  if (!clean) return '';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `${r}, ${g}, ${b}`;
}

export function pickReadableInkForHex(hex: string): string {
  const clean = sanitizeHexColor(hex);
  if (!clean) return '#07080D';
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.52 ? '#07080D' : '#F8FAFC';
}

export function getInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) return 'V';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function applyUserAccentColor(accentColor: string): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const clean = sanitizeHexColor(accentColor);
  if (!clean) {
    root.removeAttribute('data-custom-accent');
    root.style.removeProperty('--vx-user-accent');
    root.style.removeProperty('--vx-user-accent-rgb');
    root.style.removeProperty('--vx-user-accent-ink');
    return;
  }
  root.setAttribute('data-custom-accent', 'true');
  root.style.setProperty('--vx-user-accent', clean);
  root.style.setProperty('--vx-user-accent-rgb', hexToRgbString(clean));
  root.style.setProperty('--vx-user-accent-ink', pickReadableInkForHex(clean));
}

export function loadLocalUserCustomization(): UserCustomization {
  try {
    const raw = localStorage.getItem(USER_CUSTOMIZATION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_CUSTOMIZATION };
    const parsed = JSON.parse(raw) as Partial<UserCustomization>;
    return {
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName.slice(0, 120) : '',
      photoURL:
        typeof parsed.photoURL === 'string' &&
        (parsed.photoURL === '' || /^https?:\/\/.+/i.test(parsed.photoURL))
          ? parsed.photoURL.slice(0, 600)
          : '',
      avatarPresetId: sanitizeAvatarPreset(parsed.avatarPresetId),
      accentColor: sanitizeHexColor(parsed.accentColor),
      defaultSpeed: sanitizeDefaultSpeed(parsed.defaultSpeed),
    };
  } catch {
    return { ...DEFAULT_USER_CUSTOMIZATION };
  }
}

export function saveLocalUserCustomization(value: UserCustomization): void {
  try {
    localStorage.setItem(USER_CUSTOMIZATION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export interface UiCustomizationConfig {
  uiFontScale: UiFontScaleId;
  uiDensity: UiDensityId;
  uiCornerStyle: UiCornerStyleId;
  uiBackdropStyle: UiBackdropStyleId;
  uiReducedMotion: boolean;
  calmModeEnabled?: boolean;
}

export function applyUiCustomizationToDocument(config: UiCustomizationConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-font-scale', config.uiFontScale || 'default');
  root.setAttribute('data-density', config.uiDensity || 'comfortable');
  root.setAttribute('data-corners', config.uiCornerStyle || 'chamfered');
  root.setAttribute('data-backdrop', config.uiBackdropStyle || 'grid');
  root.setAttribute('data-reduced-motion', config.uiReducedMotion ? 'true' : 'false');
  root.setAttribute('data-calm', config.calmModeEnabled ? 'true' : 'false');
}

export interface SpeedPresetPack {
  id: string;
  name: string;
  description: string;
  presets: SpeedPreset[];
}

export const SPEED_PRESET_PACKS: SpeedPresetPack[] = [
  {
    id: 'everyday',
    name: 'Everyday',
    description: 'Balanced 0.5x to 4x picks for daily viewing',
    presets: [
      { id: 'pack-e-05', label: '0.5x', speed: 0.5 },
      { id: 'pack-e-10', label: '1.0x', speed: 1 },
      { id: 'pack-e-125', label: '1.25x', speed: 1.25 },
      { id: 'pack-e-15', label: '1.5x', speed: 1.5 },
      { id: 'pack-e-20', label: '2.0x', speed: 2 },
      { id: 'pack-e-30', label: '3.0x', speed: 3 },
      { id: 'pack-e-40', label: '4.0x', speed: 4 },
    ],
  },
  {
    id: 'study',
    name: 'Study & Lectures',
    description: 'Fine pitch-safe increments for note-taking',
    presets: [
      { id: 'pack-s-075', label: '0.75x', speed: 0.75 },
      { id: 'pack-s-10', label: '1.0x', speed: 1 },
      { id: 'pack-s-125', label: '1.25x', speed: 1.25 },
      { id: 'pack-s-15', label: '1.5x', speed: 1.5 },
      { id: 'pack-s-175', label: '1.75x', speed: 1.75 },
      { id: 'pack-s-20', label: '2.0x', speed: 2 },
      { id: 'pack-s-25', label: '2.5x', speed: 2.5 },
      { id: 'pack-s-30', label: '3.0x', speed: 3 },
    ],
  },
  {
    id: 'marathon',
    name: 'VOD Marathon',
    description: 'High-speed range for long streams & replays',
    presets: [
      { id: 'pack-m-10', label: '1.0x', speed: 1 },
      { id: 'pack-m-20', label: '2.0x', speed: 2 },
      { id: 'pack-m-40', label: '4.0x', speed: 4 },
      { id: 'pack-m-60', label: '6.0x', speed: 6 },
      { id: 'pack-m-80', label: '8.0x', speed: 8 },
      { id: 'pack-m-12', label: '12x', speed: 12 },
      { id: 'pack-m-16', label: '16x', speed: 16 },
      { id: 'pack-m-20', label: '20x', speed: 20 },
    ],
  },
  {
    id: 'precision',
    name: 'Frame Analysis',
    description: 'Ultra-slow breakdown speeds plus quick skim',
    presets: [
      { id: 'pack-p-025', label: '0.25x', speed: 0.25 },
      { id: 'pack-p-05', label: '0.5x', speed: 0.5 },
      { id: 'pack-p-075', label: '0.75x', speed: 0.75 },
      { id: 'pack-p-10', label: '1.0x', speed: 1 },
      { id: 'pack-p-20', label: '2.0x', speed: 2 },
      { id: 'pack-p-40', label: '4.0x', speed: 4 },
    ],
  },
];
