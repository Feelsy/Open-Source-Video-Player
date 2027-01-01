import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type StreamMode = 'direct' | 'proxy' | 'relay' | 'embed';
export type StreamEventKind = 'start' | 'first_frame' | 'stall' | 'fatal_error';
export type DeviceClass = 'mobile' | 'tablet' | 'desktop';
export type FeatureKey =
  | 'cloud_sync'
  | 'offline_download'
  | 'share_code'
  | 'transcript_generation'
  | 'casting';

export interface ScrubbedTrailEvent {
  ts: number;
  category: string;
  message: string;
}

export interface CrashReportGroup {
  fingerprint: string;
  appVersion: string;
  screen: string;
  source: string;
  errorText: string;
  cleanedStack: string;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  trail: ScrubbedTrailEvent[];
}

interface RouteBucket {
  ts: number;
  count: number;
  errors5xx: number;
  slowCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
  durations: number[];
}

interface RouteEntry {
  route: string;
  method: string;
  minuteBuckets: RouteBucket[];
  hourBuckets: RouteBucket[];
}

export interface WorstRouteRow {
  route: string;
  method: string;
  requests: number;
  errors5xx: number;
  slowCount: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface HealthHistorySample {
  checkedAt: number;
  status: 'healthy' | 'degraded';
  memoryPct: number;
  rssBytes: number;
  cpuLoad1m: number;
  activeJobs: number;
  maxJobs: number;
  diskFreePct: number | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
}

export type ServerAlertKind = 'degraded' | 'memory' | 'jobs' | 'disk';

export interface ServerHealthAlert {
  id: string;
  kind: ServerAlertKind;
  severity: 'warning' | 'critical';
  title: string;
  detail: string;
  createdAt: number;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
}

export interface StreamStatEntry {
  host: string;
  mode: StreamMode;
  starts: number;
  firstFrames: number;
  stalls: number;
  fatalErrors: number;
  lastEventAt: number;
}

export interface OutageLogEntry {
  id: string;
  endpoint: 'server' | 'firebase';
  status: 'slow' | 'offline';
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  latencyMs: number | null;
}

interface PerfBucket {
  screen: string;
  deviceType: DeviceClass;
  pageLoadMs: number[];
  inputDelayMs: number[];
  cls: number[];
  longTaskCount: number[];
  ttffMs: number[];
  sampleCount: number;
  updatedAt: number;
}

export interface PerfP75Row {
  screen: string;
  deviceType: DeviceClass;
  sampleCount: number;
  pageLoadP75Ms: number | null;
  inputDelayP75Ms: number | null;
  clsP75: number | null;
  longTaskP75: number | null;
  ttffP75Ms: number | null;
  updatedAt: number;
}

export interface FeatureOutcomeEntry {
  feature: FeatureKey;
  tries: number;
  failures: number;
  lastFailureAt: number | null;
  lastError: string;
}

interface PersistedSnapshot {
  version: 1;
  savedAt: number;
  crashes: CrashReportGroup[];
  routes: RouteEntry[];
  healthHistory: HealthHistorySample[];
  alerts: ServerHealthAlert[];
  streams: StreamStatEntry[];
  outages: OutageLogEntry[];
  perf: PerfBucket[];
  features: FeatureOutcomeEntry[];
}

const MAX_CRASH_GROUPS = 100;
const MAX_ROUTES = 80;
const MAX_ROUTE_DURATION_SAMPLES = 40;
const MAX_HEALTH_HISTORY = 180;
const MAX_ALERTS = 50;
const MAX_STREAM_ENTRIES = 160;
const MAX_OUTAGES = 100;
const MAX_PERF_BUCKETS = 48;
const MAX_PERF_SAMPLES = 120;
const SLOW_ROUTE_THRESHOLD_MS = 1500;
const ALERT_COOLDOWN_MS = 10 * 60_000;
const SNAPSHOT_FLUSH_INTERVAL_MS = 30_000;

const DATA_DIR = path.resolve(process.cwd(), '.velox-data');
const SNAPSHOT_PATH = path.resolve(DATA_DIR, 'diagnostics-snapshot.json');
const ALL_FEATURES: FeatureKey[] = [
  'cloud_sync',
  'offline_download',
  'share_code',
  'transcript_generation',
  'casting',
];

export function scrubTelemetryText(raw: unknown, maxLen = 240): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/https?:\/\/[^\s)'"<>]+/gi, '[url]')
    .replace(/([?&](?:token|ticket|key|sig|secret|auth|code|session)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function scrubStackTrace(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const lines = raw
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
    .filter(Boolean);
  return lines.join('\n').slice(0, 1400);
}

function normalizeRoutePath(rawUrl: string): string {
  const withoutQuery = (rawUrl || '/').split('?')[0].split('#')[0];
  const segments = withoutQuery
    .split('/')
    .slice(0, 6)
    .map((seg) => {
      if (!seg) return '';
      if (/^[0-9]+$/.test(seg)) return ':id';
      if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(seg)) return ':id';
      if (/^[A-Za-z0-9_-]{14,}$/.test(seg)) return ':id';
      return seg.slice(0, 40);
    });
  const normalized = segments.join('/') || '/';
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function pushBounded(arr: number[], value: number | undefined, cap: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return;
  arr.push(value);
  if (arr.length > cap) {
    arr.splice(0, arr.length - cap);
  }
}

export class ObservabilityStore {
  private crashes = new Map<string, CrashReportGroup>();
  private routes = new Map<string, RouteEntry>();
  private healthHistory: HealthHistorySample[] = [];
  private alerts: ServerHealthAlert[] = [];
  private streams = new Map<string, StreamStatEntry>();
  private outages: OutageLogEntry[] = [];
  private perf = new Map<string, PerfBucket>();
  private features = new Map<FeatureKey, FeatureOutcomeEntry>();
  private dirty = false;
  private saving = false;
  private lastStatus: 'healthy' | 'degraded' = 'healthy';
  private lastAlertTimeByKind = new Map<ServerAlertKind, number>();
  private flushTimer: NodeJS.Timeout | null = null;

  constructor() {
    for (const f of ALL_FEATURES) {
      this.features.set(f, {
        feature: f,
        tries: 0,
        failures: 0,
        lastFailureAt: null,
        lastError: '',
      });
    }
  }

  async init(): Promise<void> {
    await this.loadSnapshot();
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => {
        if (this.dirty) {
          void this.saveSnapshot();
        }
      }, SNAPSHOT_FLUSH_INTERVAL_MS);
      this.flushTimer.unref();
    }
  }

  private async loadSnapshot(): Promise<void> {
    if (!SNAPSHOT_PATH.startsWith(DATA_DIR + path.sep)) return;
    try {
      const raw = await fs.readFile(SNAPSHOT_PATH, 'utf8');
      if (!raw || raw.length > 4_000_000) return;
      const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;
      if (parsed.version !== 1) return;
      if (Array.isArray(parsed.crashes)) {
        for (const c of parsed.crashes.slice(0, MAX_CRASH_GROUPS)) {
          if (c && typeof c.fingerprint === 'string') this.crashes.set(c.fingerprint, c);
        }
      }
      if (Array.isArray(parsed.routes)) {
        for (const r of parsed.routes.slice(0, MAX_ROUTES)) {
          if (r && typeof r.route === 'string' && typeof r.method === 'string') {
            this.routes.set(`${r.method} ${r.route}`, r);
          }
        }
      }
      if (Array.isArray(parsed.healthHistory)) {
        this.healthHistory = parsed.healthHistory.slice(-MAX_HEALTH_HISTORY);
        const last = this.healthHistory[this.healthHistory.length - 1];
        if (last) this.lastStatus = last.status;
      }
      if (Array.isArray(parsed.alerts)) {
        this.alerts = parsed.alerts.slice(-MAX_ALERTS);
      }
      if (Array.isArray(parsed.streams)) {
        for (const s of parsed.streams.slice(0, MAX_STREAM_ENTRIES)) {
          if (s && typeof s.host === 'string' && typeof s.mode === 'string') {
            this.streams.set(`${s.host}::${s.mode}`, s);
          }
        }
      }
      if (Array.isArray(parsed.outages)) {
        this.outages = parsed.outages.slice(-MAX_OUTAGES);
      }
      if (Array.isArray(parsed.perf)) {
        for (const p of parsed.perf.slice(0, MAX_PERF_BUCKETS)) {
          if (p && typeof p.screen === 'string' && typeof p.deviceType === 'string') {
            this.perf.set(`${p.screen}::${p.deviceType}`, p);
          }
        }
      }
      if (Array.isArray(parsed.features)) {
        for (const f of parsed.features) {
          if (f && ALL_FEATURES.includes(f.feature)) {
            this.features.set(f.feature, f);
          }
        }
      }
    } catch {
      // No snapshot yet or unreadable file — start fresh safely
    }
  }

  async saveSnapshot(): Promise<void> {
    if (this.saving) return;
    if (!SNAPSHOT_PATH.startsWith(DATA_DIR + path.sep)) return;
    this.saving = true;
    this.dirty = false;
    const tmpPath = `${SNAPSHOT_PATH}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const payload: PersistedSnapshot = {
        version: 1,
        savedAt: Date.now(),
        crashes: [...this.crashes.values()].slice(-MAX_CRASH_GROUPS),
        routes: [...this.routes.values()].slice(-MAX_ROUTES),
        healthHistory: this.healthHistory.slice(-MAX_HEALTH_HISTORY),
        alerts: this.alerts.slice(-MAX_ALERTS),
        streams: [...this.streams.values()].slice(-MAX_STREAM_ENTRIES),
        outages: this.outages.slice(-MAX_OUTAGES),
        perf: [...this.perf.values()].slice(-MAX_PERF_BUCKETS),
        features: [...this.features.values()],
      };
      await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
      await fs.rename(tmpPath, SNAPSHOT_PATH);
    } catch {
      this.dirty = true;
      await fs.unlink(tmpPath).catch(() => {});
    } finally {
      this.saving = false;
    }
  }

  recordCrash(input: {
    appVersion: string;
    screen: string;
    source: string;
    errorText: string;
    stack?: string;
    trail?: ScrubbedTrailEvent[];
  }): CrashReportGroup {
    const now = Date.now();
    const screen = scrubTelemetryText(input.screen, 48) || 'unknown';
    const source = scrubTelemetryText(input.source, 32) || 'runtime';
    const appVersion = scrubTelemetryText(input.appVersion, 32) || '1.0.0';
    const errorText = scrubTelemetryText(input.errorText, 260) || 'Unknown error';
    const cleanedStack = scrubStackTrace(input.stack || '');
    const topFrame = cleanedStack.split('\n')[0] || '';
    const normalizedErr = errorText.toLowerCase().replace(/\d+/g, '#').slice(0, 120);
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${screen}|${normalizedErr}|${topFrame}`)
      .digest('hex')
      .slice(0, 16);

    const trail: ScrubbedTrailEvent[] = Array.isArray(input.trail)
      ? input.trail.slice(-30).map((item) => ({
          ts: Number.isFinite(item.ts) ? Math.floor(item.ts) : now,
          category: scrubTelemetryText(item.category, 24) || 'nav',
          message: scrubTelemetryText(item.message, 120),
        }))
      : [];

    const existing = this.crashes.get(fingerprint);
    if (existing) {
      existing.count += 1;
      existing.lastSeenAt = now;
      existing.appVersion = appVersion;
      if (trail.length > 0) existing.trail = trail;
      if (cleanedStack && !existing.cleanedStack) existing.cleanedStack = cleanedStack;
      this.dirty = true;
      return existing;
    }

    const created: CrashReportGroup = {
      fingerprint,
      appVersion,
      screen,
      source,
      errorText,
      cleanedStack,
      count: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      trail,
    };
    this.crashes.set(fingerprint, created);
    if (this.crashes.size > MAX_CRASH_GROUPS) {
      const oldest = [...this.crashes.values()].sort((a, b) => a.lastSeenAt - b.lastSeenAt)[0];
      if (oldest) this.crashes.delete(oldest.fingerprint);
    }
    this.dirty = true;
    void this.saveSnapshot();
    return created;
  }

  clearCrashes(): void {
    this.crashes.clear();
    this.dirty = true;
    void this.saveSnapshot();
  }

  recordRouteRequest(method: string, rawPath: string, statusCode: number, durationMs: number): void {
    const route = normalizeRoutePath(rawPath);
    if (route === '/api/health/ping' || route.startsWith('/api/telemetry/')) return;
    const upperMethod = (method || 'GET').toUpperCase().slice(0, 8);
    const key = `${upperMethod} ${route}`;
    const now = Date.now();
    const minuteTs = Math.floor(now / 60_000) * 60_000;
    const hourTs = Math.floor(now / 3_600_000) * 3_600_000;
    const is5xx = statusCode >= 500;
    const isSlow = durationMs >= SLOW_ROUTE_THRESHOLD_MS;
    const clampedDur = Math.max(0, Math.min(120_000, Math.round(durationMs)));

    let entry = this.routes.get(key);
    if (!entry) {
      if (this.routes.size >= MAX_ROUTES) {
        const leastRecent = [...this.routes.entries()].sort((a, b) => {
          const aLast = a[1].hourBuckets[a[1].hourBuckets.length - 1]?.ts || 0;
          const bLast = b[1].hourBuckets[b[1].hourBuckets.length - 1]?.ts || 0;
          return aLast - bLast;
        })[0];
        if (leastRecent) this.routes.delete(leastRecent[0]);
      }
      entry = { route, method: upperMethod, minuteBuckets: [], hourBuckets: [] };
      this.routes.set(key, entry);
    }

    const updateBucket = (list: RouteBucket[], ts: number, keepAfter: number) => {
      let bucket = list[list.length - 1];
      if (!bucket || bucket.ts !== ts) {
        bucket = {
          ts,
          count: 0,
          errors5xx: 0,
          slowCount: 0,
          totalDurationMs: 0,
          maxDurationMs: 0,
          durations: [],
        };
        list.push(bucket);
      }
      bucket.count += 1;
      if (is5xx) bucket.errors5xx += 1;
      if (isSlow) bucket.slowCount += 1;
      bucket.totalDurationMs += clampedDur;
      if (clampedDur > bucket.maxDurationMs) bucket.maxDurationMs = clampedDur;
      pushBounded(bucket.durations, clampedDur, MAX_ROUTE_DURATION_SAMPLES);
      while (list.length > 0 && list[0].ts < keepAfter) {
        list.shift();
      }
    };

    updateBucket(entry.minuteBuckets, minuteTs, now - 60 * 60_000);
    updateBucket(entry.hourBuckets, hourTs, now - 24 * 3_600_000);
    this.dirty = true;
  }

  getWorstRoutes(window: '1h' | '24h'): WorstRouteRow[] {
    const now = Date.now();
    const cutoff = window === '1h' ? now - 60 * 60_000 : now - 24 * 3_600_000;
    const rows: WorstRouteRow[] = [];

    for (const entry of this.routes.values()) {
      const buckets = window === '1h' ? entry.minuteBuckets : entry.hourBuckets;
      let requests = 0;
      let errors5xx = 0;
      let slowCount = 0;
      let totalDurationMs = 0;
      let maxMs = 0;
      const durations: number[] = [];

      for (const b of buckets) {
        if (b.ts < cutoff) continue;
        requests += b.count;
        errors5xx += b.errors5xx;
        slowCount += b.slowCount;
        totalDurationMs += b.totalDurationMs;
        if (b.maxDurationMs > maxMs) maxMs = b.maxDurationMs;
        for (const d of b.durations) pushBounded(durations, d, 120);
      }

      if (requests === 0) continue;
      rows.push({
        route: entry.route,
        method: entry.method,
        requests,
        errors5xx,
        slowCount,
        avgMs: Math.round(totalDurationMs / requests),
        p95Ms: Math.round(percentile(durations, 95) ?? 0),
        maxMs,
      });
    }

    return rows
      .sort((a, b) => {
        if (b.errors5xx !== a.errors5xx) return b.errors5xx - a.errors5xx;
        if (b.slowCount !== a.slowCount) return b.slowCount - a.slowCount;
        return b.p95Ms - a.p95Ms;
      })
      .slice(0, 15);
  }

  private pushAlert(
    kind: ServerAlertKind,
    severity: 'warning' | 'critical',
    title: string,
    detail: string,
    bypassCooldown = false
  ): void {
    const now = Date.now();
    const lastAt = this.lastAlertTimeByKind.get(kind) || 0;
    if (!bypassCooldown && now - lastAt < ALERT_COOLDOWN_MS) return;
    this.lastAlertTimeByKind.set(kind, now);
    this.alerts.push({
      id: `alt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      kind,
      severity,
      title: scrubTelemetryText(title, 80),
      detail: scrubTelemetryText(detail, 180),
      createdAt: now,
      acknowledgedAt: null,
      acknowledgedBy: null,
    });
    if (this.alerts.length > MAX_ALERTS) {
      this.alerts.splice(0, this.alerts.length - MAX_ALERTS);
    }
    this.dirty = true;
    void this.saveSnapshot();
  }

  recordHealthSample(sample: HealthHistorySample): void {
    this.healthHistory.push(sample);
    if (this.healthHistory.length > MAX_HEALTH_HISTORY) {
      this.healthHistory.splice(0, this.healthHistory.length - MAX_HEALTH_HISTORY);
    }
    this.dirty = true;

    if (sample.status === 'degraded' && this.lastStatus !== 'degraded') {
      this.pushAlert(
        'degraded',
        'critical',
        'Server health transitioned to degraded',
        `Media encoders or critical backend checks reported degraded at ${new Date(sample.checkedAt).toISOString().slice(11, 19)} UTC.`,
        true
      );
    }
    this.lastStatus = sample.status;

    if (sample.memoryPct >= 85) {
      this.pushAlert(
        'memory',
        sample.memoryPct >= 93 ? 'critical' : 'warning',
        `High memory usage (${sample.memoryPct}%)`,
        `OS memory utilization crossed the 85% threshold (${sample.memoryPct}% used).`
      );
    }
    if (sample.maxJobs > 0 && sample.activeJobs >= sample.maxJobs) {
      this.pushAlert(
        'jobs',
        'warning',
        `Media job queue saturated (${sample.activeJobs}/${sample.maxJobs})`,
        'All concurrent media processing slots are currently occupied.'
      );
    }
    if (typeof sample.diskFreePct === 'number' && sample.diskFreePct < 10) {
      this.pushAlert(
        'disk',
        sample.diskFreePct < 5 ? 'critical' : 'warning',
        `Low disk space (${sample.diskFreePct.toFixed(1)}% free)`,
        'Server disk free space dropped below the 10% safety threshold.'
      );
    }
  }

  acknowledgeAlert(id: string, actorEmail: string): boolean {
    const target = this.alerts.find((a) => a.id === id);
    if (!target) return false;
    target.acknowledgedAt = Date.now();
    target.acknowledgedBy = scrubTelemetryText(actorEmail, 80) || 'admin';
    this.dirty = true;
    void this.saveSnapshot();
    return true;
  }

  acknowledgeAllAlerts(actorEmail: string): number {
    const now = Date.now();
    const who = scrubTelemetryText(actorEmail, 80) || 'admin';
    let count = 0;
    for (const a of this.alerts) {
      if (!a.acknowledgedAt) {
        a.acknowledgedAt = now;
        a.acknowledgedBy = who;
        count += 1;
      }
    }
    if (count > 0) {
      this.dirty = true;
      void this.saveSnapshot();
    }
    return count;
  }

  recordStreamEvent(hostRaw: string, mode: StreamMode, event: StreamEventKind): void {
    const host = scrubTelemetryText(hostRaw.toLowerCase().replace(/^www\./, ''), 80) || 'unknown';
    const key = `${host}::${mode}`;
    let entry = this.streams.get(key);
    if (!entry) {
      if (this.streams.size >= MAX_STREAM_ENTRIES) {
        const oldest = [...this.streams.entries()].sort((a, b) => a[1].lastEventAt - b[1].lastEventAt)[0];
        if (oldest) this.streams.delete(oldest[0]);
      }
      entry = {
        host,
        mode,
        starts: 0,
        firstFrames: 0,
        stalls: 0,
        fatalErrors: 0,
        lastEventAt: Date.now(),
      };
      this.streams.set(key, entry);
    }
    if (event === 'start') entry.starts += 1;
    else if (event === 'first_frame') entry.firstFrames += 1;
    else if (event === 'stall') entry.stalls += 1;
    else if (event === 'fatal_error') entry.fatalErrors += 1;
    entry.lastEventAt = Date.now();
    this.dirty = true;
  }

  recordOutage(input: {
    endpoint: 'server' | 'firebase';
    status: 'slow' | 'offline';
    startedAt: number;
    endedAt: number | null;
    durationMs: number;
    latencyMs: number | null;
  }): void {
    this.outages.push({
      id: `out_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      endpoint: input.endpoint,
      status: input.status,
      startedAt: Math.max(0, Math.floor(input.startedAt)),
      endedAt: input.endedAt !== null ? Math.max(0, Math.floor(input.endedAt)) : null,
      durationMs: Math.max(0, Math.min(86_400_000 * 7, Math.round(input.durationMs))),
      latencyMs:
        typeof input.latencyMs === 'number' && Number.isFinite(input.latencyMs)
          ? Math.max(0, Math.min(120_000, Math.round(input.latencyMs)))
          : null,
    });
    if (this.outages.length > MAX_OUTAGES) {
      this.outages.splice(0, this.outages.length - MAX_OUTAGES);
    }
    this.dirty = true;
  }

  recordPerfSample(input: {
    screen: string;
    deviceType: DeviceClass;
    pageLoadMs?: number;
    inputDelayMs?: number;
    cls?: number;
    longTaskCount?: number;
    ttffMs?: number;
  }): void {
    const screen = scrubTelemetryText(input.screen, 40) || 'studio';
    const key = `${screen}::${input.deviceType}`;
    let bucket = this.perf.get(key);
    if (!bucket) {
      if (this.perf.size >= MAX_PERF_BUCKETS) {
        const oldest = [...this.perf.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
        if (oldest) this.perf.delete(oldest[0]);
      }
      bucket = {
        screen,
        deviceType: input.deviceType,
        pageLoadMs: [],
        inputDelayMs: [],
        cls: [],
        longTaskCount: [],
        ttffMs: [],
        sampleCount: 0,
        updatedAt: Date.now(),
      };
      this.perf.set(key, bucket);
    }
    pushBounded(bucket.pageLoadMs, input.pageLoadMs, MAX_PERF_SAMPLES);
    pushBounded(bucket.inputDelayMs, input.inputDelayMs, MAX_PERF_SAMPLES);
    pushBounded(bucket.cls, input.cls, MAX_PERF_SAMPLES);
    pushBounded(bucket.longTaskCount, input.longTaskCount, MAX_PERF_SAMPLES);
    pushBounded(bucket.ttffMs, input.ttffMs, MAX_PERF_SAMPLES);
    bucket.sampleCount += 1;
    bucket.updatedAt = Date.now();
    this.dirty = true;
  }

  recordFeatureOutcome(feature: FeatureKey, ok: boolean, errorMessage?: string): void {
    let entry = this.features.get(feature);
    if (!entry) {
      entry = { feature, tries: 0, failures: 0, lastFailureAt: null, lastError: '' };
      this.features.set(feature, entry);
    }
    entry.tries += 1;
    if (!ok) {
      entry.failures += 1;
      entry.lastFailureAt = Date.now();
      entry.lastError = scrubTelemetryText(errorMessage || 'Operation failed', 180);
    }
    this.dirty = true;
  }

  getSnapshot() {
    const perfRows: PerfP75Row[] = [...this.perf.values()]
      .map((b) => ({
        screen: b.screen,
        deviceType: b.deviceType,
        sampleCount: b.sampleCount,
        pageLoadP75Ms:
          percentile(b.pageLoadMs, 75) !== null ? Math.round(percentile(b.pageLoadMs, 75)!) : null,
        inputDelayP75Ms:
          percentile(b.inputDelayMs, 75) !== null
            ? Math.round(percentile(b.inputDelayMs, 75)!)
            : null,
        clsP75:
          percentile(b.cls, 75) !== null
            ? Math.round(percentile(b.cls, 75)! * 1000) / 1000
            : null,
        longTaskP75:
          percentile(b.longTaskCount, 75) !== null
            ? Math.round(percentile(b.longTaskCount, 75)!)
            : null,
        ttffP75Ms:
          percentile(b.ttffMs, 75) !== null ? Math.round(percentile(b.ttffMs, 75)!) : null,
        updatedAt: b.updatedAt,
      }))
      .sort((a, b) => b.sampleCount - a.sampleCount);

    return {
      generatedAt: Date.now(),
      crashes: [...this.crashes.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt),
      routes1h: this.getWorstRoutes('1h'),
      routes24h: this.getWorstRoutes('24h'),
      healthHistory: this.healthHistory.slice(-60),
      alerts: [...this.alerts].sort((a, b) => b.createdAt - a.createdAt),
      unacknowledgedAlertCount: this.alerts.filter((a) => !a.acknowledgedAt).length,
      streams: [...this.streams.values()]
        .sort((a, b) => b.fatalErrors - a.fatalErrors || b.lastEventAt - a.lastEventAt)
        .slice(0, 60),
      outages: [...this.outages].sort((a, b) => b.startedAt - a.startedAt).slice(0, 50),
      perf: perfRows,
      features: [...this.features.values()],
    };
  }
}

export const observabilityStore = new ObservabilityStore();
