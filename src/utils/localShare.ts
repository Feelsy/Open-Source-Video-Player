import { LocalShareBundle } from '../types';
import {
  LocalShareBundleFileSchema,
  LocalShareInboxArraySchema,
  loadValidatedStorage,
  safeJsonParse,
  sanitizeFileName,
} from './runtimeValidation';

export const LOCAL_SHARE_INBOX_STORAGE_KEY = 'velox_local_shared_inbox';
export const MAX_EMBEDDED_SHARE_BYTES = 12 * 1024 * 1024; // 12 MB safe limit for self-contained share files

export function loadLocalShareInbox(): LocalShareBundle[] {
  return loadValidatedStorage(
    LOCAL_SHARE_INBOX_STORAGE_KEY,
    LocalShareInboxArraySchema,
    [],
    2_000_000
  );
}

export function saveLocalShareInbox(items: LocalShareBundle[]): void {
  try {
    // Keep lightweight metadata in localStorage (strip oversized embedded media blobs)
    const stripped = items.slice(0, 40).map((item) => {
      if (item.embeddedMediaDataUrl && item.embeddedMediaDataUrl.length > 200_000) {
        const { embeddedMediaDataUrl: _drop, ...rest } = item;
        return rest;
      }
      return item;
    });
    localStorage.setItem(LOCAL_SHARE_INBOX_STORAGE_KEY, JSON.stringify(stripped));
  } catch {
    // Ignore storage quota errors
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode media file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed reading media file.'));
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export function downloadShareBundleFile(bundle: LocalShareBundle): void {
  const safeName = sanitizeFileName(bundle.title, 'velox-video');
  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.veloxshare.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parseShareBundleFile(file: File): Promise<LocalShareBundle> {
  if (file.size > 22 * 1024 * 1024) {
    throw new Error('Share file is too large (max 22 MB).');
  }
  const text = await file.text();
  const parsed = safeJsonParse(text, LocalShareBundleFileSchema, 22_000_000);
  if (!parsed) {
    throw new Error('Invalid or corrupted .veloxshare.json file.');
  }
  return parsed as LocalShareBundle;
}

export async function createServerShareCode(
  payload: Omit<LocalShareBundle, 'version' | 'id' | 'shareCode' | 'createdAt' | 'embeddedMediaDataUrl' | 'embeddedMimeType'>
): Promise<{ shareCode: string; bundle: LocalShareBundle; expiresAt: number }> {
  const res = await fetch('/api/local-shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    shareCode?: string;
    bundle?: LocalShareBundle;
    expiresAt?: number;
    error?: string;
  };
  if (!res.ok || !data.shareCode || !data.bundle) {
    throw new Error(data.error || 'Could not generate a local share code.');
  }
  return {
    shareCode: data.shareCode,
    bundle: data.bundle,
    expiresAt: data.expiresAt || Date.now() + 24 * 60 * 60 * 1000,
  };
}

export async function fetchServerShareCode(code: string): Promise<LocalShareBundle> {
  const normalized = code.trim().toUpperCase();
  const res = await fetch(`/api/local-shares/${encodeURIComponent(normalized)}`);
  const data = (await res.json()) as { bundle?: LocalShareBundle; error?: string };
  if (!res.ok || !data.bundle) {
    throw new Error(data.error || 'Share code not found or expired.');
  }
  const validated = LocalShareBundleFileSchema.safeParse(data.bundle);
  if (!validated.success) {
    throw new Error('Received share bundle failed validation.');
  }
  return validated.data as LocalShareBundle;
}

export function buildInAppShareLink(shareCode: string): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('vxshare', shareCode.trim().toUpperCase());
  return url.toString();
}
