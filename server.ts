import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  acquireUserEncodeSlot,
  checkMediaDomainPolicy,
  checkMediaQuota,
  createRequireMediaAuthOrTicket,
  getMediaDomainPolicy,
  getUserMediaQuotaSnapshot,
  issueMediaTicket,
  recordDownloadBytes,
  releaseUserEncodeSlot,
  requireFirebaseAuth,
  requireFirebaseAuthOrMediaTicket,
  sanitizeDomainList,
  setRuntimeMediaDomainPolicy,
} from './server/mediaAuth.ts';
import type { AuthenticatedMediaRequest, MediaTicketPurpose } from './server/mediaAuth.ts';
import {
  consumeWebAuthnChallenge,
  decryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSetup,
  hashRecoveryCode,
  issueFreshVerificationProof,
  issueWebAuthnChallenge,
  verifyTotpCode,
  verifyWebAuthnAssertionSignature,
} from './server/staffSecurity.ts';
import { createImageOptimizerHandler } from './server/imageOptimizer.ts';
import { createHlsRelayHandlers } from './server/hlsRelay.ts';
import {
  applyStaticCacheHeaders,
  createCompressedStaticMiddleware,
  createResponseCompressionMiddleware,
} from './server/staticCompression.ts';
import {
  handleSharePosterRequest,
  injectBrandedShareOgMeta,
} from './server/sharePoster.ts';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import {
  discoverOembedMediaFromHtml,
  extractJsonLdVideoFromHtml,
  getExtraPlatformStreamHeaders,
  isAllowedEmbedUrl,
  resolveExtendedPlatformVideo,
} from './server/platformResolvers.ts';
import { observabilityStore } from './server/observabilityStore.ts';
import type { FallbackEmbedInfo, ResolverDeps } from './server/platformResolvers.ts';
import { attachWatchRoomServer } from './server/watchRooms.ts';
import {
  ApiAiTranscriptUrlSchema,
  ApiLiveChatQuerySchema,
  ApiUrlPayloadSchema,
  ApiVideoDetailsQuerySchema,
  ApiYouTubeChaptersQuerySchema,
  ApiYouTubeTranscriptQuerySchema,
  hasControlChars,
  LocalShareCodeSchema,
  LocalShareCreatePayloadSchema,
  sanitizePlainText,
  stripDangerousKeys,
} from './src/utils/runtimeValidation.ts';

// Dedicated module-scope audio client pinned to v1beta (SDK 3.0+ defaults to v1 where gemini-3.5-transcribe returns 404).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const translateAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const TranscriptTranslateBodySchema = z.object({
  targetLanguageCode: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, 'Invalid target language code.'),
  targetLanguageName: z.string().trim().min(1).max(60),
  cues: z
    .array(
      z.object({
        index: z.number().int().min(0).max(50000),
        text: z.string().max(1000),
      })
    )
    .min(1)
    .max(60),
});

const MAX_TRANSCRIPT_MEDIA_BYTES = 60 * 1024 * 1024;
const MAX_TRANSCRIPT_DURATION_SEC = 20 * 60;
const TRANSCRIPT_CHUNK_MIN_SEC = 8;
const TRANSCRIPT_CHUNK_TARGET_SEC = 18;
const TRANSCRIPT_CHUNK_MAX_SEC = 28;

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
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(5000) }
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
      signal: AbortSignal.timeout(5000),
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

function sanitizeAcceptRangesHeader(raw: string | null): 'bytes' | 'none' {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'none' ? 'none' : 'bytes';
}

function isDomainOrSubdomain(hostname: string, domains: string[]): boolean {
  const host = hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

async function pipeUpstreamMediaStream(
  upstream: globalThis.Response,
  _req: Request,
  res: Response,
  options: {
    rawMime: string;
    maxBytes: number;
    allowPartial: boolean;
    onBytes?: (bytes: number) => void;
  }
): Promise<number> {
  if (options.allowPartial && upstream.status === 206) {
    res.status(206);
  } else {
    res.status(200);
  }
  res.setHeader('Content-Type', options.rawMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Accept-Ranges', sanitizeAcceptRangesHeader(upstream.headers.get('accept-ranges')));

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
    return 0;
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
  options.onBytes?.(streamedBytes);
  return streamedBytes;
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
      lower.startsWith('64:ff9b:') ||
      lower.startsWith('2001:db8:') ||
      lower.startsWith('2001:0:') ||
      lower.startsWith('2002:') ||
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

interface ValidatedPublicTarget {
  url: URL;
  pinnedAddress: string;
  family: 4 | 6;
}

async function resolveAndValidatePublicHttpUrl(
  rawUrl: string
): Promise<ValidatedPublicTarget> {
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

  const ipVersion = net.isIP(host);
  if (ipVersion) {
    if (isPrivateOrBlockedIP(host)) {
      throw new Error('Private IP addresses are not permitted.');
    }
    return {
      url: parsed,
      pinnedAddress: host,
      family: ipVersion === 6 ? 6 : 4,
    };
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

  const chosen = records[0];
  return {
    url: parsed,
    pinnedAddress: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const validated = await resolveAndValidatePublicHttpUrl(rawUrl);
  return validated.url;
}

function pinnedPublicRequest(
  target: ValidatedPublicTarget,
  opts: {
    method: 'GET' | 'HEAD' | 'POST';
    body?: string;
    timeoutMs: number;
    headers?: Record<string, string>;
  }
): Promise<globalThis.Response> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const rawHost = target.url.hostname;
    const sniHost =
      rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    const transport = isHttps ? https : http;

    const reqHeaders: Record<string, string> = {};
    if (opts.headers) {
      for (const [k, v] of Object.entries(opts.headers)) {
        if (k.toLowerCase() === 'host') continue;
        reqHeaders[k] = v;
      }
    }
    reqHeaders.Host = target.url.host;
    if (opts.method === 'POST' && opts.body !== undefined) {
      const byteLen = Buffer.byteLength(opts.body, 'utf8');
      if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
        reqHeaders['Content-Length'] = String(byteLen);
      }
    }

    let settled = false;
    const pinnedLookup = (
      _hostname: string,
      options: unknown,
      callback: (...args: unknown[]) => void
    ) => {
      const wantAll =
        Boolean(options) && typeof options === 'object' && (options as { all?: boolean }).all;
      if (wantAll) {
        callback(null, [{ address: target.pinnedAddress, family: target.family }]);
      } else {
        callback(null, target.pinnedAddress, target.family);
      }
    };

    const reqOptions: https.RequestOptions = {
      protocol: target.url.protocol,
      hostname: sniHost,
      port: target.url.port ? Number(target.url.port) : isHttps ? 443 : 80,
      path: `${target.url.pathname}${target.url.search}`,
      method: opts.method,
      headers: reqHeaders,
      lookup: pinnedLookup as unknown as https.RequestOptions['lookup'],
      ...(isHttps && !net.isIP(sniHost) ? { servername: sniHost } : {}),
    };

    const req = transport.request(reqOptions, (incoming) => {
      if (settled) {
        incoming.destroy();
        return;
      }
      settled = true;
      clearTimeout(timer);

      const status = incoming.statusCode || 502;
      const webHeaders = new Headers();
      for (const [key, val] of Object.entries(incoming.headers)) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          for (const item of val) webHeaders.append(key, item);
        } else {
          webHeaders.set(key, val);
        }
      }

      const nullBodyStatus =
        opts.method === 'HEAD' ||
        status === 204 ||
        status === 205 ||
        status === 304 ||
        (status >= 300 && status < 400);

      if (nullBodyStatus) {
        incoming.resume();
        resolve(
          new Response(null, {
            status,
            statusText: incoming.statusMessage || '',
            headers: webHeaders,
          })
        );
        return;
      }

      const webStream = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      resolve(
        new Response(webStream, {
          status,
          statusText: incoming.statusMessage || '',
          headers: webHeaders,
        })
      );
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy(new Error('Upstream request timed out.'));
    }, opts.timeoutMs);

    req.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });

    if (opts.method === 'POST' && opts.body !== undefined) {
      req.write(opts.body);
    }
    req.end();
  });
}

async function safePublicFetch(
  initialUrl: string,
  opts: {
    method?: 'GET' | 'HEAD' | 'POST';
    body?: string;
    timeoutMs: number;
    maxRedirects?: number;
    headers?: Record<string, string>;
  }
): Promise<{ response: globalThis.Response; finalUrl: URL }> {
  const maxRedirects = opts.maxRedirects ?? 3;
  let currentTarget = await resolveAndValidatePublicHttpUrl(initialUrl);
  const method = opts.method || 'GET';

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await pinnedPublicRequest(currentTarget, {
      method,
      body: method === 'POST' ? opts.body : undefined,
      timeoutMs: opts.timeoutMs,
      headers: opts.headers,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      try {
        await response.body?.cancel();
      } catch {
        // Ignore cancel failure
      }
      if (method === 'POST') {
        throw new Error('Unexpected redirect from API endpoint.');
      }
      if (!location || hop === maxRedirects) {
        throw new Error('Too many or invalid redirects from remote server.');
      }
      const nextTargetUrl = new URL(location, currentTarget.url).toString();
      currentTarget = await resolveAndValidatePublicHttpUrl(nextTargetUrl);
      continue;
    }

    return { response, finalUrl: currentTarget.url };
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
  const MAX_RATE_BUCKETS = 10_000;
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
      if (buckets.size >= MAX_RATE_BUCKETS && !buckets.has(key)) {
        for (const [k, b] of buckets.entries()) {
          if (now >= b.resetAt) buckets.delete(k);
          if (buckets.size < MAX_RATE_BUCKETS) break;
        }
        if (buckets.size >= MAX_RATE_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
      }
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

interface SocialResolvedMedia {
  kind: 'direct' | 'hls' | 'tiktok' | 'telegram';
  streamUrl?: string;
  videoId?: string;
  originalUrl: string;
  title: string;
  description?: string;
  channelName?: string;
  channelUrl?: string;
  thumbnailUrl?: string;
  durationSec?: number | null;
  proxyRecommended?: boolean;
  fallbackEmbed?: {
    kind: 'tiktok' | 'telegram';
    videoId: string;
    originalUrl: string;
    title: string;
  };
  platform: 'twitter' | 'telegram' | 'tiktok';
}

type ExtractedServerMedia =
  | { kind: 'youtube'; videoId: string; originalUrl: string; title: string }
  | { kind: 'vimeo'; videoId: string; originalUrl: string; title: string }
  | { kind: 'twitch'; channel: string; originalUrl: string; title: string }
  | {
      kind: 'tiktok' | 'telegram';
      videoId: string;
      originalUrl: string;
      title: string;
    }
  | {
      kind: 'embed';
      embedUrl: string;
      provider: string;
      originalUrl: string;
      title: string;
    }
  | {
      kind: 'hls' | 'direct';
      streamUrl: string;
      title: string;
      originalUrl?: string;
      proxyRecommended?: boolean;
      fallbackEmbed?: FallbackEmbedInfo;
    };

const BROWSER_RESOLVER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function decodeHtmlEntitiesPlain(val: string): string {
  return val
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseDurationLabelToSec(label: string): number | null {
  const cleaned = label.trim();
  const match = cleaned.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const total = h * 3600 + m * 60 + s;
  return Number.isFinite(total) && total > 0 ? total : null;
}

function formatSocialPreviewDuration(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function hostMatchesSuffix(hostname: string, suffixes: string[]): boolean {
  const lower = hostname.toLowerCase();
  return suffixes.some((suffix) => lower === suffix || lower.endsWith(`.${suffix}`));
}

function buildPlatformStreamHeaders(targetUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_RESOLVER_UA,
  };
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    if (hostMatchesSuffix(host, ['twimg.com'])) {
      headers.Referer = 'https://x.com/';
      headers.Origin = 'https://x.com';
    } else if (hostMatchesSuffix(host, ['telesco.pe', 'telegram.org'])) {
      headers.Referer = 'https://t.me/';
    } else if (
      hostMatchesSuffix(host, [
        'tiktokcdn.com',
        'tiktokcdn-us.com',
        'tiktokcdn-eu.com',
        'tikwm.com',
        'tiktokv.com',
        'byteicdn.com',
        'ibytedtos.com',
        'ttwstatic.com',
      ])
    ) {
      headers.Referer = 'https://www.tiktok.com/';
      headers.Origin = 'https://www.tiktok.com';
    } else {
      const extraHeaders = getExtraPlatformStreamHeaders(host);
      if (extraHeaders) {
        Object.assign(headers, extraHeaders);
      }
    }
  } catch {
    // Keep default headers if URL parsing fails
  }
  return headers;
}

function getPlatformResolverDeps(): ResolverDeps {
  return {
    validatePublicHttpUrl,
    safePublicFetch,
    readResponseTextWithLimit,
    resolveCandidateUrl,
    stripDangerousKeys,
    decodeHtmlEntitiesPlain,
    parseDurationLabelToSec,
    browserUserAgent: BROWSER_RESOLVER_UA,
  };
}

const TWITTER_SERVER_HOSTS = new Set([
  'twitter.com',
  'mobile.twitter.com',
  'x.com',
  'mobile.x.com',
  'fxtwitter.com',
  'fixupx.com',
  'vxtwitter.com',
  'fixvx.com',
  'twittpr.com',
]);

function parseTwitterTweetUrlServer(
  rawUrl: string
): { tweetId: string; username?: string; canonicalUrl: string } | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!TWITTER_SERVER_HOSTS.has(host)) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    const statusIdx = parts.findIndex(
      (p) => p.toLowerCase() === 'status' || p.toLowerCase() === 'statuses'
    );
    if (statusIdx === -1 || statusIdx + 1 >= parts.length) return null;
    const tweetId = parts[statusIdx + 1];
    if (!/^\d{5,25}$/.test(tweetId)) return null;
    const username =
      statusIdx > 0 &&
      parts[statusIdx - 1].toLowerCase() !== 'i' &&
      /^[A-Za-z0-9_]{1,32}$/.test(parts[statusIdx - 1])
        ? parts[statusIdx - 1]
        : undefined;
    const canonicalUrl = username
      ? `https://x.com/${username}/status/${tweetId}`
      : `https://x.com/i/status/${tweetId}`;
    return { tweetId, username, canonicalUrl };
  } catch {
    return null;
  }
}

async function resolveTwitterVideoServer(
  rawUrl: string
): Promise<SocialResolvedMedia | { error: string } | null> {
  const info = parseTwitterTweetUrlServer(rawUrl);
  if (!info) return null;

  const pickBestVariant = (
    variants: Array<{ content_type?: string; contentType?: string; url?: string; bitrate?: number }> | undefined
  ): { url: string; kind: 'direct' | 'hls' } | null => {
    if (!Array.isArray(variants) || variants.length === 0) return null;
    const mp4s = variants
      .filter((v) => {
        const ct = (v.content_type || v.contentType || '').toLowerCase();
        return typeof v.url === 'string' && (ct.includes('mp4') || /\.mp4(\?|$)/i.test(v.url));
      })
      .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    if (mp4s[0]?.url) {
      return { url: mp4s[0].url, kind: 'direct' };
    }
    const hls = variants.find((v) => {
      const ct = (v.content_type || v.contentType || '').toLowerCase();
      return typeof v.url === 'string' && (ct.includes('mpegurl') || v.url.includes('.m3u8'));
    });
    if (hls?.url) {
      return { url: hls.url, kind: 'hls' };
    }
    return null;
  };

  let sawTweetWithoutVideo = false;

  // 1. FxTwitter public API v2
  for (const apiUrl of [
    `https://api.fxtwitter.com/2/status/${info.tweetId}`,
    `https://api.fxtwitter.com/${info.username || 'i'}/status/${info.tweetId}`,
  ]) {
    try {
      const { response } = await safePublicFetch(apiUrl, {
        timeoutMs: 6500,
        maxRedirects: 2,
        headers: {
          'User-Agent': 'VeloxMediaResolver/1.0 (+https://velox.app)',
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        continue;
      }
      const rawText = await readResponseTextWithLimit(response, 350_000);
      const data = stripDangerousKeys(JSON.parse(rawText)) as {
        tweet?: {
          text?: string;
          author?: { name?: string; screen_name?: string; url?: string };
          media?: {
            videos?: Array<{
              url?: string;
              thumbnail_url?: string;
              duration?: number;
              variants?: Array<{ content_type?: string; url?: string; bitrate?: number }>;
            }>;
            all?: Array<{
              type?: string;
              url?: string;
              thumbnail_url?: string;
              duration?: number;
              variants?: Array<{ content_type?: string; url?: string; bitrate?: number }>;
            }>;
          };
        };
      };
      const tweet = data?.tweet;
      if (!tweet) continue;

      const videoObj =
        tweet.media?.videos?.[0] ||
        tweet.media?.all?.find((m) => m.type === 'video' || m.type === 'gif');

      if (!videoObj) {
        sawTweetWithoutVideo = true;
        break;
      }

      const bestVariant = pickBestVariant(videoObj.variants);
      const rawStream =
        bestVariant?.url || (typeof videoObj.url === 'string' ? videoObj.url : '');
      if (rawStream) {
        const safeStream = await validatePublicHttpUrl(rawStream);
        const screenName = tweet.author?.screen_name || info.username || '';
        const authorName = tweet.author?.name || (screenName ? `@${screenName}` : 'X / Twitter');
        const text = typeof tweet.text === 'string' ? tweet.text.trim() : '';
        const shortText = text.replace(/https?:\/\/t\.co\/\S+/g, '').trim().slice(0, 90);
        const thumb =
          typeof videoObj.thumbnail_url === 'string'
            ? resolveCandidateUrl(videoObj.thumbnail_url, info.canonicalUrl) || undefined
            : undefined;
        const dur =
          typeof videoObj.duration === 'number' &&
          Number.isFinite(videoObj.duration) &&
          videoObj.duration > 0
            ? videoObj.duration
            : null;
        return {
          platform: 'twitter',
          kind:
            bestVariant?.kind === 'hls' || safeStream.pathname.toLowerCase().endsWith('.m3u8')
              ? 'hls'
              : 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: info.canonicalUrl,
          title: shortText ? `${authorName}: ${shortText}` : `X Video · ${authorName}`,
          description: text || undefined,
          channelName: screenName ? `${authorName} (@${screenName})` : authorName,
          channelUrl: screenName ? `https://x.com/${screenName}` : undefined,
          thumbnailUrl: thumb,
          durationSec: dur,
          proxyRecommended: false,
        };
      }
    } catch {
      // Try next X resolver fallback
    }
  }

  // 2. VxTwitter public API fallback
  if (!sawTweetWithoutVideo) {
    try {
      const { response } = await safePublicFetch(
        `https://api.vxtwitter.com/${info.username || 'i'}/status/${info.tweetId}`,
        {
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: {
            'User-Agent': 'VeloxMediaResolver/1.0',
            Accept: 'application/json',
          },
        }
      );
      if (response.ok) {
        const rawText = await readResponseTextWithLimit(response, 350_000);
        const data = stripDangerousKeys(JSON.parse(rawText)) as {
          text?: string;
          user_name?: string;
          user_screen_name?: string;
          media_extended?: Array<{
            type?: string;
            url?: string;
            thumbnail_url?: string;
            duration_millis?: number;
          }>;
        };
        const videoItem = data.media_extended?.find(
          (m) => (m.type === 'video' || m.type === 'gif') && typeof m.url === 'string'
        );
        if (videoItem?.url) {
          const safeStream = await validatePublicHttpUrl(videoItem.url);
          const screenName = data.user_screen_name || info.username || '';
          const authorName = data.user_name || (screenName ? `@${screenName}` : 'X / Twitter');
          const text = typeof data.text === 'string' ? data.text.trim() : '';
          const shortText = text.replace(/https?:\/\/t\.co\/\S+/g, '').trim().slice(0, 90);
          return {
            platform: 'twitter',
            kind: safeStream.pathname.toLowerCase().endsWith('.m3u8') ? 'hls' : 'direct',
            streamUrl: safeStream.toString(),
            originalUrl: info.canonicalUrl,
            title: shortText ? `${authorName}: ${shortText}` : `X Video · ${authorName}`,
            description: text || undefined,
            channelName: screenName ? `${authorName} (@${screenName})` : authorName,
            channelUrl: screenName ? `https://x.com/${screenName}` : undefined,
            thumbnailUrl:
              typeof videoItem.thumbnail_url === 'string'
                ? resolveCandidateUrl(videoItem.thumbnail_url, info.canonicalUrl) || undefined
                : undefined,
            durationSec:
              typeof videoItem.duration_millis === 'number' && videoItem.duration_millis > 0
                ? videoItem.duration_millis / 1000
                : null,
            proxyRecommended: false,
          };
        }
        if (Array.isArray(data.media_extended)) {
          sawTweetWithoutVideo = true;
        }
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Try official syndication fallback
    }
  }

  // 3. Official Twitter syndication endpoint fallback
  if (!sawTweetWithoutVideo) {
    try {
      const numericId = Number(info.tweetId);
      const token = Number.isFinite(numericId)
        ? ((numericId / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
        : 'velox';
      const { response } = await safePublicFetch(
        `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(info.tweetId)}&lang=en&token=${encodeURIComponent(token || 'velox')}`,
        {
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: {
            'User-Agent': BROWSER_RESOLVER_UA,
            Accept: 'application/json',
          },
        }
      );
      if (response.ok) {
        const rawText = await readResponseTextWithLimit(response, 350_000);
        const data = stripDangerousKeys(JSON.parse(rawText)) as {
          text?: string;
          user?: { name?: string; screen_name?: string };
          mediaDetails?: Array<{
            type?: string;
            media_url_https?: string;
            video_info?: {
              duration_millis?: number;
              variants?: Array<{ content_type?: string; url?: string; bitrate?: number }>;
            };
          }>;
        };
        const videoItem = data.mediaDetails?.find(
          (m) => (m.type === 'video' || m.type === 'animated_gif') && m.video_info?.variants
        );
        const bestVariant = pickBestVariant(videoItem?.video_info?.variants);
        if (bestVariant?.url) {
          const safeStream = await validatePublicHttpUrl(bestVariant.url);
          const screenName = data.user?.screen_name || info.username || '';
          const authorName = data.user?.name || (screenName ? `@${screenName}` : 'X / Twitter');
          const text = typeof data.text === 'string' ? data.text.trim() : '';
          const shortText = text.replace(/https?:\/\/t\.co\/\S+/g, '').trim().slice(0, 90);
          return {
            platform: 'twitter',
            kind: bestVariant.kind,
            streamUrl: safeStream.toString(),
            originalUrl: info.canonicalUrl,
            title: shortText ? `${authorName}: ${shortText}` : `X Video · ${authorName}`,
            description: text || undefined,
            channelName: screenName ? `${authorName} (@${screenName})` : authorName,
            channelUrl: screenName ? `https://x.com/${screenName}` : undefined,
            thumbnailUrl:
              typeof videoItem?.media_url_https === 'string'
                ? resolveCandidateUrl(videoItem.media_url_https, info.canonicalUrl) || undefined
                : undefined,
            durationSec:
              typeof videoItem?.video_info?.duration_millis === 'number' &&
              videoItem.video_info.duration_millis > 0
                ? videoItem.video_info.duration_millis / 1000
                : null,
            proxyRecommended: false,
          };
        }
        sawTweetWithoutVideo = true;
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Fall through to clear user error
    }
  }

  return {
    error: sawTweetWithoutVideo
      ? 'That X/Twitter post does not contain a playable video or GIF.'
      : 'Could not extract video from that X/Twitter link. Make sure the post is public and contains a video.',
  };
}

const TELEGRAM_SERVER_HOSTS = new Set(['t.me', 'telegram.me', 'telegram.dog']);
const TELEGRAM_SERVER_RESERVED = new Set([
  'addemoji',
  'addlist',
  'addstickers',
  'addtheme',
  'bg',
  'boost',
  'c',
  'contact',
  'giftcode',
  'iv',
  'joinchat',
  'login',
  'proxy',
  'setlanguage',
  'share',
  'socks',
]);

function parseTelegramPostUrlServer(
  rawUrl: string
): { channel: string; postId: string; postPath: string; canonicalUrl: string } | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!TELEGRAM_SERVER_HOSTS.has(host)) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    const offset = parts[0]?.toLowerCase() === 's' ? 1 : 0;
    if (parts.length < offset + 2) return null;
    const channel = parts[offset];
    if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(channel)) return null;
    if (TELEGRAM_SERVER_RESERVED.has(channel.toLowerCase())) return null;
    const second = parts[offset + 1];
    const third = parts[offset + 2];
    if (third && /^\d{1,12}$/.test(second) && /^\d{1,12}$/.test(third)) {
      const postPath = `${channel}/${second}/${third}`;
      return {
        channel,
        postId: third,
        postPath,
        canonicalUrl: `https://t.me/${postPath}`,
      };
    }
    if (/^\d{1,12}$/.test(second)) {
      const postPath = `${channel}/${second}`;
      return {
        channel,
        postId: second,
        postPath,
        canonicalUrl: `https://t.me/${postPath}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function parseTelegramHtmlSnippet(html: string, baseUrl: string): {
  videoUrl?: string;
  thumbnailUrl?: string;
  author?: string;
  text?: string;
  durationSec?: number | null;
} {
  const videoMatch =
    html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
    html.match(/<source[^>]+src=["']([^"']+)["']/i);
  const videoUrl = videoMatch?.[1]
    ? resolveCandidateUrl(videoMatch[1], baseUrl) || undefined
    : undefined;

  const thumbMatch =
    html.match(/tgme_widget_message_video_thumb[^>]*background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i) ||
    html.match(/<video[^>]+poster=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const thumbnailUrl = thumbMatch?.[1]
    ? resolveCandidateUrl(thumbMatch[1], baseUrl) || undefined
    : undefined;

  const authorMatch = html.match(
    /tgme_widget_message_owner_name[^>]*>([\s\S]{1,180}?)<\/(?:a|span|div)>/i
  );
  const author = authorMatch?.[1] ? decodeHtmlEntitiesPlain(authorMatch[1]) : undefined;

  const textMatch = html.match(
    /tgme_widget_message_text[^>]*>([\s\S]{1,2000}?)<\/div>/i
  );
  const text = textMatch?.[1] ? decodeHtmlEntitiesPlain(textMatch[1]) : undefined;

  const durMatch = html.match(/message_video_duration[^>]*>([^<]{1,16})<\/time>/i);
  const durationSec = durMatch?.[1] ? parseDurationLabelToSec(decodeHtmlEntitiesPlain(durMatch[1])) : null;

  return { videoUrl, thumbnailUrl, author, text, durationSec };
}

async function resolveTelegramVideoServer(
  rawUrl: string
): Promise<SocialResolvedMedia | { error: string } | null> {
  const info = parseTelegramPostUrlServer(rawUrl);
  if (!info) return null;

  const fallbackMeta: {
    author?: string;
    text?: string;
    thumbnailUrl?: string;
    durationSec?: number | null;
  } = {};

  // 1. Official public Telegram embed HTML
  try {
    const embedUrl = `https://t.me/${info.postPath}?embed=1&mode=tme`;
    const { response } = await safePublicFetch(embedUrl, {
      timeoutMs: 7000,
      maxRedirects: 2,
      headers: {
        'User-Agent': BROWSER_RESOLVER_UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    if (response.ok) {
      const html = await readResponseTextWithLimit(response, 500_000);
      const parsed = parseTelegramHtmlSnippet(html, embedUrl);
      if (parsed.author) fallbackMeta.author = parsed.author;
      if (parsed.text) fallbackMeta.text = parsed.text;
      if (parsed.thumbnailUrl) fallbackMeta.thumbnailUrl = parsed.thumbnailUrl;
      if (parsed.durationSec) fallbackMeta.durationSec = parsed.durationSec;

      if (parsed.videoUrl) {
        const safeStream = await validatePublicHttpUrl(parsed.videoUrl);
        const channelLabel = parsed.author || `@${info.channel}`;
        const shortText = (parsed.text || '').slice(0, 80);
        return {
          platform: 'telegram',
          kind: safeStream.pathname.toLowerCase().endsWith('.m3u8') ? 'hls' : 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: info.canonicalUrl,
          title: shortText ? `${channelLabel}: ${shortText}` : `Telegram · ${channelLabel}`,
          description: parsed.text || undefined,
          channelName: channelLabel,
          channelUrl: `https://t.me/${info.channel}`,
          thumbnailUrl: parsed.thumbnailUrl,
          durationSec: parsed.durationSec || null,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'telegram',
            videoId: info.postPath,
            originalUrl: info.canonicalUrl,
            title: shortText ? `${channelLabel}: ${shortText}` : `Telegram · ${channelLabel}`,
          },
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall through to /s/ preview scrape
  }

  // 2. Public channel preview page fallback
  try {
    const previewUrl = `https://t.me/s/${info.postPath}`;
    const { response } = await safePublicFetch(previewUrl, {
      timeoutMs: 7000,
      maxRedirects: 2,
      headers: {
        'User-Agent': BROWSER_RESOLVER_UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    if (response.ok) {
      const html = await readResponseTextWithLimit(response, 800_000);
      const marker = `data-post="${info.channel}/${info.postId}"`;
      const idx = html.toLowerCase().indexOf(marker.toLowerCase());
      const snippet = idx >= 0 ? html.slice(idx, idx + 25_000) : html;
      const nextIdx = idx >= 0 ? snippet.indexOf('data-post="', marker.length) : -1;
      const bounded = nextIdx > 0 ? snippet.slice(0, nextIdx) : snippet;

      const parsed = parseTelegramHtmlSnippet(bounded, previewUrl);
      if (parsed.author && !fallbackMeta.author) fallbackMeta.author = parsed.author;
      if (parsed.text && !fallbackMeta.text) fallbackMeta.text = parsed.text;
      if (parsed.thumbnailUrl && !fallbackMeta.thumbnailUrl) fallbackMeta.thumbnailUrl = parsed.thumbnailUrl;
      if (parsed.durationSec && !fallbackMeta.durationSec) fallbackMeta.durationSec = parsed.durationSec;

      if (parsed.videoUrl) {
        const safeStream = await validatePublicHttpUrl(parsed.videoUrl);
        const channelLabel = fallbackMeta.author || `@${info.channel}`;
        const shortText = (fallbackMeta.text || '').slice(0, 80);
        return {
          platform: 'telegram',
          kind: safeStream.pathname.toLowerCase().endsWith('.m3u8') ? 'hls' : 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: info.canonicalUrl,
          title: shortText ? `${channelLabel}: ${shortText}` : `Telegram · ${channelLabel}`,
          description: fallbackMeta.text || undefined,
          channelName: channelLabel,
          channelUrl: `https://t.me/${info.channel}`,
          thumbnailUrl: fallbackMeta.thumbnailUrl,
          durationSec: fallbackMeta.durationSec || null,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'telegram',
            videoId: info.postPath,
            originalUrl: info.canonicalUrl,
            title: shortText ? `${channelLabel}: ${shortText}` : `Telegram · ${channelLabel}`,
          },
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to official Telegram embed iframe
  }

  // 3. Official Telegram post embed fallback (handles large videos / widget-only posts)
  const channelLabel = fallbackMeta.author || `@${info.channel}`;
  const shortText = (fallbackMeta.text || '').slice(0, 80);
  return {
    platform: 'telegram',
    kind: 'telegram',
    videoId: info.postPath,
    originalUrl: info.canonicalUrl,
    title: shortText ? `${channelLabel}: ${shortText}` : `Telegram · @${info.channel}/${info.postId}`,
    description: fallbackMeta.text || undefined,
    channelName: channelLabel,
    channelUrl: `https://t.me/${info.channel}`,
    thumbnailUrl: fallbackMeta.thumbnailUrl,
    durationSec: fallbackMeta.durationSec || null,
  };
}

const TIKTOK_SERVER_HOSTS = new Set([
  'tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

function parseTikTokUrlServer(
  rawUrl: string
): { videoId?: string; username?: string; isShortLink: boolean; canonicalUrl: string } | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!TIKTOK_SERVER_HOSTS.has(host)) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com' || (parts[0] === 't' && parts[1])) {
      return { isShortLink: true, canonicalUrl: parsed.toString() };
    }
    const vidMatch = parsed.pathname.match(/\/@([A-Za-z0-9_.-]{1,40})\/video\/(\d{6,25})/);
    if (vidMatch) {
      return {
        username: vidMatch[1],
        videoId: vidMatch[2],
        isShortLink: false,
        canonicalUrl: `https://www.tiktok.com/@${vidMatch[1]}/video/${vidMatch[2]}`,
      };
    }
    const embedMatch = parsed.pathname.match(/\/(?:embed\/v2|player\/v1|v)\/(\d{6,25})/);
    if (embedMatch) {
      return {
        videoId: embedMatch[1],
        isShortLink: false,
        canonicalUrl: `https://www.tiktok.com/embed/v2/${embedMatch[1]}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveTikTokVideoServer(
  rawUrl: string
): Promise<SocialResolvedMedia | { error: string } | null> {
  let info = parseTikTokUrlServer(rawUrl);
  if (!info) return null;

  // Expand short links (vm.tiktok.com, vt.tiktok.com, /t/...) safely
  if (info.isShortLink) {
    try {
      const { response, finalUrl } = await safePublicFetch(rawUrl, {
        method: 'GET',
        timeoutMs: 7000,
        maxRedirects: 5,
        headers: {
          'User-Agent': BROWSER_RESOLVER_UA,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      await response.body?.cancel().catch(() => {});
      const expanded = parseTikTokUrlServer(finalUrl.toString());
      if (expanded && !expanded.isShortLink) {
        info = expanded;
      }
    } catch {
      // Proceed with original short URL to TikWM resolver
    }
  }

  const canonicalUrl = info.canonicalUrl;
  const fallbackEmbed = info.videoId
    ? {
        kind: 'tiktok' as const,
        videoId: info.videoId,
        originalUrl: canonicalUrl,
        title: info.username ? `TikTok · @${info.username}` : `TikTok · ${info.videoId}`,
      }
    : undefined;

  // 1. Primary resolver: TikWM public JSON API (direct MP4 without watermark)
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(canonicalUrl)}`;
    const { response } = await safePublicFetch(apiUrl, {
      timeoutMs: 8000,
      maxRedirects: 2,
      headers: {
        'User-Agent': BROWSER_RESOLVER_UA,
        Accept: 'application/json',
      },
    });
    if (response.ok) {
      const rawText = await readResponseTextWithLimit(response, 350_000);
      const parsed = stripDangerousKeys(JSON.parse(rawText)) as {
        code?: number;
        data?: {
          id?: string;
          title?: string;
          play?: string;
          hdplay?: string;
          wmplay?: string;
          cover?: string;
          origin_cover?: string;
          duration?: number;
          author?: { nickname?: string; unique_id?: string };
        };
      };
      const d = parsed?.data;
      const rawCandidate =
        (parsed?.code === 0 &&
          (typeof d?.hdplay === 'string' && d.hdplay
            ? d.hdplay
            : typeof d?.play === 'string' && d.play
              ? d.play
              : typeof d?.wmplay === 'string' && d.wmplay
                ? d.wmplay
                : '')) ||
        '';
      if (rawCandidate) {
        const resolvedStream = resolveCandidateUrl(rawCandidate, 'https://www.tikwm.com/');
        if (resolvedStream) {
          const safeStream = await validatePublicHttpUrl(resolvedStream);
          const resolvedVideoId =
            typeof d?.id === 'string' && /^\d{6,25}$/.test(d.id) ? d.id : info.videoId;
          const uniqueId = d?.author?.unique_id || info.username || '';
          const authorName = d?.author?.nickname || (uniqueId ? `@${uniqueId}` : 'TikTok');
          const caption = typeof d?.title === 'string' ? d.title.trim() : '';
          const shortCaption = caption.slice(0, 90);
          const rawThumb =
            typeof d?.cover === 'string' && d.cover
              ? d.cover
              : typeof d?.origin_cover === 'string'
                ? d.origin_cover
                : '';
          const thumb = rawThumb
            ? resolveCandidateUrl(rawThumb, 'https://www.tikwm.com/') || undefined
            : undefined;
          const dur =
            typeof d?.duration === 'number' && Number.isFinite(d.duration) && d.duration > 0
              ? d.duration
              : null;
          const resolvedTitle = shortCaption
            ? `${authorName}: ${shortCaption}`
            : `TikTok · ${authorName}`;
          return {
            platform: 'tiktok',
            kind: safeStream.pathname.toLowerCase().endsWith('.m3u8') ? 'hls' : 'direct',
            streamUrl: safeStream.toString(),
            originalUrl:
              resolvedVideoId && uniqueId
                ? `https://www.tiktok.com/@${uniqueId}/video/${resolvedVideoId}`
                : canonicalUrl,
            title: resolvedTitle,
            description: caption || undefined,
            channelName: uniqueId ? `${authorName} (@${uniqueId})` : authorName,
            channelUrl: uniqueId ? `https://www.tiktok.com/@${uniqueId}` : undefined,
            thumbnailUrl: thumb,
            durationSec: dur,
            proxyRecommended: true,
            fallbackEmbed: resolvedVideoId
              ? {
                  kind: 'tiktok',
                  videoId: resolvedVideoId,
                  originalUrl: canonicalUrl,
                  title: resolvedTitle,
                }
              : fallbackEmbed,
          };
        }
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall through to TikTok page/embed fallback
  }

  // 2. Fallback metadata via official TikTok oEmbed + direct stream check on embed/v2
  let oembedTitle = '';
  let oembedAuthor = '';
  let oembedThumb: string | undefined;
  let oembedVideoId = info.videoId;

  try {
    const { response: oeRes } = await safePublicFetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
      {
        timeoutMs: 5000,
        maxRedirects: 2,
        headers: { 'User-Agent': BROWSER_RESOLVER_UA, Accept: 'application/json' },
      }
    );
    if (oeRes.ok) {
      const oe = stripDangerousKeys(
        JSON.parse(await readResponseTextWithLimit(oeRes, 64_000))
      ) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        embed_product_id?: string;
      };
      if (typeof oe.title === 'string') oembedTitle = oe.title.trim();
      if (typeof oe.author_name === 'string') oembedAuthor = oe.author_name.trim();
      if (typeof oe.thumbnail_url === 'string') {
        oembedThumb = resolveCandidateUrl(oe.thumbnail_url, canonicalUrl) || undefined;
      }
      if (!oembedVideoId && typeof oe.embed_product_id === 'string' && /^\d{6,25}$/.test(oe.embed_product_id)) {
        oembedVideoId = oe.embed_product_id;
      }
    } else {
      await oeRes.body?.cancel().catch(() => {});
    }
  } catch {
    // Ignore oEmbed failure
  }

  if (oembedVideoId) {
    try {
      const { response: embedRes } = await safePublicFetch(
        `https://www.tiktok.com/embed/v2/${oembedVideoId}`,
        {
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: {
            'User-Agent': BROWSER_RESOLVER_UA,
            Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          },
        }
      );
      if (embedRes.ok) {
        const html = await readResponseTextWithLimit(embedRes, 1_200_000);
        const playMatch =
          html.match(/"playAddr"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
          html.match(/"downloadAddr"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i);
        if (playMatch?.[1]) {
          const decoded = playMatch[1]
            .replace(/\\u002F/gi, '/')
            .replace(/\\u0026/gi, '&')
            .replace(/\\\//g, '/');
          const safeCandidate = resolveCandidateUrl(decoded, canonicalUrl);
          if (safeCandidate) {
            const safeStream = await validatePublicHttpUrl(safeCandidate);
            const authorLabel = oembedAuthor || (info.username ? `@${info.username}` : 'TikTok');
            const title = oembedTitle
              ? `${authorLabel}: ${oembedTitle.slice(0, 90)}`
              : `TikTok · ${authorLabel}`;
            return {
              platform: 'tiktok',
              kind: 'direct',
              streamUrl: safeStream.toString(),
              originalUrl: canonicalUrl,
              title,
              description: oembedTitle || undefined,
              channelName: authorLabel,
              thumbnailUrl: oembedThumb,
              proxyRecommended: true,
              fallbackEmbed: {
                kind: 'tiktok',
                videoId: oembedVideoId,
                originalUrl: canonicalUrl,
                title,
              },
            };
          }
        }
      } else {
        await embedRes.body?.cancel().catch(() => {});
      }
    } catch {
      // Fall back to official TikTok player v1 iframe
    }

    // 3. Official TikTok Player v1 iframe fallback
    const authorLabel = oembedAuthor || (info.username ? `@${info.username}` : 'TikTok');
    return {
      platform: 'tiktok',
      kind: 'tiktok',
      videoId: oembedVideoId,
      originalUrl: canonicalUrl,
      title: oembedTitle ? `${authorLabel}: ${oembedTitle.slice(0, 90)}` : `TikTok · ${authorLabel}`,
      description: oembedTitle || undefined,
      channelName: authorLabel,
      thumbnailUrl: oembedThumb,
      durationSec: null,
    };
  }

  return {
    error:
      'Could not resolve that TikTok link. Paste a full TikTok video URL (https://www.tiktok.com/@user/video/...).',
  };
}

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
    /<(?:video|source)[^>]+(?:src|data-src|data-hls|data-mp4|data-video-url)=["']([^"']+)["']/gi,
    /"(?:contentUrl|hlsUrl|videoUrl|playbackUrl|streamUrl|mp4Url)"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/gi,
    /["'](https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4|webm|mov|m4v)(?:\?[^"'\s<>]*)?)["']/gi,
  ];

  let embedFallback: ExtractedServerMedia | null = null;

  for (const regex of directStreamPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const rawCandidate = match[1]
        .replace(/\\u002F/gi, '/')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/');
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

  const jsonLdMedia = extractJsonLdVideoFromHtml(html, baseUrl, getPlatformResolverDeps());
  if (jsonLdMedia) {
    if (jsonLdMedia.kind === 'embed' && jsonLdMedia.embedUrl) {
      if (!embedFallback) {
        embedFallback = {
          kind: 'embed',
          embedUrl: jsonLdMedia.embedUrl,
          provider: jsonLdMedia.provider,
          originalUrl: baseUrl,
          title: jsonLdMedia.title || title,
        };
      }
    } else if (jsonLdMedia.streamUrl) {
      return {
        streamUrl: jsonLdMedia.streamUrl,
        kind: jsonLdMedia.kind === 'hls' ? 'hls' : 'direct',
        title: jsonLdMedia.title || title,
      };
    }
  }

  if (embedFallback) return embedFallback;

  const embedPatterns: RegExp[] = [
    /<meta[^>]+(?:property|name)=["']twitter:player["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']twitter:player["']/gi,
    /<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi,
    /"embedUrl"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
    /(https?:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/[a-zA-Z0-9_-]{6,15}|player\.vimeo\.com\/video\/\d{5,15}|player\.twitch\.tv\/\?[^"'\s<>]*channel=[a-zA-Z0-9_]{3,25}))/gi,
  ];

  for (const regex of embedPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const rawCandidate = match[1]
        .replace(/\\u002F/gi, '/')
        .replace(/\\u0026/gi, '&')
        .replace(/\\\//g, '/');
      const candidate = resolveCandidateUrl(rawCandidate, baseUrl);
      if (!candidate) continue;
      const embedHit = classifyEmbedUrlServer(candidate, title);
      if (embedHit) return embedHit;
      if (isAllowedEmbedUrl(candidate)) {
        try {
          return {
            kind: 'embed',
            embedUrl: candidate,
            provider: new URL(candidate).hostname.replace(/^www\./, ''),
            originalUrl: baseUrl,
            title,
          };
        } catch {
          // Ignore malformed candidate
        }
      }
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

interface YouTubeStoryboardSpec {
  baseUrl: string;
  levelIndex: number;
  width: number;
  height: number;
  frameCount: number;
  cols: number;
  rows: number;
  intervalMs: number;
  name: string;
  sigh: string;
  durationSec: number | null;
}

const youtubeStoryboardCache = new Map<
  string,
  { expiresAt: number; data: YouTubeStoryboardSpec | null }
>();
const youtubeStoryboardInFlight = new Map<
  string,
  Promise<{ ok: boolean; spec: YouTubeStoryboardSpec | null }>
>();
const MAX_STORYBOARD_CACHE = 200;
const STORYBOARD_CACHE_TTL_MS = 15 * 60_000;

function extractStoryboardFromYouTubeHtml(html: string): YouTubeStoryboardSpec | null {
  let rawSpec = '';
  let durationSec: number | null = null;

  const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as {
    videoDetails?: { lengthSeconds?: string };
    storyboards?: { playerStoryboardSpecRenderer?: { spec?: string } };
  } | null;

  if (playerResp?.videoDetails?.lengthSeconds) {
    const d = Number(playerResp.videoDetails.lengthSeconds);
    if (Number.isFinite(d) && d > 0) durationSec = d;
  }

  if (typeof playerResp?.storyboards?.playerStoryboardSpecRenderer?.spec === 'string') {
    rawSpec = playerResp.storyboards.playerStoryboardSpecRenderer.spec;
  } else {
    const m = html.match(/"playerStoryboardSpecRenderer"\s*:\s*\{\s*"spec"\s*:\s*"([^"]+)"/);
    if (m?.[1]) {
      rawSpec = m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    }
  }

  if (!rawSpec) return null;
  const parts = rawSpec.split('|');
  if (parts.length < 2) return null;

  const baseUrlRaw = parts[0].trim();
  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrlRaw.replace('$L', '0').replace('$N', 'M0'));
  } catch {
    return null;
  }
  const baseHost = parsedBase.hostname.toLowerCase();
  if (parsedBase.protocol !== 'https:' || !isDomainOrSubdomain(baseHost, ['ytimg.com'])) {
    return null;
  }

  let best: YouTubeStoryboardSpec | null = null;
  for (let i = 1; i < parts.length; i += 1) {
    const levelIndex = i - 1;
    const fields = parts[i].split('#');
    if (fields.length < 8) continue;
    const width = Number(fields[0]);
    const height = Number(fields[1]);
    const frameCount = Number(fields[2]);
    const cols = Number(fields[3]);
    const rows = Number(fields[4]);
    const intervalMs = Number(fields[5]);
    const name = fields[6] || 'M$M';
    const sigh = fields[7] || '';

    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !Number.isFinite(frameCount) ||
      !Number.isFinite(cols) ||
      !Number.isFinite(rows) ||
      width < 40 ||
      height < 24 ||
      width > 640 ||
      height > 360 ||
      frameCount <= 0 ||
      frameCount > 10000 ||
      cols <= 0 ||
      cols > 20 ||
      rows <= 0 ||
      rows > 20 ||
      !/^[A-Za-z0-9_$-]{1,24}$/.test(name)
    ) {
      continue;
    }

    const candidate: YouTubeStoryboardSpec = {
      baseUrl: baseUrlRaw,
      levelIndex,
      width: Math.round(width),
      height: Math.round(height),
      frameCount: Math.round(frameCount),
      cols: Math.round(cols),
      rows: Math.round(rows),
      intervalMs: Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : 0,
      name,
      sigh,
      durationSec,
    };

    // Prefer crisp ~160x90 level (or highest available up to 320px wide)
    if (
      !best ||
      (candidate.width >= best.width && candidate.width <= 320) ||
      (best.width < 120 && candidate.width > best.width)
    ) {
      best = candidate;
    }
  }

  return best;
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
  if (isDomainOrSubdomain(host, ['youtube.com', 'youtube-nocookie.com'])) {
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
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://player.twitch.tv https://clips.twitch.tv https://www.tiktok.com https://t.me https://www.dailymotion.com https://geo.dailymotion.com https://streamable.com https://player.bilibili.com https://rumble.com https://www.bitchute.com https://bitchute.com https://odysee.com https://archive.org https://www.instagram.com https://www.facebook.com https://www.loom.com https://player.kick.com https://drive.google.com https://*.firebaseapp.com https://accounts.google.com",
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
  if (normalized.endsWith('.env') || normalized.endsWith('.py')) {
    return true;
  }
  if (normalized.startsWith('/server/') || normalized.startsWith('/scripts/')) {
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
    if (isProduction) return true;
    const qIdx = originalUrl.indexOf('?');
    if (qIdx < 0) return true;
    const params = new URLSearchParams(originalUrl.slice(qIdx + 1));
    return !params.has('import');
  }
  const forbiddenNames = new Set([
    'package.json',
    'package-lock.json',
    'bun.lock',
    'tsconfig.json',
    'server.ts',
    'platformresolvers.ts',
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
  app.use(createResponseCompressionMiddleware());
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
  const shareLookupLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'api-share-lookup',
  });
  const publicImageLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 300,
    keyPrefix: 'api-image-proxy',
  });
  const totpVerifyLimiter = createSlidingWindowLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
    keyPrefix: 'api-totp-verify',
  });

  // Public thumbnail & hover-preview image optimization endpoint (guests + signed-in)
  const handleImageProxy = createImageOptimizerHandler(safePublicFetch);
  app.get('/api/image-proxy', publicImageLimiter, handleImageProxy);

  // Public branded share link poster endpoint (SVG -> PNG with live theme accent)
  app.get('/api/share-poster', publicImageLimiter, (req, res) => {
    void handleSharePosterRequest(req, res);
  });

  app.use('/api', apiGeneralLimiter);

  // Record request-level 5xx error and slow-route counters (1h and 24h rolling windows)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const startMs = Date.now();
    const rawPath = `${req.baseUrl || '/api'}${req.path || '/'}`;
    res.on('finish', () => {
      observabilityStore.recordRouteRequest(req.method, rawPath, res.statusCode, Date.now() - startMs);
    });
    next();
  });

  // Initialize bounded diagnostics snapshot store & 1-minute background self-check timer
  void observabilityStore.init();

  const runBackgroundSelfCheck = async () => {
    try {
      const snap = await buildAdminHealthSnapshot('owner', false);
      const memPct =
        snap.memory.totalBytes > 0
          ? Math.min(100, Math.round((snap.memory.usedBytes / snap.memory.totalBytes) * 100))
          : 0;
      let diskFreePct: number | null = null;
      let diskFreeBytes: number | null = null;
      let diskTotalBytes: number | null = null;
      try {
        const statfsFn = (fs as unknown as { statfs?: (p: string) => Promise<{ bavail: number; blocks: number; bsize: number }> }).statfs;
        if (typeof statfsFn === 'function') {
          const st = await statfsFn(process.cwd());
          if (st && st.blocks > 0 && st.bsize > 0) {
            diskTotalBytes = st.blocks * st.bsize;
            diskFreeBytes = st.bavail * st.bsize;
            diskFreePct = Math.round((diskFreeBytes / diskTotalBytes) * 1000) / 10;
          }
        }
      } catch {
        // Ignore statfs failures on constrained sandboxes
      }
      observabilityStore.recordHealthSample({
        checkedAt: snap.checkedAt,
        status: snap.status === 'healthy' ? 'healthy' : 'degraded',
        memoryPct: memPct,
        rssBytes: snap.memory.rssBytes,
        cpuLoad1m: snap.loadAvg[0] ?? 0,
        activeJobs: snap.media.activeJobs,
        maxJobs: snap.media.maxConcurrentJobs,
        diskFreePct,
        diskFreeBytes,
        diskTotalBytes,
      });
    } catch {
      // Keep background self-check resilient
    }
  };
  void runBackgroundSelfCheck();
  const selfCheckTimer = setInterval(() => {
    void runBackgroundSelfCheck();
  }, 60_000);
  selfCheckTimer.unref();

  // Public lightweight connectivity ping (zero auth, zero DB reads, used by header status watcher)
  app.get('/api/health/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ts: Date.now() });
  });

  // Rate-limited, strictly validated telemetry ingestion routes (privacy-scrubbed)
  const telemetryLimiter = createSlidingWindowLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'api-telemetry',
  });

  const CrashTelemetrySchema = z.object({
    appVersion: z.string().max(40).optional().default('1.0.0'),
    screen: z.string().max(64).optional().default('unknown'),
    source: z.string().max(40).optional().default('runtime'),
    errorText: z.string().min(1).max(400),
    stack: z.string().max(2400).optional().default(''),
    trail: z
      .array(
        z.object({
          ts: z.number().finite().min(0),
          category: z.string().max(32),
          message: z.string().max(180),
        })
      )
      .max(30)
      .optional()
      .default([]),
  });

  app.post('/api/telemetry/crash', telemetryLimiter, (req, res) => {
    const parsed = CrashTelemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    const group = observabilityStore.recordCrash(parsed.data);
    res.status(202).json({ ok: true, fingerprint: group.fingerprint, count: group.count });
  });

  const StreamTelemetrySchema = z.object({
    host: z.string().min(1).max(120),
    mode: z.enum(['direct', 'proxy', 'relay', 'embed']),
    event: z.enum(['start', 'first_frame', 'stall', 'fatal_error']),
  });

  app.post('/api/telemetry/stream', telemetryLimiter, (req, res) => {
    const parsed = StreamTelemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    observabilityStore.recordStreamEvent(parsed.data.host, parsed.data.mode, parsed.data.event);
    res.status(202).json({ ok: true });
  });

  const OutageTelemetrySchema = z.object({
    endpoint: z.enum(['server', 'firebase']),
    status: z.enum(['slow', 'offline']),
    startedAt: z.number().finite().min(0),
    endedAt: z.number().finite().min(0).nullable().optional().default(null),
    durationMs: z.number().finite().min(0).max(86_400_000 * 7),
    latencyMs: z.number().finite().min(0).max(120_000).nullable().optional().default(null),
  });

  app.post('/api/telemetry/outage', telemetryLimiter, (req, res) => {
    const parsed = OutageTelemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    observabilityStore.recordOutage(parsed.data);
    res.status(202).json({ ok: true });
  });

  const PerfTelemetrySchema = z.object({
    screen: z.string().min(1).max(48),
    deviceType: z.enum(['mobile', 'tablet', 'desktop']),
    pageLoadMs: z.number().finite().min(0).max(120_000).optional(),
    inputDelayMs: z.number().finite().min(0).max(30_000).optional(),
    cls: z.number().finite().min(0).max(10).optional(),
    longTaskCount: z.number().int().min(0).max(500).optional(),
    ttffMs: z.number().finite().min(0).max(120_000).optional(),
  });

  app.post('/api/telemetry/perf', telemetryLimiter, (req, res) => {
    const parsed = PerfTelemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    observabilityStore.recordPerfSample(parsed.data);
    res.status(202).json({ ok: true });
  });

  const FeatureTelemetrySchema = z.object({
    feature: z.enum([
      'cloud_sync',
      'offline_download',
      'share_code',
      'transcript_generation',
      'casting',
    ]),
    ok: z.boolean(),
    errorMessage: z.string().max(240).optional(),
  });

  app.post('/api/telemetry/feature', telemetryLimiter, (req, res) => {
    const parsed = FeatureTelemetrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    observabilityStore.recordFeatureOutcome(
      parsed.data.feature,
      parsed.data.ok,
      parsed.data.errorMessage
    );
    res.status(202).json({ ok: true });
  });

  app.post('/api/check-link-compatibility', apiHeavyLimiter, async (req, res) => {
    const parsedBody = ApiUrlPayloadSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        ok: false,
        status: 'incompatible',
        message: 'Provide a valid HTTP or HTTPS link to check.',
      });
      return;
    }

    try {
      const targetUrl = unwrapSearchRedirectServer(parsedBody.data.url);
      const { response, finalUrl } = await safePublicFetch(targetUrl, {
        method: 'HEAD',
        timeoutMs: 4000,
        maxRedirects: 3,
        headers: buildPlatformStreamHeaders(targetUrl),
      });

      try {
        await response.body?.cancel();
      } catch {
        // Ignore cancel failure
      }

      const httpStatus = response.status;
      const rawContentType = (response.headers.get('content-type') || '').trim();
      const mimeType = rawContentType ? rawContentType.split(';')[0].trim().toLowerCase() : '';
      const rawLength = response.headers.get('content-length');
      const parsedLength = rawLength && /^\d+$/.test(rawLength.trim()) ? Number(rawLength.trim()) : null;
      const contentLengthBytes =
        parsedLength !== null && Number.isSafeInteger(parsedLength) && parsedLength >= 0
          ? parsedLength
          : null;
      const acceptRanges = (response.headers.get('accept-ranges') || '').toLowerCase();
      const supportsSeeking = acceptRanges ? acceptRanges.includes('bytes') : null;

      if (httpStatus === 404 || httpStatus === 410) {
        res.json({
          ok: false,
          status: 'incompatible',
          httpStatus,
          mimeType: mimeType || undefined,
          contentLengthBytes,
          supportsSeeking,
          message: 'This file or page was not found on the remote server.',
          recommendation: 'Check that the link is complete and still publicly available.',
        });
        return;
      }

      if (httpStatus === 405 || httpStatus === 501) {
        res.json({
          ok: true,
          status: 'unknown',
          httpStatus,
          message: 'The server skipped the pre-check, so Velox will verify it when you play.',
        });
        return;
      }

      if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429 || httpStatus >= 500) {
        res.json({
          ok: true,
          status: 'warning',
          httpStatus,
          mimeType: mimeType || undefined,
          contentLengthBytes,
          supportsSeeking,
          message:
            httpStatus === 401 || httpStatus === 403
              ? 'Access was restricted during the quick check (private link or anti-bot rule).'
              : httpStatus === 429
                ? 'The remote server temporarily rate-limited the pre-check.'
                : 'The remote server returned an error during the quick check.',
          recommendation: 'You can still try playing the link—some hosts only allow full playback requests.',
        });
        return;
      }

      const isDirectPlayableMime =
        mimeType.startsWith('video/') ||
        mimeType.startsWith('audio/') ||
        mimeType === 'application/vnd.apple.mpegurl' ||
        mimeType === 'application/x-mpegurl' ||
        mimeType === 'application/mp4' ||
        mimeType === 'application/ogg';

      if (isDirectPlayableMime) {
        const veryLargeBytes = 500 * 1024 * 1024;
        const isVeryLarge = contentLengthBytes !== null && contentLengthBytes > veryLargeBytes;
        const limitedMime =
          mimeType === 'video/x-msvideo' ||
          mimeType === 'video/x-ms-wmv' ||
          mimeType === 'video/x-flv' ||
          mimeType === 'video/x-matroska';

        if (limitedMime) {
          res.json({
            ok: true,
            status: 'warning',
            httpStatus,
            mimeType,
            contentLengthBytes,
            supportsSeeking,
            message: 'Media found, but this container has limited browser support.',
            recommendation: 'MP4 (H.264/AAC) or WebM usually plays more reliably in browsers.',
          });
          return;
        }

        if (isVeryLarge) {
          res.json({
            ok: true,
            status: 'warning',
            httpStatus,
            mimeType,
            contentLengthBytes,
            supportsSeeking,
            message: 'Compatible stream detected, though the file is very large (>500 MB).',
            recommendation: 'Initial buffering or offline download may take longer on slower connections.',
          });
          return;
        }

        res.json({
          ok: true,
          status: 'compatible',
          httpStatus,
          mimeType,
          contentLengthBytes,
          supportsSeeking,
          message: 'Playable media stream confirmed.',
        });
        return;
      }

      if (mimeType === 'text/html' || mimeType === 'application/xhtml+xml') {
        res.json({
          ok: true,
          status: 'unknown',
          httpStatus,
          mimeType,
          contentLengthBytes,
          supportsSeeking,
          message: 'Webpage detected — ready to scan for embedded video streams.',
        });
        return;
      }

      const isBlockedMime =
        mimeType === 'application/pdf' ||
        mimeType.startsWith('image/') ||
        mimeType === 'application/zip' ||
        mimeType === 'application/x-zip-compressed' ||
        mimeType === 'application/x-rar-compressed' ||
        mimeType === 'application/x-7z-compressed' ||
        mimeType === 'application/x-msdownload' ||
        mimeType === 'text/csv' ||
        mimeType === 'application/json';

      if (isBlockedMime) {
        res.json({
          ok: false,
          status: 'incompatible',
          httpStatus,
          mimeType,
          contentLengthBytes,
          supportsSeeking,
          message: 'The link points to a non-video file type.',
          recommendation: 'Paste a direct video/audio link or a webpage that contains an embedded video.',
        });
        return;
      }

      // Check octet-stream against final URL extension
      const finalExtMatch = finalUrl.pathname.match(/\.([a-z0-9]{2,6})$/i);
      const finalExt = finalExtMatch ? finalExtMatch[1].toLowerCase() : '';
      if (
        finalExt &&
        ['pdf', 'zip', 'rar', '7z', 'exe', 'dmg', 'apk', 'iso', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'csv', 'json', 'doc', 'docx', 'xls', 'xlsx'].includes(finalExt)
      ) {
        res.json({
          ok: false,
          status: 'incompatible',
          httpStatus,
          mimeType: mimeType || undefined,
          contentLengthBytes,
          supportsSeeking,
          message: `The link points to a .${finalExt} file instead of video or audio.`,
          recommendation: 'Paste a playable video link (MP4, WebM, M3U8, or a supported video page).',
        });
        return;
      }

      res.json({
        ok: true,
        status: 'unknown',
        httpStatus,
        mimeType: mimeType || undefined,
        contentLengthBytes,
        supportsSeeking,
        message: 'Link responded, but its media format will be verified when loading.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/private|loopback|local|restricted|blocked|credential|protocol|invalid url|valid http/i.test(msg)) {
        res.json({
          ok: false,
          status: 'incompatible',
          message: 'This link cannot be checked because it points to a restricted or invalid address.',
          recommendation: 'Use a public HTTP or HTTPS video URL.',
        });
        return;
      }
      res.json({
        ok: true,
        status: 'unknown',
        message: 'Quick pre-check timed out or was blocked — ready to try resolving on play.',
      });
    }
  });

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

      const socialResult =
        (await resolveTwitterVideoServer(targetUrl)) ||
        (await resolveTelegramVideoServer(targetUrl)) ||
        (await resolveTikTokVideoServer(targetUrl));
      if (socialResult) {
        if ('error' in socialResult) {
          res.status(422).json({ error: socialResult.error });
          return;
        }
        if (socialResult.kind === 'tiktok' || socialResult.kind === 'telegram') {
          res.json({
            kind: socialResult.kind,
            videoId: socialResult.videoId,
            originalUrl: socialResult.originalUrl,
            title: socialResult.title,
            thumbnailUrl: socialResult.thumbnailUrl,
            durationSec: socialResult.durationSec ?? undefined,
          });
          return;
        }
        if (socialResult.streamUrl) {
          await validatePublicHttpUrl(socialResult.streamUrl);
          res.json({
            kind: socialResult.kind,
            streamUrl: socialResult.streamUrl,
            originalUrl: socialResult.originalUrl,
            title: socialResult.title,
            thumbnailUrl: socialResult.thumbnailUrl,
            durationSec: socialResult.durationSec ?? undefined,
            proxyRecommended: Boolean(socialResult.proxyRecommended),
            fallbackEmbed: socialResult.fallbackEmbed,
          });
          return;
        }
      }

      const extendedResult = await resolveExtendedPlatformVideo(targetUrl, getPlatformResolverDeps());
      if (extendedResult) {
        if ('error' in extendedResult) {
          res.status(422).json({ error: extendedResult.error });
          return;
        }
        if (extendedResult.kind === 'embed' && extendedResult.embedUrl) {
          if (!isAllowedEmbedUrl(extendedResult.embedUrl)) {
            res.status(422).json({ error: 'Embedded player origin is not permitted.' });
            return;
          }
          res.json({
            kind: 'embed',
            embedUrl: extendedResult.embedUrl,
            provider: extendedResult.provider,
            originalUrl: extendedResult.originalUrl,
            title: extendedResult.title,
            thumbnailUrl: extendedResult.thumbnailUrl,
            durationSec: extendedResult.durationSec ?? undefined,
          });
          return;
        }
        if (extendedResult.streamUrl) {
          await validatePublicHttpUrl(extendedResult.streamUrl);
          res.json({
            kind: extendedResult.kind,
            streamUrl: extendedResult.streamUrl,
            originalUrl: extendedResult.originalUrl,
            title: extendedResult.title,
            thumbnailUrl: extendedResult.thumbnailUrl,
            durationSec: extendedResult.durationSec ?? undefined,
            proxyRecommended: Boolean(extendedResult.proxyRecommended),
            fallbackEmbed: extendedResult.fallbackEmbed,
          });
          return;
        }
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
        const discovered = await discoverOembedMediaFromHtml(
          text,
          finalUrl.toString(),
          getPlatformResolverDeps()
        );
        if (discovered?.kind === 'embed' && discovered.embedUrl && isAllowedEmbedUrl(discovered.embedUrl)) {
          res.json({
            kind: 'embed',
            embedUrl: discovered.embedUrl,
            provider: discovered.provider,
            originalUrl: discovered.originalUrl,
            title: discovered.title,
            thumbnailUrl: discovered.thumbnailUrl,
            durationSec: discovered.durationSec ?? undefined,
          });
          return;
        }
        res.status(422).json({
          error:
            'No playable video stream or embed was found on that webpage. Open it in your browser and tap the Velox Floating HUD bookmarklet.',
        });
        return;
      }

      if ('streamUrl' in extracted) {
        await validatePublicHttpUrl(extracted.streamUrl);
      } else if (extracted.kind === 'embed') {
        if (!isAllowedEmbedUrl(extracted.embedUrl)) {
          res.status(422).json({ error: 'Embedded player origin is not permitted.' });
          return;
        }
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

  app.get('/api/youtube-chapters', apiHeavyLimiter, async (req, res) => {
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

  app.get('/api/youtube-storyboard', apiHeavyLimiter, async (req, res) => {
    const parsedQuery = ApiYouTubeChaptersQuerySchema.safeParse({
      videoId: typeof req.query.videoId === 'string' ? req.query.videoId : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ storyboard: null });
      return;
    }

    const rawId = parsedQuery.data.videoId;
    const now = Date.now();
    const cached = youtubeStoryboardCache.get(rawId);
    if (cached && cached.expiresAt > now) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json({ storyboard: cached.data });
      return;
    }

    try {
      let pending = youtubeStoryboardInFlight.get(rawId);
      if (!pending) {
        pending = (async () => {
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
            return { ok: false as const, spec: null as YouTubeStoryboardSpec | null };
          }

          const html = await readResponseTextWithLimit(response, 4_500_000);
          const spec = extractStoryboardFromYouTubeHtml(html);

          if (youtubeStoryboardCache.size >= MAX_STORYBOARD_CACHE) {
            const oldestKey = youtubeStoryboardCache.keys().next().value;
            if (oldestKey) youtubeStoryboardCache.delete(oldestKey);
          }
          youtubeStoryboardCache.set(rawId, {
            expiresAt: Date.now() + STORYBOARD_CACHE_TTL_MS,
            data: spec,
          });
          return { ok: true as const, spec };
        })();
        youtubeStoryboardInFlight.set(rawId, pending);
        pending.finally(() => {
          youtubeStoryboardInFlight.delete(rawId);
        });
      }

      const result = await pending;
      if (!result.ok) {
        res.status(502).json({ storyboard: null });
        return;
      }

      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json({ storyboard: result.spec });
    } catch {
      res.status(502).json({ storyboard: null });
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
      } else if (isDomainOrSubdomain(host, ['youtube.com', 'youtube-nocookie.com'])) {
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

      // 2b. X/Twitter, Telegram, and TikTok rich previews
      const socialPreview =
        (await resolveTwitterVideoServer(safeUrl.toString())) ||
        (await resolveTelegramVideoServer(safeUrl.toString())) ||
        (await resolveTikTokVideoServer(safeUrl.toString()));
      if (socialPreview && !('error' in socialPreview)) {
        res.json({
          url: socialPreview.originalUrl,
          title: socialPreview.title,
          channel:
            socialPreview.channelName ||
            (socialPreview.platform === 'twitter'
              ? 'X (Twitter)'
              : socialPreview.platform === 'telegram'
                ? 'Telegram'
                : 'TikTok'),
          durationSec: socialPreview.durationSec ?? null,
          durationLabel: formatSocialPreviewDuration(socialPreview.durationSec),
          thumbnailUrl: socialPreview.thumbnailUrl || '',
          kind: 'webpage',
          descriptionSnippet: socialPreview.description
            ? socialPreview.description.slice(0, 240)
            : undefined,
        });
        return;
      }

      const extendedPreview = await resolveExtendedPlatformVideo(
        safeUrl.toString(),
        getPlatformResolverDeps()
      );
      if (extendedPreview && !('error' in extendedPreview)) {
        res.json({
          url: extendedPreview.originalUrl,
          title: extendedPreview.title,
          channel: extendedPreview.channelName || extendedPreview.provider,
          durationSec: extendedPreview.durationSec ?? null,
          durationLabel: formatSocialPreviewDuration(extendedPreview.durationSec),
          thumbnailUrl: extendedPreview.thumbnailUrl || '',
          kind: extendedPreview.kind === 'hls' ? 'hls' : 'webpage',
          descriptionSnippet: extendedPreview.description
            ? extendedPreview.description.slice(0, 240)
            : undefined,
        });
        return;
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

  const requireDownloadAuth = createRequireMediaAuthOrTicket('download');
  const requireEncodeAuth = createRequireMediaAuthOrTicket('encode');
  const requireHlsRelayAuth = createRequireMediaAuthOrTicket('hls-relay');
  const hlsRelayHandlers = createHlsRelayHandlers(safePublicFetch);

  app.get('/api/hls-relay/playlist', apiStreamLimiter, requireHlsRelayAuth, hlsRelayHandlers.handlePlaylist);
  app.get('/api/hls-relay/segment', apiStreamLimiter, requireHlsRelayAuth, hlsRelayHandlers.handleSegment);

  app.post(
    '/api/auth/media-ticket',
    apiStreamLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedMediaRequest, res) => {
      const purposeRaw = typeof req.body?.purpose === 'string' ? req.body.purpose : 'stream';
      const purpose: MediaTicketPurpose =
        purposeRaw === 'download' || purposeRaw === 'encode' || purposeRaw === 'hls-relay'
          ? purposeRaw
          : 'stream';
      if (!req.mediaUser) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }

      if (purpose === 'encode') {
        const quota = checkMediaQuota(req.mediaUser.uid, 'encode');
        if (!quota.ok) {
          res.status(429).json({ error: quota.error });
          return;
        }
        const issued = issueMediaTicket(
          req.mediaUser.uid,
          'encode-clip',
          'encode',
          req.mediaUser.authTime
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ...issued, quota: getUserMediaQuotaSnapshot(req.mediaUser.uid) });
        return;
      }

      const parsed = ApiUrlPayloadSchema.safeParse({
        url: typeof req.body?.url === 'string' ? req.body.url : '',
      });
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide a valid HTTP or HTTPS media URL.' });
        return;
      }
      try {
        const validated = await resolveAndValidatePublicHttpUrl(parsed.data.url);
        const domainCheck = checkMediaDomainPolicy(validated.url.hostname);
        if (!domainCheck.ok) {
          res.status(403).json({ error: domainCheck.error });
          return;
        }
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error && err.message.length < 180
              ? err.message
              : 'Target URL is not allowed.',
        });
        return;
      }
      const quota = checkMediaQuota(req.mediaUser.uid, purpose);
      if (!quota.ok) {
        res.status(429).json({ error: quota.error });
        return;
      }
      const issued = issueMediaTicket(
        req.mediaUser.uid,
        parsed.data.url,
        purpose,
        req.mediaUser.authTime
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ...issued, quota: getUserMediaQuotaSnapshot(req.mediaUser.uid) });
    }
  );

  app.get('/api/auth/media-quota', apiStreamLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      quota: getUserMediaQuotaSnapshot(req.mediaUser.uid),
      domainPolicy: getMediaDomainPolicy(),
    });
  });

  app.post('/api/security/media-policy', apiHeavyLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    const email = (req.mediaUser?.email || '').toLowerCase();
    // Only the bootstrapped owner may mutate runtime media proxy domain overrides on Starter Tier
    if (email !== 'thekinggb12@gmail.com') {
      res.status(403).json({ error: 'Only the workspace owner can update runtime proxy domain rules.' });
      return;
    }
    const allowed = sanitizeDomainList(req.body?.allowedDomains);
    const blocked = sanitizeDomainList(req.body?.blockedDomains);
    setRuntimeMediaDomainPolicy(allowed, blocked);
    res.json({ domainPolicy: getMediaDomainPolicy() });
  });

  // --- Staff Authenticator App (TOTP) & Browser Passkey (WebAuthn) Verification Endpoints ---
  app.post('/api/security/totp/setup', apiHeavyLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const setup = generateTotpSetup(req.mediaUser.uid, req.mediaUser.email || req.mediaUser.uid);
    res.setHeader('Cache-Control', 'no-store');
    res.json(setup);
  });

  app.post('/api/security/totp/confirm-enroll', apiHeavyLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const encryptedSecret = typeof req.body?.encryptedSecret === 'string' ? req.body.encryptedSecret : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const secret = decryptTotpSecret(req.mediaUser.uid, encryptedSecret);
    if (!secret) {
      res.status(400).json({ error: 'Setup session expired. Start authenticator setup again.' });
      return;
    }
    if (!verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit code. Check your device clock and try again.' });
      return;
    }
    const recovery = generateRecoveryCodes();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      encryptedSecret,
      plainRecoveryCodes: recovery.plainCodes,
      hashedRecoveryCodes: recovery.hashedCodes,
      ...issueFreshVerificationProof(req.mediaUser.uid, 'totp'),
    });
  });

  app.post('/api/security/totp/verify', totpVerifyLimiter, requireFirebaseAuth, async (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const authHeader = String(req.headers.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearerToken) {
      res.status(401).json({ error: 'Missing Authorization bearer token.' });
      return;
    }

    const fbConfig = await loadServerFirebaseConfig();
    if (!fbConfig) {
      res.status(503).json({ error: 'Verification service is temporarily unavailable.' });
      return;
    }

    // Zero-IAM authoritative read: fetch the caller's own MFA doc via Firestore REST using their verified token
    const dbId = fbConfig.firestoreDatabaseId || '(default)';
    const mfaDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      fbConfig.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(
      req.mediaUser.uid
    )}/security/mfa`;

    let encryptedSecret = '';
    let recoveryHashes: string[] = [];
    try {
      const mfaRes = await fetch(mfaDocUrl, {
        headers: { Authorization: `Bearer ${bearerToken}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!mfaRes.ok) {
        res.status(400).json({ error: 'Authenticator app is not configured for this account.' });
        return;
      }
      const mfaJson = (await mfaRes.json()) as {
        fields?: {
          enabled?: { booleanValue?: boolean };
          encryptedSecret?: { stringValue?: string };
          hashedRecoveryCodes?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
        };
      };
      if (!mfaJson.fields?.enabled?.booleanValue) {
        res.status(400).json({ error: 'Authenticator app is not enabled for this account.' });
        return;
      }
      encryptedSecret = String(mfaJson.fields.encryptedSecret?.stringValue || '');
      const rawValues = mfaJson.fields.hashedRecoveryCodes?.arrayValue?.values || [];
      recoveryHashes = rawValues
        .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue : ''))
        .filter((h) => h.length > 0);
    } catch {
      res.status(503).json({ error: 'Unable to verify authenticator status right now.' });
      return;
    }

    const secret = encryptedSecret ? decryptTotpSecret(req.mediaUser.uid, encryptedSecret) : null;
    if (secret && /^\d{6}$/.test(code.replace(/\s+/g, '')) && verifyTotpCode(secret, code)) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, ...issueFreshVerificationProof(req.mediaUser.uid, 'totp') });
      return;
    }
    const normalizedRecovery = hashRecoveryCode(code);
    const matchIdx = recoveryHashes.findIndex((h) => h === normalizedRecovery);
    if (matchIdx >= 0) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        usedRecoveryHash: normalizedRecovery,
        ...issueFreshVerificationProof(req.mediaUser.uid, 'recovery'),
      });
      return;
    }
    res.status(400).json({ error: 'Invalid verification or recovery code.' });
  });

  app.post('/api/security/webauthn/challenge', apiHeavyLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const kind = req.body?.kind === 'register' ? 'register' : 'verify';
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const issued = issueWebAuthnChallenge(req.mediaUser.uid, kind, originHeader);
    res.setHeader('Cache-Control', 'no-store');
    res.json(issued);
  });

  app.post('/api/security/webauthn/verify', apiHeavyLimiter, requireFirebaseAuth, (req: AuthenticatedMediaRequest, res) => {
    if (!req.mediaUser) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const entry = consumeWebAuthnChallenge(challengeId, req.mediaUser.uid, 'verify');
    if (!entry) {
      res.status(400).json({ error: 'Passkey verification challenge expired. Try again.' });
      return;
    }
    const result = verifyWebAuthnAssertionSignature({
      expectedChallenge: entry.challenge,
      clientDataJSONB64: typeof req.body?.clientDataJSON === 'string' ? req.body.clientDataJSON : '',
      authenticatorDataB64: typeof req.body?.authenticatorData === 'string' ? req.body.authenticatorData : '',
      signatureB64: typeof req.body?.signature === 'string' ? req.body.signature : '',
      publicKeySpkiB64: typeof req.body?.publicKeySpki === 'string' ? req.body.publicKeySpki : '',
      expectedOrigin: entry.origin || undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      signCount: result.signCount,
      ...issueFreshVerificationProof(req.mediaUser.uid, 'passkey'),
    });
  });

  app.get('/api/proxy-download', apiHeavyLimiter, requireDownloadAuth, async (req: AuthenticatedMediaRequest, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success || !req.mediaUser) {
      res.status(400).json({ error: 'Invalid media download URL.' });
      return;
    }

    try {
      const validated = await resolveAndValidatePublicHttpUrl(parsedQuery.data.url);
      const domainCheck = checkMediaDomainPolicy(validated.url.hostname);
      if (!domainCheck.ok) {
        res.status(403).json({ error: domainCheck.error });
        return;
      }
      if (!req.mediaTicketSessionBound) {
        const quota = checkMediaQuota(req.mediaUser.uid, 'download');
        if (!quota.ok) {
          res.status(429).json({ error: quota.error });
          return;
        }
      }

      const { response: upstream } = await safePublicFetch(parsedQuery.data.url, {
        timeoutMs: 45_000,
        maxRedirects: 3,
        headers: buildPlatformStreamHeaders(parsedQuery.data.url),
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

      const uid = req.mediaUser.uid;
      await pipeUpstreamMediaStream(upstream, req, res, {
        rawMime,
        maxBytes: MAX_PROXY_DOWNLOAD_BYTES,
        allowPartial: false,
        onBytes: (bytes) => recordDownloadBytes(uid, bytes),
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

      // 2b. X/Twitter, Telegram, and TikTok rich metadata
      const socialDetails =
        (await resolveTwitterVideoServer(safeUrl.toString())) ||
        (await resolveTelegramVideoServer(safeUrl.toString())) ||
        (await resolveTikTokVideoServer(safeUrl.toString()));
      if (socialDetails && !('error' in socialDetails)) {
        res.json({
          sourceKind: socialDetails.kind === 'hls' ? 'hls' : 'webpage',
          url: socialDetails.originalUrl,
          title: socialDetails.title,
          description: socialDetails.description || '',
          channelName:
            socialDetails.channelName ||
            (socialDetails.platform === 'twitter'
              ? 'X (Twitter)'
              : socialDetails.platform === 'telegram'
                ? 'Telegram'
                : 'TikTok'),
          channelUrl: socialDetails.channelUrl,
          durationSec: socialDetails.durationSec ?? null,
          thumbnailUrl: socialDetails.thumbnailUrl,
          endScreenElements: [],
          recommendations: [],
          extraFacts: [
            {
              label: 'Platform',
              value:
                socialDetails.platform === 'twitter'
                  ? 'X (Twitter)'
                  : socialDetails.platform === 'telegram'
                    ? 'Telegram'
                    : 'TikTok',
            },
          ],
          fetchedAt: Date.now(),
        });
        return;
      }

      const extendedDetails = await resolveExtendedPlatformVideo(
        safeUrl.toString(),
        getPlatformResolverDeps()
      );
      if (extendedDetails && !('error' in extendedDetails)) {
        res.json({
          sourceKind: extendedDetails.kind === 'hls' ? 'hls' : 'webpage',
          url: extendedDetails.originalUrl,
          title: extendedDetails.title,
          description: extendedDetails.description || '',
          channelName: extendedDetails.channelName || extendedDetails.provider,
          channelUrl: extendedDetails.channelUrl,
          durationSec: extendedDetails.durationSec ?? null,
          thumbnailUrl: extendedDetails.thumbnailUrl,
          endScreenElements: [],
          recommendations: [],
          extraFacts: [{ label: 'Platform', value: extendedDetails.provider }],
          fetchedAt: Date.now(),
        });
        return;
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

  app.get('/api/local-shares/:code', shareLookupLimiter, (req, res) => {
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
  app.head('/api/proxy-stream', apiStreamLimiter, requireFirebaseAuthOrMediaTicket, async (req, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).end();
      return;
    }
    try {
      const host = new URL(parsedQuery.data.url).hostname;
      if (!checkMediaDomainPolicy(host).ok) {
        res.status(403).end();
        return;
      }
    } catch {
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
          headers: buildPlatformStreamHeaders(parsedQuery.data.url),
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
      const acceptRanges = sanitizeAcceptRangesHeader(upstream.headers.get('accept-ranges'));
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
  app.get('/api/proxy-stream', apiStreamLimiter, requireFirebaseAuthOrMediaTicket, async (req: AuthenticatedMediaRequest, res) => {
    const parsedQuery = ApiUrlPayloadSchema.safeParse({
      url: typeof req.query.url === 'string' ? req.query.url : '',
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid media stream URL.' });
      return;
    }
    try {
      const host = new URL(parsedQuery.data.url).hostname;
      const domainCheck = checkMediaDomainPolicy(host);
      if (!domainCheck.ok) {
        res.status(403).json({ error: domainCheck.error });
        return;
      }
    } catch {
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
      const safeHeaders: Record<string, string> = buildPlatformStreamHeaders(parsedQuery.data.url);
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
        let timedOut = false;
        const readTimer = setTimeout(() => {
          timedOut = true;
          reader.cancel().catch(() => {});
        }, 15_000);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (timedOut) {
              throw new Error('Upstream media chunk timed out.');
            }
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
        } finally {
          clearTimeout(readTimer);
          reader.releaseLock();
        }

        if (!overflowed && total > 0 && !ac.signal.aborted) {
          const buffer = Buffer.concat(parts, total);
          const acceptRanges = sanitizeAcceptRangesHeader(upstream.headers.get('accept-ranges'));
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
          ...buildPlatformStreamHeaders(parsed.data.url),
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
      let probeTimedOut = false;
      const probeReadTimer = setTimeout(() => {
        probeTimedOut = true;
        reader.cancel().catch(() => {});
      }, 20_000);
      try {
        while (total < MAX_MEDIA_PROBE_BYTES) {
          const { done, value } = await reader.read();
          if (probeTimedOut) {
            throw new Error('Media probe read timed out.');
          }
          if (done || !value) break;
          const remaining = MAX_MEDIA_PROBE_BYTES - total;
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
          chunks.push(Buffer.from(slice));
          total += slice.byteLength;
        }
      } finally {
        clearTimeout(probeReadTimer);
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
    requireEncodeAuth,
    async (req: AuthenticatedMediaRequest, res, next) => {
      const caps = await detectMediaCapabilities();
      if (!caps.ffmpegAvailable) {
        res.status(503).json({ error: 'Video encoding backend (ffmpeg) is unavailable.' });
        return;
      }
      if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
        res.status(429).json({ error: 'Video encoder is busy. Try again in a few seconds.' });
        return;
      }
      if (!req.mediaUser || !acquireUserEncodeSlot(req.mediaUser.uid)) {
        res.status(429).json({ error: 'Your clip encode quota or active job limit is reached.' });
        return;
      }
      res.once('close', () => {
        if (req.mediaUser?.uid) releaseUserEncodeSlot(req.mediaUser.uid);
      });
      next();
    },
    express.raw({
      type: ['video/*', 'audio/*', 'application/octet-stream'],
      limit: `${Math.floor(MAX_MEDIA_ENCODE_BYTES / (1024 * 1024))}mb`,
    }),
    async (req: AuthenticatedMediaRequest, res) => {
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
        const inExt = contentTypeHeader.includes('mp4')
          ? 'mp4'
          : contentTypeHeader.includes('webm')
            ? 'webm'
            : contentTypeHeader.includes('ogg')
              ? 'ogg'
              : contentTypeHeader.includes('quicktime')
                ? 'mov'
                : contentTypeHeader.includes('matroska')
                  ? 'mkv'
                  : contentTypeHeader.includes('mpeg')
                    ? 'mp3'
                    : contentTypeHeader.includes('wav')
                      ? 'wav'
                      : 'bin';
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
            error: 'FFmpeg could not encode the clip. Try a different source clip or format.',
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
      } catch {
        finishTrackedMediaJob(encodeJob, 'failed');
        if (!res.headersSent) {
          res.status(500).json({
            error: 'Video encoding failed.',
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

  app.get('/api/admin/diagnostics', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(observabilityStore.getSnapshot());
  });

  app.post('/api/admin/alerts/ack-all', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    const count = observabilityStore.acknowledgeAllAlerts(caller.email || caller.uid);
    res.json({ ok: true, count });
  });

  app.post('/api/admin/alerts/:id/ack', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    const alertId = String(req.params.id || '').slice(0, 80);
    const ok = observabilityStore.acknowledgeAlert(alertId, caller.email || caller.uid);
    res.status(ok ? 200 : 404).json({ ok });
  });

  app.delete('/api/admin/crashes', apiHeavyLimiter, async (req, res) => {
    const caller = await resolveAdminCallerRole(req);
    if ('status' in caller) {
      res.status(caller.status).json({ error: caller.error });
      return;
    }
    if (caller.role !== 'owner' && caller.role !== 'admin') {
      res.status(403).json({ error: 'Only Owner or Admin accounts can clear crash reports.' });
      return;
    }
    observabilityStore.clearCrashes();
    res.json({ ok: true });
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

  // ==========================================================================
  // AI Transcript & YouTube Captions Engine
  // ==========================================================================

  interface ServerTranscriptCue {
    id: string;
    startSec: number;
    endSec: number;
    text: string;
  }

  interface YouTubeRawCaptionTrack {
    baseUrl?: string;
    languageCode?: string;
    kind?: string;
    name?: { simpleText?: string; runs?: Array<{ text?: string }> };
  }

  const decodeXmlEntities = (raw: string): string =>
    raw
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => {
        const code = Number(n);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
      });

  const cleanCaptionText = (raw: string): string =>
    decodeXmlEntities(raw)
      .replace(/<[^>]+>/g, ' ')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizeCueTimings = (rawCues: ServerTranscriptCue[]): ServerTranscriptCue[] => {
    const cleaned = rawCues
      .map((c) => ({
        ...c,
        text: c.text.replace(/\s+/g, ' ').trim(),
        startSec: Math.max(0, Number.isFinite(c.startSec) ? Number(c.startSec.toFixed(2)) : 0),
        endSec: Math.max(0, Number.isFinite(c.endSec) ? Number(c.endSec.toFixed(2)) : 0),
      }))
      .filter((c) => c.text.length > 0 && c.text !== '[Music]' && c.text !== '♪')
      .sort((a, b) => a.startSec - b.startSec);

    const deduped: ServerTranscriptCue[] = [];
    for (let i = 0; i < cleaned.length; i++) {
      const cue = cleaned[i];
      const prev = deduped[deduped.length - 1];
      if (prev && prev.text.toLowerCase() === cue.text.toLowerCase() && cue.startSec - prev.startSec < 4) {
        prev.endSec = Math.max(prev.endSec, cue.endSec);
        continue;
      }
      const next = cleaned[i + 1];
      let endSec = cue.endSec > cue.startSec + 0.15 ? cue.endSec : cue.startSec + 2.4;
      if (next && next.startSec > cue.startSec + 0.15 && endSec > next.startSec - 0.02) {
        endSec = next.startSec - 0.02;
      }
      deduped.push({
        id: `cue-${deduped.length + 1}`,
        startSec: cue.startSec,
        endSec: Number(Math.max(cue.startSec + 0.2, endSec).toFixed(2)),
        text: cue.text.slice(0, 480),
      });
      if (deduped.length >= 6000) break;
    }
    return deduped;
  };

  const parseYouTubeJson3Captions = (payload: unknown): ServerTranscriptCue[] => {
    const events = (payload as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> })?.events;
    if (!Array.isArray(events)) return [];
    const cues: ServerTranscriptCue[] = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!Array.isArray(ev?.segs) || typeof ev.tStartMs !== 'number') continue;
      const joined = ev.segs
        .map((seg) => (typeof seg?.utf8 === 'string' ? seg.utf8 : ''))
        .join('');
      const text = cleanCaptionText(joined);
      if (!text) continue;
      const startSec = ev.tStartMs / 1000;
      const durationSec = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs / 1000 : 2.5;
      cues.push({
        id: `yt-${i}`,
        startSec,
        endSec: startSec + durationSec,
        text,
      });
    }
    return normalizeCueTimings(cues);
  };

  const parseYouTubeXmlCaptions = (xml: string): ServerTranscriptCue[] => {
    const cues: ServerTranscriptCue[] = [];
    const textTagRe = /<text\s+([^>]*?)>([\s\S]*?)<\/text>/gi;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = textTagRe.exec(xml)) !== null) {
      const attrs = match[1] || '';
      const rawText = match[2] || '';
      const startMatch = attrs.match(/\bstart="([0-9.]+)"/i);
      if (!startMatch) continue;
      const durMatch = attrs.match(/\bdur="([0-9.]+)"/i);
      const startSec = Number(startMatch[1]);
      const durSec = durMatch ? Number(durMatch[1]) : 2.5;
      const text = cleanCaptionText(rawText);
      if (!text || !Number.isFinite(startSec)) continue;
      cues.push({
        id: `ytx-${idx++}`,
        startSec,
        endSec: startSec + (Number.isFinite(durSec) && durSec > 0 ? durSec : 2.5),
        text,
      });
    }
    return normalizeCueTimings(cues);
  };

  const splitTextIntoTimedCues = (
    text: string,
    windowStart: number,
    windowEnd: number,
    seedIndex: number
  ): ServerTranscriptCue[] => {
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];
    const totalDur = Math.max(0.6, windowEnd - windowStart);
    if (cleaned.length <= 135 || totalDur < 5) {
      return [
        {
          id: `ai-${seedIndex}`,
          startSec: Number(windowStart.toFixed(2)),
          endSec: Number(windowEnd.toFixed(2)),
          text: cleaned,
        },
      ];
    }

    const sentences = cleaned
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const groups: string[] = [];
    let current = '';
    const pieces = sentences.length > 1 ? sentences : cleaned.split(/\s+/);
    const joiner = sentences.length > 1 ? ' ' : ' ';
    const maxLen = 115;

    for (const part of pieces) {
      const candidate = current ? `${current}${joiner}${part}` : part;
      if (current && candidate.length > maxLen) {
        groups.push(current);
        current = part;
      } else {
        current = candidate;
      }
    }
    if (current) groups.push(current);

    if (groups.length <= 1) {
      return [
        {
          id: `ai-${seedIndex}`,
          startSec: Number(windowStart.toFixed(2)),
          endSec: Number(windowEnd.toFixed(2)),
          text: cleaned,
        },
      ];
    }

    const totalChars = groups.reduce((acc, g) => acc + g.length, 0) || 1;
    let cursor = windowStart;
    return groups.map((group, idx) => {
      const share = (group.length / totalChars) * totalDur;
      const end = idx === groups.length - 1 ? windowEnd : Math.min(windowEnd, cursor + Math.max(0.8, share));
      const cue: ServerTranscriptCue = {
        id: `ai-${seedIndex}-${idx}`,
        startSec: Number(cursor.toFixed(2)),
        endSec: Number(Math.max(cursor + 0.4, end).toFixed(2)),
        text: group,
      };
      cursor = end;
      return cue;
    });
  };

  const buildSilenceAwareChunks = (
    totalDurationSec: number,
    silenceMidpoints: number[]
  ): Array<{ startSec: number; endSec: number }> => {
    const safeTotal = Math.max(0.5, totalDurationSec);
    if (safeTotal <= TRANSCRIPT_CHUNK_MAX_SEC) {
      return [{ startSec: 0, endSec: safeTotal }];
    }

    const sortedPauses = silenceMidpoints
      .filter((t) => Number.isFinite(t) && t > 1 && t < safeTotal - 1)
      .sort((a, b) => a - b);

    const chunks: Array<{ startSec: number; endSec: number }> = [];
    let start = 0;

    while (start < safeTotal - 0.5) {
      const remaining = safeTotal - start;
      if (remaining <= TRANSCRIPT_CHUNK_MAX_SEC) {
        chunks.push({ startSec: start, endSec: safeTotal });
        break;
      }
      const minCut = start + TRANSCRIPT_CHUNK_MIN_SEC;
      const targetCut = start + TRANSCRIPT_CHUNK_TARGET_SEC;
      const maxCut = start + TRANSCRIPT_CHUNK_MAX_SEC;
      const candidates = sortedPauses.filter((p) => p >= minCut && p <= maxCut);
      let cut = targetCut;
      if (candidates.length > 0) {
        cut = candidates.reduce((best, p) =>
          Math.abs(p - targetCut) < Math.abs(best - targetCut) ? p : best
        );
      }
      chunks.push({ startSec: start, endSec: cut });
      start = cut;
    }

    return chunks;
  };

  app.get('/api/transcript/youtube', apiHeavyLimiter, async (req, res) => {
    const parsedQuery = ApiYouTubeTranscriptQuerySchema.safeParse({
      videoId: typeof req.query.videoId === 'string' ? req.query.videoId : '',
      lang: typeof req.query.lang === 'string' && req.query.lang.trim() ? req.query.lang : undefined,
    });
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid YouTube video ID or language code.' });
      return;
    }

    const { videoId, lang } = parsedQuery.data;
    try {
      const { response: watchRes } = await safePublicFetch(
        `https://www.youtube.com/watch?v=${videoId}&hl=en`,
        {
          timeoutMs: 9000,
          maxRedirects: 2,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        }
      );

      if (!watchRes.ok) {
        await watchRes.body?.cancel().catch(() => {});
        res.status(502).json({ error: 'Unable to load YouTube video page for captions.' });
        return;
      }

      const html = await readResponseTextWithLimit(watchRes, 4_500_000);
      const playerResp = extractBalancedJsonObject(html, 'ytInitialPlayerResponse =') as {
        videoDetails?: { title?: string; lengthSeconds?: string };
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: YouTubeRawCaptionTrack[];
          };
        };
      } | null;

      const rawTracks = playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
        res.json({
          available: false,
          videoId,
          title: playerResp?.videoDetails?.title || '',
          durationSec: Number(playerResp?.videoDetails?.lengthSeconds || 0) || 0,
          availableTracks: [],
          cues: [],
          message: 'No captions are available for this YouTube video.',
        });
        return;
      }

      const usableTracks = rawTracks
        .filter((t) => typeof t.baseUrl === 'string' && t.baseUrl.startsWith('https://'))
        .map((t) => {
          const code = String(t.languageCode || 'und').trim();
          const label =
            t.name?.simpleText ||
            t.name?.runs?.map((r) => r.text || '').join('') ||
            code.toUpperCase();
          const isAuto = t.kind === 'asr';
          return {
            baseUrl: t.baseUrl as string,
            languageCode: code,
            name: isAuto && !label.toLowerCase().includes('auto') ? `${label} (auto-generated)` : label,
            isAutoGenerated: isAuto,
          };
        });

      if (usableTracks.length === 0) {
        res.json({
          available: false,
          videoId,
          availableTracks: [],
          cues: [],
          message: 'No downloadable caption tracks were found for this video.',
        });
        return;
      }

      const pickTrack = () => {
        if (lang) {
          const normalized = lang.toLowerCase();
          const exactManual = usableTracks.find(
            (t) => t.languageCode.toLowerCase() === normalized && !t.isAutoGenerated
          );
          if (exactManual) return exactManual;
          const exactAny = usableTracks.find((t) => t.languageCode.toLowerCase() === normalized);
          if (exactAny) return exactAny;
        }
        const enManual = usableTracks.find(
          (t) => t.languageCode.toLowerCase().startsWith('en') && !t.isAutoGenerated
        );
        if (enManual) return enManual;
        const enAuto = usableTracks.find((t) => t.languageCode.toLowerCase().startsWith('en'));
        if (enAuto) return enAuto;
        const anyManual = usableTracks.find((t) => !t.isAutoGenerated);
        return anyManual || usableTracks[0];
      };

      const selected = pickTrack();
      let captionUrl: URL;
      try {
        captionUrl = new URL(selected.baseUrl);
      } catch {
        res.status(502).json({ error: 'YouTube returned an invalid caption track URL.' });
        return;
      }
      if (
        captionUrl.protocol !== 'https:' ||
        !isDomainOrSubdomain(captionUrl.hostname, ['youtube.com'])
      ) {
        res.status(502).json({ error: 'Unexpected caption host from YouTube.' });
        return;
      }
      captionUrl.searchParams.set('fmt', 'json3');

      const { response: trackRes } = await safePublicFetch(captionUrl.toString(), {
        timeoutMs: 9000,
        maxRedirects: 2,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (!trackRes.ok) {
        await trackRes.body?.cancel().catch(() => {});
        res.status(502).json({ error: 'Unable to download the selected YouTube caption track.' });
        return;
      }

      const bodyText = await readResponseTextWithLimit(trackRes, 3_500_000);
      let cues: ServerTranscriptCue[] = [];
      const trimmed = bodyText.trim();
      if (trimmed.startsWith('{')) {
        try {
          cues = parseYouTubeJson3Captions(JSON.parse(trimmed));
        } catch {
          cues = [];
        }
      } else if (trimmed.startsWith('<')) {
        cues = parseYouTubeXmlCaptions(trimmed);
      }

      if (cues.length === 0) {
        res.json({
          available: false,
          videoId,
          availableTracks: usableTracks.map(({ languageCode, name, isAutoGenerated }) => ({
            languageCode,
            name,
            isAutoGenerated,
          })),
          cues: [],
          message: 'The selected caption track was empty or could not be parsed.',
        });
        return;
      }

      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        available: true,
        videoId,
        title: playerResp?.videoDetails?.title || '',
        durationSec:
          Number(playerResp?.videoDetails?.lengthSeconds || 0) ||
          cues[cues.length - 1]?.endSec ||
          0,
        languageCode: selected.languageCode,
        languageLabel: selected.name,
        isAutoGenerated: selected.isAutoGenerated,
        availableTracks: usableTracks.map(({ languageCode, name, isAutoGenerated }) => ({
          languageCode,
          name,
          isAutoGenerated,
        })),
        cues,
      });
    } catch {
      res.status(502).json({ error: 'Failed to fetch YouTube captions right now.' });
    }
  });

  app.post(
    '/api/transcript/ai-stream',
    apiHeavyLimiter,
    async (_req, res, next) => {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI transcription requires GEMINI_API_KEY to be configured on the server.',
        });
        return;
      }
      const caps = await detectMediaCapabilities();
      if (!caps.ffmpegAvailable) {
        res.status(503).json({
          error: 'Server audio extractor (ffmpeg) is unavailable for AI transcription.',
        });
        return;
      }
      if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
        res.status(429).json({
          error: 'Media processor is busy. Wait a moment and try again.',
        });
        return;
      }
      next();
    },
    express.raw({
      type: ['video/*', 'audio/*', 'application/octet-stream'],
      limit: `${Math.floor(MAX_TRANSCRIPT_MEDIA_BYTES / (1024 * 1024))}mb`,
    }),
    async (req, res) => {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI transcription requires GEMINI_API_KEY to be configured on the server.',
        });
        return;
      }

      const caps = await detectMediaCapabilities();
      if (!caps.ffmpegAvailable) {
        res.status(503).json({
          error: 'Server audio extractor (ffmpeg) is unavailable for AI transcription.',
        });
        return;
      }

      if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
        res.status(429).json({
          error: 'Media processor is busy. Wait a moment and try again.',
        });
        return;
      }

      const isRawMedia = Buffer.isBuffer(req.body) && req.body.byteLength >= 64;
      let targetUrl = '';
      if (!isRawMedia) {
        const parsedBody = ApiAiTranscriptUrlSchema.safeParse(req.body);
        if (!parsedBody.success) {
          res.status(400).json({
            error: 'Upload a local audio/video file or provide a valid HTTP/HTTPS media URL.',
          });
          return;
        }
        targetUrl = parsedBody.data.url;
      }

      let clientAborted = false;
      req.on('close', () => {
        if (!res.writableEnded) {
          clientAborted = true;
        }
      });

      const emitEvent = (event: Record<string, unknown>) => {
        if (clientAborted || res.writableEnded) return;
        res.write(`${JSON.stringify(event)}\n`);
      };

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      activeMediaJobs += 1;
      const job = startTrackedMediaJob('encode', isRawMedia ? 'ai-transcript-upload' : 'ai-transcript-url');
      let jobOk = false;
      let tempDir = '';

      try {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'velox-tx-'));
        const inputPath = path.join(tempDir, 'input.media');
        const audioPath = path.join(tempDir, 'speech.mp3');

        if (isRawMedia) {
          emitEvent({ type: 'progress', phase: 'preparing', completed: 0, total: 1 });
          await fs.writeFile(inputPath, req.body);
        } else {
          emitEvent({ type: 'progress', phase: 'downloading', completed: 0, total: 1 });
          const { response: upstream } = await safePublicFetch(targetUrl, {
            timeoutMs: 25_000,
            maxRedirects: 3,
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; VeloxTranscriptEngine/1.0)',
            },
          });

          if (!upstream.ok || !upstream.body) {
            await upstream.body?.cancel().catch(() => {});
            emitEvent({ type: 'error', error: 'Unable to download the remote media stream for transcription.' });
            return;
          }

          const rawMime = (upstream.headers.get('content-type') || 'application/octet-stream')
            .split(';')[0]
            .trim()
            .toLowerCase();
          if (!ALLOWED_PROXY_MIME_PREFIXES.some((p) => rawMime.startsWith(p))) {
            await upstream.body.cancel().catch(() => {});
            emitEvent({ type: 'error', error: 'URL did not return a playable audio or video file.' });
            return;
          }

          const reader = upstream.body.getReader();
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          let txReadTimedOut = false;
          const txReadTimer = setTimeout(() => {
            txReadTimedOut = true;
            reader.cancel().catch(() => {});
          }, 25_000);
          try {
            while (true) {
              if (clientAborted) return;
              const { done, value } = await reader.read();
              if (txReadTimedOut) {
                emitEvent({
                  type: 'error',
                  error: 'Downloading the remote media stream timed out.',
                });
                return;
              }
              if (done || !value) break;
              totalBytes += value.byteLength;
              if (totalBytes > MAX_TRANSCRIPT_MEDIA_BYTES) {
                await reader.cancel().catch(() => {});
                emitEvent({
                  type: 'error',
                  error: 'Media file exceeds the 60 MB limit for direct AI transcription.',
                });
                return;
              }
              chunks.push(Buffer.from(value));
            }
          } finally {
            clearTimeout(txReadTimer);
            reader.releaseLock();
          }

          if (totalBytes < 64) {
            emitEvent({ type: 'error', error: 'Downloaded media was empty or too small.' });
            return;
          }
          await fs.writeFile(inputPath, Buffer.concat(chunks));
        }

        if (clientAborted) return;

        emitEvent({ type: 'progress', phase: 'extracting', completed: 0, total: 1 });
        const extractRes = await runProcess(
          'ffmpeg',
          [
            '-y',
            '-hide_banner',
            '-i',
            inputPath,
            '-vn',
            '-ac',
            '1',
            '-ar',
            '16000',
            '-b:a',
            '48k',
            '-t',
            String(MAX_TRANSCRIPT_DURATION_SEC),
            audioPath,
          ],
          90_000
        );

        if (extractRes.code !== 0) {
          const stderrLower = extractRes.stderr.toLowerCase();
          const noAudio = stderrLower.includes('does not contain any stream') || stderrLower.includes('output file #0 does not contain');
          emitEvent({
            type: 'error',
            error: noAudio
              ? 'This media file does not contain an audio track to transcribe.'
              : 'Could not extract audio from this media file.',
          });
          return;
        }

        const audioStat = await fs.stat(audioPath).catch(() => null);
        if (!audioStat || audioStat.size < 256) {
          emitEvent({ type: 'error', error: 'Extracted audio track was empty.' });
          return;
        }

        // Measure duration accurately via ffprobe when available, else estimate from 48kbps MP3 bitrate
        let durationSec = Math.max(1, audioStat.size / 6000);
        if (caps.ffprobeAvailable) {
          try {
            const probe = await probeLocalFileWithFfprobe(audioPath);
            if (typeof probe.durationSec === 'number' && Number.isFinite(probe.durationSec) && probe.durationSec > 0) {
              durationSec = probe.durationSec;
            }
          } catch {
            // Fallback duration computed from bitrate above
          }
        }

        if (clientAborted) return;

        // Detect natural speech pauses for accurate cue boundaries
        let silenceMidpoints: number[] = [];
        try {
          const silenceRes = await runProcess(
            'ffmpeg',
            [
              '-hide_banner',
              '-i',
              audioPath,
              '-af',
              'silencedetect=noise=-32dB:d=0.45',
              '-f',
              'null',
              '-',
            ],
            45_000
          );
          const silenceStarts: number[] = [];
          let lastStart: number | null = null;
          for (const line of silenceRes.stderr.split(/\r?\n/)) {
            const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
            if (startMatch) {
              lastStart = Number(startMatch[1]);
              if (Number.isFinite(lastStart)) silenceStarts.push(lastStart);
              continue;
            }
            const endMatch = line.match(/silence_end:\s*([0-9.]+)/);
            if (endMatch && lastStart !== null) {
              const endVal = Number(endMatch[1]);
              if (Number.isFinite(endVal) && endVal > lastStart) {
                silenceMidpoints.push((lastStart + endVal) / 2);
              }
              lastStart = null;
            }
          }
          if (silenceMidpoints.length === 0 && silenceStarts.length > 0) {
            silenceMidpoints = silenceStarts;
          }
        } catch {
          silenceMidpoints = [];
        }

        const windows = buildSilenceAwareChunks(durationSec, silenceMidpoints);
        const allCues: ServerTranscriptCue[] = [];
        emitEvent({ type: 'progress', phase: 'transcribing', completed: 0, total: windows.length });

        for (let i = 0; i < windows.length; i++) {
          if (clientAborted) return;
          const win = windows[i];
          const winDur = Math.max(0.5, win.endSec - win.startSec);
          const chunkPath = path.join(tempDir, `chunk-${i}.mp3`);

          const sliceRes = await runProcess(
            'ffmpeg',
            [
              '-y',
              '-hide_banner',
              '-ss',
              win.startSec.toFixed(2),
              '-t',
              winDur.toFixed(2),
              '-i',
              audioPath,
              '-ac',
              '1',
              '-ar',
              '16000',
              '-b:a',
              '48k',
              chunkPath,
            ],
            30_000
          );

          if (sliceRes.code !== 0) {
            emitEvent({
              type: 'progress',
              phase: 'transcribing',
              completed: i + 1,
              total: windows.length,
            });
            continue;
          }

          const chunkBuf = await fs.readFile(chunkPath).catch(() => null);
          await fs.rm(chunkPath, { force: true }).catch(() => {});
          if (!chunkBuf || chunkBuf.byteLength < 128) {
            emitEvent({
              type: 'progress',
              phase: 'transcribing',
              completed: i + 1,
              total: windows.length,
            });
            continue;
          }

          const interaction = await audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              {
                type: 'audio',
                data: chunkBuf.toString('base64'),
                mime_type: 'audio/mp3',
              },
              {
                type: 'text',
                text: 'Transcribe the spoken words accurately with proper punctuation. Output only the spoken text with no timestamps, labels, or commentary. If there is no speech, output nothing.',
              },
            ],
            store: false,
          });

          const rawText = (interaction.output_text || '').trim();
          if (rawText) {
            const subCues = splitTextIntoTimedCues(rawText, win.startSec, win.endSec, i);
            for (const cue of subCues) {
              allCues.push(cue);
              emitEvent({ type: 'cue', cue });
            }
          }

          emitEvent({
            type: 'progress',
            phase: 'transcribing',
            completed: i + 1,
            total: windows.length,
          });
        }

        const finalCues = normalizeCueTimings(allCues);
        jobOk = true;
        emitEvent({
          type: 'done',
          cues: finalCues,
          durationSec: Number(durationSec.toFixed(2)),
          languageCode: 'auto',
          languageLabel: 'Gemini AI',
        });
      } catch {
        emitEvent({
          type: 'error',
          error: 'AI transcription failed due to an unexpected error.',
        });
      } finally {
        finishTrackedMediaJob(job, jobOk ? 'completed' : 'failed');
        activeMediaJobs = Math.max(0, activeMediaJobs - 1);
        if (tempDir) {
          await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        }
        if (!res.writableEnded) {
          res.end();
        }
      }
    }
  );

  // Subtitle & Transcript Translation via Gemini Helium (auto-detects source language)
  app.post('/api/transcript/translate', apiHeavyLimiter, async (req: Request, res: Response) => {
    const parsed = TranscriptTranslateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid translation request.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'Subtitle translation is unavailable because no Gemini API key is configured on the server.',
      });
      return;
    }

    const { targetLanguageCode, targetLanguageName, cues } = parsed.data;
    const payloadLines = cues
      .map((c) => ({
        index: c.index,
        text: sanitizePlainText(c.text, 600),
      }))
      .filter((c) => c.text.length > 0);

    if (payloadLines.length === 0) {
      res.json({
        detectedLanguageCode: 'auto',
        detectedLanguageLabel: 'Auto-detected',
        targetLanguageCode,
        translations: [],
      });
      return;
    }

    const systemInstruction = [
      `You are a precise video subtitle translator.`,
      `Detect the primary source language of the provided subtitle cues.`,
      `Translate every cue naturally and concisely into ${targetLanguageName} (code: ${targetLanguageCode}), preserving tone, names, numbers, and punctuation.`,
      `Keep translations readable at high playback speeds. Never merge, skip, or reorder cues; return exactly one entry per input index.`,
    ].join(' ');

    try {
      const interaction = await translateAi.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        input: JSON.stringify({ cues: payloadLines }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguageCode: {
                type: 'string',
                description: 'BCP-47 or ISO-639 language code detected from the source cues.',
              },
              detectedLanguageLabel: {
                type: 'string',
                description: 'English name of the detected source language (e.g., Japanese).',
              },
              translations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    index: { type: 'integer' },
                    text: { type: 'string' },
                  },
                  required: ['index', 'text'],
                },
              },
            },
            required: ['detectedLanguageCode', 'detectedLanguageLabel', 'translations'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({
          error: 'Translation model returned an empty response. Please try again.',
        });
        return;
      }

      const decoded = JSON.parse(rawJson) as {
        detectedLanguageCode?: string;
        detectedLanguageLabel?: string;
        translations?: Array<{ index?: number; text?: string }>;
      };

      const validIndices = new Set(payloadLines.map((c) => c.index));
      const cleanTranslations = Array.isArray(decoded.translations)
        ? decoded.translations
            .filter(
              (item): item is { index: number; text: string } =>
                typeof item?.index === 'number' &&
                Number.isInteger(item.index) &&
                validIndices.has(item.index) &&
                typeof item.text === 'string'
            )
            .map((item) => ({
              index: item.index,
              text: sanitizePlainText(item.text, 800),
            }))
        : [];

      res.json({
        detectedLanguageCode:
          sanitizePlainText(decoded.detectedLanguageCode, 20) || 'auto',
        detectedLanguageLabel:
          sanitizePlainText(decoded.detectedLanguageLabel, 40) || 'Auto-detected',
        targetLanguageCode,
        translations: cleanTranslations,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
      const isKeyError = /403|400|API_KEY|PERMISSION_DENIED/i.test(msg);
      res.status(isQuota ? 429 : isKeyError ? 502 : 502).json({
        error: isQuota
          ? 'Translation rate limit reached. Please wait a moment and try again.'
          : isKeyError
            ? 'Gemini API key issue. Verify your key in Settings > Secrets.'
            : 'Subtitle translation failed. Please retry in a moment.',
      });
    }
  });

  // Shared Watch Rooms (WebSocket hub + REST creation/lookup)
  attachWatchRoomServer(httpServer, app);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error sanitizer (prevents stack trace or malformed-JSON HTML leaks)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const rawStatus = (err as { status?: unknown })?.status;
    const isBodyTooLarge = (err as { type?: string })?.type === 'entity.too.large';
    const status = isBodyTooLarge
      ? 413
      : typeof rawStatus === 'number' && Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
        ? rawStatus
        : 500;
    if (req.path.startsWith('/api')) {
      res.status(status).json({
        error: isBodyTooLarge
          ? 'Request payload too large.'
          : status >= 500
            ? 'Internal server error.'
            : 'Invalid request payload.',
      });
      return;
    }
    res.status(status).send(status >= 500 ? 'Internal Server Error' : 'Bad Request');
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
    app.use(createCompressedStaticMiddleware(distDir));
    app.use(
      express.static(distDir, {
        dotfiles: 'deny',
        setHeaders: (res, filePath) => applyStaticCacheHeaders(res, filePath),
      })
    );
    let cachedIndexHtml: string | null = null;
    app.get('*', async (req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      const hasShareMeta =
        typeof req.query.vxshare === 'string' ||
        (typeof req.query.vtitle === 'string' && req.query.vtitle.trim().length > 0);
      if (!hasShareMeta) {
        res.sendFile(path.join(distDir, 'index.html'));
        return;
      }
      try {
        if (!cachedIndexHtml) {
          cachedIndexHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
        }
        let origin = '';
        const configuredOrigin = (process.env.APP_URL || '').trim();
        if (configuredOrigin) {
          try {
            const parsedAppUrl = new URL(configuredOrigin);
            if (parsedAppUrl.protocol === 'https:' || parsedAppUrl.protocol === 'http:') {
              origin = parsedAppUrl.origin;
            }
          } catch {
            // Fall through to validated host header
          }
        }
        if (!origin) {
          const host = String(req.get('host') || '').trim();
          const proto = req.protocol === 'https' ? 'https' : 'http';
          if (/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host)) {
            origin = `${proto}://${host}`;
          }
        }
        const html = injectBrandedShareOgMeta(
          cachedIndexHtml,
          origin,
          req.query as Record<string, unknown>
        );
        res.type('html').send(html);
      } catch {
        res.sendFile(path.join(distDir, 'index.html'));
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Velox server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.VELOX_NO_LISTEN !== '1') {
  startServer();
}
