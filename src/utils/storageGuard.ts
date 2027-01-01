export interface StorageEvictionRecord {
  ts: number;
  key: string;
  bytesFreed: number;
  reason: string;
}

export interface StorageGuardSnapshot {
  totalTrackedBytes: number;
  failureCount: number;
  failuresByKey: Record<string, number>;
  bytesByKey: Array<{ key: string; bytes: number; rebuildable: boolean }>;
  evictions: StorageEvictionRecord[];
}

const EVICTION_LOG_KEY = 'velox_storage_evictions_v1';
const SOFT_QUOTA_BYTES = 4_200_000;
const MAX_EVICTION_RECORDS = 25;

// Strictly rebuildable caches, previews, and diagnostic buffers (NEVER user data)
const REBUILDABLE_PATTERNS: RegExp[] = [
  /^velox_link_preview/i,
  /^velox_thumb/i,
  /^velox_scrubber/i,
  /^velox_preview/i,
  /^velox_cache_/i,
  /^velox_recent_links$/i,
  /^velox_stream_reliability_v1$/i,
  /^velox_pending_outages_v1$/i,
  /^velox_event_trail_v1$/i,
  /^velox_perf_/i,
  /^velox_metadata_cache/i,
];

const PROTECTED_KEYS = new Set<string>([
  'velox_settings_v1',
  'velox_presets',
  'velox_rules',
  'velox_queue',
  'velox_collections',
  'velox_app_watch_history_v1',
  'velox_timestamp_notes_v1',
  'velox_theme_v1',
  'velox_injector_config',
  'velox_offline_queue_v1',
  'velox_session_v1',
  'velox_update_guard_v1',
]);

let totalFailureCount = 0;
const failuresByKey = new Map<string, number>();
const evictionLog: StorageEvictionRecord[] = [];
const keyLastTouched = new Map<string, number>();
let lastWarnAt = 0;

function estimateBytes(str: string): number {
  return str.length * 2;
}

export function isRebuildableStorageKey(key: string): boolean {
  if (PROTECTED_KEYS.has(key)) return false;
  return REBUILDABLE_PATTERNS.some((re) => re.test(key));
}

function loadEvictionLog(): void {
  if (typeof window === 'undefined' || evictionLog.length > 0) return;
  try {
    const raw = window.localStorage.getItem(EVICTION_LOG_KEY);
    if (!raw || raw.length > 16_000) return;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(-MAX_EVICTION_RECORDS)) {
        if (item && typeof item.key === 'string' && typeof item.bytesFreed === 'number') {
          evictionLog.push(item as StorageEvictionRecord);
        }
      }
    }
  } catch {
    // Ignore storage read issues
  }
}

function persistEvictionLog(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      EVICTION_LOG_KEY,
      JSON.stringify(evictionLog.slice(-MAX_EVICTION_RECORDS))
    );
  } catch {
    // Do not recurse into eviction when saving the eviction log itself
  }
}

loadEvictionLog();

export function measureLocalStorageUsage(): {
  totalBytes: number;
  entries: Array<{ key: string; bytes: number; rebuildable: boolean }>;
} {
  const entries: Array<{ key: string; bytes: number; rebuildable: boolean }> = [];
  let totalBytes = 0;
  if (typeof localStorage === 'undefined') return { totalBytes: 0, entries };
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || '';
      const bytes = estimateBytes(k) + estimateBytes(v);
      totalBytes += bytes;
      entries.push({ key: k, bytes, rebuildable: isRebuildableStorageKey(k) });
    }
  } catch {
    // Ignore enumeration failure
  }
  entries.sort((a, b) => b.bytes - a.bytes);
  return { totalBytes, entries };
}

function notifyQuotaWarning(message: string): void {
  const now = Date.now();
  if (typeof window === 'undefined' || now - lastWarnAt < 6000) return;
  lastWarnAt = now;
  window.dispatchEvent(
    new CustomEvent('velox:storage-evicted', { detail: { message } })
  );
}

/**
 * Evicts the oldest rebuildable cache/preview keys until at least `neededBytes` are freed.
 * Never removes user settings, queue, history, presets, notes, or offline video metadata.
 */
export function evictOldestRebuildableKeys(neededBytes: number, reason: string): number {
  if (typeof localStorage === 'undefined') return 0;
  const { entries } = measureLocalStorageUsage();
  const candidates = entries
    .filter((e) => e.rebuildable)
    .sort((a, b) => {
      const aTime = keyLastTouched.get(a.key) || 0;
      const bTime = keyLastTouched.get(b.key) || 0;
      if (aTime !== bTime) return aTime - bTime;
      return b.bytes - a.bytes;
    });

  let freed = 0;
  const removedKeys: string[] = [];
  for (const cand of candidates) {
    if (freed >= neededBytes && neededBytes > 0) break;
    try {
      localStorage.removeItem(cand.key);
      freed += cand.bytes;
      removedKeys.push(cand.key);
      evictionLog.push({
        ts: Date.now(),
        key: cand.key,
        bytesFreed: cand.bytes,
        reason,
      });
    } catch {
      // Skip keys that cannot be removed
    }
  }
  if (evictionLog.length > MAX_EVICTION_RECORDS) {
    evictionLog.splice(0, evictionLog.length - MAX_EVICTION_RECORDS);
  }
  if (removedKeys.length > 0) {
    persistEvictionLog();
    notifyQuotaWarning(
      `Browser storage was nearly full. Freed ${Math.max(1, Math.round(freed / 1024))} KB from temporary caches so your save could succeed.`
    );
  }
  return freed;
}

export function guardedSetStorageItem(
  key: string,
  value: string,
  onFailure?: (key: string, err: unknown) => void
): boolean {
  if (typeof localStorage === 'undefined') return false;
  keyLastTouched.set(key, Date.now());
  const incomingBytes = estimateBytes(key) + estimateBytes(value);

  // Proactive eviction when approaching soft quota cap (never evict if writing a cache key itself)
  if (!isRebuildableStorageKey(key)) {
    const { totalBytes } = measureLocalStorageUsage();
    if (totalBytes + incomingBytes > SOFT_QUOTA_BYTES) {
      evictOldestRebuildableKeys(incomingBytes + 64_000, 'Approaching storage quota');
    }
  }

  try {
    localStorage.setItem(key, value);
    return true;
  } catch (firstErr) {
    const isQuota =
      firstErr instanceof DOMException &&
      (firstErr.name === 'QuotaExceededError' || firstErr.code === 22 || firstErr.code === 1014);

    if (isQuota && !isRebuildableStorageKey(key)) {
      const freed = evictOldestRebuildableKeys(
        Math.max(incomingBytes * 2, 120_000),
        'Quota exceeded during save'
      );
      if (freed > 0) {
        try {
          localStorage.setItem(key, value);
          return true;
        } catch (retryErr) {
          totalFailureCount += 1;
          failuresByKey.set(key, (failuresByKey.get(key) || 0) + 1);
          onFailure?.(key, retryErr);
          return false;
        }
      }
    }

    totalFailureCount += 1;
    failuresByKey.set(key, (failuresByKey.get(key) || 0) + 1);
    onFailure?.(key, firstErr);
    return false;
  }
}

export function getStorageGuardSnapshot(): StorageGuardSnapshot {
  const { totalBytes, entries } = measureLocalStorageUsage();
  const byKeyObj: Record<string, number> = {};
  for (const [k, v] of failuresByKey.entries()) {
    byKeyObj[k] = v;
  }
  return {
    totalTrackedBytes: totalBytes,
    failureCount: totalFailureCount,
    failuresByKey: byKeyObj,
    bytesByKey: entries.slice(0, 12),
    evictions: [...evictionLog].sort((a, b) => b.ts - a.ts),
  };
}
