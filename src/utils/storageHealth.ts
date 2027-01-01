import { DEFAULT_VELOX_SETTINGS, VELOX_SETTINGS_STORAGE_KEY } from './appSettings';
import { addBreadcrumb, clearStorageFailures, getStorageFailures } from './reliabilityLog';
import { safeSetStorageItem } from './runtimeValidation';
import { VELOX_THEME_STORAGE_KEY } from './themes';

export interface StorageKeyIssue {
  key: string;
  label: string;
  problem: 'missing' | 'invalid';
}

export interface StorageHealthReport {
  localUsedBytes: number;
  localKeyCount: number;
  quotaBytes: number | null;
  quotaUsedBytes: number | null;
  issues: StorageKeyIssue[];
  recentFailures: ReturnType<typeof getStorageFailures>;
}

const CORE_KEYS: Array<{
  key: string;
  label: string;
  validate: (raw: string) => boolean;
  defaultValue: () => string;
}> = [
  {
    key: VELOX_SETTINGS_STORAGE_KEY,
    label: 'App Settings',
    validate: (raw) => {
      const p = JSON.parse(raw) as unknown;
      return Boolean(p && typeof p === 'object' && !Array.isArray(p));
    },
    defaultValue: () => JSON.stringify(DEFAULT_VELOX_SETTINGS),
  },
  {
    key: VELOX_THEME_STORAGE_KEY,
    label: 'Theme Choice',
    validate: (raw) =>
      [
        'cyber-dark',
        'daylight',
        'high-contrast',
        'eye-care-dark',
        'amoled-oled',
        'warm-amber',
        'forest-night',
      ].includes(raw),
    defaultValue: () => 'cyber-dark',
  },
  {
    key: 'velox_presets',
    label: 'Speed Presets',
    validate: (raw) => Array.isArray(JSON.parse(raw)),
    defaultValue: () => JSON.stringify([]),
  },
  {
    key: 'velox_queue',
    label: 'Video Queue',
    validate: (raw) => Array.isArray(JSON.parse(raw)),
    defaultValue: () => JSON.stringify([]),
  },
  {
    key: 'velox_offline_queue',
    label: 'Offline Queue',
    validate: (raw) => Array.isArray(JSON.parse(raw)),
    defaultValue: () => JSON.stringify([]),
  },
  {
    key: 'velox_app_watch_history',
    label: 'Watch History',
    validate: (raw) => Array.isArray(JSON.parse(raw)),
    defaultValue: () => JSON.stringify([]),
  },
  {
    key: 'velox_rules',
    label: 'Site Rules',
    validate: (raw) => Array.isArray(JSON.parse(raw)),
    defaultValue: () => JSON.stringify([]),
  },
];

export async function inspectStorageHealth(): Promise<StorageHealthReport> {
  let localUsedBytes = 0;
  let localKeyCount = 0;
  const issues: StorageKeyIssue[] = [];

  if (typeof localStorage !== 'undefined') {
    localKeyCount = localStorage.length;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || '';
      localUsedBytes += (k.length + v.length) * 2;
    }
    for (const def of CORE_KEYS) {
      const raw = localStorage.getItem(def.key);
      if (raw === null) {
        issues.push({ key: def.key, label: def.label, problem: 'missing' });
        continue;
      }
      try {
        if (!def.validate(raw)) {
          issues.push({ key: def.key, label: def.label, problem: 'invalid' });
        }
      } catch {
        issues.push({ key: def.key, label: def.label, problem: 'invalid' });
      }
    }
  }

  let quotaBytes: number | null = null;
  let quotaUsedBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      quotaUsedBytes = typeof est.usage === 'number' ? est.usage : null;
    } catch {
      // Ignore unsupported estimate
    }
  }

  return {
    localUsedBytes,
    localKeyCount,
    quotaBytes,
    quotaUsedBytes,
    issues,
    recentFailures: getStorageFailures(),
  };
}

export function repairStorageKeys(): { repairedCount: number; failedCount: number } {
  let repairedCount = 0;
  let failedCount = 0;

  if (typeof localStorage === 'undefined') {
    return { repairedCount, failedCount };
  }

  for (const def of CORE_KEYS) {
    const raw = localStorage.getItem(def.key);
    let needsWrite = raw === null;
    if (!needsWrite && raw !== null) {
      try {
        needsWrite = !def.validate(raw);
      } catch {
        needsWrite = true;
      }
    }
    if (needsWrite) {
      const ok = safeSetStorageItem(def.key, def.defaultValue());
      if (ok) repairedCount += 1;
      else failedCount += 1;
    }
  }

  if (failedCount === 0) {
    clearStorageFailures();
  }
  addBreadcrumb('storage', `Storage repair ran (${repairedCount} repaired, ${failedCount} failed)`);
  if (repairedCount > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('velox:snapshot-restored'));
  }
  return { repairedCount, failedCount };
}
