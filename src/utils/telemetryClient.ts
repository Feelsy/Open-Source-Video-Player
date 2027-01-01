import type {
  StreamPlaybackMode,
  StreamTelemetryEventKind,
  TelemetryDeviceClass,
  TrackedFeatureKey,
} from '../types';
import {
  addBreadcrumb,
  cleanStackForReport,
  getDiagnosticContext,
  getScrubbedEventTrail,
  scrubPrivateText,
} from './reliabilityLog';

const STREAM_STATS_STORAGE_KEY = 'velox_stream_reliability_v1';
const OUTAGE_QUEUE_STORAGE_KEY = 'velox_pending_outages_v1';

export interface LocalHostModeStat {
  host: string;
  mode: StreamPlaybackMode;
  starts: number;
  firstFrames: number;
  stalls: number;
  fatalErrors: number;
  recentOutcomes: number[]; // 1 = fatal failure, 0 = healthy first frame
  lastEventAt: number;
}

export interface SiteFailureWarning {
  domain: string;
  failureRate: number;
  totalStarts: number;
  fatalErrors: number;
  stalls: number;
  elevated: boolean;
  byMode: Record<StreamPlaybackMode, { starts: number; fatalErrors: number; stalls: number }>;
  suggestedMode: StreamPlaybackMode | null;
}

const localStreamMap = new Map<string, LocalHostModeStat>();
const streamListeners = new Set<() => void>();
const recentCrashDedup = new Map<string, number>();
let crashListener: (() => void) | null = null;

export function setUpdateGuardCrashNotifier(fn: (() => void) | null): void {
  crashListener = fn;
}

function hydrateStreamStats(): void {
  if (typeof window === 'undefined' || localStreamMap.size > 0) return;
  try {
    const raw = window.localStorage.getItem(STREAM_STATS_STORAGE_KEY);
    if (!raw || raw.length > 64_000) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const row of parsed.slice(0, 120)) {
      if (row && typeof row === 'object' && typeof row.host === 'string' && typeof row.mode === 'string') {
        localStreamMap.set(`${row.host}::${row.mode}`, row as LocalHostModeStat);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistStreamStats(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STREAM_STATS_STORAGE_KEY,
      JSON.stringify([...localStreamMap.values()].slice(-120))
    );
  } catch {
    // Ignore quota issues for telemetry mirror
  }
}

hydrateStreamStats();

function postJsonFireAndForget(url: string, payload: unknown, preferBeacon = false): void {
  if (typeof window === 'undefined') return;
  const body = JSON.stringify(payload);
  try {
    if (preferBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
  } catch {
    // Fall back to fetch
  }
  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: preferBeacon,
    }).catch(() => {});
  } catch {
    // Never disrupt playback or UI for telemetry failures
  }
}

export function reportCrash(input: {
  source: 'error-boundary' | 'unhandled-rejection' | 'window-error' | 'tab-boundary';
  errorText: string;
  stack?: string;
  screen?: string;
}): void {
  const ctx = getDiagnosticContext();
  const screen = input.screen || ctx.activeTab || 'studio';
  const cleanMsg = scrubPrivateText(input.errorText, 260) || 'Unknown error';
  const cleanStack = cleanStackForReport(input.stack);
  const dedupKey = `${screen}|${cleanMsg.slice(0, 80)}`;
  const now = Date.now();
  const prevAt = recentCrashDedup.get(dedupKey) || 0;
  if (now - prevAt < 5000) return;
  recentCrashDedup.set(dedupKey, now);

  addBreadcrumb('error', `${input.source}: ${cleanMsg.slice(0, 90)}`);
  crashListener?.();

  postJsonFireAndForget(
    '/api/telemetry/crash',
    {
      appVersion: ctx.appVersion,
      screen,
      source: input.source,
      errorText: cleanMsg,
      stack: cleanStack,
      trail: getScrubbedEventTrail(),
    },
    true
  );
}

export function normalizeTelemetryHost(rawUrlOrHost: string): string {
  const trimmed = (rawUrlOrHost || '').trim().toLowerCase();
  if (!trimmed || trimmed === 'sample') return 'built-in-sample';
  if (trimmed.startsWith('blob:')) return 'local-file';
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.replace(/^www\./, '').slice(0, 80);
    }
    return trimmed.replace(/^www\./, '').split('/')[0].slice(0, 80);
  } catch {
    return trimmed.slice(0, 80);
  }
}

export function reportStreamEvent(input: {
  host: string;
  mode: StreamPlaybackMode;
  event: StreamTelemetryEventKind;
}): void {
  const host = normalizeTelemetryHost(input.host);
  if (!host || host === 'built-in-sample' || host === 'local-file') return;
  const key = `${host}::${input.mode}`;
  let entry = localStreamMap.get(key);
  if (!entry) {
    entry = {
      host,
      mode: input.mode,
      starts: 0,
      firstFrames: 0,
      stalls: 0,
      fatalErrors: 0,
      recentOutcomes: [],
      lastEventAt: Date.now(),
    };
    localStreamMap.set(key, entry);
  }

  if (input.event === 'start') entry.starts += 1;
  else if (input.event === 'first_frame') {
    entry.firstFrames += 1;
    entry.recentOutcomes.push(0);
  } else if (input.event === 'stall') {
    entry.stalls += 1;
  } else if (input.event === 'fatal_error') {
    entry.fatalErrors += 1;
    entry.recentOutcomes.push(1);
  }

  if (entry.recentOutcomes.length > 20) {
    entry.recentOutcomes.splice(0, entry.recentOutcomes.length - 20);
  }
  entry.lastEventAt = Date.now();
  persistStreamStats();
  streamListeners.forEach((fn) => fn());

  if (input.event === 'fatal_error') {
    addBreadcrumb('media', `Stream fatal error (${input.mode})`);
  } else if (input.event === 'stall') {
    addBreadcrumb('media', `Stream stall (${input.mode})`);
  }

  postJsonFireAndForget('/api/telemetry/stream', {
    host,
    mode: input.mode,
    event: input.event,
  });
}

export function subscribeStreamStats(listener: () => void): () => void {
  streamListeners.add(listener);
  return () => {
    streamListeners.delete(listener);
  };
}

export function getSiteFailureWarning(domain: string): SiteFailureWarning | null {
  const cleanDomain = normalizeTelemetryHost(domain);
  if (!cleanDomain) return null;

  const byMode: Record<StreamPlaybackMode, { starts: number; fatalErrors: number; stalls: number }> = {
    direct: { starts: 0, fatalErrors: 0, stalls: 0 },
    proxy: { starts: 0, fatalErrors: 0, stalls: 0 },
    relay: { starts: 0, fatalErrors: 0, stalls: 0 },
    embed: { starts: 0, fatalErrors: 0, stalls: 0 },
  };
  let totalStarts = 0;
  let fatalErrors = 0;
  let stalls = 0;
  let recentTotal = 0;
  let recentFails = 0;
  let foundAny = false;

  for (const stat of localStreamMap.values()) {
    if (stat.host === cleanDomain || stat.host.endsWith(`.${cleanDomain}`)) {
      foundAny = true;
      totalStarts += stat.starts;
      fatalErrors += stat.fatalErrors;
      stalls += stat.stalls;
      byMode[stat.mode].starts += stat.starts;
      byMode[stat.mode].fatalErrors += stat.fatalErrors;
      byMode[stat.mode].stalls += stat.stalls;
      recentTotal += stat.recentOutcomes.length;
      recentFails += stat.recentOutcomes.reduce((a, b) => a + b, 0);
    }
  }

  if (!foundAny) return null;
  const denom = Math.max(totalStarts, recentTotal, 1);
  const failureRate = Math.min(1, (fatalErrors > 0 ? fatalErrors : recentFails) / denom);
  const recentRate = recentTotal >= 2 ? recentFails / recentTotal : failureRate;
  const elevated = (fatalErrors >= 2 && failureRate >= 0.25) || (recentTotal >= 3 && recentRate >= 0.4);

  // Suggest an alternate mode with fewer failures
  let suggestedMode: StreamPlaybackMode | null = null;
  if (elevated) {
    const candidates: StreamPlaybackMode[] = ['relay', 'proxy', 'embed', 'direct'];
    let bestScore = Infinity;
    for (const mode of candidates) {
      const m = byMode[mode];
      if (m.starts > 0 && m.fatalErrors / m.starts >= 0.4) continue;
      const score = m.fatalErrors * 10 + m.stalls;
      if (score < bestScore) {
        bestScore = score;
        suggestedMode = mode;
      }
    }
  }

  return {
    domain: cleanDomain,
    failureRate: Math.round(failureRate * 100) / 100,
    totalStarts,
    fatalErrors,
    stalls,
    elevated,
    byMode,
    suggestedMode,
  };
}

export function recordFeatureOutcome(
  feature: TrackedFeatureKey,
  ok: boolean,
  errorMessage?: string
): void {
  const cleanErr = ok ? undefined : scrubPrivateText(errorMessage || 'Operation failed', 180);
  if (!ok) {
    addBreadcrumb('error', `${feature}: ${cleanErr}`);
  }
  postJsonFireAndForget('/api/telemetry/feature', {
    feature,
    ok,
    errorMessage: cleanErr,
  });
}

interface PendingOutage {
  endpoint: 'server' | 'firebase';
  status: 'slow' | 'offline';
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  latencyMs: number | null;
}

export function reportOutageEvent(entry: PendingOutage): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      const raw = window.localStorage.getItem(OUTAGE_QUEUE_STORAGE_KEY);
      const list = raw ? (JSON.parse(raw) as PendingOutage[]) : [];
      list.push(entry);
      window.localStorage.setItem(OUTAGE_QUEUE_STORAGE_KEY, JSON.stringify(list.slice(-20)));
    } catch {
      // Ignore storage error
    }
    return;
  }
  postJsonFireAndForget('/api/telemetry/outage', entry);
}

export function flushPendingOutages(): void {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return;
  }
  try {
    const raw = window.localStorage.getItem(OUTAGE_QUEUE_STORAGE_KEY);
    if (!raw) return;
    const list = JSON.parse(raw) as PendingOutage[];
    window.localStorage.removeItem(OUTAGE_QUEUE_STORAGE_KEY);
    for (const item of list.slice(-20)) {
      postJsonFireAndForget('/api/telemetry/outage', item);
    }
  } catch {
    // Ignore parse error
  }
}

export function reportPerfSample(input: {
  screen: string;
  deviceType: TelemetryDeviceClass;
  pageLoadMs?: number;
  inputDelayMs?: number;
  cls?: number;
  longTaskCount?: number;
  ttffMs?: number;
}): void {
  postJsonFireAndForget('/api/telemetry/perf', input);
}
