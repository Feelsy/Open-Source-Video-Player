import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  ApiLiveChatQuerySchema,
  ApiUrlPayloadSchema,
  ApiVideoDetailsQuerySchema,
  ApiYouTubeChaptersQuerySchema,
  hasControlChars,
  LocalShareCodeSchema,
  LocalShareCreatePayloadSchema,
  sanitizePlainText,
  stripDangerousKeys,
} from './src/utils/runtimeValidation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const MAX_PROXY_DOWNLOAD_BYTES = 250 * 1024 * 1024;
const MAX_MEDIA_ENCODE_BYTES = 120 * 1024 * 1024;
const MAX_MEDIA_PROBE_BYTES = 20 * 1024 * 1024;
const MAX_CONCURRENT_MEDIA_JOBS = 2;
const ALLOWED_PROXY_MIME_PREFIXES = [
  'video/',
  'audio/',
  'application/octet-stream',
  'binary/octet-stream',
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'application/mp4',
  'application/ogg',
];

const MEDIA_QUALITY_SPECS = {
  compact: { crfH264: '28', crfVp9: '36', audioKbps: '96k', maxDim: 854 },
  balanced: { crfH264: '23', crfVp9: '32', audioKbps: '128k', maxDim: 1280 },
  high: { crfH264: '19', crfVp9: '27', audioKbps: '192k', maxDim: 1920 },
} as const;

let activeMediaJobs = 0;

interface MediaCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  encoders: {
    h264: boolean;
    vp9: boolean;
    aac: boolean;
    opus: boolean;
  };
  maxInputBytes: number;
}

let cachedMediaCapabilities: MediaCapabilities | null = null;

interface TrackedMediaJob {
  id: string;
  kind: 'probe' | 'encode';
  status: 'running' | 'completed' | 'failed';
  detail: string;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
}

const MAX_RECENT_MEDIA_JOBS = 20;
const recentMediaJobs: TrackedMediaJob[] = [];

function startTrackedMediaJob(kind: 'probe' | 'encode', detail: string): TrackedMediaJob {
  const job: TrackedMediaJob = {
    id: `${kind}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    kind,
    status: 'running',
    detail: sanitizePlainText(detail, 120) || kind,
    startedAt: Date.now(),
  };
  recentMediaJobs.unshift(job);
  if (recentMediaJobs.length > MAX_RECENT_MEDIA_JOBS) {
    recentMediaJobs.length = MAX_RECENT_MEDIA_JOBS;
  }
  return job;
}

function finishTrackedMediaJob(job: TrackedMediaJob, status: 'completed' | 'failed'): void {
  job.status = status;
  job.finishedAt = Date.now();
  job.durationMs = Math.max(0, job.finishedAt - job.startedAt);
}

type ServerStaffRole = 'owner' | 'admin' | 'moderator' | 'viewer';
const BOOTSTRAPPED_OWNER_EMAIL = 'thekinggb12@gmail.com';

interface FirebasePublicConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedFirebaseConfig: FirebasePublicConfig | null = null;
async function loadServerFirebaseConfig(): Promise<FirebasePublicConfig | null> {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  try {
    const raw = await fs.readFile(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebasePublicConfig>;
    if (typeof parsed.projectId === 'string' && parsed.projectId.length > 0) {
      cachedFirebaseConfig = {
        projectId: parsed.projectId,
        firestoreDatabaseId:
          typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.length > 0
            ? parsed.firestoreDatabaseId
            : '(default)',
      };
      return cachedFirebaseConfig;
    }
  } catch {
    // Missing config
  }
  return null;
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedGoogleCerts && now < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase public signing certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedGoogleCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

interface VerifiedTokenClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<VerifiedTokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed bearer token.');
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid token algorithm.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const pem = certs[header.kid];
  if (!pem) {
    throw new Error('Unknown token signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = base64UrlToBuffer(signatureB64);
  if (!verifier.verify(pem, sigBuf)) {
    throw new Error('Invalid token signature.');
  }

  const claims = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer.');
  }
  if (claims.aud !== projectId) {
    throw new Error('Invalid token audience.');
  }
  if (typeof claims.sub !== 'string' || claims.sub.length < 1 || claims.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at time.');
  }
  if (typeof claims.email !== 'string' || claims.email_verified !== true) {
    throw new Error('Verified email required.');
  }

  return {
    uid: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
  };
}

async function resolveAdminCallerRole(
  req: Request
): Promise<{ uid: string; email: string; role: ServerStaffRole } | { status: number; error: string }> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    return { status: 401, error: 'Missing Authorization bearer token.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    return { status: 401, error: 'Invalid Authorization token.' };
  }

  const fbConfig = await loadServerFirebaseConfig();
  if (!fbConfig) {
    return { status: 503, error: 'Firebase configuration unavailable on server.' };
  }

  let claims: VerifiedTokenClaims;
  try {
    claims = await verifyFirebaseIdToken(token, fbConfig.projectId);
  } catch (err) {
    return {
      status: 401,
      error: err instanceof Error ? err.message : 'Unable to verify sign-in token.',
    };
  }

  if (claims.email === BOOTSTRAPPED_OWNER_EMAIL) {
    return { uid: claims.uid, email: claims.email, role: 'owner' };
  }

  const envAdmins = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (envAdmins.includes(claims.email)) {
    return { uid: claims.uid, email: claims.email, role: 'admin' };
  }

  // Zero-IAM role verification: read the caller's own profile via Firestore REST with their own token
  const dbId = fbConfig.firestoreDatabaseId || '(default)';
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(claims.uid)}`;

  try {
    const profileRes = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!profileRes.ok) {
      return { status: 403, error: 'Admin panel access required.' };
    }
    const docJson = (await profileRes.json()) as {
      fields?: {
        role?: { stringValue?: string };
        status?: { stringValue?: string };
      };
    };
    const statusVal = docJson.fields?.status?.stringValue;
    const roleVal = docJson.fields?.role?.stringValue;
    if (
      statusVal === 'active' &&
      (roleVal === 'owner' || roleVal === 'admin' || roleVal === 'moderator' || roleVal === 'viewer')
    ) {
      return { uid: claims.uid, email: claims.email, role: roleVal };
    }
    return { status: 403, error: 'Admin panel access required.' };
  } catch {
    return { status: 403, error: 'Unable to verify account role permissions.' };
  }
}

async function buildAdminHealthSnapshot(callerRole: ServerStaffRole, forceReprobe = false) {
  if (forceReprobe) {
    cachedMediaCapabilities = null;
  }
  const caps = await detectMediaCapabilities();
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const memUsage = process.memoryUsage();
  const load = os.loadavg();
  const now = Date.now();
  let activeShares = 0;
  for (const [, v] of localShareStore.entries()) {
    if (v.expiresAt > now) activeShares += 1;
  }

  return {
    status: caps.ffmpegAvailable && caps.ffprobeAvailable ? 'healthy' : 'degraded',
    checkedAt: now,
    uptimeSec: Math.floor(process.uptime()),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpuCount: Math.max(1, os.cpus().length),
    loadAvg: [
      Math.round((load[0] || 0) * 100) / 100,
      Math.round((load[1] || 0) * 100) / 100,
      Math.round((load[2] || 0) * 100) / 100,
    ] as [number, number, number],
    memory: {
      totalBytes,
      freeBytes,
      usedBytes: Math.max(0, totalBytes - freeBytes),
      rssBytes: memUsage.rss,
      heapUsedBytes: memUsage.heapUsed,
    },
    media: {
      ffmpegAvailable: caps.ffmpegAvailable,
      ffprobeAvailable: caps.ffprobeAvailable,
      encoders: caps.encoders,
      activeJobs: activeMediaJobs,
      maxConcurrentJobs: MAX_CONCURRENT_MEDIA_JOBS,
      maxInputBytes: caps.maxInputBytes,
      recentJobs: recentMediaJobs.map((j) => ({ ...j })),
    },
    shares: {
      activeCount: activeShares,
      maxCapacity: MAX_LOCAL_SHARES,
    },
    callerRole,
  };
}

function runProcess(
  bin: string,
  args: string[],
  timeoutMs: number,
  maxOutputBytes = 2 * 1024 * 1024
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.byteLength;
      if (outBytes <= maxOutputBytes) outChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      errBytes += chunk.byteLength;
      if (errBytes <= 256 * 1024) errChunks.push(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`${bin} timed out.`));
        return;
      }
      resolve({
        code,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
  });
}

async function detectMediaCapabilities(): Promise<MediaCapabilities> {
  if (cachedMediaCapabilities) return cachedMediaCapabilities;
  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  const encoders = { h264: false, vp9: false, aac: false, opus: false };

  try {
    const res = await runProcess('ffmpeg', ['-hide_banner', '-encoders'], 6_000, 1024 * 1024);
    if (res.code === 0) {
      ffmpegAvailable = true;
      const text = res.stdout;
      encoders.h264 = /\blibx264\b/.test(text);
      encoders.vp9 = /\blibvpx-vp9\b/.test(text);
      encoders.aac = /\baac\b/.test(text);
      encoders.opus = /\blibopus\b/.test(text);
    }
  } catch {
    ffmpegAvailable = false;
  }

  try {
    const res = await runProcess('ffprobe', ['-version'], 5_000, 64 * 1024);
    ffprobeAvailable = res.code === 0;
  } catch {
    ffprobeAvailable = false;
  }

  cachedMediaCapabilities = {
    ffmpegAvailable,
    ffprobeAvailable,
    encoders,
    maxInputBytes: MAX_MEDIA_ENCODE_BYTES,
  };
  return cachedMediaCapabilities;
}

function buildAtempoFilterChain(speed: number): string[] {
  let rem = Math.max(0.25, Math.min(4, speed));
  if (Math.abs(rem - 1) < 0.01) return [];
  const filters: string[] = [];
  while (rem > 2.0) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1) >= 0.01) {
    filters.push(`atempo=${rem.toFixed(4)}`);
  }
  return filters;
}

function parseFrameRate(raw?: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

async function probeLocalFileWithFfprobe(filePath: string) {
  const res = await runProcess(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    15_000,
    512 * 1024
  );
  if (res.code !== 0) {
    throw new Error('Could not parse media container metadata.');
  }
  const raw = JSON.parse(res.stdout) as {
    format?: { format_name?: string; duration?: string; size?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      pix_fmt?: string;
      channels?: number;
      sample_rate?: string;
      channel_layout?: string;
    }>;
  };
  const streams = Array.isArray(raw.streams) ? raw.streams : [];
  const vStream = streams.find((s) => s.codec_type === 'video');
  const aStream = streams.find((s) => s.codec_type === 'audio');
  const dur = raw.format?.duration ? Number(raw.format.duration) : NaN;
  const sz = raw.format?.size ? Number(raw.format.size) : NaN;
  const br = raw.format?.bit_rate ? Number(raw.format.bit_rate) : NaN;
  return {
    formatName: String(raw.format?.format_name || 'unknown'),
    durationSec: Number.isFinite(dur) ? Math.round(dur * 100) / 100 : null,
    sizeBytes: Number.isFinite(sz) ? sz : null,
    bitRate: Number.isFinite(br) ? br : null,
    ...(vStream
      ? {
          video: {
            codec: String(vStream.codec_name || 'unknown'),
            width: Number(vStream.width || 0),
            height: Number(vStream.height || 0),
            fps: parseFrameRate(vStream.avg_frame_rate || vStream.r_frame_rate),
            pixelFormat: vStream.pix_fmt ? String(vStream.pix_fmt) : undefined,
          },
        }
      : {}),
    ...(aStream
      ? {
          audio: {
            codec: String(aStream.codec_name || 'unknown'),
            channels: Number(aStream.channels || 0),
            sampleRate: aStream.sample_rate ? Number(aStream.sample_rate) : null,
            channelLayout: aStream.channel_layout ? String(aStream.channel_layout) : undefined,
          },
        }
      : {}),
  };
}

function normalizeSingleByteRange(rawRange: unknown): string | null {
  if (typeof rawRange !== 'string') return null;
  const trimmed = rawRange.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;
  if (startStr && endStr && Number(startStr) > Number(endStr)) return null;
  return `bytes=${startStr}-${endStr}`;
}

async function pipeUpstreamMediaStream(
  upstream: globalThis.Response,
  req: Request,
  res: Response,
  options: { rawMime: string; maxBytes: number; allowPartial: boolean }
): Promise<void> {
  if (options.allowPartial && upstream.status === 206) {
    res.status(206);
  } else {
    res.status(200);
  }
  res.setHeader('Content-Type', options.rawMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');

  const contentLen = upstream.headers.get('content-length');
  if (contentLen && /^\d+$/.test(contentLen)) {
    res.setHeader('Content-Length', contentLen);
  }
  const contentRange = upstream.headers.get('content-range');
  if (contentRange && /^bytes\s+\d+-\d+\/(\d+|\*)$/i.test(contentRange)) {
    res.setHeader('Content-Range', contentRange);
  }
  const etag = upstream.headers.get('etag');
  if (etag && etag.length < 160 && !hasControlChars(etag)) {
    res.setHeader('ETag', etag);
  }
  const lastModified = upstream.headers.get('last-modified');
  if (lastModified && lastModified.length < 80 && !hasControlChars(lastModified)) {
    res.setHeader('Last-Modified', lastModified);
  }

  if (!upstream.body) {
    res.end();
    return;
  }

  const reader = upstream.body.getReader();
  let aborted = false;
  let streamedBytes = 0;
  let chunkTimeout: ReturnType<typeof setTimeout> | undefined;

  const cleanupAbort = () => {
    aborted = true;
    if (chunkTimeout) clearTimeout(chunkTimeout);
    reader.cancel().catch(() => {});
  };

  const onResClose = () => {
    if (!res.writableEnded) {
      cleanupAbort();
    }
  };

  res.once('close', onResClose);

  try {
    while (!aborted) {
      if (chunkTimeout) clearTimeout(chunkTimeout);
      chunkTimeout = setTimeout(() => {
        aborted = true;
        reader.cancel().catch(() => {});
      }, 20_000);

      const { done, value } = await reader.read();
      if (chunkTimeout) clearTimeout(chunkTimeout);
      if (done || aborted) break;
      if (!value) continue;

      streamedBytes += value.byteLength;
      if (streamedBytes > options.maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }

      if (!res.write(value) && !aborted) {
        await new Promise<void>((resolve) => {
          const onDone = () => {
            res.off('drain', onDone);
            res.off('close', onDone);
            resolve();
          };
          res.once('drain', onDone);
          res.once('close', onDone);
        });
      }
    }
  } finally {
    if (chunkTimeout) clearTimeout(chunkTimeout);
    res.off('close', onResClose);
    reader.releaseLock();
  }

  if (!res.writableEnded) {
    res.end();
  }
}

function isPrivateOrBlockedIP(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower.startsWith('::ffff:')) {
      const v4Part = lower.slice('::ffff:'.length);
      if (net.isIPv4(v4Part)) {
        return isPrivateOrBlockedIP(v4Part);
      }
      return true;
    }
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048 || hasControlChars(rawUrl)) {
    throw new Error('Provide a valid HTTP or HTTPS link.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS links are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not permitted.');
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host =
    rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or private hostnames are not permitted.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIP(host)) {
      throw new Error('Private IP addresses are not permitted.');
    }
    return parsed;
  }

  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  const records = await Promise.race([
    dns.lookup(host, { all: true }),
    new Promise<never>((_, reject) => {
      dnsTimer = setTimeout(() => reject(new Error('DNS lookup timed out.')), 4000);
    }),
  ]).finally(() => {
    if (dnsTimer) clearTimeout(dnsTimer);
  });

  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname.');
  }
  for (const rec of records) {
    if (isPrivateOrBlockedIP(rec.address)) {
      throw new Error('Target resolves to a restricted network address.');
    }
  }

  return parsed;
}

async function safePublicFetch(
  initialUrl: string,
  opts: {
    method?: 'GET' | 'HEAD';
    timeoutMs: number;
    maxRedirects?: number;
    headers?: Record<string, string>;
  }
): Promise<{ response: globalThis.Response; finalUrl: URL }> {
  const maxRedirects = opts.maxRedirects ?? 3;
  let currentUrl = await validatePublicHttpUrl(initialUrl);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

    let response: globalThis.Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: opts.method || 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: opts.headers,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {
        // Ignore cancel failure
      }
      if (!location || hop === maxRedirects) {
        throw new Error('Too many or invalid redirects from remote server.');
      }
      const nextTarget = new URL(location, currentUrl).toString();
      currentUrl = await validatePublicHttpUrl(nextTarget);
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Unable to reach target URL safely.');
}

async function readResponseTextWithLimit(
  response: globalThis.Response,
  maxBytes: number,
  timeoutMs = 8000
): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timedOut = false;

  const deadlineTimer = setTimeout(() => {
    timedOut = true;
    reader.cancel().catch(() => {});
  }, timeoutMs);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) {
        throw new Error('Upstream response body timed out.');
      }
      if (done) break;
      if (!value) continue;

      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }

      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      } else {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    clearTimeout(deadlineTimer);
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createSlidingWindowLimiter(opts: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, RateBucket>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets.entries()) {
      if (now >= b.resetAt) {
        buckets.delete(k);
      }
    }
  }, opts.windowMs);
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${opts.keyPrefix}:${clientIp}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      res.setHeader('RateLimit-Limit', String(opts.maxRequests));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.maxRequests - 1)));
      next();
      return;
    }

    if (existing.count >= opts.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.setHeader('RateLimit-Limit', String(opts.maxRequests));
      res.setHeader('RateLimit-Remaining', '0');
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }

    existing.count += 1;
    res.setHeader('RateLimit-Limit', String(opts.maxRequests));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.maxRequests - existing.count)));
    next();
  };
}

function decodeHtmlAttr(val: string): string {
  return val
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function resolveCandidateUrl(candidate: string, baseUrl: string): string | null {
  try {
    const resolved = new URL(decodeHtmlAttr(candidate), baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    if (resolved.username || resolved.password) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function isAdStreamCandidate(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const adHosts = [
      'doubleclick.net',
      'googlesyndication.com',
      'googleadservices.com',
      'imasdk.googleapis.com',
      'dai.google.com',
      'amazon-adsystem.com',
      'adnxs.com',
      'rubiconproject.com',
      'pubmatic.com',
      'openx.net',
      'criteo.com',
      'taboola.com',
      'outbrain.com',
      'fwmrm.net',
      'innovid.com',
      'spotxchange.com',
      'springserve.com',
      'teads.tv',
      'moatads.com',
      'adsrvr.org',
    ];
    if (adHosts.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    return /\/(vast|vpaid|preroll|midroll|postroll|adtag|pagead|adserve|adserver)(\/|\?|\.|$)/i.test(
      parsed.pathname
    );
  } catch {
    return false;
  }
}

type ExtractedServerMedia =
  | { kind: 'youtube'; videoId: string; originalUrl: string; title: string }
  | { kind: 'vimeo'; videoId: string; originalUrl: string; title: string }
  | { kind: 'twitch'; channel: string; originalUrl: string; title: string }
  | { kind: 'hls' | 'direct'; streamUrl: string; title: string };

function classifyEmbedUrlServer(
  rawUrl: string,
  title: string
): ExtractedServerMedia | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      if (id && /^[a-zA-Z0-9_-]{6,15}$/.test(id)) {
        return { kind: 'youtube', videoId: id, originalUrl: `https://www.youtube.com/watch?v=${id}`, title };
      }
    }
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        if (v && /^[a-zA-Z0-9_-]{6,15}$/.test(v)) {
          return { kind: 'youtube', videoId: v, originalUrl: `https://www.youtube.com/watch?v=${v}`, title };
        }
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        if (/^[a-zA-Z0-9_-]{6,15}$/.test(parts[1])) {
          return {
            kind: 'youtube',
            videoId: parts[1],
            originalUrl: `https://www.youtube.com/watch?v=${parts[1]}`,
            title,
          };
        }
      }
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const m = parsed.pathname.match(/\/(?:video\/)?(\d{5,15})/);
      if (m) {
        return { kind: 'vimeo', videoId: m[1], originalUrl: `https://vimeo.com/${m[1]}`, title };
      }
    }
    if (host === 'player.twitch.tv') {
      const ch = parsed.searchParams.get('channel')?.toLowerCase();
      if (ch && /^[a-z0-9_]{3,25}$/.test(ch)) {
        return { kind: 'twitch', channel: ch, originalUrl: `https://www.twitch.tv/${ch}`, title };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function unwrapSearchRedirectServer(rawUrl: string, depth = 0): string {
  if (depth > 3) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (
      host === 'duckduckgo.com' ||
      host === 'html.duckduckgo.com' ||
      host === 'lite.duckduckgo.com' ||
      host === 'duck.com'
    ) {
      let candidate =
        parsed.searchParams.get('uddg') ||
        parsed.searchParams.get('iai') ||
        parsed.searchParams.get('u') ||
        parsed.searchParams.get('v') ||
        parsed.searchParams.get('url') ||
        parsed.searchParams.get('target') ||
        parsed.searchParams.get('r') ||
        parsed.searchParams.get('ru') ||
        '';
      if (!candidate && parsed.hash && /^#https?:\/\//i.test(parsed.hash)) {
        candidate = parsed.hash.slice(1);
      }
      if (candidate) {
        for (let i = 0; i < 2; i += 1) {
          if (!/%[0-9a-fA-F]{2}/.test(candidate)) break;
          try {
            const next = decodeURIComponent(candidate);
            if (next === candidate) break;
            candidate = next;
          } catch {
            break;
          }
        }
        if (/^https?:\/\//i.test(candidate)) {
          return unwrapSearchRedirectServer(candidate, depth + 1);
        }
      }
    }
  } catch {
    // Keep original URL on parse failure
  }
  return rawUrl;
}

function extractMediaFromHtml(
  html: string,
  baseUrl: string
): ExtractedServerMedia | null {
  const titleMatch = html.match(/<title[^>]*>([^<]{1,160})<\/title>/i);
  const title = titleMatch ? decodeHtmlAttr(titleMatch[1]) : new URL(baseUrl).hostname;

  const directStreamPatterns: RegExp[] = [
    /<meta[^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["']/gi,
    /<(?:video|source)[^>]+src=["']([^"']+)["']/gi,
    /"contentUrl"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
    /["'](https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4|webm|mov|m4v)(?:\?[^"'\s<>]*)?)["']/gi,
  ];

  let embedFallback: ExtractedServerMedia | null = null;

  for (const regex of directStreamPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const rawCandidate = match[1].replace(/\\\//g, '/');
      const candidate = resolveCandidateUrl(rawCandidate, baseUrl);
      if (!candidate || isAdStreamCandidate(candidate)) continue;

      const embedHit = classifyEmbedUrlServer(candidate, title);
      if (embedHit) {
        if (!embedFallback) embedFallback = embedHit;
        continue;
      }

      const lower = candidate.toLowerCase();
      if (lower.includes('.m3u8')) {
        return { streamUrl: candidate, kind: 'hls', title };
      }
      if (
        /\.(?:mp4|webm|mov|m4v|ogv|ogg|mp3|m4a|wav|aac)(?:\?|$)/i.test(lower)
      ) {
        return { streamUrl: candidate, kind: 'direct', title };
      }
    }
  }

  if (embedFallback) return embedFallback;

  const embedPatterns: RegExp[] = [
    /<meta[^>]+(?:property|name)=["']twitter:player["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:player["']/gi,
    /<iframe[^>]+src=["']([^"']+)["']/gi,
    /"embedUrl"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
    /(https?:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/[a-zA-Z0-9_-]{6,15}|player\.vimeo\.com\/video\/\d{5,15}|player\.twitch\.tv\/\?[^"'\s<>]*channel=[a-zA-Z0-9_]{3,25}))/gi,
  ];

  for (const regex of embedPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const rawCandidate = match[1].replace(/\\\//g, '/');
      const candidate = resolveCandidateUrl(rawCandidate, baseUrl);
      if (!candidate) continue;
      const embedHit = classifyEmbedUrlServer(candidate, title);
      if (embedHit) return embedHit;
    }
  }

  // Unwrap DuckDuckGo redirect links if the fetched page was a redirect interstitial
  const ddgParamMatch = html.match(/(?:uddg|iai)=(https?%3A%2F%2F[^"'&\s<>]+)/i);
  if (ddgParamMatch) {
    const unwrapped = unwrapSearchRedirectServer(`https://duckduckgo.com/l/?uddg=${ddgParamMatch[1]}`);
    const embedHit = classifyEmbedUrlServer(unwrapped, title);
    if (embedHit) return embedHit;
  }

  return null;
}

function parseServerTimestampSec(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const sec = Number(m[3]);
  if (Number.isNaN(h) || Number.isNaN(min) || Number.isNaN(sec) || sec >= 60) return null;
  return h * 3600 + min * 60 + sec;
}

function extractBalancedJsonObject(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const braceStart = html.indexOf('{', idx + marker.length);
  if (braceStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = braceStart; i < html.length && i - braceStart < 4_000_000; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return stripDangerousKeys(JSON.parse(html.slice(braceStart, i + 1)));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractMacroMarkersFromNode(
  node: unknown,
  found: Array<{ title: string; startSec: number }>
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      extractMacroMarkersFromNode(item, found);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  const renderer = record.macroMarkersListItemRenderer as Record<string, unknown> | undefined;
  if (renderer) {
    const titleObj = renderer.title as { simpleText?: string; runs?: Array<{ text?: string }> } | undefined;
    const title =
      titleObj?.simpleText ||
      (titleObj?.runs ? titleObj.runs.map((r) => r.text || '').join('') : '') ||
      '';

    const timeObj = renderer.timeDescription as
      | { simpleText?: string; runs?: Array<{ text?: string }> }
      | undefined;
    const timeText =
      timeObj?.simpleText ||
      (timeObj?.runs ? timeObj.runs.map((r) => r.text || '').join('') : '') ||
      '';

    let startSec = parseServerTimestampSec(timeText);
    if (startSec === null) {
      const tap = renderer.onTap as
        | { innertubeCommand?: { watchEndpoint?: { startTimeSeconds?: number } } }
        | undefined;
      const rawSec = tap?.innertubeCommand?.watchEndpoint?.startTimeSeconds;
      if (typeof rawSec === 'number' && Number.isFinite(rawSec)) {
        startSec = Math.floor(rawSec);
      }
    }

    if (title.trim() && startSec !== null) {
      found.push({ title: title.trim(), startSec });
    }
    return;
  }

  for (const val of Object.values(record)) {
    if (val && typeof val === 'object') {
      extractMacroMarkersFromNode(val, found);
    }
  }
}

function extractChaptersFromYouTubeHtml(html: string): {
  chapters: Array<{ title: string; startSec: number }>;
  isAutoGenerated: boolean;
  durationSec?: number;
} {
  let durationSec: number | undefined;
  const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as
    | { videoDetails?: { lengthSeconds?: string; shortDescription?: string } }
    | null;
  if (playerResp?.videoDetails?.lengthSeconds) {
    const parsedDur = Number(playerResp.videoDetails.lengthSeconds);
    if (Number.isFinite(parsedDur) && parsedDur > 0) {
      durationSec = parsedDur;
    }
  }

  const initialData = extractBalancedJsonObject(html, 'ytInitialData =') as
    | { engagementPanels?: Array<{ engagementPanelSectionListRenderer?: Record<string, unknown> }> }
    | null;

  if (initialData?.engagementPanels) {
    for (const panel of initialData.engagementPanels) {
      const section = panel.engagementPanelSectionListRenderer;
      if (!section) continue;
      const panelId = String(section.panelIdentifier || '');
      if (panelId.includes('macro-markers') || panelId.includes('chapters')) {
        const chapters: Array<{ title: string; startSec: number }> = [];
        extractMacroMarkersFromNode(section, chapters);
        if (chapters.length > 0) {
          const serialized = JSON.stringify(section).toLowerCase();
          const isAuto =
            panelId.includes('auto-chapters') ||
            serialized.includes('auto-generated') ||
            serialized.includes('autogenerated') ||
            serialized.includes('chaptersautogenerated');
          return { chapters, isAutoGenerated: isAuto, durationSec };
        }
      }
    }
  }

  // Fallback: parse creator timestamps from shortDescription
  const desc = playerResp?.videoDetails?.shortDescription;
  if (desc) {
    const chapters: Array<{ title: string; startSec: number }> = [];
    for (const line of desc.split(/\r?\n/)) {
      const m = line
        .trim()
        .match(/^(?:[-*•]\s*)?[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—:|]?\s+(.+)$/);
      if (m) {
        const startSec = parseServerTimestampSec(m[1]);
        const title = m[2].replace(/^[-–—:|]\s*/, '').trim();
        if (startSec !== null && title) {
          chapters.push({ startSec, title });
        }
      }
    }
    if (chapters.length >= 2) {
      return { chapters, isAutoGenerated: false, durationSec };
    }
  }

  return { chapters: [], isAutoGenerated: false, durationSec };
}

function getTextFromRuns(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { simpleText?: string; runs?: Array<{ text?: string }>; content?: string };
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (typeof obj.content === 'string') return obj.content.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (typeof r?.text === 'string' ? r.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function computeRelativeAge(isoDate?: string | null): string {
  if (!isoDate) return '';
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  const years = Math.floor(diffSec / (365.25 * 24 * 3600));
  if (years >= 1) return years === 1 ? '1 year ago' : `${years} years ago`;
  const months = Math.floor(diffSec / (30.44 * 24 * 3600));
  if (months >= 1) return months === 1 ? '1 month ago' : `${months} months ago`;
  const days = Math.floor(diffSec / (24 * 3600));
  if (days >= 1) return days === 1 ? '1 day ago' : `${days} days ago`;
  const hours = Math.floor(diffSec / 3600);
  if (hours >= 1) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins >= 1) return mins === 1 ? '1 minute ago' : `${mins} minutes ago`;
  return 'Just now';
}

function formatCompactServerNumber(num: number): string {
  if (!Number.isFinite(num) || num < 0) return '0';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(num));
}

function pickBestThumb(thumbnails?: Array<{ url?: string; width?: number }>): string | undefined {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) return undefined;
  const sorted = [...thumbnails]
    .filter((t) => typeof t?.url === 'string' && /^https?:\/\//i.test(t.url))
    .sort((a, b) => (b.width || 0) - (a.width || 0));
  return sorted[0]?.url;
}

function extractYouTubeIdFromUrl(safeUrl: URL): string | null {
  const host = safeUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const seg = safeUrl.pathname.split('/').filter(Boolean)[0];
    if (seg && /^[A-Za-z0-9_-]{11}$/.test(seg)) return seg;
    return null;
  }
  if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    const vParam = safeUrl.searchParams.get('v');
    if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
    const parts = safeUrl.pathname.split('/').filter(Boolean);
    if (
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')
    ) {
      return parts[1];
    }
  }
  return null;
}

function findObjectByKey(node: unknown, targetKey: string, depth = 0): unknown | null {
  if (depth > 12 || !node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findObjectByKey(item, targetKey, depth + 1);
      if (hit !== null) return hit;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  if (targetKey in rec && rec[targetKey] && typeof rec[targetKey] === 'object') {
    return rec[targetKey];
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      const hit = findObjectByKey(val, targetKey, depth + 1);
      if (hit !== null) return hit;
    }
  }
  return null;
}

interface ParsedYouTubeDetails {
  videoId: string;
  title: string;
  description: string;
  channelName: string;
  channelUrl?: string;
  channelAvatarUrl?: string;
  subscriberCountText?: string;
  viewCount: number | null;
  viewCountText?: string;
  publishDate: string | null;
  uploadDate: string | null;
  relativeAgeText: string;
  durationSec: number | null;
  category?: string;
  keywords: string[];
  isLive: boolean;
  isFamilySafe?: boolean;
  thumbnailUrl: string;
  endScreenElements: Array<{
    id: string;
    style: 'VIDEO' | 'CHANNEL' | 'PLAYLIST' | 'WEBSITE' | 'OTHER';
    title: string;
    subtitle?: string;
    thumbnailUrl?: string;
    videoId?: string;
    targetUrl?: string;
    startMs: number;
    endMs: number;
    left: number;
    top: number;
    width: number;
    aspectRatio?: number;
  }>;
  recommendations: Array<{
    id: string;
    url: string;
    title: string;
    channelTitle: string;
    thumbnailUrl?: string;
    durationLabel?: string;
    viewCountText?: string;
    publishedTimeText?: string;
    source: 'youtube-related' | 'endscreen';
    videoId?: string;
  }>;
  extraFacts: Array<{ label: string; value: string }>;
}

function extractYouTubeRichDetails(html: string, videoId: string): ParsedYouTubeDetails {
  const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as Record<
    string,
    unknown
  > | null;
  const initialData = extractBalancedJsonObject(html, 'ytInitialData =') as Record<
    string,
    unknown
  > | null;

  const videoDetails = (playerResp?.videoDetails || {}) as {
    title?: string;
    shortDescription?: string;
    author?: string;
    channelId?: string;
    viewCount?: string;
    lengthSeconds?: string;
    keywords?: string[];
    isLiveContent?: boolean;
    thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
  };

  const micro = (
    (playerResp?.microformat as { playerMicroformatRenderer?: Record<string, unknown> } | undefined)
      ?.playerMicroformatRenderer || {}
  ) as {
    publishDate?: string;
    uploadDate?: string;
    category?: string;
    isFamilySafe?: boolean;
    ownerChannelName?: string;
    ownerProfileUrl?: string;
    viewCount?: string;
    description?: { simpleText?: string };
    liveBroadcastDetails?: { isLiveNow?: boolean };
  };

  const rawViews = videoDetails.viewCount || micro.viewCount;
  const parsedViews = rawViews ? Number(rawViews) : NaN;
  const viewCount = Number.isFinite(parsedViews) && parsedViews >= 0 ? Math.round(parsedViews) : null;
  const durationNum = videoDetails.lengthSeconds ? Number(videoDetails.lengthSeconds) : NaN;
  const durationSec =
    Number.isFinite(durationNum) && durationNum > 0 ? Math.round(durationNum) : null;

  const ownerRenderer = findObjectByKey(initialData, 'videoOwnerRenderer') as {
    title?: unknown;
    subscriberCountText?: unknown;
    thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
    navigationEndpoint?: { commandMetadata?: { webCommandMetadata?: { url?: string } } };
  } | null;

  const channelName =
    videoDetails.author ||
    micro.ownerChannelName ||
    getTextFromRuns(ownerRenderer?.title) ||
    'YouTube Channel';

  const ownerRelUrl =
    ownerRenderer?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url;
  const channelUrl =
    micro.ownerProfileUrl ||
    (ownerRelUrl ? resolveCandidateUrl(ownerRelUrl, 'https://www.youtube.com') || undefined : undefined) ||
    (videoDetails.channelId ? `https://www.youtube.com/channel/${videoDetails.channelId}` : undefined);

  const channelAvatarUrl = pickBestThumb(ownerRenderer?.thumbnail?.thumbnails);
  const subscriberCountText = getTextFromRuns(ownerRenderer?.subscriberCountText) || undefined;

  const publishDate = micro.publishDate || micro.uploadDate || null;
  const uploadDate = micro.uploadDate || micro.publishDate || null;
  const relativeAgeText = computeRelativeAge(publishDate || uploadDate);

  const description =
    (typeof videoDetails.shortDescription === 'string' && videoDetails.shortDescription) ||
    micro.description?.simpleText ||
    '';

  const keywords = Array.isArray(videoDetails.keywords)
    ? videoDetails.keywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .slice(0, 12)
    : [];

  // Extract official YouTube endscreen annotations
  const endScreenElements: ParsedYouTubeDetails['endScreenElements'] = [];
  const rawEndElements = (
    playerResp?.endscreen as {
      endscreenRenderer?: {
        elements?: Array<{
          endscreenElementRenderer?: {
            id?: string;
            style?: string;
            title?: unknown;
            metadata?: unknown;
            callToAction?: unknown;
            image?: { thumbnails?: Array<{ url?: string; width?: number }> };
            icon?: { thumbnails?: Array<{ url?: string; width?: number }> };
            left?: number;
            top?: number;
            width?: number;
            aspectRatio?: number;
            startMs?: string | number;
            endMs?: string | number;
            endpoint?: {
              watchEndpoint?: { videoId?: string };
              urlEndpoint?: { url?: string };
              commandMetadata?: { webCommandMetadata?: { url?: string } };
            };
          };
        }>;
      };
    } | undefined
  )?.endscreenRenderer?.elements;

  if (Array.isArray(rawEndElements)) {
    for (const [idx, item] of rawEndElements.entries()) {
      const el = item?.endscreenElementRenderer;
      if (!el) continue;
      const startMs = Number(el.startMs);
      const endMs = Number(el.endMs);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

      const rawStyle = String(el.style || 'OTHER').toUpperCase();
      const style: 'VIDEO' | 'CHANNEL' | 'PLAYLIST' | 'WEBSITE' | 'OTHER' =
        rawStyle === 'VIDEO' ||
        rawStyle === 'CHANNEL' ||
        rawStyle === 'PLAYLIST' ||
        rawStyle === 'WEBSITE'
          ? rawStyle
          : 'OTHER';

      const ytVid = el.endpoint?.watchEndpoint?.videoId;
      const webPath = el.endpoint?.commandMetadata?.webCommandMetadata?.url;
      let targetUrl: string | undefined;
      if (ytVid && /^[A-Za-z0-9_-]{11}$/.test(ytVid)) {
        targetUrl = `https://www.youtube.com/watch?v=${ytVid}`;
      } else if (webPath) {
        targetUrl = resolveCandidateUrl(webPath, 'https://www.youtube.com') || undefined;
      } else if (el.endpoint?.urlEndpoint?.url) {
        targetUrl = resolveCandidateUrl(el.endpoint.urlEndpoint.url, 'https://www.youtube.com') || undefined;
      }

      const left = typeof el.left === 'number' && Number.isFinite(el.left) ? Math.max(0, Math.min(0.95, el.left)) : 0.08 + (idx % 2) * 0.45;
      const top = typeof el.top === 'number' && Number.isFinite(el.top) ? Math.max(0, Math.min(0.9, el.top)) : 0.25;
      const width = typeof el.width === 'number' && Number.isFinite(el.width) ? Math.max(0.12, Math.min(0.5, el.width)) : 0.3;

      endScreenElements.push({
        id: String(el.id || `es-${idx}`),
        style,
        title: getTextFromRuns(el.title) || (style === 'CHANNEL' ? channelName : 'Recommended'),
        subtitle: getTextFromRuns(el.metadata) || getTextFromRuns(el.callToAction) || undefined,
        thumbnailUrl:
          pickBestThumb(el.image?.thumbnails) || pickBestThumb(el.icon?.thumbnails) || undefined,
        videoId: ytVid && /^[A-Za-z0-9_-]{11}$/.test(ytVid) ? ytVid : undefined,
        targetUrl,
        startMs,
        endMs,
        left,
        top,
        width,
        aspectRatio:
          typeof el.aspectRatio === 'number' && el.aspectRatio > 0.3 && el.aspectRatio < 4
            ? el.aspectRatio
            : style === 'CHANNEL'
              ? 1
              : 16 / 9,
      });
    }
  }

  // Extract related / recommended videos from secondaryResults + endscreen video elements
  const recommendations: ParsedYouTubeDetails['recommendations'] = [];
  const seenRecIds = new Set<string>([videoId]);

  const secondaryResults = (
    initialData?.contents as {
      twoColumnWatchNextResults?: {
        secondaryResults?: {
          secondaryResults?: {
            results?: Array<{
              compactVideoRenderer?: {
                videoId?: string;
                title?: unknown;
                shortBylineText?: unknown;
                longBylineText?: unknown;
                lengthText?: unknown;
                shortViewCountText?: unknown;
                publishedTimeText?: unknown;
                thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
              };
            }>;
          };
        };
      };
    } | undefined
  )?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results;

  if (Array.isArray(secondaryResults)) {
    for (const row of secondaryResults) {
      const r = row?.compactVideoRenderer;
      if (!r?.videoId || !/^[A-Za-z0-9_-]{11}$/.test(r.videoId) || seenRecIds.has(r.videoId)) {
        continue;
      }
      const title = getTextFromRuns(r.title);
      if (!title) continue;
      seenRecIds.add(r.videoId);
      recommendations.push({
        id: `rec-${r.videoId}`,
        videoId: r.videoId,
        url: `https://www.youtube.com/watch?v=${r.videoId}`,
        title,
        channelTitle:
          getTextFromRuns(r.shortBylineText) ||
          getTextFromRuns(r.longBylineText) ||
          'YouTube',
        thumbnailUrl:
          pickBestThumb(r.thumbnail?.thumbnails) ||
          `https://i.ytimg.com/vi/${r.videoId}/mqdefault.jpg`,
        durationLabel: getTextFromRuns(r.lengthText) || undefined,
        viewCountText: getTextFromRuns(r.shortViewCountText) || undefined,
        publishedTimeText: getTextFromRuns(r.publishedTimeText) || undefined,
        source: 'youtube-related',
      });
      if (recommendations.length >= 12) break;
    }
  }

  for (const el of endScreenElements) {
    if (el.style === 'VIDEO' && el.videoId && !seenRecIds.has(el.videoId)) {
      seenRecIds.add(el.videoId);
      recommendations.push({
        id: `es-rec-${el.videoId}`,
        videoId: el.videoId,
        url: `https://www.youtube.com/watch?v=${el.videoId}`,
        title: el.title,
        channelTitle: channelName,
        thumbnailUrl: el.thumbnailUrl || `https://i.ytimg.com/vi/${el.videoId}/mqdefault.jpg`,
        viewCountText: el.subtitle,
        source: 'endscreen',
      });
    }
  }

  const extraFacts: Array<{ label: string; value: string }> = [];
  if (micro.category) extraFacts.push({ label: 'Category', value: String(micro.category) });
  if (videoDetails.isLiveContent || micro.liveBroadcastDetails?.isLiveNow) {
    extraFacts.push({ label: 'Format', value: micro.liveBroadcastDetails?.isLiveNow ? 'Live Now' : 'Past Livestream' });
  }
  if (typeof micro.isFamilySafe === 'boolean') {
    extraFacts.push({ label: 'Family Safe', value: micro.isFamilySafe ? 'Yes' : 'Restricted' });
  }
  if (keywords.length > 0) {
    extraFacts.push({ label: 'Tags', value: keywords.slice(0, 5).join(', ') });
  }

  return {
    videoId,
    title: videoDetails.title || `YouTube · ${videoId}`,
    description,
    channelName,
    channelUrl,
    channelAvatarUrl,
    subscriberCountText,
    viewCount,
    viewCountText: viewCount !== null ? `${formatCompactServerNumber(viewCount)} views` : undefined,
    publishDate,
    uploadDate,
    relativeAgeText,
    durationSec,
    category: micro.category ? String(micro.category) : undefined,
    keywords,
    isLive: Boolean(micro.liveBroadcastDetails?.isLiveNow),
    isFamilySafe: typeof micro.isFamilySafe === 'boolean' ? micro.isFamilySafe : undefined,
    thumbnailUrl:
      pickBestThumb(videoDetails.thumbnail?.thumbnails) ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    endScreenElements,
    recommendations,
    extraFacts,
  };
}

interface StoredLocalShare {
  code: string;
  bundle: Record<string, unknown>;
  createdAt: number;
  expiresAt: number;
}

const LOCAL_SHARE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_LOCAL_SHARES = 100;
const localShareStore = new Map<string, StoredLocalShare>();

function generateLocalShareCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `VX-${suffix}`;
}

function buildSecurityHeadersMiddleware() {
  const scriptSrc = isProduction
    ? "script-src 'self' blob: https://www.youtube.com https://s.ytimg.com https://apis.google.com https://www.gstatic.com"
    : "script-src 'self' 'unsafe-inline' blob: https://www.youtube.com https://s.ytimg.com https://apis.google.com https://www.gstatic.com";

  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' blob: data: mediastream: https: http:",
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://*.firebaseapp.com https://accounts.google.com",
    "connect-src 'self' ws: wss: https: http:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app https://*.usercontent.goog https://*.googleusercontent.com",
  ].join('; ');

  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Content-Security-Policy', csp);
    next();
  };
}

function isBlockedStaticPath(reqPath: string, originalUrl = reqPath): boolean {
  const normalized = reqPath.toLowerCase();
  const base = path.posix.basename(normalized);
  if (base.startsWith('.')) return true;
  if (normalized.endsWith('.env')) {
    return true;
  }
  if (isProduction && (normalized.endsWith('.map') || normalized.endsWith('.ts') || normalized.endsWith('.tsx'))) {
    return true;
  }
  if (!isProduction && normalized.endsWith('.map') && !normalized.includes('/node_modules/')) {
    return true;
  }
  if (base === 'firebase-applet-config.json') {
    // Allow Vite dev ES module import (?import) so Firebase auth initializes in dev; block direct static reads and all production reads.
    return isProduction || !originalUrl.includes('import');
  }
  const forbiddenNames = new Set([
    'package.json',
    'package-lock.json',
    'bun.lock',
    'tsconfig.json',
    'server.ts',
    'vite.config.ts',
    'firebase-blueprint.json',
    'firestore.rules',
    'eslint.config.js',
  ]);
  return forbiddenNames.has(base);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(buildSecurityHeadersMiddleware());
  const defaultJsonParser = express.json({ limit: '16kb', strict: true });
  const pythonJsonParser = express.json({ limit: '128kb', strict: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/python/')) {
      pythonJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // Sanitize incoming JSON bodies and query objects against prototype-pollution keys
  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      req.body = stripDangerousKeys(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      for (const k of Object.keys(req.query)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          delete req.query[k];
        }
      }
    }
    next();
  });

  const apiGeneralLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    keyPrefix: 'api-general',
  });
  const apiHeavyLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'api-heavy',
  });
  const apiStreamLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 240,
    keyPrefix: 'api-stream',
  });

  app.use('/api', apiGeneralLimiter);

  app.post('/api/resolve-video', apiHeavyLimiter, async (req, res) => {
    const parsedBody = ApiUrlPayloadSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Provide a valid HTTP or HTTPS video link.' });
      return;
    }

    try {
      const targetUrl = unwrapSearchRedirectServer(parsedBody.data.url);
      const directEmbed = classifyEmbedUrlServer(targetUrl, new URL(targetUrl).hostname);
      if (directEmbed) {
        res.json(directEmbed);
        return;
      }

      const { response, finalUrl } = await safePublicFetch(targetUrl, {
        timeoutMs: 7000,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VeloxMediaResolver/1.0)',
          Accept:
            'text/html,application/xhtml+xml,video/*,application/vnd.apple.mpegurl,*/*;q=0.8',
        },
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType.startsWith('video/') ||
        contentType.startsWith('audio/') ||
        contentType.includes('mpegurl')
      ) {
        await response.body?.cancel().catch(() => {});
        res.json({
          streamUrl: finalUrl.toString(),
          kind:
            contentType.includes('mpegurl') || finalUrl.pathname.endsWith('.m3u8')
              ? 'hls'
              : 'direct',
          title: finalUrl.hostname,
        });
        return;
      }

      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        await response.body?.cancel().catch(() => {});
        res.json({
          streamUrl: finalUrl.toString(),
          kind: finalUrl.pathname.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
          title: finalUrl.hostname,
        });
        return;
      }

      const text = await readResponseTextWithLimit(response, 1_500_000);
      const extracted = extractMediaFromHtml(text, finalUrl.toString());
      if (!extracted) {
        res.status(422).json({
          error:
            'No playable video stream or embed was found on that webpage. Open it in your browser and tap the Velox Floating HUD bookmarklet.',
        });
        return;
      }

      if ('streamUrl' in extracted) {
        await validatePublicHttpUrl(extracted.streamUrl);
      } else {
        await validatePublicHttpUrl(extracted.originalUrl);
      }
      res.json(extracted);
    } catch (err) {
      const message =
        err instanceof Error && err.message.length < 180
          ? err.message
          : 'Unable to resolve video URL.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/youtube-chapters', async (req, res) => {
    const parsedQuery = ApiYouTubeChaptersQuerySchema.safeParse({
      videoId: typeof req.query.videoId === 'string' ? req.query.videoId : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid YouTube video ID.' });
      return;
    }

    const rawId = parsedQuery.data.videoId;
    try {
      const { response } = await safePublicFetch(
        `https://www.youtube.com/watch?v=${rawId}&hl=en`,
        {
          timeoutMs: 7000,
          maxRedirects: 2,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        }
      );

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        res.status(502).json({ error: 'Unable to fetch YouTube video page.' });
        return;
      }

      const html = await readResponseTextWithLimit(response, 4_500_000);
      const extracted = extractChaptersFromYouTubeHtml(html);
      res.json(extracted);
    } catch {
      res.status(502).json({ chapters: [], isAutoGenerated: false });
    }
  });

  app.get('/api/link-preview', apiHeavyLimiter, async (req, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Provide a valid HTTP or HTTPS link.' });
      return;
    }

    const formatPreviewDuration = (sec: number | null): string => {
      if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
      const total = Math.floor(sec);
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      return `${m}:${String(s).padStart(2, '0')}`;
    };

    try {
      const safeUrl = await validatePublicHttpUrl(parsedQuery.data.url);
      const host = safeUrl.hostname.toLowerCase().replace(/^www\./, '');

      // 1. YouTube fast preview extraction
      let ytId: string | null = null;
      if (host === 'youtu.be') {
        const seg = safeUrl.pathname.split('/').filter(Boolean)[0];
        if (seg && /^[A-Za-z0-9_-]{11}$/.test(seg)) ytId = seg;
      } else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
        const vParam = safeUrl.searchParams.get('v');
        if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
          ytId = vParam;
        } else {
          const parts = safeUrl.pathname.split('/').filter(Boolean);
          if (
            (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
            /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')
          ) {
            ytId = parts[1];
          }
        }
      }

      if (ytId) {
        let title = '';
        let channel = '';
        let durationSec: number | null = null;
        let descriptionSnippet = '';
        const thumbnailUrl = `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`;

        try {
          const { response: ytRes } = await safePublicFetch(
            `https://www.youtube.com/watch?v=${ytId}&hl=en`,
            {
              timeoutMs: 5500,
              maxRedirects: 2,
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
            }
          );
          if (ytRes.ok) {
            const html = await readResponseTextWithLimit(ytRes, 2_500_000);
            const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as {
              videoDetails?: {
                title?: string;
                author?: string;
                lengthSeconds?: string;
                shortDescription?: string;
              };
            } | null;
            if (playerResp?.videoDetails) {
              title = playerResp.videoDetails.title || '';
              channel = playerResp.videoDetails.author || '';
              const parsedDur = Number(playerResp.videoDetails.lengthSeconds);
              if (Number.isFinite(parsedDur) && parsedDur > 0) durationSec = parsedDur;
              if (playerResp.videoDetails.shortDescription) {
                descriptionSnippet = playerResp.videoDetails.shortDescription.slice(0, 240);
              }
            }
          }
        } catch {
          // Fall through to YouTube oEmbed
        }

        if (!title || !channel) {
          try {
            const { response: oeRes } = await safePublicFetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(
                `https://www.youtube.com/watch?v=${ytId}`
              )}&format=json`,
              { timeoutMs: 4000, maxRedirects: 2 }
            );
            if (oeRes.ok) {
              const oeText = await readResponseTextWithLimit(oeRes, 64_000);
              const oe = stripDangerousKeys(JSON.parse(oeText)) as {
                title?: string;
                author_name?: string;
              };
              if (!title && typeof oe.title === 'string') title = oe.title;
              if (!channel && typeof oe.author_name === 'string') channel = oe.author_name;
            }
          } catch {
            // Ignore oEmbed failure
          }
        }

        res.json({
          url: safeUrl.toString(),
          title: title || `YouTube Video (${ytId})`,
          channel: channel || 'YouTube',
          durationSec,
          durationLabel: formatPreviewDuration(durationSec),
          thumbnailUrl,
          kind: 'youtube',
          videoId: ytId,
          descriptionSnippet: descriptionSnippet || undefined,
        });
        return;
      }

      // 2. Vimeo preview extraction via oEmbed
      if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
        try {
          const { response: oeRes } = await safePublicFetch(
            `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(safeUrl.toString())}`,
            { timeoutMs: 4500, maxRedirects: 2 }
          );
          if (oeRes.ok) {
            const oeText = await readResponseTextWithLimit(oeRes, 64_000);
            const oe = stripDangerousKeys(JSON.parse(oeText)) as {
              title?: string;
              author_name?: string;
              duration?: number;
              thumbnail_url?: string;
              video_id?: number;
            };
            const dur =
              typeof oe.duration === 'number' && Number.isFinite(oe.duration) && oe.duration > 0
                ? oe.duration
                : null;
            const thumb =
              typeof oe.thumbnail_url === 'string'
                ? resolveCandidateUrl(oe.thumbnail_url, safeUrl.toString()) || ''
                : '';
            res.json({
              url: safeUrl.toString(),
              title: typeof oe.title === 'string' && oe.title ? oe.title : 'Vimeo Video',
              channel: typeof oe.author_name === 'string' && oe.author_name ? oe.author_name : 'Vimeo',
              durationSec: dur,
              durationLabel: formatPreviewDuration(dur),
              thumbnailUrl: thumb,
              kind: 'vimeo',
              videoId: oe.video_id ? String(oe.video_id) : undefined,
            });
            return;
          }
        } catch {
          // Fall back to generic metadata
        }
      }

      // 3. Direct media or webpage metadata extraction
      const lowerPath = safeUrl.pathname.toLowerCase();
      if (
        lowerPath.endsWith('.m3u8') ||
        /\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg)$/.test(lowerPath)
      ) {
        const lastSeg = decodeURIComponent(
          safeUrl.pathname.split('/').filter(Boolean).pop() || host
        );
        res.json({
          url: safeUrl.toString(),
          title: lastSeg || host,
          channel: host,
          durationSec: null,
          durationLabel: '',
          thumbnailUrl: '',
          kind: lowerPath.endsWith('.m3u8') ? 'hls' : 'direct',
        });
        return;
      }

      const { response: upstream, finalUrl } = await safePublicFetch(safeUrl.toString(), {
        timeoutMs: 5500,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VeloxPreviewBot/1.0)',
          Accept: 'text/html,application/xhtml+xml,video/*,*/*;q=0.8',
        },
      });

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (
        contentType.startsWith('video/') ||
        contentType.startsWith('audio/') ||
        contentType.includes('mpegurl')
      ) {
        await upstream.body?.cancel().catch(() => {});
        const lastSeg = decodeURIComponent(
          finalUrl.pathname.split('/').filter(Boolean).pop() || host
        );
        res.json({
          url: finalUrl.toString(),
          title: lastSeg || host,
          channel: host,
          durationSec: null,
          durationLabel: '',
          thumbnailUrl: '',
          kind: contentType.includes('mpegurl') ? 'hls' : 'direct',
        });
        return;
      }

      const html = await readResponseTextWithLimit(upstream, 300_000);
      const pickMeta = (keys: string[]): string => {
        for (const key of keys) {
          const re1 = new RegExp(
            `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
            'i'
          );
          const re2 = new RegExp(
            `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
            'i'
          );
          const m = html.match(re1) || html.match(re2);
          if (m?.[1]) return decodeHtmlAttr(m[1]);
        }
        return '';
      };

      const titleTag = html.match(/<title[^>]*>([^<]{1,180})<\/title>/i)?.[1];
      const title =
        pickMeta(['og:title', 'twitter:title']) || (titleTag ? decodeHtmlAttr(titleTag) : host);
      const channel = pickMeta(['og:site_name', 'author', 'twitter:creator']) || host;
      const rawThumb = pickMeta(['og:image', 'twitter:image']);
      const thumbnailUrl = rawThumb
        ? resolveCandidateUrl(rawThumb, finalUrl.toString()) || ''
        : '';
      const desc = pickMeta(['og:description', 'description']).slice(0, 240);

      let durationSec: number | null = null;
      const rawDur = pickMeta(['video:duration']);
      if (rawDur && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0) {
        durationSec = Math.round(Number(rawDur));
      } else {
        const isoMatch = html.match(/"duration"\s*:\s*"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/i);
        if (isoMatch) {
          const total =
            Number(isoMatch[1] || 0) * 3600 +
            Number(isoMatch[2] || 0) * 60 +
            Number(isoMatch[3] || 0);
          if (total > 0) durationSec = total;
        }
      }

      res.json({
        url: finalUrl.toString(),
        title: title || host,
        channel: channel || host,
        durationSec,
        durationLabel: formatPreviewDuration(durationSec),
        thumbnailUrl,
        kind: 'webpage',
        descriptionSnippet: desc || undefined,
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error && err.message.length < 180
            ? err.message
            : 'Unable to fetch link preview.',
      });
    }
  });

  app.get('/api/proxy-download', apiHeavyLimiter, async (req, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid media download URL.' });
      return;
    }

    try {
      const { response: upstream } = await safePublicFetch(parsedQuery.data.url, {
        timeoutMs: 45_000,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VeloxMediaDownloader/1.0)',
        },
      });

      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel().catch(() => {});
        res.status(upstream.status || 502).json({ error: 'Remote server rejected media download.' });
        return;
      }

      const rawMime = (upstream.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const allowedMime = ALLOWED_PROXY_MIME_PREFIXES.some((prefix) =>
        rawMime.startsWith(prefix)
      );
      if (!allowedMime) {
        await upstream.body.cancel().catch(() => {});
        res.status(415).json({ error: 'Remote URL did not return a downloadable media stream.' });
        return;
      }

      const rawLenHeader = upstream.headers.get('content-length');
      const declaredLen = rawLenHeader ? Number(rawLenHeader) : NaN;
      if (Number.isFinite(declaredLen) && declaredLen > MAX_PROXY_DOWNLOAD_BYTES) {
        await upstream.body.cancel().catch(() => {});
        res.status(413).json({ error: 'Remote media exceeds the 250 MB download limit.' });
        return;
      }

      await pipeUpstreamMediaStream(upstream, req, res, {
        rawMime,
        maxBytes: MAX_PROXY_DOWNLOAD_BYTES,
        allowPartial: false,
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(400).json({
          error:
            err instanceof Error && err.message.length < 180
              ? err.message
              : 'Unable to stream video download.',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.get('/api/video-details', apiHeavyLimiter, async (req, res) => {
    const parsedQuery = ApiVideoDetailsQuerySchema.safeParse({
      videoId: typeof req.query.videoId === 'string' && req.query.videoId.trim() ? req.query.videoId : undefined,
      url: typeof req.query.url === 'string' && req.query.url.trim() ? req.query.url : undefined,
    });
    if (!parsedQuery.success || (!parsedQuery.data.videoId && !parsedQuery.data.url)) {
      res.status(400).json({ error: 'Provide a valid videoId or HTTP/HTTPS video URL.' });
      return;
    }

    try {
      let ytId = parsedQuery.data.videoId || null;
      let safeUrl: URL | null = null;
      if (parsedQuery.data.url) {
        safeUrl = await validatePublicHttpUrl(parsedQuery.data.url);
        if (!ytId) {
          ytId = extractYouTubeIdFromUrl(safeUrl);
        }
      }

      // 1. YouTube full metadata + subscribers + views + dates + likes/dislikes + end screens + related
      if (ytId) {
        const [ytPageResult, rydResult] = await Promise.allSettled([
          safePublicFetch(`https://www.youtube.com/watch?v=${ytId}&hl=en`, {
            timeoutMs: 8000,
            maxRedirects: 2,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          }),
          safePublicFetch(
            `https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(ytId)}`,
            { timeoutMs: 4500, maxRedirects: 1 }
          ),
        ]);

        let details: ParsedYouTubeDetails | null = null;
        if (ytPageResult.status === 'fulfilled' && ytPageResult.value.response.ok) {
          const html = await readResponseTextWithLimit(ytPageResult.value.response, 5_000_000);
          details = extractYouTubeRichDetails(html, ytId);
        } else if (ytPageResult.status === 'fulfilled') {
          await ytPageResult.value.response.body?.cancel().catch(() => {});
        }

        let likeCount: number | null = null;
        let dislikeCount: number | null = null;
        let dislikeSource: 'ryd' | 'unavailable' = 'unavailable';

        if (rydResult.status === 'fulfilled' && rydResult.value.response.ok) {
          try {
            const rydText = await readResponseTextWithLimit(rydResult.value.response, 32_000);
            const ryd = stripDangerousKeys(JSON.parse(rydText)) as {
              likes?: number;
              dislikes?: number;
              viewCount?: number;
            };
            if (typeof ryd.likes === 'number' && Number.isFinite(ryd.likes) && ryd.likes >= 0) {
              likeCount = Math.round(ryd.likes);
            }
            if (
              typeof ryd.dislikes === 'number' &&
              Number.isFinite(ryd.dislikes) &&
              ryd.dislikes >= 0
            ) {
              dislikeCount = Math.round(ryd.dislikes);
              dislikeSource = 'ryd';
            }
            if (
              details &&
              details.viewCount === null &&
              typeof ryd.viewCount === 'number' &&
              Number.isFinite(ryd.viewCount) &&
              ryd.viewCount >= 0
            ) {
              details.viewCount = Math.round(ryd.viewCount);
              details.viewCountText = `${formatCompactServerNumber(ryd.viewCount)} views`;
            }
          } catch {
            // Ignore malformed RYD payload
          }
        } else if (rydResult.status === 'fulfilled') {
          await rydResult.value.response.body?.cancel().catch(() => {});
        }

        if (!details) {
          // Fallback to YouTube oEmbed
          let oeTitle = `YouTube Video (${ytId})`;
          let oeAuthor = 'YouTube';
          try {
            const { response: oeRes } = await safePublicFetch(
              `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
              { timeoutMs: 4000, maxRedirects: 2 }
            );
            if (oeRes.ok) {
              const oe = stripDangerousKeys(
                JSON.parse(await readResponseTextWithLimit(oeRes, 64_000))
              ) as { title?: string; author_name?: string };
              if (typeof oe.title === 'string' && oe.title) oeTitle = oe.title;
              if (typeof oe.author_name === 'string' && oe.author_name) oeAuthor = oe.author_name;
            }
          } catch {
            // Ignore
          }
          res.json({
            sourceKind: 'youtube',
            videoId: ytId,
            url: `https://www.youtube.com/watch?v=${ytId}`,
            title: oeTitle,
            description: '',
            channelName: oeAuthor,
            likeCount,
            dislikeCount,
            dislikeSource,
            thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            endScreenElements: [],
            recommendations: [],
            extraFacts: [],
            fetchedAt: Date.now(),
          });
          return;
        }

        res.json({
          sourceKind: 'youtube',
          url: `https://www.youtube.com/watch?v=${ytId}`,
          ...details,
          likeCount,
          dislikeCount,
          dislikeSource,
          fetchedAt: Date.now(),
        });
        return;
      }

      if (!safeUrl) {
        res.status(400).json({ error: 'Invalid URL.' });
        return;
      }

      const host = safeUrl.hostname.toLowerCase().replace(/^www\./, '');

      // 2. Vimeo metadata via oEmbed
      if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) {
        const { response: oeRes } = await safePublicFetch(
          `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(safeUrl.toString())}`,
          { timeoutMs: 5000, maxRedirects: 2 }
        );
        if (oeRes.ok) {
          const oe = stripDangerousKeys(
            JSON.parse(await readResponseTextWithLimit(oeRes, 128_000))
          ) as {
            title?: string;
            description?: string;
            author_name?: string;
            author_url?: string;
            upload_date?: string;
            duration?: number;
            thumbnail_url?: string;
            video_id?: number;
          };
          const pub = typeof oe.upload_date === 'string' && oe.upload_date ? oe.upload_date : null;
          res.json({
            sourceKind: 'vimeo',
            videoId: oe.video_id ? String(oe.video_id) : undefined,
            url: safeUrl.toString(),
            title: typeof oe.title === 'string' && oe.title ? oe.title : 'Vimeo Video',
            description: typeof oe.description === 'string' ? oe.description : '',
            channelName: typeof oe.author_name === 'string' && oe.author_name ? oe.author_name : 'Vimeo',
            channelUrl:
              typeof oe.author_url === 'string'
                ? resolveCandidateUrl(oe.author_url, safeUrl.toString()) || undefined
                : undefined,
            publishDate: pub,
            uploadDate: pub,
            relativeAgeText: computeRelativeAge(pub),
            durationSec:
              typeof oe.duration === 'number' && Number.isFinite(oe.duration) && oe.duration > 0
                ? oe.duration
                : null,
            thumbnailUrl:
              typeof oe.thumbnail_url === 'string'
                ? resolveCandidateUrl(oe.thumbnail_url, safeUrl.toString()) || undefined
                : undefined,
            endScreenElements: [],
            recommendations: [],
            extraFacts: [],
            fetchedAt: Date.now(),
          });
          return;
        }
      }

      // 3. Direct media or webpage metadata extraction
      const lowerPath = safeUrl.pathname.toLowerCase();
      if (
        lowerPath.endsWith('.m3u8') ||
        /\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg)$/.test(lowerPath)
      ) {
        const lastSeg = decodeURIComponent(
          safeUrl.pathname.split('/').filter(Boolean).pop() || host
        );
        res.json({
          sourceKind: lowerPath.endsWith('.m3u8') ? 'hls' : 'direct',
          url: safeUrl.toString(),
          title: lastSeg || host,
          description: '',
          channelName: host,
          endScreenElements: [],
          recommendations: [],
          extraFacts: [{ label: 'Source Host', value: host }],
          fetchedAt: Date.now(),
        });
        return;
      }

      const { response: upstream, finalUrl } = await safePublicFetch(safeUrl.toString(), {
        timeoutMs: 6000,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VeloxMetadataBot/1.0)',
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
        await upstream.body?.cancel().catch(() => {});
        res.json({
          sourceKind: ct.includes('mpegurl') ? 'hls' : 'direct',
          url: finalUrl.toString(),
          title: finalUrl.pathname.split('/').filter(Boolean).pop() || host,
          description: '',
          channelName: finalUrl.hostname,
          endScreenElements: [],
          recommendations: [],
          extraFacts: [{ label: 'Content Type', value: ct.split(';')[0] || 'Media Stream' }],
          fetchedAt: Date.now(),
        });
        return;
      }

      const html = await readResponseTextWithLimit(upstream, 500_000);
      const pickMeta = (keys: string[]): string => {
        for (const key of keys) {
          const r1 = new RegExp(
            `<meta[^>]+(?:property|name|itemprop)=["']${key}["'][^>]+content=["']([^"']+)["']`,
            'i'
          );
          const r2 = new RegExp(
            `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${key}["']`,
            'i'
          );
          const m = html.match(r1) || html.match(r2);
          if (m?.[1]) return decodeHtmlAttr(m[1]);
        }
        return '';
      };

      const titleTag = html.match(/<title[^>]*>([^<]{1,180})<\/title>/i)?.[1];
      const title = pickMeta(['og:title', 'twitter:title']) || (titleTag ? decodeHtmlAttr(titleTag) : host);
      const description = pickMeta(['og:description', 'description', 'twitter:description']);
      const channelName = pickMeta(['author', 'og:site_name', 'twitter:creator']) || host;
      const pubDate =
        pickMeta(['article:published_time', 'og:video:release_date', 'uploadDate', 'datePublished']) ||
        html.match(/"(?:uploadDate|datePublished)"\s*:\s*"([^"]{8,40})"/i)?.[1] ||
        null;
      const rawThumb = pickMeta(['og:image', 'twitter:image']);
      const rawViewsMeta =
        pickMeta(['interactionCount']) ||
        html.match(/"(?:userInteractionCount|interactionCount)"\s*:\s*"?(\d+)"?/i)?.[1];
      const viewCount =
        rawViewsMeta && Number.isFinite(Number(rawViewsMeta)) ? Math.round(Number(rawViewsMeta)) : null;

      res.json({
        sourceKind: 'webpage',
        url: finalUrl.toString(),
        title,
        description,
        channelName,
        viewCount,
        viewCountText: viewCount !== null ? `${formatCompactServerNumber(viewCount)} views` : undefined,
        publishDate: pubDate,
        uploadDate: pubDate,
        relativeAgeText: computeRelativeAge(pubDate),
        thumbnailUrl: rawThumb ? resolveCandidateUrl(rawThumb, finalUrl.toString()) || undefined : undefined,
        endScreenElements: [],
        recommendations: [],
        extraFacts: [{ label: 'Source Host', value: finalUrl.hostname }],
        fetchedAt: Date.now(),
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error && err.message.length < 180
            ? err.message
            : 'Unable to load video details.',
      });
    }
  });

  // In-app Local Video Share relay (short share codes, strictly validated, TTL memory store)
  app.post('/api/local-shares', apiHeavyLimiter, (req, res) => {
    const parsed = LocalShareCreatePayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid share bundle data.' });
      return;
    }

    const now = Date.now();
    for (const [k, v] of localShareStore.entries()) {
      if (now >= v.expiresAt) {
        localShareStore.delete(k);
      }
    }
    if (localShareStore.size >= MAX_LOCAL_SHARES) {
      const oldestKey = localShareStore.keys().next().value;
      if (oldestKey) localShareStore.delete(oldestKey);
    }

    let code = generateLocalShareCode();
    while (localShareStore.has(code)) {
      code = generateLocalShareCode();
    }

    const bundle = {
      version: 1 as const,
      shareCode: code,
      id: `share-${now}-${crypto.randomBytes(4).toString('hex')}`,
      ...parsed.data,
      hostWebsiteUrl: parsed.data.includeHostLink ? parsed.data.hostWebsiteUrl : undefined,
      createdAt: now,
    };

    localShareStore.set(code, {
      code,
      bundle,
      createdAt: now,
      expiresAt: now + LOCAL_SHARE_TTL_MS,
    });

    res.status(201).json({ shareCode: code, bundle, expiresAt: now + LOCAL_SHARE_TTL_MS });
  });

  app.get('/api/local-shares/:code', (req, res) => {
    const parsedCode = LocalShareCodeSchema.safeParse(req.params.code);
    if (!parsedCode.success) {
      res.status(400).json({ error: 'Invalid share code format (expected VX-XXXXXX).' });
      return;
    }

    const entry = localShareStore.get(parsedCode.data);
    if (!entry || Date.now() >= entry.expiresAt) {
      if (entry) localShareStore.delete(parsedCode.data);
      res.status(404).json({ error: 'Share code not found or expired.' });
      return;
    }

    res.json({ shareCode: entry.code, bundle: entry.bundle, expiresAt: entry.expiresAt });
  });

  // Bounded LRU caches and transient retry helpers for Range-aware media proxying
  interface CachedHeadMeta {
    mimeType: string;
    acceptRanges: string;
    contentLength: string | null;
    etag: string | null;
    lastModified: string | null;
    expiresAt: number;
  }
  interface CachedRangeChunk {
    status: 200 | 206;
    mimeType: string;
    acceptRanges: string;
    contentLength: string;
    contentRange: string | null;
    etag: string | null;
    lastModified: string | null;
    buffer: Buffer;
    expiresAt: number;
  }

  const STREAM_HEAD_CACHE_MAX = 100;
  const STREAM_HEAD_CACHE_TTL_MS = 60_000;
  const STREAM_RANGE_CACHE_MAX_BYTES = 24 * 1024 * 1024;
  const STREAM_RANGE_CHUNK_MAX_BYTES = 2 * 1024 * 1024;
  const STREAM_RANGE_CACHE_TTL_MS = 120_000;

  const streamHeadCache = new Map<string, CachedHeadMeta>();
  const streamRangeCache = new Map<string, CachedRangeChunk>();
  let streamRangeCacheBytes = 0;

  const getCachedHead = (key: string): CachedHeadMeta | null => {
    const hit = streamHeadCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      streamHeadCache.delete(key);
      return null;
    }
    streamHeadCache.delete(key);
    streamHeadCache.set(key, hit);
    return hit;
  };

  const setCachedHead = (key: string, meta: CachedHeadMeta): void => {
    streamHeadCache.delete(key);
    while (streamHeadCache.size >= STREAM_HEAD_CACHE_MAX) {
      const oldest = streamHeadCache.keys().next().value;
      if (oldest === undefined) break;
      streamHeadCache.delete(oldest);
    }
    streamHeadCache.set(key, meta);
  };

  const getCachedRange = (key: string): CachedRangeChunk | null => {
    const hit = streamRangeCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      streamRangeCacheBytes -= hit.buffer.byteLength;
      streamRangeCache.delete(key);
      return null;
    }
    streamRangeCache.delete(key);
    streamRangeCache.set(key, hit);
    return hit;
  };

  const setCachedRange = (key: string, entry: CachedRangeChunk): void => {
    if (entry.buffer.byteLength <= 0 || entry.buffer.byteLength > STREAM_RANGE_CHUNK_MAX_BYTES) {
      return;
    }
    const existing = streamRangeCache.get(key);
    if (existing) {
      streamRangeCacheBytes -= existing.buffer.byteLength;
      streamRangeCache.delete(key);
    }
    while (
      streamRangeCacheBytes + entry.buffer.byteLength > STREAM_RANGE_CACHE_MAX_BYTES &&
      streamRangeCache.size > 0
    ) {
      const oldestKey = streamRangeCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = streamRangeCache.get(oldestKey);
      if (oldestVal) streamRangeCacheBytes -= oldestVal.buffer.byteLength;
      streamRangeCache.delete(oldestKey);
    }
    if (streamRangeCacheBytes + entry.buffer.byteLength <= STREAM_RANGE_CACHE_MAX_BYTES) {
      streamRangeCache.set(key, entry);
      streamRangeCacheBytes += entry.buffer.byteLength;
    }
  };

  const isTransientStatus = (status: number): boolean =>
    status === 429 || status === 502 || status === 503 || status === 504;

  const fetchStreamWithRetry = async (
    targetUrl: string,
    opts: { method?: 'GET' | 'HEAD'; timeoutMs: number; headers: Record<string, string> },
    signal: AbortSignal
  ): Promise<{ response: globalThis.Response; finalUrl: URL }> => {
    const backoffs = [120, 320];
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= backoffs.length; attempt++) {
      if (signal.aborted) {
        throw new Error('Stream request cancelled.');
      }
      try {
        const result = await safePublicFetch(targetUrl, {
          method: opts.method,
          timeoutMs: opts.timeoutMs,
          maxRedirects: 3,
          headers: opts.headers,
        });
        if (attempt < backoffs.length && isTransientStatus(result.response.status)) {
          await result.response.body?.cancel().catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, backoffs[attempt]));
          continue;
        }
        return result;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const isPolicyError =
          msg.includes('blocked') ||
          msg.includes('invalid') ||
          msg.includes('private') ||
          msg.includes('redirect') ||
          msg.includes('protocol');
        if (isPolicyError || signal.aborted || attempt >= backoffs.length) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, backoffs[attempt]));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Unable to reach media server.');
  };

  // HEAD probe for same-origin Range-aware proxy stream (with bounded LRU metadata cache)
  app.head('/api/proxy-stream', apiStreamLimiter, async (req, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).end();
      return;
    }

    const cacheKey = parsedQuery.data.url;
    const cached = getCachedHead(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', cached.acceptRanges);
      if (cached.contentLength) res.setHeader('Content-Length', cached.contentLength);
      if (cached.etag) res.setHeader('ETag', cached.etag);
      if (cached.lastModified) res.setHeader('Last-Modified', cached.lastModified);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Velox-Cache', 'HIT');
      res.status(200).end();
      return;
    }

    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        ac.abort();
      }
    };
    res.once('close', onClose);
    try {
      const { response: upstream } = await fetchStreamWithRetry(
        parsedQuery.data.url,
        {
          method: 'HEAD',
          timeoutMs: 12_000,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VeloxMediaStreamer/1.0)' },
        },
        ac.signal
      );
      await upstream.body?.cancel().catch(() => {});
      if (!upstream.ok) {
        res.status(upstream.status || 502).end();
        return;
      }
      const rawMime = (upstream.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!ALLOWED_PROXY_MIME_PREFIXES.some((prefix) => rawMime.startsWith(prefix))) {
        res.status(415).end();
        return;
      }
      const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
      const contentLen = upstream.headers.get('content-length');
      const safeContentLen = contentLen && /^\d+$/.test(contentLen) ? contentLen : null;
      const etag = upstream.headers.get('etag');
      const safeEtag = etag && etag.length < 160 && !hasControlChars(etag) ? etag : null;
      const lastModified = upstream.headers.get('last-modified');
      const safeLastMod =
        lastModified && lastModified.length < 80 && !hasControlChars(lastModified)
          ? lastModified
          : null;

      setCachedHead(cacheKey, {
        mimeType: rawMime,
        acceptRanges,
        contentLength: safeContentLen,
        etag: safeEtag,
        lastModified: safeLastMod,
        expiresAt: Date.now() + STREAM_HEAD_CACHE_TTL_MS,
      });

      res.setHeader('Content-Type', rawMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', acceptRanges);
      if (safeContentLen) res.setHeader('Content-Length', safeContentLen);
      if (safeEtag) res.setHeader('ETag', safeEtag);
      if (safeLastMod) res.setHeader('Last-Modified', safeLastMod);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Velox-Cache', 'MISS');
      res.status(200).end();
    } catch {
      if (!res.headersSent) res.status(400).end();
    } finally {
      res.off('close', onClose);
    }
  });

  // Same-origin Range-aware proxy stream with dedicated limiter, bounded LRU seek cache, and transient retries
  app.get('/api/proxy-stream', apiStreamLimiter, async (req, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid media stream URL.' });
      return;
    }

    const normalizedRange = normalizeSingleByteRange(req.headers.range);
    const cacheKey = normalizedRange
      ? `${parsedQuery.data.url}::${normalizedRange}`
      : `${parsedQuery.data.url}::full`;

    // Serve small cached byte-range seek chunks immediately
    const cachedChunk = normalizedRange ? getCachedRange(cacheKey) : null;
    if (cachedChunk) {
      const clientIfNoneMatch =
        typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'] : '';
      if (cachedChunk.etag && clientIfNoneMatch === cachedChunk.etag) {
        res.status(304).end();
        return;
      }
      res.status(cachedChunk.status);
      res.setHeader('Content-Type', cachedChunk.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', cachedChunk.acceptRanges);
      res.setHeader('Content-Length', cachedChunk.contentLength);
      if (cachedChunk.contentRange) res.setHeader('Content-Range', cachedChunk.contentRange);
      if (cachedChunk.etag) res.setHeader('ETag', cachedChunk.etag);
      if (cachedChunk.lastModified) res.setHeader('Last-Modified', cachedChunk.lastModified);
      res.setHeader('Cache-Control', 'private, max-age=120');
      res.setHeader('X-Velox-Cache', 'HIT');
      res.end(cachedChunk.buffer);
      return;
    }

    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        ac.abort();
      }
    };
    res.once('close', onClose);

    try {
      const safeHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (compatible; VeloxMediaStreamer/1.0)',
      };
      if (normalizedRange) {
        safeHeaders.Range = normalizedRange;
      }
      const rawIfRange = req.headers['if-range'];
      if (typeof rawIfRange === 'string' && rawIfRange.length > 0 && rawIfRange.length < 160 && !hasControlChars(rawIfRange)) {
        safeHeaders['If-Range'] = rawIfRange;
      }
      const rawIfNoneMatch = req.headers['if-none-match'];
      if (
        typeof rawIfNoneMatch === 'string' &&
        rawIfNoneMatch.length > 0 &&
        rawIfNoneMatch.length < 160 &&
        !hasControlChars(rawIfNoneMatch)
      ) {
        safeHeaders['If-None-Match'] = rawIfNoneMatch;
      }

      const { response: upstream } = await fetchStreamWithRetry(
        parsedQuery.data.url,
        {
          timeoutMs: 30_000,
          headers: safeHeaders,
        },
        ac.signal
      );

      if (upstream.status === 304) {
        await upstream.body?.cancel().catch(() => {});
        res.status(304).end();
        return;
      }

      if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
        await upstream.body?.cancel().catch(() => {});
        res.status(upstream.status || 502).json({ error: 'Remote server rejected media stream.' });
        return;
      }

      const rawMime = (upstream.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!ALLOWED_PROXY_MIME_PREFIXES.some((prefix) => rawMime.startsWith(prefix))) {
        await upstream.body.cancel().catch(() => {});
        res.status(415).json({ error: 'Remote URL is not a playable media stream.' });
        return;
      }

      const upstreamCc = (upstream.headers.get('cache-control') || '').toLowerCase();
      const upstreamLen = Number(upstream.headers.get('content-length') || '0');
      const canBufferForCache =
        Boolean(normalizedRange) &&
        (upstream.status === 200 || upstream.status === 206) &&
        !upstreamCc.includes('no-store') &&
        !upstreamCc.includes('private') &&
        upstreamLen > 0 &&
        upstreamLen <= STREAM_RANGE_CHUNK_MAX_BYTES;

      if (canBufferForCache) {
        const reader = upstream.body.getReader();
        const parts: Buffer[] = [];
        let total = 0;
        let overflowed = false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (total > STREAM_RANGE_CHUNK_MAX_BYTES) {
            overflowed = true;
            await reader.cancel().catch(() => {});
            break;
          }
          parts.push(Buffer.from(value));
        }
        reader.releaseLock();

        if (!overflowed && total > 0 && !ac.signal.aborted) {
          const buffer = Buffer.concat(parts, total);
          const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
          const contentRangeRaw = upstream.headers.get('content-range');
          const safeContentRange =
            contentRangeRaw && /^bytes\s+\d+-\d+\/(\d+|\*)$/i.test(contentRangeRaw)
              ? contentRangeRaw
              : null;
          const etagRaw = upstream.headers.get('etag');
          const safeEtag = etagRaw && etagRaw.length < 160 && !hasControlChars(etagRaw) ? etagRaw : null;
          const lastModRaw = upstream.headers.get('last-modified');
          const safeLastMod =
            lastModRaw && lastModRaw.length < 80 && !hasControlChars(lastModRaw) ? lastModRaw : null;

          const status: 200 | 206 = upstream.status === 206 ? 206 : 200;
          setCachedRange(cacheKey, {
            status,
            mimeType: rawMime,
            acceptRanges,
            contentLength: String(buffer.byteLength),
            contentRange: safeContentRange,
            etag: safeEtag,
            lastModified: safeLastMod,
            buffer,
            expiresAt: Date.now() + STREAM_RANGE_CACHE_TTL_MS,
          });

          res.status(status);
          res.setHeader('Content-Type', rawMime);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Accept-Ranges', acceptRanges);
          res.setHeader('Content-Length', String(buffer.byteLength));
          if (safeContentRange) res.setHeader('Content-Range', safeContentRange);
          if (safeEtag) res.setHeader('ETag', safeEtag);
          if (safeLastMod) res.setHeader('Last-Modified', safeLastMod);
          res.setHeader('Cache-Control', 'private, max-age=120');
          res.setHeader('X-Velox-Cache', 'MISS');
          res.end(buffer);
          return;
        }

        if (!overflowed && total === 0) {
          res.status(upstream.status === 206 ? 206 : 200).end();
          return;
        }
        // Fallback: if upstream lied about content-length, just re-end safely if cancelled
        if (!res.headersSent) {
          res.status(502).json({ error: 'Upstream stream exceeded safe chunk limit.' });
        }
        return;
      }

      res.setHeader('X-Velox-Cache', 'BYPASS');
      await pipeUpstreamMediaStream(upstream, req, res, {
        rawMime,
        maxBytes: MAX_PROXY_DOWNLOAD_BYTES,
        allowPartial: true,
      });
    } catch (err) {
      if (!res.headersSent && !ac.signal.aborted) {
        res.status(400).json({
          error:
            err instanceof Error && err.message.length < 180
              ? err.message
              : 'Unable to proxy external media stream.',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  });

  // Backend media encoding & inspection capabilities
  app.get('/api/media/capabilities', async (_req, res) => {
    const caps = await detectMediaCapabilities();
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(caps);
  });

  // Safe URL media probe via safePublicFetch -> temp file -> ffprobe (never passes untrusted URLs directly to ffprobe)
  app.post('/api/media/probe', apiHeavyLimiter, async (req, res) => {
    const parsed = ApiUrlPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid HTTP or HTTPS media URL.' });
      return;
    }

    const caps = await detectMediaCapabilities();
    if (!caps.ffprobeAvailable) {
      res.status(503).json({ error: 'Media inspection backend (ffprobe) is unavailable.' });
      return;
    }

    if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
      res.status(429).json({ error: 'Media processor is busy. Try again in a moment.' });
      return;
    }

    activeMediaJobs += 1;
    const probeJob = startTrackedMediaJob('probe', parsed.data.url.slice(0, 120));
    let probeOk = false;
    let tempDir = '';
    try {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'velox-probe-'));
      const tempFile = path.join(tempDir, 'sample.bin');

      const { response: upstream } = await safePublicFetch(parsed.data.url, {
        timeoutMs: 20_000,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VeloxMediaInspector/1.0)',
          Range: `bytes=0-${MAX_MEDIA_PROBE_BYTES - 1}`,
        },
      });

      if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
        await upstream.body?.cancel().catch(() => {});
        res.status(upstream.status || 502).json({ error: 'Remote server rejected media probe.' });
        return;
      }

      const rawMime = (upstream.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!ALLOWED_PROXY_MIME_PREFIXES.some((prefix) => rawMime.startsWith(prefix))) {
        await upstream.body.cancel().catch(() => {});
        res.status(415).json({ error: 'URL did not return a playable media stream.' });
        return;
      }

      const reader = upstream.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      try {
        while (total < MAX_MEDIA_PROBE_BYTES) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          const remaining = MAX_MEDIA_PROBE_BYTES - total;
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
          chunks.push(Buffer.from(slice));
          total += slice.byteLength;
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }

      if (total < 64) {
        res.status(422).json({ error: 'Media sample was too small to inspect.' });
        return;
      }

      await fs.writeFile(tempFile, Buffer.concat(chunks));
      const info = await probeLocalFileWithFfprobe(tempFile);
      probeOk = true;
      res.json({ info });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error && err.message.length < 180
            ? err.message
            : 'Unable to inspect remote media stream.',
      });
    } finally {
      finishTrackedMediaJob(probeJob, probeOk ? 'completed' : 'failed');
      activeMediaJobs = Math.max(0, activeMediaJobs - 1);
      if (tempDir) {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });

  // Real FFmpeg transcode & enhancement endpoint for exported clips (H.264/AAC faststart MP4 or VP9/Opus WebM, transform baking, speed, mono, EBU R128 loudness norm)
  app.post(
    '/api/media/encode-clip',
    apiHeavyLimiter,
    express.raw({
      type: ['video/*', 'audio/*', 'application/octet-stream'],
      limit: `${Math.floor(MAX_MEDIA_ENCODE_BYTES / (1024 * 1024))}mb`,
    }),
    async (req, res) => {
      const inputBuf = req.body;
      if (!Buffer.isBuffer(inputBuf) || inputBuf.byteLength < 64) {
        res.status(400).json({ error: 'Send a valid binary video clip payload.' });
        return;
      }

      const caps = await detectMediaCapabilities();
      if (!caps.ffmpegAvailable) {
        res.status(503).json({ error: 'Video encoding backend (ffmpeg) is unavailable.' });
        return;
      }

      const format = req.query.format === 'webm' ? 'webm' : 'mp4';
      const qualityKey =
        req.query.quality === 'compact' || req.query.quality === 'high'
          ? req.query.quality
          : 'balanced';
      const speedRaw = Number(req.query.speed ?? 1);
      const speed = Number.isFinite(speedRaw) ? Math.max(0.25, Math.min(4, speedRaw)) : 1;
      const rotateRaw = Number(req.query.rotateDeg ?? 0);
      const rotateDeg =
        rotateRaw === 90 || rotateRaw === 180 || rotateRaw === 270 ? rotateRaw : 0;
      const flipH = req.query.flipH === '1';
      const flipV = req.query.flipV === '1';
      const zoomRaw = Number(req.query.zoom ?? 1);
      const zoom = Number.isFinite(zoomRaw) ? Math.max(1, Math.min(3, zoomRaw)) : 1;
      const mono = req.query.mono === '1';
      const normalize = req.query.normalize === '1';

      if (format === 'mp4' && !caps.encoders.h264) {
        res.status(503).json({ error: 'H.264 encoder is unavailable on this server.' });
        return;
      }
      if (format === 'webm' && !caps.encoders.vp9) {
        res.status(503).json({ error: 'VP9 encoder is unavailable on this server.' });
        return;
      }

      if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
        res.status(429).json({ error: 'Video encoder is busy. Try again in a few seconds.' });
        return;
      }

      activeMediaJobs += 1;
      const encodeJob = startTrackedMediaJob(
        'encode',
        String(req.headers['content-type'] || 'media clip').slice(0, 60)
      );
      let tempDir = '';
      try {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'velox-encode-'));
        const contentTypeHeader = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const inExt = contentTypeHeader.includes('mp4') ? 'mp4' : 'webm';
        const inputPath = path.join(tempDir, `input.${inExt}`);
        const outputPath = path.join(tempDir, `output.${format}`);
        await fs.writeFile(inputPath, inputBuf);

        let hasAudio = true;
        if (caps.ffprobeAvailable) {
          try {
            const info = await probeLocalFileWithFfprobe(inputPath);
            hasAudio = Boolean(info.audio);
          } catch {
            hasAudio = true;
          }
        }

        const spec = MEDIA_QUALITY_SPECS[qualityKey];
        const vf: string[] = [];
        if (zoom > 1.01) {
          const z = zoom.toFixed(4);
          vf.push(`crop=iw/${z}:ih/${z}:(iw-iw/${z})/2:(ih-ih/${z})/2`);
        }
        if (rotateDeg === 90) {
          vf.push('transpose=1');
        } else if (rotateDeg === 180) {
          vf.push('transpose=1', 'transpose=1');
        } else if (rotateDeg === 270) {
          vf.push('transpose=2');
        }
        if (flipH) vf.push('hflip');
        if (flipV) vf.push('vflip');
        if (Math.abs(speed - 1) >= 0.01) {
          vf.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
        }
        vf.push(
          `scale='min(${spec.maxDim},iw)':-2`,
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          'format=yuv420p'
        );

        const af: string[] = [];
        if (hasAudio) {
          af.push(...buildAtempoFilterChain(speed));
          if (mono) {
            af.push('pan=mono|c0=0.5*c0+0.5*c1');
          }
          if (normalize) {
            af.push('loudnorm=I=-16:TP=-1.5:LRA=11');
          }
        }

        const args: string[] = [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          inputPath,
          '-vf',
          vf.join(','),
        ];

        if (format === 'mp4') {
          args.push(
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            spec.crfH264,
            '-movflags',
            '+faststart'
          );
          if (hasAudio && caps.encoders.aac) {
            if (af.length > 0) args.push('-af', af.join(','));
            args.push('-c:a', 'aac', '-b:a', spec.audioKbps);
          } else {
            args.push('-an');
          }
        } else {
          args.push(
            '-c:v',
            'libvpx-vp9',
            '-deadline',
            'realtime',
            '-cpu-used',
            '4',
            '-b:v',
            '0',
            '-crf',
            spec.crfVp9
          );
          if (hasAudio && caps.encoders.opus) {
            if (af.length > 0) args.push('-af', af.join(','));
            args.push('-c:a', 'libopus', '-b:a', spec.audioKbps);
          } else {
            args.push('-an');
          }
        }

        args.push(outputPath);

        const encRes = await runProcess('ffmpeg', args, 60_000, 128 * 1024);
        if (encRes.code !== 0) {
          res.status(422).json({
            error: encRes.stderr.trim().slice(0, 180) || 'FFmpeg could not encode the clip.',
          });
          return;
        }

        const outBuf = await fs.readFile(outputPath);
        res.setHeader('Content-Type', format === 'mp4' ? 'video/mp4' : 'video/webm');
        res.setHeader('Content-Length', String(outBuf.byteLength));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Velox-Encoder', format === 'mp4' ? 'ffmpeg-h264' : 'ffmpeg-vp9');
        res.send(outBuf);
      } catch (err) {
        finishTrackedMediaJob(encodeJob, 'failed');
        if (!res.headersSent) {
          res.status(500).json({
            error:
              err instanceof Error && err.message.length < 180
                ? err.message
                : 'Video encoding failed.',
          });
        }
      } finally {
        if (encodeJob.status === 'running') {
          finishTrackedMediaJob(encodeJob, 'completed');
        }
        activeMediaJobs = Math.max(0, activeMediaJobs - 1);
        if (tempDir) {
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    }
  );

  // Rate limiter tuned for live chat polling (~15 req/min typical)
  const apiLiveChatLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'api-live-chat',
  });

  function extractYouTubeChatContinuation(node: unknown): {
    continuation: string | null;
    pollIntervalMs: number;
  } {
    const renderer = node as {
      continuations?: Array<{
        invalidationContinuationData?: { continuation?: string; timeoutMs?: number };
        timedContinuationData?: { continuation?: string; timeoutMs?: number };
        reloadContinuationData?: { continuation?: string };
        liveChatReplayContinuationData?: { continuation?: string; timeUntilLastMessageMsec?: number };
      }>;
    } | null;

    const list = renderer?.continuations;
    if (!Array.isArray(list)) return { continuation: null, pollIntervalMs: 4000 };
    for (const item of list) {
      if (item?.invalidationContinuationData?.continuation) {
        return {
          continuation: item.invalidationContinuationData.continuation,
          pollIntervalMs: Math.max(
            2500,
            Math.min(12000, Number(item.invalidationContinuationData.timeoutMs || 4000))
          ),
        };
      }
      if (item?.timedContinuationData?.continuation) {
        return {
          continuation: item.timedContinuationData.continuation,
          pollIntervalMs: Math.max(
            2500,
            Math.min(12000, Number(item.timedContinuationData.timeoutMs || 4000))
          ),
        };
      }
      if (item?.reloadContinuationData?.continuation) {
        return { continuation: item.reloadContinuationData.continuation, pollIntervalMs: 4000 };
      }
      if (item?.liveChatReplayContinuationData?.continuation) {
        return {
          continuation: item.liveChatReplayContinuationData.continuation,
          pollIntervalMs: 4500,
        };
      }
    }
    return { continuation: null, pollIntervalMs: 4000 };
  }

  function parseYouTubeChatRunsToText(node: unknown): string {
    const runs = (node as { runs?: Array<{ text?: string; emoji?: { shortcuts?: string[]; isCustomEmoji?: boolean; image?: { accessibility?: { accessibilityData?: { label?: string } } } } }> })?.runs;
    if (Array.isArray(runs)) {
      return sanitizePlainText(
        runs
          .map((r) => {
            if (typeof r?.text === 'string') return r.text;
            const shortcut = r?.emoji?.shortcuts?.[0];
            if (shortcut) return shortcut;
            const label = r?.emoji?.image?.accessibility?.accessibilityData?.label;
            return label ? `:${label}:` : '';
          })
          .join(''),
        400
      );
    }
    const simple = (node as { simpleText?: string })?.simpleText;
    return typeof simple === 'string' ? sanitizePlainText(simple, 400) : '';
  }

  function extractYouTubeChatBadge(
    authorBadges?: Array<{
      liveChatAuthorBadgeRenderer?: {
        tooltip?: string;
        icon?: { iconType?: string };
      };
    }>
  ): 'owner' | 'moderator' | 'member' | undefined {
    if (!Array.isArray(authorBadges)) return undefined;
    for (const b of authorBadges) {
      const iconType = String(b?.liveChatAuthorBadgeRenderer?.icon?.iconType || '').toUpperCase();
      const tip = String(b?.liveChatAuthorBadgeRenderer?.tooltip || '').toLowerCase();
      if (iconType === 'OWNER' || tip.includes('owner')) return 'owner';
      if (iconType === 'MODERATOR' || tip.includes('moderator')) return 'moderator';
      if (tip.includes('member')) return 'member';
    }
    return undefined;
  }

  function parseYouTubeChatActions(actions: unknown): Array<{
    id: string;
    authorName: string;
    authorAvatarUrl?: string;
    authorBadge?: 'owner' | 'moderator' | 'member';
    message: string;
    timestampText: string;
    isSuperChat?: boolean;
    amountText?: string;
    receivedAt: number;
  }> {
    if (!Array.isArray(actions)) return [];
    const now = Date.now();
    const out: Array<{
      id: string;
      authorName: string;
      authorAvatarUrl?: string;
      authorBadge?: 'owner' | 'moderator' | 'member';
      message: string;
      timestampText: string;
      isSuperChat?: boolean;
      amountText?: string;
      receivedAt: number;
    }> = [];

    for (const action of actions) {
      const addChatItem = (action as { addChatItemAction?: { item?: Record<string, unknown> } })
        ?.addChatItemAction;
      const item = addChatItem?.item;
      if (!item || typeof item !== 'object') continue;

      const textRenderer = item.liveChatTextMessageRenderer as
        | {
            id?: string;
            authorName?: unknown;
            authorPhoto?: { thumbnails?: Array<{ url?: string; width?: number }> };
            authorBadges?: Array<{
              liveChatAuthorBadgeRenderer?: { tooltip?: string; icon?: { iconType?: string } };
            }>;
            message?: unknown;
            timestampText?: unknown;
          }
        | undefined;

      if (textRenderer?.id) {
        const message = parseYouTubeChatRunsToText(textRenderer.message);
        const authorName = sanitizePlainText(getTextFromRuns(textRenderer.authorName), 80) || 'Viewer';
        if (message) {
          out.push({
            id: sanitizePlainText(textRenderer.id, 120),
            authorName,
            authorAvatarUrl: pickBestThumb(textRenderer.authorPhoto?.thumbnails),
            authorBadge: extractYouTubeChatBadge(textRenderer.authorBadges),
            message,
            timestampText:
              sanitizePlainText(getTextFromRuns(textRenderer.timestampText), 24) || 'LIVE',
            receivedAt: now,
          });
        }
        continue;
      }

      const paidRenderer = item.liveChatPaidMessageRenderer as
        | {
            id?: string;
            authorName?: unknown;
            authorPhoto?: { thumbnails?: Array<{ url?: string; width?: number }> };
            authorBadges?: Array<{
              liveChatAuthorBadgeRenderer?: { tooltip?: string; icon?: { iconType?: string } };
            }>;
            message?: unknown;
            purchaseAmountText?: unknown;
            timestampText?: unknown;
          }
        | undefined;

      if (paidRenderer?.id) {
        const message = parseYouTubeChatRunsToText(paidRenderer.message);
        const amountText = sanitizePlainText(getTextFromRuns(paidRenderer.purchaseAmountText), 32);
        out.push({
          id: sanitizePlainText(paidRenderer.id, 120),
          authorName: sanitizePlainText(getTextFromRuns(paidRenderer.authorName), 80) || 'Supporter',
          authorAvatarUrl: pickBestThumb(paidRenderer.authorPhoto?.thumbnails),
          authorBadge: extractYouTubeChatBadge(paidRenderer.authorBadges),
          message: message || `Super Chat (${amountText || 'Tip'})`,
          timestampText:
            sanitizePlainText(getTextFromRuns(paidRenderer.timestampText), 24) || 'LIVE',
          isSuperChat: true,
          amountText: amountText || undefined,
          receivedAt: now,
        });
        continue;
      }

      const memberRenderer = item.liveChatMembershipItemRenderer as
        | {
            id?: string;
            authorName?: unknown;
            authorPhoto?: { thumbnails?: Array<{ url?: string; width?: number }> };
            headerSubtext?: unknown;
            timestampText?: unknown;
          }
        | undefined;

      if (memberRenderer?.id) {
        out.push({
          id: sanitizePlainText(memberRenderer.id, 120),
          authorName: sanitizePlainText(getTextFromRuns(memberRenderer.authorName), 80) || 'Member',
          authorAvatarUrl: pickBestThumb(memberRenderer.authorPhoto?.thumbnails),
          authorBadge: 'member',
          message:
            sanitizePlainText(getTextFromRuns(memberRenderer.headerSubtext), 200) ||
            'Joined as a channel member',
          timestampText:
            sanitizePlainText(getTextFromRuns(memberRenderer.timestampText), 24) || 'LIVE',
          receivedAt: now,
        });
      }

      if (out.length >= 100) break;
    }

    return out;
  }

  async function fetchYouTubeLiveChatBatch(params: {
    continuation: string;
    apiKey: string;
    clientVersion: string;
  }) {
    const endpoint = `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(
      params.apiKey
    )}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: params.clientVersion,
              hl: 'en',
              gl: 'US',
            },
          },
          continuation: params.continuation,
        }),
      });
      if (!resp.ok) {
        await resp.body?.cancel().catch(() => {});
        throw new Error('Live chat upstream request was rejected.');
      }
      const rawText = await readResponseTextWithLimit(resp, 2_000_000);
      const parsed = stripDangerousKeys(JSON.parse(rawText)) as {
        continuationContents?: {
          liveChatContinuation?: {
            actions?: unknown[];
            continuations?: unknown[];
          };
        };
      };
      const chatCont = parsed?.continuationContents?.liveChatContinuation;
      const next = extractYouTubeChatContinuation(chatCont);
      const messages = parseYouTubeChatActions(chatCont?.actions);
      return {
        messages,
        continuation: next.continuation,
        pollIntervalMs: next.pollIntervalMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function extractTwitchChannelFromUrl(safeUrl: URL): string | null {
    const host = safeUrl.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'twitch.tv' && host !== 'm.twitch.tv') return null;
    const parts = safeUrl.pathname.split('/').filter(Boolean);
    if (parts.length !== 1) return null;
    const candidate = parts[0].toLowerCase();
    return /^[a-z0-9_]{3,25}$/.test(candidate) ? candidate : null;
  }

  // Extract live chat messages (YouTube live chat polling, Twitch channel chat, or host webpage chat embeds)
  app.get('/api/live-chat', apiLiveChatLimiter, async (req, res) => {
    const parsedQuery = ApiLiveChatQuerySchema.safeParse({
      videoId:
        typeof req.query.videoId === 'string' && req.query.videoId.trim()
          ? req.query.videoId
          : undefined,
      channel:
        typeof req.query.channel === 'string' && req.query.channel.trim()
          ? req.query.channel
          : undefined,
      url:
        typeof req.query.url === 'string' && req.query.url.trim()
          ? req.query.url
          : undefined,
      continuation:
        typeof req.query.continuation === 'string' && req.query.continuation.trim()
          ? req.query.continuation
          : undefined,
      apiKey:
        typeof req.query.apiKey === 'string' && req.query.apiKey.trim()
          ? req.query.apiKey
          : undefined,
      clientVersion:
        typeof req.query.clientVersion === 'string' && req.query.clientVersion.trim()
          ? req.query.clientVersion
          : undefined,
      embedDomain:
        typeof req.query.embedDomain === 'string' && req.query.embedDomain.trim()
          ? req.query.embedDomain
          : undefined,
    });

    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid live chat request parameters.' });
      return;
    }

    const q = parsedQuery.data;
    const safeDomain = q.embedDomain || 'localhost';

    try {
      // Fast-path polling for YouTube live chat continuation tokens
      if (q.continuation && q.apiKey) {
        const batch = await fetchYouTubeLiveChatBatch({
          continuation: q.continuation,
          apiKey: q.apiKey,
          clientVersion: q.clientVersion || '2.20250101.00.00',
        });
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          provider: 'youtube',
          isLive: true,
          messages: batch.messages,
          continuation: batch.continuation,
          apiKey: q.apiKey,
          clientVersion: q.clientVersion || '2.20250101.00.00',
          pollIntervalMs: batch.pollIntervalMs,
          embedChatUrl: q.videoId
            ? `https://www.youtube.com/live_chat?v=${encodeURIComponent(q.videoId)}&embed_domain=${encodeURIComponent(safeDomain)}`
            : null,
        });
        return;
      }

      let ytId = q.videoId || null;
      let twitchChannel = q.channel?.toLowerCase() || null;
      let safeUrl: URL | null = null;

      if (q.url) {
        safeUrl = await validatePublicHttpUrl(q.url);
        if (!ytId) ytId = extractYouTubeIdFromUrl(safeUrl);
        if (!twitchChannel) twitchChannel = extractTwitchChannelFromUrl(safeUrl);
      }

      // 1. YouTube Live Stream & Chat Extraction
      if (ytId) {
        const { response } = await safePublicFetch(`https://www.youtube.com/watch?v=${ytId}&hl=en`, {
          timeoutMs: 8500,
          maxRedirects: 2,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          res.status(response.status || 502).json({ error: 'Could not reach YouTube stream page.' });
          return;
        }
        const html = await readResponseTextWithLimit(response, 4_500_000);
        const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as Record<
          string,
          unknown
        > | null;
        const initialData = extractBalancedJsonObject(html, 'ytInitialData =') as Record<
          string,
          unknown
        > | null;

        const videoDetails = (playerResp?.videoDetails || {}) as {
          title?: string;
          author?: string;
          viewCount?: string;
          isLive?: boolean;
          isLiveContent?: boolean;
        };
        const liveDetails = (
          playerResp?.microformat as {
            playerMicroformatRenderer?: { liveBroadcastDetails?: { isLiveNow?: boolean } };
          }
        )?.playerMicroformatRenderer?.liveBroadcastDetails;
        const isLiveNow = Boolean(videoDetails.isLive || liveDetails?.isLiveNow);
        const isLiveContent = Boolean(isLiveNow || videoDetails.isLiveContent);

        const chatRenderer = findObjectByKey(initialData, 'liveChatRenderer') as Record<
          string,
          unknown
        > | null;
        const apiKeyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([A-Za-z0-9_-]{20,80})"/);
        const clientVerMatch = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([0-9.]{3,24})"/);
        const apiKey = apiKeyMatch?.[1] || null;
        const clientVersion = clientVerMatch?.[1] || '2.20250101.00.00';

        const initialCont = extractYouTubeChatContinuation(chatRenderer);
        let messages: ReturnType<typeof parseYouTubeChatActions> = [];
        let nextCont = initialCont.continuation;
        let pollIntervalMs = initialCont.pollIntervalMs;

        if (nextCont && apiKey) {
          try {
            const firstBatch = await fetchYouTubeLiveChatBatch({
              continuation: nextCont,
              apiKey,
              clientVersion,
            });
            messages = firstBatch.messages;
            nextCont = firstBatch.continuation || nextCont;
            pollIntervalMs = firstBatch.pollIntervalMs;
          } catch {
            // Fall back cleanly to embed chat URL if live chat polling is blocked
          }
        }

        const embedChatUrl = isLiveContent || Boolean(chatRenderer)
          ? `https://www.youtube.com/live_chat?v=${encodeURIComponent(ytId)}&embed_domain=${encodeURIComponent(safeDomain)}`
          : null;

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          provider: 'youtube',
          isLive: isLiveNow || Boolean(chatRenderer),
          title: sanitizePlainText(videoDetails.title || '', 200) || undefined,
          channelName: sanitizePlainText(videoDetails.author || '', 120) || undefined,
          viewerCountText:
            videoDetails.viewCount && /^\d+$/.test(videoDetails.viewCount)
              ? `${formatCompactServerNumber(Number(videoDetails.viewCount))} ${isLiveNow ? 'watching' : 'views'}`
              : undefined,
          messages,
          continuation: nextCont,
          apiKey,
          clientVersion,
          pollIntervalMs,
          embedChatUrl,
          note:
            !isLiveNow && !chatRenderer
              ? 'This video does not have an active YouTube live chat.'
              : messages.length === 0 && !nextCont
                ? 'Live chat may be disabled or replay-restricted by the creator.'
                : undefined,
        });
        return;
      }

      // 2. Twitch Livestream Channel Metadata & Chat Embed
      if (twitchChannel) {
        let title = `${twitchChannel} on Twitch`;
        try {
          const { response } = await safePublicFetch(`https://www.twitch.tv/${twitchChannel}`, {
            timeoutMs: 6500,
            maxRedirects: 2,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VeloxLiveChat/1.0)' },
          });
          if (response.ok) {
            const html = await readResponseTextWithLimit(response, 350_000);
            const ogTitle = html.match(
              /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
            )?.[1];
            if (ogTitle) title = sanitizePlainText(decodeHtmlAttr(ogTitle), 180);
          } else {
            await response.body?.cancel().catch(() => {});
          }
        } catch {
          // Keep default Twitch channel label
        }

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          provider: 'twitch',
          isLive: true,
          title,
          channelName: twitchChannel,
          messages: [],
          embedChatUrl: `https://www.twitch.tv/embed/${encodeURIComponent(twitchChannel)}/chat?parent=${encodeURIComponent(safeDomain)}&darkpopout`,
          note: 'Twitch live chat loads directly from Twitch inside the docked panel.',
        });
        return;
      }

      // 3. Generic host webpage: inspect for embedded YouTube/Twitch live chat frames
      if (safeUrl) {
        const { response } = await safePublicFetch(safeUrl.toString(), {
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VeloxLiveChat/1.0)' },
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          res.json({
            provider: 'none',
            isLive: false,
            messages: [],
            note: 'No live chat feed found on the hosting page.',
          });
          return;
        }
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
          await response.body?.cancel().catch(() => {});
          res.json({
            provider: 'none',
            isLive: contentType.includes('mpegurl'),
            messages: [],
            note: 'Direct media stream does not include a host chat page.',
          });
          return;
        }
        const html = await readResponseTextWithLimit(response, 800_000);
        const ytChatMatch = html.match(
          /https?:\/\/(?:www\.)?youtube\.com\/live_chat\?[^"'<>\s]*v=([A-Za-z0-9_-]{11})/i
        );
        if (ytChatMatch?.[1]) {
          const foundId = ytChatMatch[1];
          res.json({
            provider: 'youtube',
            isLive: true,
            messages: [],
            embedChatUrl: `https://www.youtube.com/live_chat?v=${encodeURIComponent(foundId)}&embed_domain=${encodeURIComponent(safeDomain)}`,
            note: 'Detected embedded YouTube live chat on the hosting page.',
          });
          return;
        }
        const twChatMatch = html.match(
          /https?:\/\/(?:www\.)?twitch\.tv\/embed\/([A-Za-z0-9_]{3,25})\/chat/i
        );
        if (twChatMatch?.[1]) {
          const foundCh = twChatMatch[1].toLowerCase();
          res.json({
            provider: 'twitch',
            isLive: true,
            channelName: foundCh,
            messages: [],
            embedChatUrl: `https://www.twitch.tv/embed/${encodeURIComponent(foundCh)}/chat?parent=${encodeURIComponent(safeDomain)}&darkpopout`,
            note: 'Detected embedded Twitch live chat on the hosting page.',
          });
          return;
        }

        const mentionsLive = /"isLive"\s*:\s*true|property=["']og:type["'][^>]+content=["']video\.live["']/i.test(
          html
        );
        res.json({
          provider: 'webpage',
          isLive: mentionsLive,
          messages: [],
          note: mentionsLive
            ? 'Livestream detected, but the host website does not expose a public live chat feed.'
            : 'No live chat feed found on this page.',
        });
        return;
      }

      res.status(400).json({ error: 'Provide a YouTube videoId, Twitch channel, or URL.' });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error && err.message.length < 180
            ? err.message
            : 'Unable to extract live chat from the hosting site.',
      });
    }
  });

  // Protected Admin Health & Media Job Monitor routes (Firebase ID token + RBAC check)
  app.get('/api/admin/health', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    const snapshot = await buildAdminHealthSnapshot(caller.role, false);
    res.setHeader('Cache-Control', 'no-store');
    res.json(snapshot);
  });

  app.post('/api/admin/reprobe', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    if (caller.role !== 'owner' && caller.role !== 'admin') {
      res.status(403).json({ error: 'Only Owner or Admin accounts can re-probe encoders.' });
      return;
    }
    const snapshot = await buildAdminHealthSnapshot(caller.role, true);
    res.setHeader('Cache-Control', 'no-store');
    res.json(snapshot);
  });

  // Safe isolated Python 3.11 helper engine (stdlib-only, no shell, stdin/stdout JSON)
  const PYTHON_SCRIPT_BASE = path.resolve(__dirname, 'scripts');
  const PYTHON_SCRIPT_PATH = path.resolve(PYTHON_SCRIPT_BASE, 'velox_py_engine.py');
  const MAX_PYTHON_STDOUT_BYTES = 512 * 1024;
  const MAX_CONCURRENT_PYTHON_JOBS = 4;
  let activePythonJobs = 0;

  const PythonHistoryEntrySchema = z.object({
    title: z.string().max(240).optional(),
    domain: z.string().max(120).optional(),
    url: z.string().max(600).optional(),
    sourceKind: z.string().max(32).optional(),
    durationSec: z.number().finite().min(0).max(86_400 * 14).optional(),
    watchedSec: z.number().finite().min(0).max(86_400 * 14).optional(),
    lastPositionSec: z.number().finite().min(0).max(86_400 * 14).optional(),
    playbackSpeed: z.number().finite().min(0.1).max(20).optional(),
    playCount: z.number().int().min(1).max(10_000).optional(),
    lastWatchedAt: z.number().finite().min(0).max(4.1e12).optional(),
    completed: z.boolean().optional(),
  });

  const PythonAnalyzeHistorySchema = z.object({
    entries: z.array(PythonHistoryEntrySchema).max(500),
    exportFormat: z.enum(['none', 'csv', 'markdown', 'json']).optional().default('none'),
  });

  const PythonParseSubtitlesSchema = z.object({
    text: z.string().min(1).max(95_000),
    chapterGapSec: z.number().finite().min(2).max(300).optional().default(12),
  });

  const PythonPlanPacingSchema = z.object({
    totalMinutes: z.number().finite().positive().max(100_000),
    targetBudgetMinutes: z.number().finite().min(0).max(100_000).optional().default(0),
    dailyMinutes: z.number().finite().min(5).max(960).optional().default(45),
    breakEveryMinutes: z.number().finite().min(0).max(240).optional().default(25),
    breakDurationMinutes: z.number().finite().min(0).max(60).optional().default(5),
    currentSpeed: z.number().finite().min(0.25).max(20).optional().default(1.5),
  });

  async function runPythonEngine(
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!PYTHON_SCRIPT_PATH.startsWith(PYTHON_SCRIPT_BASE + path.sep)) {
      throw new Error('Python helper script path validation failed.');
    }
    try {
      await fs.access(PYTHON_SCRIPT_PATH);
    } catch {
      throw new Error('Python helper script is not available on this server.');
    }
    if (activePythonJobs >= MAX_CONCURRENT_PYTHON_JOBS) {
      throw new Error('Python engine is busy right now. Try again in a moment.');
    }

    activePythonJobs += 1;
    try {
      return await new Promise<Record<string, unknown>>((resolve, reject) => {
        const child = spawn('python3', ['-I', '-S', PYTHON_SCRIPT_PATH], {
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let settled = false;
        let stdoutBytes = 0;
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];

        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn();
        };

        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          finish(() => reject(new Error('Python task timed out.')));
        }, 5000);

        child.on('error', () => {
          finish(() => reject(new Error('Python 3 runtime is not installed on this server.')));
        });

        child.stdout.on('data', (chunk: Buffer) => {
          stdoutBytes += chunk.length;
          if (stdoutBytes > MAX_PYTHON_STDOUT_BYTES) {
            child.kill('SIGKILL');
            finish(() => reject(new Error('Python output exceeded safety size limit.')));
            return;
          }
          stdoutChunks.push(chunk);
        });

        child.stderr.on('data', (chunk: Buffer) => {
          if (stderrChunks.length < 8) stderrChunks.push(chunk);
        });

        child.on('close', (code) => {
          if (settled) return;
          if (code !== 0) {
            finish(() => reject(new Error('Python helper exited unexpectedly.')));
            return;
          }
          try {
            const raw = Buffer.concat(stdoutChunks).toString('utf8');
            const parsed = JSON.parse(raw) as unknown;
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              finish(() => reject(new Error('Python helper returned an invalid response.')));
              return;
            }
            finish(() => resolve(parsed as Record<string, unknown>));
          } catch {
            finish(() => reject(new Error('Could not parse Python helper response.')));
          }
        });

        child.stdin.on('error', () => {
          // Ignore broken pipe if child exited early
        });
        child.stdin.end(JSON.stringify(payload), 'utf8');
      });
    } finally {
      activePythonJobs = Math.max(0, activePythonJobs - 1);
    }
  }

  app.get('/api/python/status', apiHeavyLimiter, async (_req, res) => {
    try {
      const result = await runPythonEngine({ action: 'capabilities' });
      res.setHeader('Cache-Control', 'private, max-age=120');
      res.json(result);
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Python engine unavailable.',
      });
    }
  });

  app.post('/api/python/analyze-history', apiHeavyLimiter, async (req, res) => {
    const parsed = PythonAnalyzeHistorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid watch history analysis payload.' });
      return;
    }
    try {
      const result = await runPythonEngine({
        action: 'analyze_history',
        entries: parsed.data.entries,
        exportFormat: parsed.data.exportFormat,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.ok === false ? 400 : 200).json(result);
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Python analytics failed.',
      });
    }
  });

  app.post('/api/python/parse-subtitles', apiHeavyLimiter, async (req, res) => {
    const parsed = PythonParseSubtitlesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'Paste valid SRT, WebVTT, or timestamp lines (max 95,000 characters).',
      });
      return;
    }
    try {
      const result = await runPythonEngine({
        action: 'parse_subtitles',
        text: parsed.data.text,
        chapterGapSec: parsed.data.chapterGapSec,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.ok === false ? 400 : 200).json(result);
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Python subtitle parser failed.',
      });
    }
  });

  app.post('/api/python/plan-pacing', apiHeavyLimiter, async (req, res) => {
    const parsed = PythonPlanPacingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'Enter valid positive durations and daily budget values.',
      });
      return;
    }
    try {
      const result = await runPythonEngine({
        action: 'plan_pacing',
        ...parsed.data,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.ok === false ? 400 : 200).json(result);
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Python pacing planner failed.',
      });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error sanitizer (prevents stack trace or malformed-JSON HTML leaks)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 400;
    const isBodyTooLarge = (err as { type?: string })?.type === 'entity.too.large';
    if (req.path.startsWith('/api')) {
      res.status(isBodyTooLarge ? 413 : status).json({
        error: isBodyTooLarge ? 'Request payload too large.' : 'Invalid request payload.',
      });
      return;
    }
    res.status(status).send('Bad Request');
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (isBlockedStaticPath(req.path, req.originalUrl)) {
        res.status(404).send('Not Found');
        return;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use((req, res, next) => {
      if (isBlockedStaticPath(req.path)) {
        res.status(404).send('Not Found');
        return;
      }
      next();
    });
    app.use(express.static(distDir, { dotfiles: 'deny' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Velox server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VELOX_NO_LISTEN !== '1') {
  startServer();
}
