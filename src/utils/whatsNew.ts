import { safeSetStorageItem } from './runtimeValidation';

declare const __VELOX_APP_VERSION__: string | undefined;

export const VELOX_LAST_SEEN_VERSION_KEY = 'velox_last_seen_version_v1';

export function getCurrentAppVersion(): string {
  return typeof __VELOX_APP_VERSION__ !== 'undefined' && __VELOX_APP_VERSION__
    ? __VELOX_APP_VERSION__
    : '1.0.0';
}

export interface WhatsNewEntry {
  version: string;
  date: string;
  headline: string;
  items: Array<{
    title: string;
    detail: string;
  }>;
}

export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = [
  {
    version: getCurrentAppVersion(),
    date: 'Latest Release',
    headline: 'Faster lists, phone gestures, and sharper keyboard navigation',
    items: [
      {
        title: 'Search, sort & filter everywhere',
        detail:
          'Queue and Offline Library now share a compact toolbar to search titles, sort by site, length, or date, and filter by type.',
      },
      {
        title: 'Drag & keyboard queue reordering',
        detail:
          'Drag queue rows into a new order or use Move up and Move down buttons with focus retention.',
      },
      {
        title: 'Right-click & long-press menus',
        detail:
          'Every row in Queue, Watch History, and Offline Library offers Play, Play next, Add to queue, Copy link, and Remove.',
      },
      {
        title: 'Touch gestures & status chips',
        detail:
          'Double-tap left or right to seek by your Skip Step, swipe vertically on the right side for volume, and tap non-default status chips on the player to jump straight to that setting.',
      },
      {
        title: 'Settings search & shortcut badges',
        detail:
          'Search Settings to narrow sections and highlight matching controls, and spot tactile shortcut key badges right inside menus.',
      },
      {
        title: 'Phone auto-hiding header & skip link',
        detail:
          'On phones, the header slides out when scrolling down for extra viewing space. Press Tab to reveal the Skip to player link.',
      },
    ],
  },
];

export function getLastSeenVersion(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(VELOX_LAST_SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}

export function hasUnseenWhatsNew(): boolean {
  const current = getCurrentAppVersion();
  const lastSeen = getLastSeenVersion();
  return lastSeen !== current;
}

export function markWhatsNewSeen(): void {
  safeSetStorageItem(VELOX_LAST_SEEN_VERSION_KEY, getCurrentAppVersion());
}
