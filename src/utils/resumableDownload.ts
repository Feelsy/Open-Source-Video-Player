import { requestMediaTicket } from './mediaAuthClient';
import { addBreadcrumb } from './reliabilityLog';
import { openReliabilityDb } from './restorePoints';

export type ResumableDownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'failed'
  | 'completed';

export interface ResumableDownloadJob {
  id: string;
  url: string;
  title: string;
  mimeType: string;
  status: ResumableDownloadStatus;
  bytesReceived: number;
  totalBytes: number;
  chunkCount: number;
  etag?: string;
  lastModified?: string;
  supportsRange: boolean;
  error?: string;
  note?: string;
  updatedAt: number;
  createdAt: number;
}

interface StoredChunk {
  key: string;
  jobId: string;
  index: number;
  data: ArrayBuffer;
}

const STORE_JOBS = 'download_jobs';
const STORE_CHUNKS = 'download_chunks';

const activeControllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function emitChange(): void {
  listeners.forEach((fn) => fn());
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('velox:download-jobs-change'));
  }
}

export function subscribeDownloadJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function listDownloadJobs(): Promise<ResumableDownloadJob[]> {
  try {
    const db = await openReliabilityDb();
    const rows = await new Promise<ResumableDownloadJob[]>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readonly');
      const req = tx.objectStore(STORE_JOBS).getAll();
      req.onsuccess = () => resolve((req.result as ResumableDownloadJob[]) || []);
      req.onerror = () => reject(req.error || new Error('Failed to load downloads.'));
    });
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

async function getJob(id: string): Promise<ResumableDownloadJob | null> {
  const db = await openReliabilityDb();
  return await new Promise<ResumableDownloadJob | null>((resolve, reject) => {
    const tx = db.transaction(STORE_JOBS, 'readonly');
    const req = tx.objectStore(STORE_JOBS).get(id);
    req.onsuccess = () => resolve((req.result as ResumableDownloadJob) || null);
    req.onerror = () => reject(req.error || new Error('Failed to read download job.'));
  });
}

async function putJob(job: ResumableDownloadJob): Promise<void> {
  const db = await openReliabilityDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_JOBS, 'readwrite');
    tx.objectStore(STORE_JOBS).put(job);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save download state.'));
  });
  emitChange();
}

async function appendChunk(jobId: string, index: number, data: Uint8Array): Promise<void> {
  const db = await openReliabilityDb();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const entry: StoredChunk = {
    key: `${jobId}:${String(index).padStart(7, '0')}`,
    jobId,
    index,
    data: copy.buffer,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readwrite');
    tx.objectStore(STORE_CHUNKS).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to persist download chunk.'));
  });
}

async function clearChunks(jobId: string): Promise<void> {
  const db = await openReliabilityDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readwrite');
    const index = tx.objectStore(STORE_CHUNKS).index('jobId');
    const req = index.openKeyCursor(IDBKeyRange.only(jobId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        tx.objectStore(STORE_CHUNKS).delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to clear download chunks.'));
  });
}

export async function assembleDownloadJobBlob(jobId: string, mimeType: string): Promise<Blob> {
  const db = await openReliabilityDb();
  const chunks = await new Promise<StoredChunk[]>((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readonly');
    const req = tx.objectStore(STORE_CHUNKS).index('jobId').getAll(IDBKeyRange.only(jobId));
    req.onsuccess = () => resolve((req.result as StoredChunk[]) || []);
    req.onerror = () => reject(req.error || new Error('Failed to assemble download chunks.'));
  });
  chunks.sort((a, b) => a.index - b.index);
  return new Blob(
    chunks.map((c) => c.data),
    { type: mimeType || 'video/mp4' }
  );
}

export async function deleteDownloadJob(id: string): Promise<void> {
  const ac = activeControllers.get(id);
  if (ac) {
    ac.abort();
    activeControllers.delete(id);
  }
  try {
    await clearChunks(id);
    const db = await openReliabilityDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to remove download job.'));
    });
  } catch {
    // Ignore IDB errors
  }
  emitChange();
}

export function pauseDownloadJob(id: string): void {
  const ac = activeControllers.get(id);
  if (ac) {
    ac.abort();
    activeControllers.delete(id);
  }
  addBreadcrumb('download', 'Paused offline download');
}

export async function runResumableDownloadJob(params: {
  id?: string;
  url: string;
  title: string;
  onProgress?: (job: ResumableDownloadJob) => void;
}): Promise<{ job: ResumableDownloadJob; blob: Blob }> {
  const existing = params.id ? await getJob(params.id).catch(() => null) : null;
  const now = Date.now();
  const job: ResumableDownloadJob = existing
    ? { ...existing, status: 'downloading', error: undefined, note: undefined, updatedAt: now }
    : {
        id: params.id || `dl-${now}-${Math.random().toString(36).slice(2, 7)}`,
        url: params.url,
        title: params.title,
        mimeType: 'video/mp4',
        status: 'downloading',
        bytesReceived: 0,
        totalBytes: 0,
        chunkCount: 0,
        supportsRange: true,
        updatedAt: now,
        createdAt: now,
      };

  const controller = new AbortController();
  activeControllers.set(job.id, controller);
  await putJob(job);
  params.onProgress?.(job);
  addBreadcrumb(
    'download',
    job.bytesReceived > 0 ? `Resuming download: ${job.title}` : `Starting download: ${job.title}`
  );

  const attemptFetch = async (useProxy: boolean): Promise<Response> => {
    const reqHeaders: Record<string, string> = {};
    if (job.bytesReceived > 0) {
      reqHeaders.Range = `bytes=${job.bytesReceived}-`;
      if (job.etag) reqHeaders['If-Range'] = job.etag;
      else if (job.lastModified) reqHeaders['If-Range'] = job.lastModified;
    }

    if (!useProxy) {
      return await fetch(job.url, { signal: controller.signal, headers: reqHeaders });
    }
    const issued = await requestMediaTicket(job.url, 'download');
    const proxiedUrl = `/api/proxy-download?url=${encodeURIComponent(job.url)}&ticket=${encodeURIComponent(
      issued.ticket
    )}`;
    return await fetch(proxiedUrl, {
      signal: controller.signal,
      headers: { ...issued.headers, ...reqHeaders },
    });
  };

  try {
    let response: Response;
    try {
      response = await attemptFetch(false);
    } catch (directErr) {
      if (controller.signal.aborted) throw directErr;
      response = await attemptFetch(true);
    }

    if (!response.ok && response.status !== 206) {
      throw new Error(`Download failed (${response.status}).`);
    }

    const mimeType = response.headers.get('content-type') || job.mimeType || 'video/mp4';
    job.mimeType = mimeType;

    const resEtag = response.headers.get('etag') || undefined;
    const resLastMod = response.headers.get('last-modified') || undefined;
    const acceptRanges = (response.headers.get('accept-ranges') || '').toLowerCase();

    if (response.status === 200 && job.bytesReceived > 0) {
      // Remote ignored Range header or file changed — cleanly restart from 0 with a notice
      await clearChunks(job.id);
      job.bytesReceived = 0;
      job.chunkCount = 0;
      job.supportsRange = acceptRanges.includes('bytes');
      job.note = 'Server did not support resuming from partial bytes — restarted cleanly from 0%.';
    }

    const contentRange = response.headers.get('content-range');
    if (contentRange) {
      const totalMatch = contentRange.match(/\/(\d+)$/);
      if (totalMatch) job.totalBytes = Number(totalMatch[1]);
      job.supportsRange = true;
    } else {
      const contentLen = Number(response.headers.get('content-length') || 0);
      if (contentLen > 0) job.totalBytes = job.bytesReceived + contentLen;
      if (acceptRanges) job.supportsRange = acceptRanges.includes('bytes');
    }

    if (resEtag) job.etag = resEtag;
    if (resLastMod) job.lastModified = resLastMod;
    job.updatedAt = Date.now();
    await putJob(job);

    if (!response.body) {
      const buf = await response.arrayBuffer();
      await appendChunk(job.id, job.chunkCount, new Uint8Array(buf));
      job.chunkCount += 1;
      job.bytesReceived += buf.byteLength;
      job.totalBytes = Math.max(job.totalBytes, job.bytesReceived);
      job.status = 'completed';
      job.updatedAt = Date.now();
      await putJob(job);
      params.onProgress?.(job);
      const blob = await assembleDownloadJobBlob(job.id, job.mimeType);
      await clearChunks(job.id);
      return { job, blob };
    }

    const reader = response.body.getReader();
    const pendingParts: Uint8Array[] = [];
    let pendingBytes = 0;
    const FLUSH_THRESHOLD = 256 * 1024;
    let lastEmitAt = 0;

    const flushPending = async () => {
      if (pendingBytes === 0) return;
      const merged = new Uint8Array(pendingBytes);
      let offset = 0;
      for (const p of pendingParts) {
        merged.set(p, offset);
        offset += p.byteLength;
      }
      pendingParts.length = 0;
      pendingBytes = 0;
      await appendChunk(job.id, job.chunkCount, merged);
      job.chunkCount += 1;
    };

    try {
      while (true) {
        if (controller.signal.aborted) {
          throw new DOMException('Download paused.', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          pendingParts.push(value);
          pendingBytes += value.byteLength;
          job.bytesReceived += value.byteLength;
          if (pendingBytes >= FLUSH_THRESHOLD) {
            await flushPending();
            job.updatedAt = Date.now();
            await putJob(job);
          }
          const nowTs = Date.now();
          if (nowTs - lastEmitAt > 180) {
            lastEmitAt = nowTs;
            params.onProgress?.({ ...job });
          }
        }
      }
      await flushPending();
    } catch (readErr) {
      await flushPending().catch(() => {});
      throw readErr;
    } finally {
      reader.releaseLock();
    }

    job.totalBytes = Math.max(job.totalBytes, job.bytesReceived);
    job.status = 'completed';
    job.error = undefined;
    job.updatedAt = Date.now();
    await putJob(job);
    params.onProgress?.({ ...job });

    const blob = await assembleDownloadJobBlob(job.id, job.mimeType);
    await clearChunks(job.id);
    addBreadcrumb('download', `Completed download: ${job.title}`);
    return { job, blob };
  } catch (err) {
    if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      job.status = 'paused';
      job.error = undefined;
      job.updatedAt = Date.now();
      await putJob(job).catch(() => {});
      params.onProgress?.({ ...job });
      throw err;
    }
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : 'Download interrupted.';
    job.updatedAt = Date.now();
    await putJob(job).catch(() => {});
    params.onProgress?.({ ...job });
    addBreadcrumb('download', `Download failed: ${job.title}`);
    throw err;
  } finally {
    if (activeControllers.get(job.id) === controller) {
      activeControllers.delete(job.id);
    }
  }
}
