import type { AppTab } from '../types';
import { safeSetStorageItem } from './runtimeValidation';

export const SESSION_STORAGE_KEY = 'velox_last_session_v1';

export interface SavedSessionVideo {
  url: string;
  title?: string;
  positionSec: number;
  speed: number;
}

export interface SavedSessionState {
  activeTab: AppTab;
  scrollByTab: Partial<Record<AppTab, number>>;
  activeVideo: SavedSessionVideo | null;
  updatedAt: number;
}

const VALID_TABS = new Set<AppTab>([
  'studio',
  'multisync',
  'history',
  'bridge',
  'sites',
  'guide',
  'settings',
  'security',
]);

export function shouldAutoRestoreSession(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = (window.location.hash || '').toLowerCase();
  if (hash.startsWith('#admin')) return false;
  const params = new URLSearchParams(window.location.search);
  const explicitKeys = ['vxshare', 'v', 'url', 'video', 'room', 'share', 't'];
  return !explicitKeys.some((k) => {
    const val = params.get(k);
    return typeof val === 'string' && val.trim().length > 0;
  });
}

export function loadSavedSession(): SavedSessionState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSessionState>;
    const rawTab = parsed.activeTab as AppTab;
    const activeTab: AppTab = VALID_TABS.has(rawTab) ? rawTab : 'studio';
    const scrollByTab: Partial<Record<AppTab, number>> = {};
    if (parsed.scrollByTab && typeof parsed.scrollByTab === 'object') {
      for (const [k, v] of Object.entries(parsed.scrollByTab)) {
        if (VALID_TABS.has(k as AppTab) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          scrollByTab[k as AppTab] = Math.round(v);
        }
      }
    }
    let activeVideo: SavedSessionVideo | null = null;
    if (parsed.activeVideo && typeof parsed.activeVideo === 'object') {
      const url = typeof parsed.activeVideo.url === 'string' ? parsed.activeVideo.url.trim() : '';
      if (url && !url.startsWith('blob:')) {
        activeVideo = {
          url: url.slice(0, 2048),
          title:
            typeof parsed.activeVideo.title === 'string'
              ? parsed.activeVideo.title.slice(0, 200)
              : undefined,
          positionSec:
            typeof parsed.activeVideo.positionSec === 'number' &&
            Number.isFinite(parsed.activeVideo.positionSec) &&
            parsed.activeVideo.positionSec >= 0
              ? parsed.activeVideo.positionSec
              : 0,
          speed:
            typeof parsed.activeVideo.speed === 'number' &&
            Number.isFinite(parsed.activeVideo.speed)
              ? Math.max(0.25, Math.min(20, parsed.activeVideo.speed))
              : 1,
        };
      }
    }
    return {
      activeTab,
      scrollByTab,
      activeVideo,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveSessionPatch(patch: {
  activeTab?: AppTab;
  scrollTab?: AppTab;
  scrollY?: number;
  activeVideo?: SavedSessionVideo | null;
}): void {
  const existing = loadSavedSession() || {
    activeTab: 'studio' as AppTab,
    scrollByTab: {},
    activeVideo: null,
    updatedAt: Date.now(),
  };

  const next: SavedSessionState = {
    activeTab: patch.activeTab && VALID_TABS.has(patch.activeTab) ? patch.activeTab : existing.activeTab,
    scrollByTab: { ...existing.scrollByTab },
    activeVideo: patch.activeVideo !== undefined ? patch.activeVideo : existing.activeVideo,
    updatedAt: Date.now(),
  };

  if (patch.scrollTab && typeof patch.scrollY === 'number' && Number.isFinite(patch.scrollY)) {
    next.scrollByTab[patch.scrollTab] = Math.max(0, Math.round(patch.scrollY));
  }

  safeSetStorageItem(SESSION_STORAGE_KEY, JSON.stringify(next));
}
