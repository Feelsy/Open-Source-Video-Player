import { OfflineVideoRecord } from '../types';
import { recordFeatureOutcome } from './telemetryClient';
import { requestMediaTicket } from './mediaAuthClient';
import {
  decryptBytesWithVaultKey,
  decryptJsonWithVaultKey,
  encryptBytesWithVaultKey,
  encryptJsonWithVaultKey,
  getActiveVaultKey,
  loadVaultEncryptionMeta,
  touchVaultActivity,
} from './vaultCrypto';

const DB_NAME = 'velox_offline_vault';
const DB_VERSION = 1;
const STORE_NAME = 'videos';

export const OFFLINE_QUEUE_STORAGE_KEY = 'velox_offline_queue';
export const OFFLINE_AUTONEXT_KEY = 'velox_offline_autonext';

interface StoredOfflineItem {
  id: string;
  record?: OfflineVideoRecord;
  blob?: Blob;
  encrypted?: boolean;
  mimeType?: string;
  blobIvB64?: string;
  encryptedBlob?: ArrayBuffer;
  recordIvB64?: string;
  recordCipherB64?: string;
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
    const items = await new Promise<StoredOfflineItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredOfflineItem[] | undefined) || []);
      req.onerror = () => reject(req.error || new Error('Failed to read offline videos.'));
    });

    const activeKey = getActiveVaultKey();
    const records: OfflineVideoRecord[] = [];
    for (const item of items) {
      if (item.encrypted && item.recordCipherB64 && item.recordIvB64) {
        if (!activeKey) continue;
        try {
          const decrypted = await decryptJsonWithVaultKey<OfflineVideoRecord>(
            item.recordCipherB64,
            item.recordIvB64,
            activeKey
          );
          records.push(decrypted);
        } catch {
          // Skip unreadable encrypted item
        }
      } else if (item.record) {
        records.push(item.record);
      }
    }
    if (activeKey && records.length > 0) touchVaultActivity();
    return records.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export async function countEncryptedOfflineItems(): Promise<{ total: number; encrypted: number }> {
  try {
    const db = await openVaultDb();
    const items = await new Promise<StoredOfflineItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredOfflineItem[] | undefined) || []);
      req.onerror = () => reject(req.error);
    });
    return {
      total: items.length,
      encrypted: items.filter((i) => Boolean(i.encrypted)).length,
    };
  } catch {
    return { total: 0, encrypted: 0 };
  }
}

export async function getOfflineVideoBlob(id: string): Promise<Blob | null> {
  const db = await openVaultDb();
  const item = await new Promise<StoredOfflineItem | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result as StoredOfflineItem | undefined);
    req.onerror = () => reject(req.error || new Error('Failed to load offline video blob.'));
  });
  if (!item) return null;
  if (item.encrypted && item.encryptedBlob && item.blobIvB64) {
    const key = getActiveVaultKey();
    if (!key) {
      throw new Error('Offline vault is locked. Enter your passphrase to play this video.');
    }
    touchVaultActivity();
    const plainBytes = await decryptBytesWithVaultKey(item.encryptedBlob, item.blobIvB64, key);
    return new Blob([plainBytes], { type: item.mimeType || 'video/mp4' });
  }
  return item.blob || null;
}

export async function saveOfflineVideoBlob(
  record: OfflineVideoRecord,
  blob: Blob
): Promise<void> {
  const meta = loadVaultEncryptionMeta();
  const activeKey = getActiveVaultKey();
  if (meta?.enabled && !activeKey) {
    throw new Error('Unlock your offline vault before saving new videos.');
  }

  let payload: StoredOfflineItem;
  if (meta?.enabled && activeKey) {
    touchVaultActivity();
    const rawBytes = await blob.arrayBuffer();
    const encBlob = await encryptBytesWithVaultKey(rawBytes, activeKey);
    const encRecord = await encryptJsonWithVaultKey(record, activeKey);
    payload = {
      id: record.id,
      encrypted: true,
      mimeType: blob.type || 'video/mp4',
      blobIvB64: encBlob.ivB64,
      encryptedBlob: encBlob.ciphertext,
      recordIvB64: encRecord.ivB64,
      recordCipherB64: encRecord.cipherB64,
    };
  } else {
    payload = {
      id: record.id,
      record,
      blob,
    };
  }

  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to store video offline.'));
    });
    recordFeatureOutcome('offline_download', true);
  } catch (err) {
    recordFeatureOutcome(
      'offline_download',
      false,
      err instanceof Error ? err.message : 'Failed to store video offline.'
    );
    throw err;
  }
}

export async function migrateAllOfflineVideosToEncrypted(key: CryptoKey): Promise<number> {
  const db = await openVaultDb();
  const items = await new Promise<StoredOfflineItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StoredOfflineItem[] | undefined) || []);
    req.onerror = () => reject(req.error);
  });

  let migrated = 0;
  for (const item of items) {
    if (item.encrypted || !item.record || !item.blob) continue;
    const rawBytes = await item.blob.arrayBuffer();
    const encBlob = await encryptBytesWithVaultKey(rawBytes, key);
    const encRecord = await encryptJsonWithVaultKey(item.record, key);
    const encryptedItem: StoredOfflineItem = {
      id: item.id,
      encrypted: true,
      mimeType: item.blob.type || 'video/mp4',
      blobIvB64: encBlob.ivB64,
      encryptedBlob: encBlob.ciphertext,
      recordIvB64: encRecord.ivB64,
      recordCipherB64: encRecord.cipherB64,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(encryptedItem);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    migrated += 1;
  }
  return migrated;
}

export async function migrateAllOfflineVideosToPlaintext(key: CryptoKey): Promise<number> {
  const db = await openVaultDb();
  const items = await new Promise<StoredOfflineItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as StoredOfflineItem[] | undefined) || []);
    req.onerror = () => reject(req.error);
  });

  let migrated = 0;
  for (const item of items) {
    if (!item.encrypted || !item.encryptedBlob || !item.blobIvB64 || !item.recordCipherB64 || !item.recordIvB64) {
      continue;
    }
    const plainBytes = await decryptBytesWithVaultKey(item.encryptedBlob, item.blobIvB64, key);
    const plainRecord = await decryptJsonWithVaultKey<OfflineVideoRecord>(
      item.recordCipherB64,
      item.recordIvB64,
      key
    );
    const plainItem: StoredOfflineItem = {
      id: item.id,
      record: plainRecord,
      blob: new Blob([plainBytes], { type: item.mimeType || 'video/mp4' }),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(plainItem);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    migrated += 1;
  }
  return migrated;
}

export async function updateOfflineVideoPosition(
  id: string,
  lastPositionSec: number,
  durationSec?: number
): Promise<void> {
  try {
    const db = await openVaultDb();
    const existing = await new Promise<StoredOfflineItem | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as StoredOfflineItem | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!existing) return;

    if (existing.encrypted && existing.recordCipherB64 && existing.recordIvB64) {
      const key = getActiveVaultKey();
      if (!key) return;
      const decrypted = await decryptJsonWithVaultKey<OfflineVideoRecord>(
        existing.recordCipherB64,
        existing.recordIvB64,
        key
      );
      const updatedRecord: OfflineVideoRecord = {
        ...decrypted,
        lastPositionSec,
        durationSec: durationSec && durationSec > 0 ? durationSec : decrypted.durationSec,
      };
      const encRecord = await encryptJsonWithVaultKey(updatedRecord, key);
      existing.recordIvB64 = encRecord.ivB64;
      existing.recordCipherB64 = encRecord.cipherB64;
    } else if (existing.record) {
      existing.record = {
        ...existing.record,
        lastPositionSec,
        durationSec:
          durationSec && durationSec > 0 ? durationSec : existing.record.durationSec,
      };
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(existing);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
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
  signal?: AbortSignal,
  headers?: Record<string, string>
): Promise<{ blob: Blob; mimeType: string }> {
  const res = await fetch(fetchUrl, { signal, headers });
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
    // Fallback to authenticated backend proxy with short-lived session-bound download ticket
    let authHeaders: Record<string, string>;
    let ticket: string;
    try {
      const issued = await requestMediaTicket(params.url, 'download');
      authHeaders = issued.headers;
      ticket = issued.ticket;
    } catch (ticketErr) {
      throw new Error(
        ticketErr instanceof Error && ticketErr.message
          ? ticketErr.message
          : 'Direct download was blocked by the remote host. Sign in to your Velox account to use server download proxying.'
      );
    }
    const proxiedUrl = `/api/proxy-download?url=${encodeURIComponent(params.url)}&ticket=${encodeURIComponent(
      ticket
    )}`;
    return await fetchWithProgress(proxiedUrl, params.onProgress, params.signal, authHeaders);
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
