import type {
  SavedTranscript,
  SavedTranslation,
  SubtitleDisplayMode,
  TranscriptOverlaySize,
} from '../types';

const DB_NAME = 'velox-transcripts-v1';
const DB_VERSION = 1;
const STORE_NAME = 'transcripts';
const MAX_SAVED_TRANSCRIPTS = 80;
const PREFS_STORAGE_KEY = 'velox_transcript_prefs_v1';
const PREFS_EVENT_NAME = 'velox:transcript-prefs-changed';

export type SubtitleOverlaySize = TranscriptOverlaySize | 'xl';
export type SubtitleOverlayPosition = 'bottom' | 'top' | 'center';
export type SubtitleOverlayBackground = 'scrim' | 'solid' | 'outline' | 'accent-tint';
export type SubtitleOverlayFont = 'sans' | 'mono' | 'serif' | 'display';
export type SubtitleOverlayMaxWidth = 'compact' | 'standard' | 'wide';
export type TranscriptTextSize = 'compact' | 'default' | 'large';
export type TranscriptTimestampFormat = 'clock' | 'tenths';

export interface TranscriptUiPrefs {
  overlayEnabled: boolean;
  overlaySize: SubtitleOverlaySize;
  overlayPosition: SubtitleOverlayPosition;
  overlayTextColor: string;
  overlayBackground: SubtitleOverlayBackground;
  overlayBgOpacity: number;
  overlayFont: SubtitleOverlayFont;
  overlayMaxWidth: SubtitleOverlayMaxWidth;
  overlayBold: boolean;
  overlayVerticalOffsetPx: number;
  transcriptTextSize: TranscriptTextSize;
  showTimestamps: boolean;
  timestampFormat: TranscriptTimestampFormat;
  autoScrollDefault: boolean;
  autoFetchYouTube: boolean;
  copyIncludeTimestamps: boolean;
  syncTimingOffsetSec: number;
  subtitleDisplayMode: SubtitleDisplayMode;
  translationTargetLang: string;
}

export const DEFAULT_TRANSCRIPT_PREFS: TranscriptUiPrefs = {
  overlayEnabled: true,
  overlaySize: 'md',
  overlayPosition: 'bottom',
  overlayTextColor: '#FFFFFF',
  overlayBackground: 'scrim',
  overlayBgOpacity: 82,
  overlayFont: 'sans',
  overlayMaxWidth: 'standard',
  overlayBold: false,
  overlayVerticalOffsetPx: 0,
  transcriptTextSize: 'default',
  showTimestamps: true,
  timestampFormat: 'clock',
  autoScrollDefault: true,
  autoFetchYouTube: true,
  copyIncludeTimestamps: true,
  syncTimingOffsetSec: 0,
  subtitleDisplayMode: 'both',
  translationTargetLang: 'en',
};

export const SUBTITLE_COLOR_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'White', hex: '#FFFFFF' },
  { label: 'Cinema Yellow', hex: '#FFE66D' },
  { label: 'Mint', hex: '#7FFFD4' },
  { label: 'Sky', hex: '#7DD3FC' },
  { label: 'Soft Silver', hex: '#E2E8F0' },
  { label: 'Amber', hex: '#FDBA74' },
];

export interface TranscriptStylePreset {
  id: string;
  label: string;
  description: string;
  prefs: Partial<TranscriptUiPrefs>;
}

export const TRANSCRIPT_STYLE_PRESETS: TranscriptStylePreset[] = [
  {
    id: 'default',
    label: 'Velox Default',
    description: 'Crisp white text over subtle dark scrim',
    prefs: {
      overlaySize: 'md',
      overlayPosition: 'bottom',
      overlayTextColor: '#FFFFFF',
      overlayBackground: 'scrim',
      overlayBgOpacity: 82,
      overlayFont: 'sans',
      overlayMaxWidth: 'standard',
      overlayBold: false,
      transcriptTextSize: 'default',
      showTimestamps: true,
      timestampFormat: 'clock',
    },
  },
  {
    id: 'cinema',
    label: 'Classic Cinema',
    description: 'Yellow serif subtitles with clean edge shadow',
    prefs: {
      overlaySize: 'lg',
      overlayPosition: 'bottom',
      overlayTextColor: '#FFE66D',
      overlayBackground: 'outline',
      overlayBgOpacity: 85,
      overlayFont: 'serif',
      overlayMaxWidth: 'standard',
      overlayBold: false,
    },
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    description: 'Bold large type on solid black backdrop',
    prefs: {
      overlaySize: 'xl',
      overlayPosition: 'bottom',
      overlayTextColor: '#FFFFFF',
      overlayBackground: 'solid',
      overlayBgOpacity: 100,
      overlayFont: 'sans',
      overlayMaxWidth: 'wide',
      overlayBold: true,
      transcriptTextSize: 'large',
    },
  },
  {
    id: 'minimal',
    label: 'Clean Minimal',
    description: 'Light silver compact captions with soft tint',
    prefs: {
      overlaySize: 'sm',
      overlayPosition: 'bottom',
      overlayTextColor: '#E2E8F0',
      overlayBackground: 'scrim',
      overlayBgOpacity: 55,
      overlayFont: 'sans',
      overlayMaxWidth: 'compact',
      overlayBold: false,
      transcriptTextSize: 'compact',
    },
  },
  {
    id: 'study',
    label: 'Study Mode',
    description: 'Sky monospace cues with tenth-second timings',
    prefs: {
      overlaySize: 'md',
      overlayPosition: 'bottom',
      overlayTextColor: '#7DD3FC',
      overlayBackground: 'accent-tint',
      overlayBgOpacity: 84,
      overlayFont: 'mono',
      overlayMaxWidth: 'wide',
      overlayBold: false,
      transcriptTextSize: 'default',
      showTimestamps: true,
      timestampFormat: 'tenths',
    },
  },
];

const VALID_HEX_RE = /^#[0-9a-fA-F]{6}$/;

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeTranscriptPrefs(input: Partial<TranscriptUiPrefs> | null | undefined): TranscriptUiPrefs {
  const src = input || {};
  const overlaySize: SubtitleOverlaySize =
    src.overlaySize === 'sm' ||
    src.overlaySize === 'md' ||
    src.overlaySize === 'lg' ||
    src.overlaySize === 'xl'
      ? src.overlaySize
      : DEFAULT_TRANSCRIPT_PREFS.overlaySize;

  const overlayPosition: SubtitleOverlayPosition =
    src.overlayPosition === 'top' ||
    src.overlayPosition === 'center' ||
    src.overlayPosition === 'bottom'
      ? src.overlayPosition
      : DEFAULT_TRANSCRIPT_PREFS.overlayPosition;

  const overlayBackground: SubtitleOverlayBackground =
    src.overlayBackground === 'solid' ||
    src.overlayBackground === 'outline' ||
    src.overlayBackground === 'accent-tint' ||
    src.overlayBackground === 'scrim'
      ? src.overlayBackground
      : DEFAULT_TRANSCRIPT_PREFS.overlayBackground;

  const overlayFont: SubtitleOverlayFont =
    src.overlayFont === 'mono' ||
    src.overlayFont === 'serif' ||
    src.overlayFont === 'display' ||
    src.overlayFont === 'sans'
      ? src.overlayFont
      : DEFAULT_TRANSCRIPT_PREFS.overlayFont;

  const overlayMaxWidth: SubtitleOverlayMaxWidth =
    src.overlayMaxWidth === 'compact' ||
    src.overlayMaxWidth === 'wide' ||
    src.overlayMaxWidth === 'standard'
      ? src.overlayMaxWidth
      : DEFAULT_TRANSCRIPT_PREFS.overlayMaxWidth;

  const transcriptTextSize: TranscriptTextSize =
    src.transcriptTextSize === 'compact' ||
    src.transcriptTextSize === 'large' ||
    src.transcriptTextSize === 'default'
      ? src.transcriptTextSize
      : DEFAULT_TRANSCRIPT_PREFS.transcriptTextSize;

  const timestampFormat: TranscriptTimestampFormat =
    src.timestampFormat === 'tenths' || src.timestampFormat === 'clock'
      ? src.timestampFormat
      : DEFAULT_TRANSCRIPT_PREFS.timestampFormat;

  const rawColor = typeof src.overlayTextColor === 'string' ? src.overlayTextColor.trim() : '';
  const overlayTextColor = VALID_HEX_RE.test(rawColor)
    ? rawColor.toUpperCase()
    : DEFAULT_TRANSCRIPT_PREFS.overlayTextColor;

  return {
    overlayEnabled:
      typeof src.overlayEnabled === 'boolean'
        ? src.overlayEnabled
        : DEFAULT_TRANSCRIPT_PREFS.overlayEnabled,
    overlaySize,
    overlayPosition,
    overlayTextColor,
    overlayBackground,
    overlayBgOpacity: Math.round(
      clampNum(src.overlayBgOpacity, 20, 100, DEFAULT_TRANSCRIPT_PREFS.overlayBgOpacity)
    ),
    overlayFont,
    overlayMaxWidth,
    overlayBold:
      typeof src.overlayBold === 'boolean' ? src.overlayBold : DEFAULT_TRANSCRIPT_PREFS.overlayBold,
    overlayVerticalOffsetPx: Math.round(
      clampNum(
        src.overlayVerticalOffsetPx,
        0,
        48,
        DEFAULT_TRANSCRIPT_PREFS.overlayVerticalOffsetPx
      )
    ),
    transcriptTextSize,
    showTimestamps:
      typeof src.showTimestamps === 'boolean'
        ? src.showTimestamps
        : DEFAULT_TRANSCRIPT_PREFS.showTimestamps,
    timestampFormat,
    autoScrollDefault:
      typeof src.autoScrollDefault === 'boolean'
        ? src.autoScrollDefault
        : DEFAULT_TRANSCRIPT_PREFS.autoScrollDefault,
    autoFetchYouTube:
      typeof src.autoFetchYouTube === 'boolean'
        ? src.autoFetchYouTube
        : DEFAULT_TRANSCRIPT_PREFS.autoFetchYouTube,
    copyIncludeTimestamps:
      typeof src.copyIncludeTimestamps === 'boolean'
        ? src.copyIncludeTimestamps
        : DEFAULT_TRANSCRIPT_PREFS.copyIncludeTimestamps,
    syncTimingOffsetSec:
      Math.round(
        clampNum(src.syncTimingOffsetSec, -5, 5, DEFAULT_TRANSCRIPT_PREFS.syncTimingOffsetSec) * 4
      ) / 4,
    subtitleDisplayMode:
      src.subtitleDisplayMode === 'both' ||
      src.subtitleDisplayMode === 'translated' ||
      src.subtitleDisplayMode === 'original'
        ? src.subtitleDisplayMode
        : DEFAULT_TRANSCRIPT_PREFS.subtitleDisplayMode,
    translationTargetLang:
      typeof src.translationTargetLang === 'string' &&
      /^[A-Za-z0-9_-]{2,20}$/.test(src.translationTargetLang.trim())
        ? src.translationTargetLang.trim()
        : DEFAULT_TRANSCRIPT_PREFS.translationTargetLang,
  };
}

const memoryFallback = new Map<string, SavedTranscript>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'videoKey' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function getSavedTranscript(videoKey: string): Promise<SavedTranscript | null> {
  if (!videoKey) return null;
  const db = await openDb();
  if (!db) {
    return memoryFallback.get(videoKey) ?? null;
  }

  return new Promise<SavedTranscript | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(videoKey);
      req.onsuccess = () => {
        const val = req.result as SavedTranscript | undefined;
        resolve(val && Array.isArray(val.cues) ? val : null);
      };
      req.onerror = () => resolve(memoryFallback.get(videoKey) ?? null);
    } catch {
      resolve(memoryFallback.get(videoKey) ?? null);
    }
  });
}

export async function getSavedTranscriptCount(): Promise<number> {
  const db = await openDb();
  if (!db) return memoryFallback.size;
  return new Promise<number>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(typeof req.result === 'number' ? req.result : 0);
      req.onerror = () => resolve(memoryFallback.size);
    } catch {
      resolve(memoryFallback.size);
    }
  });
}

export async function clearAllSavedTranscripts(): Promise<void> {
  memoryFallback.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function pruneOverflow(db: IDBDatabase): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedTranscript[]) || [];
        if (items.length <= MAX_SAVED_TRANSCRIPTS) {
          resolve();
          return;
        }
        items.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
        const removeCount = items.length - MAX_SAVED_TRANSCRIPTS;
        for (let i = 0; i < removeCount; i++) {
          store.delete(items[i].videoKey);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveTranscript(record: SavedTranscript): Promise<void> {
  if (!record.videoKey) return;
  const normalized: SavedTranscript = {
    ...record,
    savedAt: Date.now(),
  };
  memoryFallback.set(normalized.videoKey, normalized);
  if (memoryFallback.size > MAX_SAVED_TRANSCRIPTS) {
    const oldestKey = memoryFallback.keys().next().value;
    if (oldestKey) memoryFallback.delete(oldestKey);
  }

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(normalized);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  void pruneOverflow(db);
}

export async function saveTranscriptTranslation(
  videoKey: string,
  translation: SavedTranslation
): Promise<void> {
  if (!videoKey || !translation.targetLanguageCode) return;
  const existing = await getSavedTranscript(videoKey);
  if (!existing) return;
  const next: SavedTranscript = {
    ...existing,
    translations: {
      ...(existing.translations || {}),
      [translation.targetLanguageCode]: translation,
    },
    savedAt: Date.now(),
  };
  await saveTranscript(next);
}

export async function deleteSavedTranscript(videoKey: string): Promise<void> {
  if (!videoKey) return;
  memoryFallback.delete(videoKey);

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(videoKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function loadTranscriptPrefs(): TranscriptUiPrefs {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_TRANSCRIPT_PREFS };
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TRANSCRIPT_PREFS };
    const parsed = JSON.parse(raw) as Partial<TranscriptUiPrefs>;
    return sanitizeTranscriptPrefs(parsed);
  } catch {
    return { ...DEFAULT_TRANSCRIPT_PREFS };
  }
}

export function saveTranscriptPrefs(prefs: Partial<TranscriptUiPrefs>): TranscriptUiPrefs {
  const next = sanitizeTranscriptPrefs(prefs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore quota errors on tiny pref writes
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<TranscriptUiPrefs>(PREFS_EVENT_NAME, { detail: next }));
  }
  return next;
}

export function resetTranscriptPrefs(): TranscriptUiPrefs {
  return saveTranscriptPrefs(DEFAULT_TRANSCRIPT_PREFS);
}

export function subscribeTranscriptPrefs(
  listener: (prefs: TranscriptUiPrefs) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = (e: Event) => {
    const custom = e as CustomEvent<TranscriptUiPrefs>;
    if (custom.detail) listener(sanitizeTranscriptPrefs(custom.detail));
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === PREFS_STORAGE_KEY) {
      listener(loadTranscriptPrefs());
    }
  };
  window.addEventListener(PREFS_EVENT_NAME, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(PREFS_EVENT_NAME, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
