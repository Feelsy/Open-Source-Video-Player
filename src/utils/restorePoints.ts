import { addBreadcrumb } from './reliabilityLog';
import { safeSetStorageItem } from './runtimeValidation';

export const MAX_RESTORE_POINTS = 5;

const DB_NAME = 'velox_reliability_db';
const DB_VERSION = 1;
const STORE_RESTORE = 'restore_points';
const STORE_DOWNLOAD_JOBS = 'download_jobs';
const STORE_DOWNLOAD_CHUNKS = 'download_chunks';
const LS_FALLBACK_KEY = 'velox_restore_points_fallback_v1';

export const SNAPSHOT_KEYS = [
  'velox_app_settings',
  'velox_theme_id',
  'velox_eye_comfort_dim',
  'velox_presets',
  'velox_rules',
  'velox_injector_config',
  'velox_queue',
  'velox_offline_queue',
  'velox_app_watch_history',
  'velox_auto_next',
  'velox_timestamp_notes',
] as const;

export interface RestorePointMeta {
  id: string;
  reason: string;
  createdAt: number;
  approxBytes: number;
  counts: {
    presets: number;
    queue: number;
    history: number;
    rules: number;
  };
}

export interface RestorePointRecord extends RestorePointMeta {
  data: Record<string, string>;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

export function openReliabilityDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RESTORE)) {
        db.createObjectStore(STORE_RESTORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOWNLOAD_JOBS)) {
        db.createObjectStore(STORE_DOWNLOAD_JOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOWNLOAD_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_DOWNLOAD_CHUNKS, { keyPath: 'key' });
        chunkStore.createIndex('jobId', 'jobId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error || new Error('Could not open local reliability store.'));
    };
  });
  return cachedDbPromise;
}

function countArrayJson(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function buildSnapshotPayload(reason: string): RestorePointRecord {
  const data: Record<string, string> = {};
  if (typeof localStorage !== 'undefined') {
    for (const key of SNAPSHOT_KEYS) {
      const val = localStorage.getItem(key);
      if (val !== null) {
        data[key] = val;
      }
    }
  }
  const serialized = JSON.stringify(data);
  const createdAt = Date.now();
  return {
    id: `rp-${createdAt}-${Math.random().toString(36).slice(2, 7)}`,
    reason: reason.trim().slice(0, 60) || 'Auto backup',
    createdAt,
    approxBytes: serialized.length,
    counts: {
      presets: countArrayJson(data.velox_presets),
      queue: countArrayJson(data.velox_queue),
      history: countArrayJson(data.velox_app_watch_history),
      rules: countArrayJson(data.velox_rules),
    },
    data,
  };
}

function readFallbackList(): RestorePointRecord[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RestorePointRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFallbackList(list: RestorePointRecord[]): void {
  const trimmed = list
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_RESTORE_POINTS);
  safeSetStorageItem(LS_FALLBACK_KEY, JSON.stringify(trimmed));
}

function notifyRestoreChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('velox:restore-points-change'));
  }
}

export async function createRestorePoint(reason: string): Promise<RestorePointMeta | null> {
  const record = buildSnapshotPayload(reason);
  if (Object.keys(record.data).length === 0) return null;

  try {
    const db = await openReliabilityDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RESTORE, 'readwrite');
      const store = tx.objectStore(STORE_RESTORE);
      store.put(record);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as RestorePointRecord[]).sort(
          (a, b) => b.createdAt - a.createdAt
        );
        for (const old of all.slice(MAX_RESTORE_POINTS)) {
          store.delete(old.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store restore point.'));
    });
  } catch {
    const current = readFallbackList();
    current.unshift(record);
    writeFallbackList(current);
  }

  addBreadcrumb('storage', `Saved restore point: ${record.reason}`);
  notifyRestoreChange();
  return {
    id: record.id,
    reason: record.reason,
    createdAt: record.createdAt,
    approxBytes: record.approxBytes,
    counts: record.counts,
  };
}

export async function listRestorePoints(): Promise<RestorePointMeta[]> {
  let rows: RestorePointRecord[] = [];
  try {
    const db = await openReliabilityDb();
    rows = await new Promise<RestorePointRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_RESTORE, 'readonly');
      const req = tx.objectStore(STORE_RESTORE).getAll();
      req.onsuccess = () => resolve((req.result as RestorePointRecord[]) || []);
      req.onerror = () => reject(req.error || new Error('Failed to read restore points.'));
    });
  } catch {
    rows = readFallbackList();
  }
  return rows
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_RESTORE_POINTS)
    .map(({ id, reason, createdAt, approxBytes, counts }) => ({
      id,
      reason,
      createdAt,
      approxBytes,
      counts,
    }));
}

export async function getRestorePointData(id: string): Promise<Record<string, string> | null> {
  try {
    const db = await openReliabilityDb();
    const record = await new Promise<RestorePointRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_RESTORE, 'readonly');
      const req = tx.objectStore(STORE_RESTORE).get(id);
      req.onsuccess = () => resolve(req.result as RestorePointRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Failed to load restore point.'));
    });
    return record?.data ?? null;
  } catch {
    const found = readFallbackList().find((r) => r.id === id);
    return found?.data ?? null;
  }
}

export async function restoreFromPoint(id: string): Promise<Record<string, string> | null> {
  const data = await getRestorePointData(id);
  if (!data) return null;
  for (const [key, value] of Object.entries(data)) {
    if ((SNAPSHOT_KEYS as readonly string[]).includes(key)) {
      safeSetStorageItem(key, value);
    }
  }
  addBreadcrumb('storage', 'Restored automatic snapshot');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('velox:snapshot-restored', { detail: { keys: Object.keys(data) } }));
  }
  return data;
}

export async function deleteRestorePoint(id: string): Promise<void> {
  try {
    const db = await openReliabilityDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RESTORE, 'readwrite');
      tx.objectStore(STORE_RESTORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete restore point.'));
    });
  } catch {
    writeFallbackList(readFallbackList().filter((r) => r.id !== id));
  }
  notifyRestoreChange();
}
