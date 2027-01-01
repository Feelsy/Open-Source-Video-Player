import { sanitizePlainText } from './runtimeValidation';

export type BreadcrumbCategory =
  | 'nav'
  | 'media'
  | 'storage'
  | 'sync'
  | 'download'
  | 'timer'
  | 'update'
  | 'network'
  | 'error';

export interface BreadcrumbEntry {
  ts: number;
  category: BreadcrumbCategory;
  message: string;
}

export interface StorageFailureEntry {
  ts: number;
  key: string;
  reason: string;
}

export interface DiagnosticContext {
  appVersion: string;
  activeTab: string;
  videoTitle: string;
  videoHost: string;
}

const MAX_BREADCRUMBS = 30;
const MAX_STORAGE_FAILURES = 10;
const TRAIL_STORAGE_KEY = 'velox_event_trail_v1';

const breadcrumbs: BreadcrumbEntry[] = [];
const storageFailures: StorageFailureEntry[] = [];
const failureListeners = new Set<() => void>();

let lastFailureToastAt = 0;

const context: DiagnosticContext = {
  appVersion: typeof __VELOX_APP_VERSION__ !== 'undefined' ? __VELOX_APP_VERSION__ : '1.0.0',
  activeTab: 'studio',
  videoTitle: '',
  videoHost: '',
};

declare const __VELOX_APP_VERSION__: string | undefined;

export function scrubPrivateText(raw: string, maxLen = 140): string {
  let out = sanitizePlainText(raw, maxLen * 2)
    .replace(/https?:\/\/[^\s)'"<>]+/gi, '[url]')
    .replace(/([?&](?:token|ticket|key|sig|secret|auth|code|session)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\buid[:=]\s*[A-Za-z0-9_-]{8,}/gi, 'uid=[redacted]');

  // Remove the active video title if it accidentally appears inside a message
  if (context.videoTitle && context.videoTitle.length >= 6) {
    const escaped = context.videoTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[video]');
  }
  return out.slice(0, maxLen);
}

export function cleanStackForReport(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .split(/\r?\n/)
    .slice(0, 12)
    .map((line) =>
      line
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .replace(/https?:\/\/[^/:\s)]+/gi, '')
        .replace(/\?[^\s):]+/g, '')
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
        .trim()
        .slice(0, 160)
    )
    .filter(Boolean)
    .join('\n')
    .slice(0, 1400);
}

function hydrateTrailFromStorage(): void {
  if (typeof window === 'undefined' || breadcrumbs.length > 0) return;
  try {
    const raw = window.localStorage.getItem(TRAIL_STORAGE_KEY);
    if (!raw || raw.length > 16_000) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed.slice(-MAX_BREADCRUMBS)) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as BreadcrumbEntry).ts === 'number' &&
        typeof (item as BreadcrumbEntry).category === 'string' &&
        typeof (item as BreadcrumbEntry).message === 'string'
      ) {
        breadcrumbs.push({
          ts: (item as BreadcrumbEntry).ts,
          category: (item as BreadcrumbEntry).category as BreadcrumbCategory,
          message: scrubPrivateText((item as BreadcrumbEntry).message, 120),
        });
      }
    }
  } catch {
    // Ignore storage read issues
  }
}

function persistTrail(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(breadcrumbs.slice(-MAX_BREADCRUMBS)));
  } catch {
    // Avoid recursive storage failure reporting from the trail buffer itself
  }
}

hydrateTrailFromStorage();

export function addBreadcrumb(category: BreadcrumbCategory, message: string): void {
  const clean = scrubPrivateText(message, 120);
  if (!clean) return;
  breadcrumbs.push({ ts: Date.now(), category, message: clean });
  if (breadcrumbs.length > MAX_BREADCRUMBS) {
    breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
  }
  persistTrail();
}

export function getBreadcrumbs(): BreadcrumbEntry[] {
  return [...breadcrumbs];
}

export function getScrubbedEventTrail(): BreadcrumbEntry[] {
  return breadcrumbs.slice(-MAX_BREADCRUMBS).map((entry) => ({
    ts: entry.ts,
    category: entry.category,
    message: scrubPrivateText(entry.message, 120),
  }));
}

export function setDiagnosticContext(partial: Partial<DiagnosticContext>): void {
  if (typeof partial.appVersion === 'string' && partial.appVersion.trim()) {
    context.appVersion = sanitizePlainText(partial.appVersion, 32);
  }
  if (typeof partial.activeTab === 'string' && partial.activeTab.trim()) {
    const nextTab = sanitizePlainText(partial.activeTab, 48);
    if (nextTab !== context.activeTab) {
      context.activeTab = nextTab;
      addBreadcrumb('nav', `Switched screen to ${nextTab}`);
    }
  }
  if (typeof partial.videoTitle === 'string') {
    context.videoTitle = sanitizePlainText(partial.videoTitle, 120);
  }
  if (typeof partial.videoHost === 'string') {
    context.videoHost = sanitizePlainText(partial.videoHost, 80);
  }
}

export function getDiagnosticContext(): DiagnosticContext {
  return { ...context };
}

export function extractSafeHost(rawUrl: string): string {
  if (!rawUrl || rawUrl === 'sample') return 'built-in-sample';
  if (rawUrl.startsWith('blob:')) return 'local-file';
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '');
  } catch {
    return 'unknown';
  }
}

export function recordStorageFailure(key: string, err: unknown): void {
  const reason =
    err instanceof DOMException && err.name === 'QuotaExceededError'
      ? 'Storage quota exceeded'
      : err instanceof Error && err.message
        ? scrubPrivateText(err.message, 100)
        : 'Unable to save to browser storage';
  const cleanKey = sanitizePlainText(key, 64) || 'unknown';
  storageFailures.push({ ts: Date.now(), key: cleanKey, reason });
  if (storageFailures.length > MAX_STORAGE_FAILURES) {
    storageFailures.splice(0, storageFailures.length - MAX_STORAGE_FAILURES);
  }
  addBreadcrumb('storage', `Save failed (${cleanKey}): ${reason}`);
  failureListeners.forEach((fn) => fn());

  // Dispatch throttled event so the UI can surface a non-spammy warning toast
  const now = Date.now();
  if (typeof window !== 'undefined' && now - lastFailureToastAt > 4000) {
    lastFailureToastAt = now;
    window.dispatchEvent(
      new CustomEvent('velox:storage-write-error', {
        detail: { key: cleanKey, reason },
      })
    );
  }
}

export function getStorageFailures(): StorageFailureEntry[] {
  return [...storageFailures];
}

export function clearStorageFailures(): void {
  storageFailures.length = 0;
  failureListeners.forEach((fn) => fn());
}

export function subscribeStorageFailures(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

function summarizeBrowser(): string {
  if (typeof navigator === 'undefined') return 'Unknown environment';
  const ua = navigator.userAgent || '';
  let browser = 'Unknown browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Brave/i.test(ua)) browser = 'Brave';
  else if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Linux/.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}

export function buildRecoveryReport(params: {
  scope: string;
  errorMessage: string;
}): string {
  const now = new Date().toISOString();
  const online =
    typeof navigator !== 'undefined' ? (navigator.onLine ? 'Online' : 'Offline') : 'Unknown';
  const viewport =
    typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'Unknown';
  const cleanScope = scrubPrivateText(params.scope, 64) || 'App';
  const cleanError = scrubPrivateText(params.errorMessage, 320) || 'Unknown error';
  const trail = getScrubbedEventTrail();

  const lines = [
    `Velox Recovery Report`,
    `---------------------`,
    `Time: ${now}`,
    `App Version: ${context.appVersion}`,
    `Scope: ${cleanScope}`,
    `Error: ${cleanError}`,
    `Browser: ${summarizeBrowser()}`,
    `Viewport: ${viewport}`,
    `Connection: ${online}`,
    `Active Screen: ${context.activeTab}`,
  ];

  if (storageFailures.length > 0) {
    lines.push('', 'Recent Storage Warnings:');
    for (const f of storageFailures.slice(-5)) {
      lines.push(`- ${new Date(f.ts).toTimeString().slice(0, 8)} [${f.key}] ${f.reason}`);
    }
  }

  lines.push('', `Recent Events (${trail.length}/30, privacy-scrubbed):`);
  if (trail.length === 0) {
    lines.push('- (No events recorded yet)');
  } else {
    for (const b of trail) {
      lines.push(`- ${new Date(b.ts).toTimeString().slice(0, 8)} [${b.category}] ${b.message}`);
    }
  }

  return lines.join('\n');
}
