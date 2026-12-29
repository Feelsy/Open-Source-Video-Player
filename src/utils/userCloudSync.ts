import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  QueueItem,
  SpeedPreset,
  UserCustomization,
  UserSyncDocId,
  VeloxAppSettings,
  VeloxThemeId,
  WatchHistoryEntry,
} from '../types';
import { DEFAULT_VELOX_SETTINGS } from './appSettings';
import {
  firebaseAuth,
  firebaseDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';
import { VELOX_THEMES } from './themes';
import {
  sanitizeAvatarPreset,
  sanitizeDefaultSpeed,
  sanitizeHexColor,
} from './userCustomization';

export const MAX_SYNC_PRESETS = 24;
export const MAX_SYNC_QUEUE = 60;
export const MAX_SYNC_HISTORY = 80;

const VALID_THEME_IDS = new Set<VeloxThemeId>(VELOX_THEMES.map((t) => t.id));

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = stripUndefined(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function clampStr(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function isSafeUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return /^https?:\/\/.+/i.test(trimmed) && trimmed.length <= 600;
}

export function sanitizePresetsForCloud(presets: SpeedPreset[]): SpeedPreset[] {
  const out: SpeedPreset[] = [];
  const seen = new Set<string>();
  for (const item of presets) {
    if (out.length >= MAX_SYNC_PRESETS) break;
    const speed = Number(item.speed);
    if (!Number.isFinite(speed) || speed < 0.25 || speed > 20) continue;
    const rounded = Math.round(speed * 100) / 100;
    const key = rounded.toFixed(2);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: clampStr(item.id, 64) || `p-${key}`,
      label: clampStr(item.label, 24) || `${rounded}x`,
      speed: rounded,
    });
  }
  return out.sort((a, b) => a.speed - b.speed);
}

export function sanitizeQueueForCloud(queue: QueueItem[]): QueueItem[] {
  const out: QueueItem[] = [];
  const seen = new Set<string>();
  for (const item of queue) {
    if (out.length >= MAX_SYNC_QUEUE) break;
    if (!isSafeUrl(item.url)) continue;
    const key = item.url.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const cleaned: QueueItem = {
      id: clampStr(item.id, 80) || `q-${out.length}`,
      url: item.url.trim(),
      title: clampStr(item.title, 200) || item.hostname || 'Video',
      hostname: clampStr(item.hostname, 120) || 'web',
      sourceKind: item.sourceKind || 'Webpage',
      addedAt:
        typeof item.addedAt === 'number' && Number.isFinite(item.addedAt)
          ? Math.round(item.addedAt)
          : Date.now(),
    };
    if (isSafeUrl(item.thumbnailUrl)) cleaned.thumbnailUrl = item.thumbnailUrl.trim();
    if (typeof item.channelTitle === 'string' && item.channelTitle.trim()) {
      cleaned.channelTitle = clampStr(item.channelTitle, 120);
    }
    if (typeof item.durationLabel === 'string' && item.durationLabel.trim()) {
      cleaned.durationLabel = clampStr(item.durationLabel, 32);
    }
    if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec >= 0) {
      cleaned.durationSec = Math.round(item.durationSec);
    }
    out.push(cleaned);
  }
  return out;
}

export function sanitizeHistoryForCloud(history: WatchHistoryEntry[]): WatchHistoryEntry[] {
  const sorted = [...history].sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0));
  const out: WatchHistoryEntry[] = [];
  const seen = new Set<string>();
  for (const item of sorted) {
    if (out.length >= MAX_SYNC_HISTORY) break;
    // Skip local ephemeral files that cannot be re-opened across devices
    if (item.sourceKind === 'file' && !isSafeUrl(item.url)) continue;
    const key = item.videoId
      ? `${item.sourceKind}:${item.videoId}`
      : isSafeUrl(item.url)
        ? item.url.trim().toLowerCase()
        : item.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const cleaned: WatchHistoryEntry = {
      id: clampStr(item.id, 100) || `h-${out.length}`,
      sourceKind: item.sourceKind,
      title: clampStr(item.title, 200) || 'Untitled Video',
      watchedAt:
        typeof item.watchedAt === 'number' && Number.isFinite(item.watchedAt)
          ? Math.round(item.watchedAt)
          : Date.now(),
      lastPositionSec:
        typeof item.lastPositionSec === 'number' && Number.isFinite(item.lastPositionSec)
          ? Math.max(0, Math.round(item.lastPositionSec * 10) / 10)
          : 0,
      durationSec:
        typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
          ? Math.max(0, Math.round(item.durationSec * 10) / 10)
          : 0,
      playbackSpeed:
        typeof item.playbackSpeed === 'number' && Number.isFinite(item.playbackSpeed)
          ? Math.max(0.25, Math.min(20, Math.round(item.playbackSpeed * 100) / 100))
          : 1,
      watchCount:
        typeof item.watchCount === 'number' && Number.isFinite(item.watchCount)
          ? Math.max(1, Math.round(item.watchCount))
          : 1,
      completed: Boolean(item.completed),
    };
    if (isSafeUrl(item.url)) cleaned.url = item.url.trim();
    if (typeof item.videoId === 'string' && item.videoId.trim()) {
      cleaned.videoId = clampStr(item.videoId, 64);
    }
    if (typeof item.hostname === 'string' && item.hostname.trim()) {
      cleaned.hostname = clampStr(item.hostname, 120);
    }
    if (isSafeUrl(item.thumbnailUrl)) cleaned.thumbnailUrl = item.thumbnailUrl.trim();
    out.push(cleaned);
  }
  return out;
}

export function sanitizeSettingsForCloud(settings: VeloxAppSettings): Record<string, unknown> {
  const merged = { ...DEFAULT_VELOX_SETTINGS, ...settings };
  const safeChannels = Array.isArray(merged.hiddenAiChannels)
    ? merged.hiddenAiChannels.map((c) => clampStr(c, 80)).filter(Boolean).slice(0, 40)
    : [];
  const safeExtensions = Array.isArray(merged.trustedExtensions)
    ? merged.trustedExtensions
        .filter((ext) => ext && isSafeUrl(ext.url))
        .slice(0, 20)
        .map((ext) => ({
          id: clampStr(ext.id, 64),
          name: clampStr(ext.name, 80),
          store: ext.store,
          url: ext.url.trim(),
          enabled: Boolean(ext.enabled),
        }))
    : [];
  const safePipControls = Array.isArray(merged.pipControlIds)
    ? merged.pipControlIds.slice(0, 4)
    : [...DEFAULT_VELOX_SETTINGS.pipControlIds];

  return stripUndefined({
    ...merged,
    hiddenAiChannels: safeChannels,
    trustedExtensions: safeExtensions,
    pipControlIds: safePipControls,
  });
}

export interface UserSyncSnapshot {
  preferences: {
    settings: Partial<VeloxAppSettings>;
    themeId: VeloxThemeId;
    eyeComfortDim: boolean;
    updatedAt: number;
  } | null;
  presets: {
    items: SpeedPreset[];
    updatedAt: number;
  } | null;
  queue: {
    items: QueueItem[];
    updatedAt: number;
  } | null;
  history: {
    items: WatchHistoryEntry[];
    updatedAt: number;
  } | null;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

export async function fetchUserSyncSnapshot(uid: string): Promise<UserSyncSnapshot> {
  const syncPath = (id: UserSyncDocId) => `users/${uid}/sync/${id}`;
  const docIds: UserSyncDocId[] = ['preferences', 'presets', 'queue', 'history'];

  const results = await Promise.all(
    docIds.map(async (id) => {
      try {
        return await getDoc(doc(firebaseDb, 'users', uid, 'sync', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, syncPath(id));
      }
    })
  );

  const [prefSnap, presetSnap, queueSnap, histSnap] = results;

  let preferences: UserSyncSnapshot['preferences'] = null;
  if (prefSnap?.exists()) {
    const d = prefSnap.data();
    const rawTheme = d.themeId as VeloxThemeId;
    preferences = {
      settings: d.settings && typeof d.settings === 'object' ? (d.settings as Partial<VeloxAppSettings>) : {},
      themeId: VALID_THEME_IDS.has(rawTheme) ? rawTheme : 'cyber-dark',
      eyeComfortDim: Boolean(d.eyeComfortDim),
      updatedAt: toMillis(d.updatedAt),
    };
  }

  let presets: UserSyncSnapshot['presets'] = null;
  if (presetSnap?.exists()) {
    const d = presetSnap.data();
    presets = {
      items: Array.isArray(d.items) ? sanitizePresetsForCloud(d.items as SpeedPreset[]) : [],
      updatedAt: toMillis(d.updatedAt),
    };
  }

  let queue: UserSyncSnapshot['queue'] = null;
  if (queueSnap?.exists()) {
    const d = queueSnap.data();
    queue = {
      items: Array.isArray(d.items) ? sanitizeQueueForCloud(d.items as QueueItem[]) : [],
      updatedAt: toMillis(d.updatedAt),
    };
  }

  let history: UserSyncSnapshot['history'] = null;
  if (histSnap?.exists()) {
    const d = histSnap.data();
    history = {
      items: Array.isArray(d.items) ? sanitizeHistoryForCloud(d.items as WatchHistoryEntry[]) : [],
      updatedAt: toMillis(d.updatedAt),
    };
  }

  return { preferences, presets, queue, history };
}

export async function saveUserPreferencesDoc(
  uid: string,
  settings: VeloxAppSettings,
  themeId: VeloxThemeId,
  eyeComfortDim: boolean
): Promise<void> {
  const path = `users/${uid}/sync/preferences`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'preferences'), {
      ownerId: uid,
      kind: 'preferences',
      version: 1,
      settings: sanitizeSettingsForCloud(settings),
      themeId: VALID_THEME_IDS.has(themeId) ? themeId : 'cyber-dark',
      eyeComfortDim: Boolean(eyeComfortDim),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserPresetsDoc(uid: string, presets: SpeedPreset[]): Promise<void> {
  const path = `users/${uid}/sync/presets`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'presets'), {
      ownerId: uid,
      kind: 'presets',
      version: 1,
      items: sanitizePresetsForCloud(presets),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserQueueDoc(uid: string, queue: QueueItem[]): Promise<void> {
  const path = `users/${uid}/sync/queue`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'queue'), {
      ownerId: uid,
      kind: 'queue',
      version: 1,
      items: sanitizeQueueForCloud(queue),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserHistoryDoc(uid: string, history: WatchHistoryEntry[]): Promise<void> {
  const path = `users/${uid}/sync/history`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'history'), {
      ownerId: uid,
      kind: 'history',
      version: 1,
      items: sanitizeHistoryForCloud(history),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function mergeHistoryLists(
  local: WatchHistoryEntry[],
  cloud: WatchHistoryEntry[]
): WatchHistoryEntry[] {
  const byKey = new Map<string, WatchHistoryEntry>();
  const keyOf = (item: WatchHistoryEntry) =>
    item.videoId
      ? `${item.sourceKind}:${item.videoId}`
      : item.url
        ? item.url.trim().toLowerCase()
        : item.id;

  for (const item of [...cloud, ...local]) {
    const key = keyOf(item);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    const newer = (item.watchedAt || 0) >= (existing.watchedAt || 0) ? item : existing;
    const older = newer === item ? existing : item;
    byKey.set(key, {
      ...newer,
      thumbnailUrl: newer.thumbnailUrl || older.thumbnailUrl,
      durationSec: newer.durationSec > 0 ? newer.durationSec : older.durationSec,
      watchCount: Math.max(existing.watchCount || 1, item.watchCount || 1),
    });
  }

  return Array.from(byKey.values())
    .sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0))
    .slice(0, MAX_SYNC_HISTORY);
}

export function mergeQueueLists(local: QueueItem[], cloud: QueueItem[]): QueueItem[] {
  const byUrl = new Map<string, QueueItem>();
  for (const item of [...local, ...cloud]) {
    if (!isSafeUrl(item.url)) continue;
    const key = item.url.trim().toLowerCase();
    if (!byUrl.has(key)) {
      byUrl.set(key, item);
    }
  }
  return Array.from(byUrl.values()).slice(0, MAX_SYNC_QUEUE);
}

export async function saveUserCustomizationProfile(
  uid: string,
  customization: UserCustomization
): Promise<UserCustomization> {
  const current = firebaseAuth.currentUser;
  if (!current || current.uid !== uid) {
    throw new Error('Sign in with a verified account to save profile customization.');
  }
  const cleanName = clampStr(customization.displayName, 120) || 'Velox User';
  const cleanPhoto =
    customization.photoURL && isSafeUrl(customization.photoURL)
      ? customization.photoURL.trim().slice(0, 600)
      : '';
  const cleanAvatarPreset = sanitizeAvatarPreset(customization.avatarPresetId);
  const cleanAccent = sanitizeHexColor(customization.accentColor);
  const cleanSpeed = sanitizeDefaultSpeed(customization.defaultSpeed);

  const path = `users/${uid}`;
  try {
    await updateDoc(doc(firebaseDb, 'users', uid), {
      displayName: cleanName,
      photoURL: cleanPhoto,
      avatarPresetId: cleanAvatarPreset,
      accentColor: cleanAccent,
      defaultSpeed: cleanSpeed,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    displayName: cleanName,
    photoURL: cleanPhoto,
    avatarPresetId: cleanAvatarPreset,
    accentColor: cleanAccent,
    defaultSpeed: cleanSpeed,
  };
}
