import { OfflineVideoRecord } from '../types';

const DB_NAME = 'velox_offline_vault';
const DB_VERSION = 1;
const STORE_NAME = 'videos';

export const OFFLINE_QUEUE_STORAGE_KEY = 'velox_offline_queue';
export const OFFLINE_AUTONEXT_KEY = 'velox_offline_autonext';

interface StoredOfflineItem {
  id: string;
  record: OfflineVideoRecord;
  blob: Blob;
}

let cachedVaultDbPromise: Promise<IDBDatabase> | null = null;

function openVaultDb(): Promise<IDBDatabase> {
  if (cachedVaultDbPromise) {
    return cachedVaultDbPromise;
  }

  cachedVaultDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedVaultDbPromise = null;
      reject(new Error('IndexedDB offline storage is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedVaultDbPromise = null;
      };
      db.onclose = () => {
        cachedVaultDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedVaultDbPromise = null;
      reject(req.error || new Error('Failed to open offline storage.'));
    };
  });

  return cachedVaultDbPromise;
}

export async function listOfflineVideos(): Promise<OfflineVideoRecord[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredOfflineItem[] | undefined) || [];
        const records = items
          .map((item) => item.record)
          .sort((a, b) => b.savedAt - a.savedAt);
        resolve(records);
      };
      req.onerror = () => reject(req.error || new Error('Failed to read offline videos.'));
    });
  } catch {
    return [];
  }
}

export async function getOfflineVideoBlob(id: string): Promise<Blob | null> {
  const db = await openVaultDb();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const item = req.result as StoredOfflineItem | undefined;
      resolve(item?.blob || null);
    };
    req.onerror = () => reject(req.error || new Error('Failed to load offline video blob.'));
  });
}

export async function saveOfflineVideoBlob(
  record: OfflineVideoRecord,
  blob: Blob
): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const payload: StoredOfflineItem = {
      id: record.id,
      record,
      blob,
    };
    const req = store.put(payload);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to store video offline.'));
  });
}

export async function updateOfflineVideoPosition(
  id: string,
  lastPositionSec: number,
  durationSec?: number
): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredOfflineItem | undefined;
        if (!existing) {
          resolve();
          return;
        }
        existing.record = {
          ...existing.record,
          lastPositionSec,
          durationSec:
            durationSec && durationSec > 0 ? durationSec : existing.record.durationSec,
        };
        const putReq = store.put(existing);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      };
      getReq.onerror = () => reject(getReq.error);
    });
  } catch {
    // Ignore background update errors
  }
}

export async function deleteOfflineVideo(id: string): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to delete offline video.'));
  });
}

export async function clearAllOfflineVideos(): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to clear offline library.'));
  });
}

async function fetchWithProgress(
  fetchUrl: string,
  onProgress?: (pct: number | null, receivedBytes: number) => void,
  signal?: AbortSignal
): Promise<{ blob: Blob; mimeType: string }> {
  const res = await fetch(fetchUrl, { signal });
  if (!res.ok) {
    let errDetail = `Download failed (${res.status}).`;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('application/json')) {
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body?.error === 'string' && body.error.trim()) {
          errDetail = body.error.trim();
        }
      } catch {
        // Ignore JSON parse error
      }
    }
    throw new Error(errDetail);
  }

  const mimeType = res.headers.get('content-type') || 'video/mp4';
  const totalHeader = Number(res.headers.get('content-length') || 0);

  if (!res.body) {
    const blob = await res.blob();
    onProgress?.(100, blob.size);
    return { blob, mimeType: blob.type || mimeType };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Download cancelled.', 'AbortError');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const pct =
          totalHeader > 0 ? Math.min(99, Math.round((received / totalHeader) * 100)) : null;
        onProgress?.(pct, received);
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }

  const blob = new Blob(chunks as unknown as BlobPart[], { type: mimeType });
  onProgress?.(100, blob.size);
  return { blob, mimeType };
}

export async function downloadRemoteMediaToBlob(params: {
  url: string;
  onProgress?: (pct: number | null, receivedBytes: number) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string }> {
  try {
    return await fetchWithProgress(params.url, params.onProgress, params.signal);
  } catch (err) {
    if (
      params.signal?.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      throw err;
    }
    // Fallback to backend proxy when remote host blocks browser CORS downloads
    const proxiedUrl = `/api/proxy-download?url=${encodeURIComponent(params.url)}`;
    return await fetchWithProgress(proxiedUrl, params.onProgress, params.signal);
  }
}

export function suggestDownloadFilename(title: string, mimeType: string): string {
  const base =
    (title || 'velox-video')
      .toLowerCase()
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'velox-video';

  const lower = (mimeType || '').toLowerCase();
  const ext = lower.includes('webm')
    ? 'webm'
    : lower.includes('quicktime')
      ? 'mov'
      : lower.includes('wav')
        ? 'wav'
        : lower.includes('mpeg') || lower.includes('mp3')
          ? 'mp3'
          : lower.includes('mp2t')
            ? 'ts'
            : 'mp4';

  return `${base}.${ext}`;
}

export function triggerDeviceFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
