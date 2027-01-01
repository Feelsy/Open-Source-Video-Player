import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  QueueItem,
  SpeedPreset,
  UserCustomization,
  VeloxAppSettings,
  VeloxThemeId,
  WatchHistoryEntry,
} from '../types';
import { DEFAULT_VELOX_SETTINGS, normalizeVeloxSettings } from './appSettings';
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

export type CoreSyncDocId = 'preferences' | 'presets' | 'queue' | 'history';

export const MAX_SYNC_PRESETS = 24;
export const MAX_SYNC_QUEUE = 60;
export const MAX_SYNC_HISTORY = 80;
export const MAX_SYNC_TOMBSTONES = 120;

export const ACCOUNT_USED_ON_BROWSER_KEY = 'velox_account_used_on_browser';
export const SYNC_META_STORAGE_KEY = 'velox_cloud_sync_meta_v1';

const USER_SCOPED_STORAGE_KEYS = [
  'velox_app_settings',
  'velox_presets',
  'velox_rules',
  'velox_injector_config',
  'velox_app_watch_history',
  'velox_app_history_recording',
  'velox_theme_id',
  'velox_eye_comfort_dim',
  'velox_user_customization',
  'velox_queue',
  'velox_recent_links',
  'velox_collections',
  'velox_timestamp_notes',
  'velox_auto_next',
  'velox_queue_auto_advance',
  'velox_yt_upnext_autoplay',
  'velox_auto_pip_user_set',
  'velox_offline_queue',
  'velox_offline_autonext',
  'velox_yt_register_history',
  'velox_yt_playlist_history_sync',
  'velox_local_shared_inbox',
  'velox_transcript_prefs_v1',
  'velox_video_quality',
  'velox_volume_boost',
  'velox_adblock_config',
  'velox_adblock_stats',
  'velox_watch_room_host_tokens_v1',
  'velox_watch_room_nickname_v1',
  'velox_trusted_link_domains_v1',
  'velox_offline_vault_crypto_v1',
  'velox_site_quality_memory_v1',
  'velox_playback_health_reports_v1',
  SYNC_META_STORAGE_KEY,
];

export interface SyncTombstone {
  key: string;
  deletedAt: number;
}

export interface LocalSyncMeta {
  docUpdatedAt: Record<CoreSyncDocId, number>;
  deletedQueue: SyncTombstone[];
  deletedHistory: SyncTombstone[];
}

export function createEmptySyncMeta(): LocalSyncMeta {
  return {
    docUpdatedAt: {
      preferences: 0,
      presets: 0,
      queue: 0,
      history: 0,
    },
    deletedQueue: [],
    deletedHistory: [],
  };
}

export function hasAccountEverSignedInOnBrowser(): boolean {
  try {
    return localStorage.getItem(ACCOUNT_USED_ON_BROWSER_KEY) === '1';
  } catch {
    return false;
  }
}

export function markAccountUsedOnBrowser(): void {
  try {
    localStorage.setItem(ACCOUNT_USED_ON_BROWSER_KEY, '1');
  } catch {
    // Ignore storage restriction
  }
}

export function wipeUserLocalStorageOnSignOut(): void {
  try {
    for (const key of USER_SCOPED_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    // Keep browser marker set so the next account sign-in never merges leftovers
    localStorage.setItem(ACCOUNT_USED_ON_BROWSER_KEY, '1');
  } catch {
    // Ignore storage restriction
  }
}

export function sanitizeTombstones(raw: unknown): SyncTombstone[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, number>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = clampStr(rec.key, 600);
    const deletedAtRaw = Number(rec.deletedAt);
    if (!key || !Number.isFinite(deletedAtRaw) || deletedAtRaw < 0) continue;
    const deletedAt = Math.round(deletedAtRaw);
    const prev = byKey.get(key) ?? -1;
    if (deletedAt > prev) {
      byKey.set(key, deletedAt);
    }
  }
  return Array.from(byKey.entries())
    .map(([key, deletedAt]) => ({ key, deletedAt }))
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, MAX_SYNC_TOMBSTONES);
}

export function mergeTombstones(
  local: SyncTombstone[],
  cloud: SyncTombstone[]
): SyncTombstone[] {
  return sanitizeTombstones([...local, ...cloud]);
}

export function loadLocalSyncMeta(): LocalSyncMeta {
  try {
    const raw = localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return createEmptySyncMeta();
    const parsed = JSON.parse(raw) as Partial<LocalSyncMeta> | null;
    if (!parsed || typeof parsed !== 'object') return createEmptySyncMeta();
    const docs = parsed.docUpdatedAt || ({} as Record<string, unknown>);
    const safeTs = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
    return {
      docUpdatedAt: {
        preferences: safeTs(docs.preferences),
        presets: safeTs(docs.presets),
        queue: safeTs(docs.queue),
        history: safeTs(docs.history),
      },
      deletedQueue: sanitizeTombstones(parsed.deletedQueue),
      deletedHistory: sanitizeTombstones(parsed.deletedHistory),
    };
  } catch {
    return createEmptySyncMeta();
  }
}

export function saveLocalSyncMeta(meta: LocalSyncMeta): void {
  try {
    localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalSyncMeta(): void {
  try {
    localStorage.removeItem(SYNC_META_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function queueKeyOf(item: Pick<QueueItem, 'url'>): string {
  return (item.url || '').trim().toLowerCase().slice(0, 600);
}

export function historyKeyOf(
  item: Pick<WatchHistoryEntry, 'id' | 'sourceKind' | 'videoId' | 'url'>
): string {
  if (item.videoId) return `${item.sourceKind}:${item.videoId}`.slice(0, 600);
  if (isSafeUrl(item.url)) return item.url.trim().toLowerCase().slice(0, 600);
  return (item.id || '').trim().slice(0, 600);
}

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

function normalizeClientTs(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return Date.now();
  return Math.min(9999999999999, Math.round(num));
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
    const key = queueKeyOf(item);
    if (!key || seen.has(key)) continue;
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
    const key = historyKeyOf(item);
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
  const normalized = normalizeVeloxSettings(settings, DEFAULT_VELOX_SETTINGS);
  const safeChannels = normalized.hiddenAiChannels
    .map((c) => clampStr(c, 80))
    .filter(Boolean)
    .slice(0, 40);
  const safeExtensions = normalized.trustedExtensions
    .slice(0, 20)
    .map((ext) => ({
      id: clampStr(ext.id, 64),
      name: clampStr(ext.name, 80),
      store: ext.store,
      url: ext.url.trim(),
      enabled: Boolean(ext.enabled),
    }));

  return stripUndefined({
    ...normalized,
    hiddenAiChannels: safeChannels,
    trustedExtensions: safeExtensions,
  });
}

function sanitizePartialCloudSettings(raw: unknown): Partial<VeloxAppSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const normalized = normalizeVeloxSettings(record, DEFAULT_VELOX_SETTINGS);
  const partial: Record<string, unknown> = {};
  for (const key of Object.keys(normalized) as Array<keyof VeloxAppSettings>) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    if (
      key === 'keyboardShortcuts' &&
      record.keyboardShortcuts &&
      typeof record.keyboardShortcuts === 'object' &&
      !Array.isArray(record.keyboardShortcuts)
    ) {
      const rawMap = record.keyboardShortcuts as Record<string, unknown>;
      const filteredMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(normalized.keyboardShortcuts)) {
        if (Object.prototype.hasOwnProperty.call(rawMap, k)) {
          filteredMap[k] = v;
        }
      }
      partial.keyboardShortcuts = filteredMap;
    } else {
      partial[key] = normalized[key];
    }
  }
  return partial as Partial<VeloxAppSettings>;
}

export interface UserSyncSnapshot {
  preferences: {
    settings: Partial<VeloxAppSettings>;
    themeId: VeloxThemeId;
    eyeComfortDim: boolean;
    updatedAt: number;
    clientUpdatedAt: number;
  } | null;
  presets: {
    items: SpeedPreset[];
    updatedAt: number;
    clientUpdatedAt: number;
  } | null;
  queue: {
    items: QueueItem[];
    deletedItems: SyncTombstone[];
    updatedAt: number;
    clientUpdatedAt: number;
  } | null;
  history: {
    items: WatchHistoryEntry[];
    deletedItems: SyncTombstone[];
    updatedAt: number;
    clientUpdatedAt: number;
  } | null;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

export async function fetchUserSyncSnapshot(uid: string): Promise<UserSyncSnapshot> {
  const syncPath = (id: CoreSyncDocId) => `users/${uid}/sync/${id}`;
  const docIds: CoreSyncDocId[] = ['preferences', 'presets', 'queue', 'history'];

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
    const serverMs = toMillis(d.updatedAt);
    preferences = {
      settings: sanitizePartialCloudSettings(d.settings),
      themeId: VALID_THEME_IDS.has(rawTheme) ? rawTheme : 'cyber-dark',
      eyeComfortDim: Boolean(d.eyeComfortDim),
      updatedAt: serverMs,
      clientUpdatedAt:
        typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
          ? Math.round(d.clientUpdatedAt)
          : serverMs,
    };
  }

  let presets: UserSyncSnapshot['presets'] = null;
  if (presetSnap?.exists()) {
    const d = presetSnap.data();
    const serverMs = toMillis(d.updatedAt);
    presets = {
      items: Array.isArray(d.items) ? sanitizePresetsForCloud(d.items as SpeedPreset[]) : [],
      updatedAt: serverMs,
      clientUpdatedAt:
        typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
          ? Math.round(d.clientUpdatedAt)
          : serverMs,
    };
  }

  let queue: UserSyncSnapshot['queue'] = null;
  if (queueSnap?.exists()) {
    const d = queueSnap.data();
    const serverMs = toMillis(d.updatedAt);
    queue = {
      items: Array.isArray(d.items) ? sanitizeQueueForCloud(d.items as QueueItem[]) : [],
      deletedItems: sanitizeTombstones(d.deletedItems),
      updatedAt: serverMs,
      clientUpdatedAt:
        typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
          ? Math.round(d.clientUpdatedAt)
          : serverMs,
    };
  }

  let history: UserSyncSnapshot['history'] = null;
  if (histSnap?.exists()) {
    const d = histSnap.data();
    const serverMs = toMillis(d.updatedAt);
    history = {
      items: Array.isArray(d.items) ? sanitizeHistoryForCloud(d.items as WatchHistoryEntry[]) : [],
      deletedItems: sanitizeTombstones(d.deletedItems),
      updatedAt: serverMs,
      clientUpdatedAt:
        typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
          ? Math.round(d.clientUpdatedAt)
          : serverMs,
    };
  }

  return { preferences, presets, queue, history };
}

export async function saveUserPreferencesDoc(
  uid: string,
  settings: VeloxAppSettings,
  themeId: VeloxThemeId,
  eyeComfortDim: boolean,
  clientUpdatedAt?: number
): Promise<number> {
  const path = `users/${uid}/sync/preferences`;
  const ts = normalizeClientTs(clientUpdatedAt);
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'preferences'), {
      ownerId: uid,
      kind: 'preferences',
      version: 1,
      settings: sanitizeSettingsForCloud(settings),
      themeId: VALID_THEME_IDS.has(themeId) ? themeId : 'cyber-dark',
      eyeComfortDim: Boolean(eyeComfortDim),
      clientUpdatedAt: ts,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return ts;
}

export async function saveUserPresetsDoc(
  uid: string,
  presets: SpeedPreset[],
  clientUpdatedAt?: number
): Promise<number> {
  const path = `users/${uid}/sync/presets`;
  const ts = normalizeClientTs(clientUpdatedAt);
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'presets'), {
      ownerId: uid,
      kind: 'presets',
      version: 1,
      items: sanitizePresetsForCloud(presets),
      clientUpdatedAt: ts,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return ts;
}

export async function saveUserQueueDoc(
  uid: string,
  queue: QueueItem[],
  deletedItems: SyncTombstone[] = [],
  clientUpdatedAt?: number
): Promise<number> {
  const path = `users/${uid}/sync/queue`;
  const ts = normalizeClientTs(clientUpdatedAt);
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'queue'), {
      ownerId: uid,
      kind: 'queue',
      version: 1,
      items: sanitizeQueueForCloud(queue),
      deletedItems: sanitizeTombstones(deletedItems),
      clientUpdatedAt: ts,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return ts;
}

export async function saveUserHistoryDoc(
  uid: string,
  history: WatchHistoryEntry[],
  deletedItems: SyncTombstone[] = [],
  clientUpdatedAt?: number
): Promise<number> {
  const path = `users/${uid}/sync/history`;
  const ts = normalizeClientTs(clientUpdatedAt);
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'history'), {
      ownerId: uid,
      kind: 'history',
      version: 1,
      items: sanitizeHistoryForCloud(history),
      deletedItems: sanitizeTombstones(deletedItems),
      clientUpdatedAt: ts,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return ts;
}

export function mergeHistoryLists(
  local: WatchHistoryEntry[],
  cloud: WatchHistoryEntry[],
  deletedTombstones: SyncTombstone[] = []
): WatchHistoryEntry[] {
  const tombMap = new Map<string, number>();
  for (const t of sanitizeTombstones(deletedTombstones)) {
    tombMap.set(t.key, t.deletedAt);
  }

  const byKey = new Map<string, WatchHistoryEntry>();
  for (const item of [...cloud, ...local]) {
    const key = historyKeyOf(item);
    if (!key) continue;
    const itemTs = item.watchedAt || 0;
    const deletedAt = tombMap.get(key);
    if (deletedAt !== undefined && deletedAt >= itemTs) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    const newer = itemTs >= (existing.watchedAt || 0) ? item : existing;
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

export function mergeQueueLists(
  local: QueueItem[],
  cloud: QueueItem[],
  deletedTombstones: SyncTombstone[] = []
): QueueItem[] {
  const tombMap = new Map<string, number>();
  for (const t of sanitizeTombstones(deletedTombstones)) {
    tombMap.set(t.key, t.deletedAt);
  }

  const byUrl = new Map<string, QueueItem>();
  for (const item of [...cloud, ...local]) {
    if (!isSafeUrl(item.url)) continue;
    const key = queueKeyOf(item);
    const itemTs = item.addedAt || 0;
    const deletedAt = tombMap.get(key);
    if (deletedAt !== undefined && deletedAt >= itemTs) continue;

    const existing = byUrl.get(key);
    if (!existing || itemTs > (existing.addedAt || 0)) {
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

export interface LiveSyncCallbacks {
  onPreferences?: (data: NonNullable<UserSyncSnapshot['preferences']>) => void;
  onPresets?: (data: NonNullable<UserSyncSnapshot['presets']>) => void;
  onQueue?: (data: NonNullable<UserSyncSnapshot['queue']>) => void;
  onHistory?: (data: NonNullable<UserSyncSnapshot['history']>) => void;
  onError?: (docId: CoreSyncDocId, error: unknown) => void;
}

/**
 * Subscribes to live updates on the 4 core sync docs for cross-device sync
 * between mobile and desktop browsers. Ignores pending local writes to prevent
 * echo loops and never writes inside callbacks.
 */
export function subscribeUserSyncDocs(
  uid: string,
  callbacks: LiveSyncCallbacks
): () => void {
  const unsubs: Array<() => void> = [];

  if (callbacks.onPreferences) {
    unsubs.push(
      onSnapshot(
        doc(firebaseDb, 'users', uid, 'sync', 'preferences'),
        (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const d = snap.data();
          const rawTheme = d.themeId as VeloxThemeId;
          const serverMs = toMillis(d.updatedAt);
          callbacks.onPreferences?.({
            settings: sanitizePartialCloudSettings(d.settings),
            themeId: VALID_THEME_IDS.has(rawTheme) ? rawTheme : 'cyber-dark',
            eyeComfortDim: Boolean(d.eyeComfortDim),
            updatedAt: serverMs,
            clientUpdatedAt:
              typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
                ? Math.round(d.clientUpdatedAt)
                : serverMs,
          });
        },
        (error) => {
          if (callbacks.onError) {
            callbacks.onError('preferences', error);
          } else {
            handleFirestoreError(error, OperationType.GET, `users/${uid}/sync/preferences`);
          }
        }
      )
    );
  }

  if (callbacks.onPresets) {
    unsubs.push(
      onSnapshot(
        doc(firebaseDb, 'users', uid, 'sync', 'presets'),
        (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const d = snap.data();
          const serverMs = toMillis(d.updatedAt);
          callbacks.onPresets?.({
            items: Array.isArray(d.items) ? sanitizePresetsForCloud(d.items as SpeedPreset[]) : [],
            updatedAt: serverMs,
            clientUpdatedAt:
              typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
                ? Math.round(d.clientUpdatedAt)
                : serverMs,
          });
        },
        (error) => {
          if (callbacks.onError) {
            callbacks.onError('presets', error);
          } else {
            handleFirestoreError(error, OperationType.GET, `users/${uid}/sync/presets`);
          }
        }
      )
    );
  }

  if (callbacks.onQueue) {
    unsubs.push(
      onSnapshot(
        doc(firebaseDb, 'users', uid, 'sync', 'queue'),
        (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const d = snap.data();
          const serverMs = toMillis(d.updatedAt);
          callbacks.onQueue?.({
            items: Array.isArray(d.items) ? sanitizeQueueForCloud(d.items as QueueItem[]) : [],
            deletedItems: sanitizeTombstones(d.deletedItems),
            updatedAt: serverMs,
            clientUpdatedAt:
              typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
                ? Math.round(d.clientUpdatedAt)
                : serverMs,
          });
        },
        (error) => {
          if (callbacks.onError) {
            callbacks.onError('queue', error);
          } else {
            handleFirestoreError(error, OperationType.GET, `users/${uid}/sync/queue`);
          }
        }
      )
    );
  }

  if (callbacks.onHistory) {
    unsubs.push(
      onSnapshot(
        doc(firebaseDb, 'users', uid, 'sync', 'history'),
        (snap) => {
          if (!snap.exists() || snap.metadata.hasPendingWrites) return;
          const d = snap.data();
          const serverMs = toMillis(d.updatedAt);
          callbacks.onHistory?.({
            items: Array.isArray(d.items)
              ? sanitizeHistoryForCloud(d.items as WatchHistoryEntry[])
              : [],
            deletedItems: sanitizeTombstones(d.deletedItems),
            updatedAt: serverMs,
            clientUpdatedAt:
              typeof d.clientUpdatedAt === 'number' && Number.isFinite(d.clientUpdatedAt)
                ? Math.round(d.clientUpdatedAt)
                : serverMs,
          });
        },
        (error) => {
          if (callbacks.onError) {
            callbacks.onError('history', error);
          } else {
            handleFirestoreError(error, OperationType.GET, `users/${uid}/sync/history`);
          }
        }
      )
    );
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

