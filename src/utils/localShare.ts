import { LocalShareBundle } from '../types';
import {
  LocalShareBundleFileSchema,
  LocalShareInboxArraySchema,
  loadValidatedStorage,
  safeJsonParse,
  sanitizeFileName,
} from './runtimeValidation';
import { recordFeatureOutcome } from './telemetryClient';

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
    const errMsg = data.error || 'Could not generate a local share code.';
    recordFeatureOutcome('share_code', false, errMsg);
    throw new Error(errMsg);
  }
  recordFeatureOutcome('share_code', true);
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

export interface BrandedShareLinkMeta {
  title?: string;
  startSec?: number;
  speed?: number;
  accentHex?: string;
  themeBg?: 'dark' | 'light';
}

export function buildInAppShareLink(shareCode: string, meta?: BrandedShareLinkMeta): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('vxshare', shareCode.trim().toUpperCase());
  if (meta?.title) {
    url.searchParams.set('vtitle', meta.title.trim().slice(0, 120));
  }
  if (typeof meta?.startSec === 'number' && Number.isFinite(meta.startSec) && meta.startSec > 0) {
    url.searchParams.set('vt', String(Math.round(meta.startSec)));
  }
  if (typeof meta?.speed === 'number' && Number.isFinite(meta.speed)) {
    url.searchParams.set(
      'vs',
      meta.speed.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')
    );
  }
  if (meta?.accentHex && /^#?[0-9a-fA-F]{6}$/.test(meta.accentHex.trim())) {
    url.searchParams.set('va', meta.accentHex.trim().replace('#', '').toUpperCase());
  }
  if (meta?.themeBg === 'light' || meta?.themeBg === 'dark') {
    url.searchParams.set('vbg', meta.themeBg);
  }
  return url.toString();
}

export function downloadUrlShortcutFile(title: string, targetUrl: string): void {
  const cleaned = targetUrl.trim();
  if (!/^https?:\/\//i.test(cleaned)) {
    throw new Error('Only HTTP or HTTPS links can be exported as a .url file.');
  }
  const safeName = sanitizeFileName(title, 'velox-link');
  const content = `[InternetShortcut]\r\nURL=${cleaned}\r\n`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.url`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function mapParsedKindToShareKind(url: string): LocalShareBundle['sourceKind'] {
  const lower = url.toLowerCase();
  if (lower.includes('youtube.com/') || lower.includes('youtu.be/')) return 'youtube';
  if (lower.includes('vimeo.com/')) return 'vimeo';
  if (lower.includes('.m3u8')) return 'hls';
  return 'url';
}

function extractUrlFromInternetShortcut(text: string): { url: string; title?: string } | null {
  const urlMatch = text.match(/^\s*URL\s*=\s*(.+)$/im);
  if (!urlMatch) return null;
  const candidate = urlMatch[1].trim().replace(/^["']|["']$/g, '');
  if (!/^https?:\/\//i.test(candidate)) return null;
  return { url: candidate };
}

function extractUrlFromWeblocPlist(text: string): { url: string } | null {
  // Parse XML plist safely without executing scripts
  const xmlMatch = text.match(/<key>\s*URL\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/i);
  if (xmlMatch) {
    const decoded = xmlMatch[1]
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
    if (/^https?:\/\//i.test(decoded)) {
      return { url: decoded };
    }
  }
  return null;
}

function extractFirstLinkFromHtml(html: string): { url: string; title?: string } | null {
  if (typeof DOMParser === 'undefined') {
    const match = html.match(/href\s*=\s*["'](https?:\/\/[^"']+)["']/i);
    return match ? { url: match[1] } : null;
  }
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const anchor = doc.querySelector('a[href^="http://"], a[href^="https://"]');
    if (!anchor) return null;
    const href = anchor.getAttribute('href')?.trim() || '';
    const title = anchor.textContent?.trim().slice(0, 200) || undefined;
    return /^https?:\/\//i.test(href) ? { url: href, title } : null;
  } catch {
    return null;
  }
}

export async function parseAnyLinkOrShareFile(file: File): Promise<LocalShareBundle> {
  if (file.size > 22 * 1024 * 1024) {
    throw new Error('Link file is too large (max 22 MB).');
  }
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.veloxshare.json') || lowerName.endsWith('.json')) {
    const bundle = await parseShareBundleFile(file);
    return {
      ...bundle,
      fileName: file.name.slice(0, 160),
      approvalStatus: 'pending',
    };
  }

  const text = await file.text();
  if (!text.trim()) {
    throw new Error('The selected link file is empty.');
  }

  let extractedUrl = '';
  let extractedTitle = file.name.replace(/\.(url|webloc|txt|html?|md)$/i, '').trim() || 'Shared Link File';

  if (lowerName.endsWith('.url')) {
    const parsed = extractUrlFromInternetShortcut(text);
    if (parsed) extractedUrl = parsed.url;
  } else if (lowerName.endsWith('.webloc')) {
    const parsed = extractUrlFromWeblocPlist(text);
    if (parsed) extractedUrl = parsed.url;
  } else if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    const parsed = extractFirstLinkFromHtml(text);
    if (parsed) {
      extractedUrl = parsed.url;
      if (parsed.title) extractedTitle = parsed.title;
    }
  } else {
    // Plain text / markdown / unknown extension: pull the first HTTP/HTTPS URL
    const match = text.match(/https?:\/\/[^\s<>"'`)\]]+/i);
    if (match) extractedUrl = match[0].replace(/[.,;:]+$/, '');
  }

  if (!extractedUrl) {
    throw new Error(
      'No valid HTTP or HTTPS link found in that file. Supported files: .veloxshare.json, .url, .webloc, .txt, and .html.'
    );
  }

  if (extractedUrl.length > 2048) {
    throw new Error('The link inside this file is too long.');
  }

  return {
    version: 1,
    id: `incoming-file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: extractedTitle.slice(0, 200),
    sourceKind: mapParsedKindToShareKind(extractedUrl),
    sourceUrl: extractedUrl,
    resumeSec: 0,
    playbackSpeed: 1,
    includeHostLink: true,
    hostWebsiteUrl: extractedUrl,
    fileName: file.name.slice(0, 160),
    approvalStatus: 'pending',
    createdAt: Date.now(),
  };
}
