import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export type MediaTicketPurpose = 'stream' | 'download' | 'encode' | 'hls-relay';

export interface VerifiedMediaUser {
  uid: string;
  email?: string;
  authTime?: number;
}

export interface AuthenticatedMediaRequest extends Request {
  mediaUser?: VerifiedMediaUser;
  mediaTicketSessionBound?: boolean;
}

// Ephemeral in-memory fallback secret when MEDIA_TICKET_SECRET is unset (never hardcoded or committed)
const MEDIA_TICKET_SECRET =
  (process.env.MEDIA_TICKET_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

const TICKET_TTL_BY_PURPOSE: Record<MediaTicketPurpose, number> = {
  stream: 15 * 60 * 1000,
  download: 2 * 60 * 1000,
  encode: 2 * 60 * 1000,
  'hls-relay': 20 * 60 * 1000,
};

// Rolling per-user quotas
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MEDIA_QUOTA_LIMITS = {
  streamRequestsPerHour: 240,
  downloadRequestsPerHour: 30,
  downloadBytesPerDay: 1.5 * 1024 * 1024 * 1024,
  encodeJobsPerHour: 15,
  concurrentEncodesPerUser: 1,
  hlsRelayRequestsPerHour: 1200,
} as const;

interface UserQuotaBucket {
  streamTimestamps: number[];
  downloadTimestamps: number[];
  downloadBytes: Array<{ ts: number; bytes: number }>;
  encodeTimestamps: number[];
  hlsRelayTimestamps: number[];
  activeEncodes: number;
}

const userQuotas = new Map<string, UserQuotaBucket>();

function getQuotaBucket(uid: string): UserQuotaBucket {
  let b = userQuotas.get(uid);
  if (!b) {
    if (userQuotas.size > 5000) {
      // Prune oldest idle entries to bound memory
      const firstKey = userQuotas.keys().next().value;
      if (firstKey) userQuotas.delete(firstKey);
    }
    b = {
      streamTimestamps: [],
      downloadTimestamps: [],
      downloadBytes: [],
      encodeTimestamps: [],
      hlsRelayTimestamps: [],
      activeEncodes: 0,
    };
    userQuotas.set(uid, b);
  }
  const now = Date.now();
  b.streamTimestamps = b.streamTimestamps.filter((t) => now - t < HOUR_MS);
  b.downloadTimestamps = b.downloadTimestamps.filter((t) => now - t < HOUR_MS);
  b.downloadBytes = b.downloadBytes.filter((e) => now - e.ts < DAY_MS);
  b.encodeTimestamps = b.encodeTimestamps.filter((t) => now - t < HOUR_MS);
  b.hlsRelayTimestamps = b.hlsRelayTimestamps.filter((t) => now - t < HOUR_MS);
  return b;
}

export function checkMediaQuota(
  uid: string,
  purpose: MediaTicketPurpose
): { ok: true } | { ok: false; error: string } {
  const b = getQuotaBucket(uid);
  if (purpose === 'stream') {
    if (b.streamTimestamps.length >= MEDIA_QUOTA_LIMITS.streamRequestsPerHour) {
      return {
        ok: false,
        error: `Hourly stream proxy limit reached (${MEDIA_QUOTA_LIMITS.streamRequestsPerHour}/hr). Try again soon.`,
      };
    }
    b.streamTimestamps.push(Date.now());
    return { ok: true };
  }
  if (purpose === 'download') {
    if (b.downloadTimestamps.length >= MEDIA_QUOTA_LIMITS.downloadRequestsPerHour) {
      return {
        ok: false,
        error: `Hourly download proxy limit reached (${MEDIA_QUOTA_LIMITS.downloadRequestsPerHour}/hr). Try again soon.`,
      };
    }
    const usedBytes = b.downloadBytes.reduce((sum, e) => sum + e.bytes, 0);
    if (usedBytes >= MEDIA_QUOTA_LIMITS.downloadBytesPerDay) {
      return {
        ok: false,
        error: 'Daily download proxy bandwidth quota reached (1.5 GB/day).',
      };
    }
    b.downloadTimestamps.push(Date.now());
    return { ok: true };
  }
  if (purpose === 'hls-relay') {
    if (b.hlsRelayTimestamps.length >= MEDIA_QUOTA_LIMITS.hlsRelayRequestsPerHour) {
      return {
        ok: false,
        error: `Hourly HLS relay limit reached (${MEDIA_QUOTA_LIMITS.hlsRelayRequestsPerHour}/hr). Try again soon.`,
      };
    }
    b.hlsRelayTimestamps.push(Date.now());
    return { ok: true };
  }
  // encode
  if (b.activeEncodes >= MEDIA_QUOTA_LIMITS.concurrentEncodesPerUser) {
    return {
      ok: false,
      error: 'Wait for your current clip encode to finish before starting another.',
    };
  }
  if (b.encodeTimestamps.length >= MEDIA_QUOTA_LIMITS.encodeJobsPerHour) {
    return {
      ok: false,
      error: `Hourly clip encoding limit reached (${MEDIA_QUOTA_LIMITS.encodeJobsPerHour}/hr). Try again soon.`,
    };
  }
  return { ok: true };
}

export function recordDownloadBytes(uid: string, bytes: number): void {
  if (!uid || !Number.isFinite(bytes) || bytes <= 0) return;
  const b = getQuotaBucket(uid);
  b.downloadBytes.push({ ts: Date.now(), bytes });
}

export function acquireUserEncodeSlot(uid: string): boolean {
  const check = checkMediaQuota(uid, 'encode');
  if (!check.ok) return false;
  const b = getQuotaBucket(uid);
  b.activeEncodes += 1;
  b.encodeTimestamps.push(Date.now());
  return true;
}

export function releaseUserEncodeSlot(uid: string): void {
  const b = userQuotas.get(uid);
  if (!b) return;
  b.activeEncodes = Math.max(0, b.activeEncodes - 1);
}

export function getUserMediaQuotaSnapshot(uid: string) {
  const b = getQuotaBucket(uid);
  const downloadBytesToday = b.downloadBytes.reduce((sum, e) => sum + e.bytes, 0);
  return {
    streamUsedHour: b.streamTimestamps.length,
    streamLimitHour: MEDIA_QUOTA_LIMITS.streamRequestsPerHour,
    downloadUsedHour: b.downloadTimestamps.length,
    downloadLimitHour: MEDIA_QUOTA_LIMITS.downloadRequestsPerHour,
    downloadMbToday: Math.round((downloadBytesToday / (1024 * 1024)) * 10) / 10,
    downloadLimitMbDay: Math.round(MEDIA_QUOTA_LIMITS.downloadBytesPerDay / (1024 * 1024)),
    encodeUsedHour: b.encodeTimestamps.length,
    encodeLimitHour: MEDIA_QUOTA_LIMITS.encodeJobsPerHour,
    activeEncodes: b.activeEncodes,
  };
}

// Optional domain allowlist/blocklist policy (public hosts allowed by default unless restricted)
function parseDomainListEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^\.+|\.+$/g, ''))
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
}

const envAllowedDomains = parseDomainListEnv(process.env.MEDIA_PROXY_ALLOWED_DOMAINS);
const envBlockedDomains = parseDomainListEnv(process.env.MEDIA_PROXY_BLOCKED_DOMAINS);

let runtimeAllowedDomains: string[] = [];
let runtimeBlockedDomains: string[] = [];

export function sanitizeDomainList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
    if (clean && clean.length <= 160 && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) {
      out.add(clean);
    }
    if (out.size >= 100) break;
  }
  return Array.from(out);
}

export function setRuntimeMediaDomainPolicy(allowed: string[], blocked: string[]): void {
  runtimeAllowedDomains = sanitizeDomainList(allowed);
  runtimeBlockedDomains = sanitizeDomainList(blocked);
}

export function getMediaDomainPolicy() {
  return {
    allowedDomains: envAllowedDomains.length > 0 ? envAllowedDomains : runtimeAllowedDomains,
    blockedDomains: Array.from(new Set([...envBlockedDomains, ...runtimeBlockedDomains])),
    enforcedByEnv: envAllowedDomains.length > 0 || envBlockedDomains.length > 0,
  };
}

function hostMatchesRule(hostname: string, rule: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host === rule || host.endsWith(`.${rule}`);
}

export function checkMediaDomainPolicy(hostname: string): { ok: true } | { ok: false; error: string } {
  const host = (hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) {
    return { ok: false, error: 'Missing media host name.' };
  }
  const policy = getMediaDomainPolicy();
  if (policy.blockedDomains.some((rule) => hostMatchesRule(host, rule))) {
    return { ok: false, error: `Media proxying is restricted for ${host}.` };
  }
  if (
    policy.allowedDomains.length > 0 &&
    !policy.allowedDomains.some((rule) => hostMatchesRule(host, rule))
  ) {
    return { ok: false, error: `Host ${host} is not on the configured media proxy allowlist.` };
  }
  return { ok: true };
}

let firebaseAdminReady = false;

function readProjectIdFromConfig(): string | undefined {
  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (envId) return envId;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
  } catch {
    // Ignore missing config file
  }
  return undefined;
}

function ensureFirebaseAdminAuth() {
  if (!firebaseAdminReady) {
    const projectId = readProjectIdFromConfig();
    if (!projectId) {
      throw new Error('Firebase project configuration is unavailable on the server.');
    }
    if (getApps().length === 0) {
      initializeApp({ projectId });
    }
    firebaseAdminReady = true;
  }
  return getAuth(getApp());
}

export async function verifyBearerIdToken(
  req: Request
): Promise<VerifiedMediaUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 8192) {
    return null;
  }
  try {
    // Signature verification only (checkRevoked omitted — no IAM role needed on Starter Tier)
    const decoded = await ensureFirebaseAdminAuth().verifyIdToken(token);
    if (!decoded?.uid) return null;
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : undefined,
      authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
    };
  } catch {
    return null;
  }
}

export async function requireFirebaseAuth(
  req: AuthenticatedMediaRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await verifyBearerIdToken(req);
  if (!user) {
    res.status(401).json({
      error: 'Sign in to your Velox account to use this server feature.',
    });
    return;
  }
  req.mediaUser = user;
  next();
}

function signTicketPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', MEDIA_TICKET_SECRET)
    .update(payloadB64)
    .digest('base64url');
}

export function issueMediaTicket(
  uid: string,
  targetUrl: string,
  purpose: MediaTicketPurpose = 'stream',
  authTime?: number
): {
  ticket: string;
  expiresAt: number;
  purpose: MediaTicketPurpose;
} {
  const expiresAt = Date.now() + TICKET_TTL_BY_PURPOSE[purpose];
  const payload = JSON.stringify({
    uid,
    url: targetUrl,
    purpose,
    authTime: typeof authTime === 'number' ? authTime : 0,
    exp: expiresAt,
  });
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = signTicketPayload(payloadB64);
  return {
    ticket: `${payloadB64}.${sig}`,
    expiresAt,
    purpose,
  };
}

export function issueMediaStreamTicket(uid: string, targetUrl: string): {
  ticket: string;
  expiresAt: number;
} {
  const issued = issueMediaTicket(uid, targetUrl, 'stream', 0);
  return { ticket: issued.ticket, expiresAt: issued.expiresAt };
}

export function verifyMediaTicket(
  rawTicket: string,
  expectedUrl: string,
  expectedPurpose: MediaTicketPurpose = 'stream'
): VerifiedMediaUser | null {
  if (!rawTicket || typeof rawTicket !== 'string' || rawTicket.length > 4096) {
    return null;
  }
  const parts = rawTicket.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = signTicketPayload(payloadB64);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      url?: unknown;
      purpose?: unknown;
      authTime?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.uid !== 'string' ||
      !decoded.uid ||
      typeof decoded.url !== 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    const ticketPurpose = typeof decoded.purpose === 'string' ? decoded.purpose : 'stream';
    if (ticketPurpose !== expectedPurpose) {
      return null;
    }
    if (decoded.url !== expectedUrl) {
      return null;
    }
    return {
      uid: decoded.uid,
      authTime: typeof decoded.authTime === 'number' && decoded.authTime > 0 ? decoded.authTime : undefined,
    };
  } catch {
    return null;
  }
}

export function verifyMediaStreamTicket(
  rawTicket: string,
  expectedUrl: string
): VerifiedMediaUser | null {
  return verifyMediaTicket(rawTicket, expectedUrl, 'stream');
}

export function createRequireMediaAuthOrTicket(purpose: MediaTicketPurpose) {
  return async (
    req: AuthenticatedMediaRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const bearerUser = await verifyBearerIdToken(req);
    const rawUrl =
      purpose === 'encode'
        ? 'encode-clip'
        : typeof req.query.url === 'string'
          ? req.query.url
          : '';
    const rawTicket =
      (typeof req.query.ticket === 'string' ? req.query.ticket : '') ||
      (typeof req.headers['x-velox-media-ticket'] === 'string'
        ? req.headers['x-velox-media-ticket']
        : '');

    if (purpose === 'download' || purpose === 'encode') {
      // Require both a valid signed-in session AND a matching short-lived ticket when provided;
      // if ticket is sent, verify it matches the current session uid & auth_time.
      if (!bearerUser) {
        res.status(401).json({
          error: 'Sign in to your Velox account to use this server feature.',
        });
        return;
      }
      if (rawTicket) {
        const ticketUser = verifyMediaTicket(rawTicket, rawUrl, purpose);
        if (
          !ticketUser ||
          ticketUser.uid !== bearerUser.uid ||
          (ticketUser.authTime && bearerUser.authTime && ticketUser.authTime !== bearerUser.authTime)
        ) {
          res.status(401).json({
            error: 'Media request token expired or does not match your current session.',
          });
          return;
        }
        req.mediaTicketSessionBound = true;
      }
      req.mediaUser = bearerUser;
      next();
      return;
    }

    // Stream requests allow either Bearer ID token or short-lived URL-scoped ticket (for <video>/HLS tags)
    if (bearerUser) {
      if (rawTicket) {
        const ticketUser = verifyMediaTicket(rawTicket, rawUrl, 'stream');
        if (
          !ticketUser ||
          ticketUser.uid !== bearerUser.uid ||
          (ticketUser.authTime && bearerUser.authTime && ticketUser.authTime !== bearerUser.authTime)
        ) {
          res.status(401).json({
            error: 'Stream ticket expired or does not match your current session.',
          });
          return;
        }
        req.mediaTicketSessionBound = true;
      }
      req.mediaUser = bearerUser;
      next();
      return;
    }
    if (rawUrl && rawTicket) {
      const ticketUser = verifyMediaTicket(rawTicket, rawUrl, 'stream');
      if (ticketUser) {
        req.mediaUser = ticketUser;
        req.mediaTicketSessionBound = true;
        next();
        return;
      }
    }
    res.status(401).json({
      error: 'Sign in to your Velox account to use server stream proxying.',
    });
  };
}

export const requireFirebaseAuthOrMediaTicket = createRequireMediaAuthOrTicket('stream');
