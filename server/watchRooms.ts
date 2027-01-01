import crypto from 'node:crypto';
import type http from 'node:http';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  hasControlChars,
  parseSafeHttpUrl,
  sanitizePlainText,
} from '../src/utils/runtimeValidation.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LEN = 6;
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ACTIVE_ROOMS = 200;
const MAX_PARTICIPANTS_PER_ROOM = 60;
const MAX_SUGGESTIONS_PER_ROOM = 40;
const MAX_QUEUE_PER_ROOM = 60;
const MAX_WS_PAYLOAD_BYTES = 32 * 1024;
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

export const WATCH_ROOM_WS_PATH = '/api/watch-rooms/ws';

export type WatchRoomSourceType =
  | 'sample'
  | 'file'
  | 'url'
  | 'hls'
  | 'youtube'
  | 'vimeo'
  | 'twitch'
  | 'tiktok'
  | 'telegram'
  | 'embed';

export interface WatchRoomMedia {
  url: string;
  sourceType: WatchRoomSourceType;
  title: string;
  videoId?: string;
  thumbnailUrl?: string;
}

export interface WatchRoomPlaybackState {
  isPlaying: boolean;
  positionSec: number;
  speed: number;
  updatedAtServerMs: number;
}

export interface WatchRoomParticipant {
  id: string;
  nickname: string;
  isHost: boolean;
  joinedAt: number;
}

export interface WatchRoomSuggestion {
  id: string;
  url: string;
  title: string;
  note?: string;
  suggestedById: string;
  suggestedByName: string;
  status: 'pending' | 'approved' | 'skipped';
  createdAt: number;
}

export interface WatchRoomQueueItem {
  id: string;
  url: string;
  title: string;
  addedByName: string;
  addedAt: number;
}

export interface WatchRoomSnapshot {
  code: string;
  hostParticipantId: string;
  hostConnected: boolean;
  media: WatchRoomMedia;
  playback: WatchRoomPlaybackState;
  participants: WatchRoomParticipant[];
  queue: WatchRoomQueueItem[];
  suggestions: WatchRoomSuggestion[];
  createdAt: number;
  updatedAt: number;
  serverTimeMs: number;
}

interface InternalRoomConnection {
  ws: WebSocket;
  participantId: string;
  nickname: string;
  isHost: boolean;
  joinedAt: number;
}

interface InternalWatchRoom {
  code: string;
  hostToken: string;
  hostParticipantId: string;
  media: WatchRoomMedia;
  playback: WatchRoomPlaybackState;
  queue: WatchRoomQueueItem[];
  suggestions: WatchRoomSuggestion[];
  connections: Map<string, InternalRoomConnection>;
  createdAt: number;
  updatedAt: number;
}

const WatchRoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{6}$/, 'Room code must be 6 letters or numbers.');

const WatchRoomNicknameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a nickname to join.')
  .max(32, 'Nickname must be 32 characters or fewer.');

const WatchRoomSourceTypeSchema = z.enum([
  'sample',
  'file',
  'url',
  'hls',
  'youtube',
  'vimeo',
  'twitch',
  'tiktok',
  'telegram',
  'embed',
]);

const WatchRoomMediaSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Provide a playable video URL.')
    .max(2048, 'URL is too long.')
    .refine((val) => !hasControlChars(val), 'Invalid URL characters.'),
  sourceType: WatchRoomSourceTypeSchema.default('url'),
  title: z.string().trim().max(180).default('Shared Video'),
  videoId: z.string().trim().max(80).optional(),
  thumbnailUrl: z.string().trim().max(2048).optional(),
});

const WatchRoomCreateBodySchema = z.object({
  nickname: WatchRoomNicknameSchema.default('Host'),
  media: WatchRoomMediaSchema,
  playback: z
    .object({
      isPlaying: z.boolean().default(false),
      positionSec: z.number().finite().min(0).max(60 * 60 * 48).default(0),
      speed: z.number().finite().min(0.1).max(20).default(1),
    })
    .optional(),
});

const WsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('room:join'),
    code: WatchRoomCodeSchema,
    nickname: WatchRoomNicknameSchema,
    hostToken: z.string().trim().max(128).optional(),
    clientSentAt: z.number().finite().optional(),
  }),
  z.object({
    type: z.literal('room:ping'),
    clientSentAt: z.number().finite(),
  }),
  z.object({
    type: z.literal('playback:update'),
    isPlaying: z.boolean(),
    positionSec: z.number().finite().min(0).max(60 * 60 * 48),
    speed: z.number().finite().min(0.1).max(20),
  }),
  z.object({
    type: z.literal('media:set'),
    media: WatchRoomMediaSchema,
    isPlaying: z.boolean().optional(),
    positionSec: z.number().finite().min(0).max(60 * 60 * 48).optional(),
  }),
  z.object({
    type: z.literal('suggestion:add'),
    url: z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .refine((val) => !hasControlChars(val), 'Invalid URL characters.'),
    title: z.string().trim().max(160).optional(),
    note: z.string().trim().max(180).optional(),
  }),
  z.object({
    type: z.literal('suggestion:approve'),
    suggestionId: z.string().trim().min(1).max(80),
    mode: z.enum(['queue', 'play-now']),
  }),
  z.object({
    type: z.literal('suggestion:skip'),
    suggestionId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal('queue:play'),
    itemId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal('queue:remove'),
    itemId: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal('room:close'),
  }),
  z.object({
    type: z.literal('room:leave'),
  }),
]);

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(ROOM_CODE_LEN);
  let out = '';
  for (let i = 0; i < ROOM_CODE_LEN; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeMedia(raw: z.infer<typeof WatchRoomMediaSchema>): WatchRoomMedia | null {
  const trimmedUrl = raw.url.trim();
  const isSafeLocalPlaybackRef =
    trimmedUrl === 'sample' ||
    trimmedUrl.startsWith('/api/proxy-stream?') ||
    trimmedUrl.startsWith('/api/hls-relay/playlist?');
  if (!isSafeLocalPlaybackRef && !parseSafeHttpUrl(trimmedUrl)) {
    return null;
  }
  const safeThumb =
    raw.thumbnailUrl && parseSafeHttpUrl(raw.thumbnailUrl)
      ? raw.thumbnailUrl.trim()
      : undefined;
  return {
    url: trimmedUrl,
    sourceType: raw.sourceType,
    title: sanitizePlainText(raw.title, 180) || 'Shared Video',
    videoId: raw.videoId ? sanitizePlainText(raw.videoId, 80) : undefined,
    thumbnailUrl: safeThumb,
  };
}

function deriveTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '');
    const v = parsed.searchParams.get('v');
    if (v) return `${host} video (${v.slice(0, 12)})`;
    const seg = parsed.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).replace(/[-_]+/g, ' ').slice(0, 80);
    return host;
  } catch {
    return 'Suggested Video';
  }
}

function inferSourceTypeFromUrl(url: string): WatchRoomSourceType {
  const lower = url.toLowerCase();
  if (lower.includes('youtube.com/') || lower.includes('youtu.be/')) return 'youtube';
  if (lower.includes('vimeo.com/')) return 'vimeo';
  if (lower.includes('twitch.tv/')) return 'twitch';
  if (lower.includes('tiktok.com/')) return 'tiktok';
  if (lower.includes('t.me/')) return 'telegram';
  if (lower.includes('.m3u8')) return 'hls';
  return 'url';
}

function buildSnapshot(room: InternalWatchRoom): WatchRoomSnapshot {
  const participants: WatchRoomParticipant[] = Array.from(room.connections.values()).map((c) => ({
    id: c.participantId,
    nickname: c.nickname,
    isHost: c.isHost,
    joinedAt: c.joinedAt,
  }));
  const hostConnected = participants.some((p) => p.isHost);
  return {
    code: room.code,
    hostParticipantId: room.hostParticipantId,
    hostConnected,
    media: room.media,
    playback: room.playback,
    participants,
    queue: room.queue,
    suggestions: room.suggestions,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    serverTimeMs: Date.now(),
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing sockets
    }
  }
}

function broadcast(room: InternalWatchRoom, payload: unknown): void {
  const encoded = JSON.stringify(payload);
  for (const conn of room.connections.values()) {
    if (conn.ws.readyState === WebSocket.OPEN) {
      try {
        conn.ws.send(encoded);
      } catch {
        // Ignore broken sockets; close handler cleans them up
      }
    }
  }
}

function projectPlaybackPosition(playback: WatchRoomPlaybackState, nowMs: number): number {
  if (!playback.isPlaying) return playback.positionSec;
  const elapsedSec = Math.max(0, (nowMs - playback.updatedAtServerMs) / 1000);
  return Math.max(0, playback.positionSec + elapsedSec * playback.speed);
}

export function attachWatchRoomServer(httpServer: http.Server, app: Express): void {
  const rooms = new Map<string, InternalWatchRoom>();

  const pruneExpiredRooms = () => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      const idleMs = now - room.updatedAt;
      if (idleMs > ROOM_IDLE_TTL_MS && room.connections.size === 0) {
        rooms.delete(code);
      } else if (idleMs > ROOM_IDLE_TTL_MS * 2) {
        broadcast(room, { type: 'room:closed', reason: 'Room expired after inactivity.' });
        for (const conn of room.connections.values()) {
          conn.ws.close(1000, 'Room expired');
        }
        rooms.delete(code);
      }
    }
  };

  const cleanupTimer = setInterval(pruneExpiredRooms, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref?.();

  const createIpLimiter = (windowMs: number, maxRequests: number) => {
    const hits = new Map<string, number[]>();
    return (req: Request, res: Response, next: () => void) => {
      const now = Date.now();
      const key = String(req.ip || req.socket.remoteAddress || 'unknown');
      if (hits.size > 4000) {
        const oldest = hits.keys().next().value;
        if (oldest) hits.delete(oldest);
      }
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= maxRequests) {
        res.status(429).json({ error: 'Too many watch room requests. Please wait a moment.' });
        return;
      }
      recent.push(now);
      hits.set(key, recent);
      next();
    };
  };

  const watchRoomCreateLimiter = createIpLimiter(60_000, 10);
  const watchRoomLookupLimiter = createIpLimiter(60_000, 30);

  const isAllowedWsOrigin = (request: http.IncomingMessage): boolean => {
    const originHeader = request.headers.origin;
    if (!originHeader || typeof originHeader !== 'string') {
      return true;
    }
    let originUrl: URL;
    try {
      originUrl = new URL(originHeader);
    } catch {
      return false;
    }
    if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') {
      return false;
    }
    const hostHeader = String(request.headers.host || '').trim().toLowerCase();
    if (hostHeader && originUrl.host.toLowerCase() === hostHeader) {
      return true;
    }
    const configuredAppUrl = (process.env.APP_URL || '').trim();
    if (configuredAppUrl) {
      try {
        if (new URL(configuredAppUrl).origin.toLowerCase() === originUrl.origin.toLowerCase()) {
          return true;
        }
      } catch {
        // Ignore invalid APP_URL
      }
    }
    return false;
  };

  // REST: Create a new shared Watch Room
  app.post('/api/watch-rooms', watchRoomCreateLimiter, (req: Request, res: Response) => {
    pruneExpiredRooms();
    if (rooms.size >= MAX_ACTIVE_ROOMS) {
      res.status(503).json({ error: 'Watch room capacity reached. Try again shortly.' });
      return;
    }
    const parsed = WatchRoomCreateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid room settings.' });
      return;
    }
    const safeMedia = sanitizeMedia(parsed.data.media);
    if (!safeMedia) {
      res.status(400).json({
        error: 'Only public HTTP/HTTPS video links can be shared in a Watch Room.',
      });
      return;
    }

    let code = generateRoomCode();
    for (let attempt = 0; attempt < 12 && rooms.has(code); attempt++) {
      code = generateRoomCode();
    }

    const now = Date.now();
    const hostToken = crypto.randomBytes(24).toString('base64url');
    const hostParticipantId = generateId('host');
    const room: InternalWatchRoom = {
      code,
      hostToken,
      hostParticipantId,
      media: safeMedia,
      playback: {
        isPlaying: parsed.data.playback?.isPlaying ?? false,
        positionSec: parsed.data.playback?.positionSec ?? 0,
        speed: parsed.data.playback?.speed ?? 1,
        updatedAtServerMs: now,
      },
      queue: [],
      suggestions: [],
      connections: new Map(),
      createdAt: now,
      updatedAt: now,
    };

    rooms.set(code, room);
    res.status(201).json({
      code,
      hostToken,
      participantId: hostParticipantId,
      room: buildSnapshot(room),
    });
  });

  // REST: Check room existence & public preview before joining
  app.get('/api/watch-rooms/:code', watchRoomLookupLimiter, (req: Request, res: Response) => {
    const parsedCode = WatchRoomCodeSchema.safeParse(req.params.code);
    if (!parsedCode.success) {
      res.status(400).json({ error: 'Invalid room code.' });
      return;
    }
    const room = rooms.get(parsedCode.data);
    if (!room) {
      res.status(404).json({ error: 'Watch room not found or expired.' });
      return;
    }
    res.json({
      code: room.code,
      title: room.media.title,
      sourceType: room.media.sourceType,
      thumbnailUrl: room.media.thumbnailUrl,
      participantCount: room.connections.size,
      hostConnected: Array.from(room.connections.values()).some((c) => c.isHost),
      isPlaying: room.playback.isPlaying,
    });
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const hostHeader = request.headers.host || 'localhost';
      const reqUrl = new URL(request.url || '/', `http://${hostHeader}`);
      if (reqUrl.pathname !== WATCH_ROOM_WS_PATH) {
        return;
      }
      if (!isAllowedWsOrigin(request)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let activeRoom: InternalWatchRoom | null = null;
    let activeConn: InternalRoomConnection | null = null;
    let msgWindowTimestamps: number[] = [];

    const detachFromRoom = () => {
      if (!activeRoom || !activeConn) return;
      const room = activeRoom;
      const connId = activeConn.participantId;
      activeRoom = null;
      activeConn = null;
      if (room.connections.get(connId)?.ws === ws) {
        room.connections.delete(connId);
        room.updatedAt = Date.now();
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
      }
    };

    ws.on('message', (rawData) => {
      const nowMs = Date.now();
      msgWindowTimestamps = msgWindowTimestamps.filter((t) => nowMs - t < 5000);
      if (msgWindowTimestamps.length >= 30) {
        sendJson(ws, { type: 'room:error', message: 'Sending messages too fast. Please slow down.' });
        return;
      }
      msgWindowTimestamps.push(nowMs);

      let decoded: unknown;
      try {
        decoded = JSON.parse(String(rawData));
      } catch {
        sendJson(ws, { type: 'room:error', message: 'Invalid message format.' });
        return;
      }

      const parsed = WsMessageSchema.safeParse(decoded);
      if (!parsed.success) {
        sendJson(ws, {
          type: 'room:error',
          message: parsed.error.issues[0]?.message || 'Unsupported room command.',
        });
        return;
      }

      const msg = parsed.data;

      if (msg.type === 'room:ping') {
        sendJson(ws, {
          type: 'room:pong',
          clientSentAt: msg.clientSentAt,
          serverTimeMs: Date.now(),
        });
        return;
      }

      if (msg.type === 'room:join') {
        const room = rooms.get(msg.code);
        if (!room) {
          sendJson(ws, {
            type: 'room:error',
            message: 'That watch room code was not found or has expired.',
          });
          return;
        }
        detachFromRoom();

        const isHost = Boolean(
          msg.hostToken &&
            msg.hostToken.length === room.hostToken.length &&
            crypto.timingSafeEqual(Buffer.from(msg.hostToken), Buffer.from(room.hostToken))
        );

        if (!isHost && room.connections.size >= MAX_PARTICIPANTS_PER_ROOM) {
          sendJson(ws, { type: 'room:error', message: 'This watch room is full.' });
          return;
        }

        const participantId = isHost ? room.hostParticipantId : generateId('guest');
        const existingHost = isHost ? room.connections.get(participantId) : undefined;
        if (existingHost && existingHost.ws !== ws) {
          try {
            existingHost.ws.close(1000, 'Reconnected in another tab');
          } catch {
            // Ignore close failure
          }
        }

        const conn: InternalRoomConnection = {
          ws,
          participantId,
          nickname: sanitizePlainText(msg.nickname, 32) || (isHost ? 'Host' : 'Guest'),
          isHost,
          joinedAt: Date.now(),
        };

        room.connections.set(participantId, conn);
        room.updatedAt = Date.now();
        activeRoom = room;
        activeConn = conn;

        sendJson(ws, {
          type: 'room:joined',
          participantId,
          isHost,
          clientSentAt: msg.clientSentAt,
          serverTimeMs: Date.now(),
          room: buildSnapshot(room),
        });
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (!activeRoom || !activeConn) {
        sendJson(ws, { type: 'room:error', message: 'Join a watch room first.' });
        return;
      }

      const room = activeRoom;
      const conn = activeConn;

      if (msg.type === 'room:leave') {
        detachFromRoom();
        return;
      }

      if (msg.type === 'suggestion:add') {
        const parsedUrl = parseSafeHttpUrl(msg.url);
        if (!parsedUrl) {
          sendJson(ws, {
            type: 'room:error',
            message: 'Enter a valid HTTP or HTTPS video link to suggest.',
          });
          return;
        }
        const safeUrl = parsedUrl.toString();
        const duplicate = room.suggestions.some(
          (s) => s.url === safeUrl && s.status === 'pending'
        );
        if (duplicate) {
          sendJson(ws, {
            type: 'room:error',
            message: 'That video is already waiting in the suggestions list.',
          });
          return;
        }

        const suggestion: WatchRoomSuggestion = {
          id: generateId('sug'),
          url: safeUrl,
          title: sanitizePlainText(msg.title, 160) || deriveTitleFromUrl(safeUrl),
          note: msg.note ? sanitizePlainText(msg.note, 180) : undefined,
          suggestedById: conn.participantId,
          suggestedByName: conn.nickname,
          status: 'pending',
          createdAt: Date.now(),
        };

        room.suggestions = [suggestion, ...room.suggestions].slice(0, MAX_SUGGESTIONS_PER_ROOM);
        room.updatedAt = Date.now();
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      // Host-only commands below
      if (!conn.isHost) {
        sendJson(ws, {
          type: 'room:error',
          message: 'Only the host can control playback and manage suggestions.',
        });
        return;
      }

      const now = Date.now();

      if (msg.type === 'playback:update') {
        room.playback = {
          isPlaying: msg.isPlaying,
          positionSec: msg.positionSec,
          speed: msg.speed,
          updatedAtServerMs: now,
        };
        room.updatedAt = now;
        broadcast(room, {
          type: 'room:playback',
          playback: room.playback,
          serverTimeMs: now,
        });
        return;
      }

      if (msg.type === 'media:set') {
        const safeMedia = sanitizeMedia(msg.media);
        if (!safeMedia) {
          sendJson(ws, {
            type: 'room:error',
            message: 'Only public HTTP/HTTPS video links can be synced in a Watch Room.',
          });
          return;
        }
        room.media = safeMedia;
        room.playback = {
          isPlaying: msg.isPlaying ?? true,
          positionSec: msg.positionSec ?? 0,
          speed: room.playback.speed,
          updatedAtServerMs: now,
        };
        room.updatedAt = now;
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'suggestion:approve') {
        const target = room.suggestions.find((s) => s.id === msg.suggestionId);
        if (!target) return;
        target.status = 'approved';

        if (msg.mode === 'play-now') {
          room.media = {
            url: target.url,
            sourceType: inferSourceTypeFromUrl(target.url),
            title: target.title,
          };
          room.playback = {
            isPlaying: true,
            positionSec: 0,
            speed: room.playback.speed,
            updatedAtServerMs: now,
          };
        } else {
          const exists = room.queue.some((q) => q.url === target.url);
          if (!exists) {
            const qItem: WatchRoomQueueItem = {
              id: generateId('q'),
              url: target.url,
              title: target.title,
              addedByName: target.suggestedByName,
              addedAt: now,
            };
            room.queue = [...room.queue, qItem].slice(-MAX_QUEUE_PER_ROOM);
          }
        }
        room.updatedAt = now;
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'suggestion:skip') {
        const target = room.suggestions.find((s) => s.id === msg.suggestionId);
        if (!target) return;
        target.status = 'skipped';
        room.updatedAt = now;
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'queue:play') {
        const item = room.queue.find((q) => q.id === msg.itemId);
        if (!item) return;
        room.queue = room.queue.filter((q) => q.id !== msg.itemId);
        room.media = {
          url: item.url,
          sourceType: inferSourceTypeFromUrl(item.url),
          title: item.title,
        };
        room.playback = {
          isPlaying: true,
          positionSec: 0,
          speed: room.playback.speed,
          updatedAtServerMs: now,
        };
        room.updatedAt = now;
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'queue:remove') {
        room.queue = room.queue.filter((q) => q.id !== msg.itemId);
        room.updatedAt = now;
        broadcast(room, { type: 'room:state', room: buildSnapshot(room) });
        return;
      }

      if (msg.type === 'room:close') {
        broadcast(room, { type: 'room:closed', reason: 'The host ended this watch room.' });
        for (const member of room.connections.values()) {
          member.ws.close(1000, 'Room closed by host');
        }
        rooms.delete(room.code);
        activeRoom = null;
        activeConn = null;
      }
    });

    ws.on('close', () => {
      // Keep room playback position fresh if host disconnects while playing
      if (activeRoom && activeConn?.isHost) {
        const now = Date.now();
        activeRoom.playback = {
          ...activeRoom.playback,
          positionSec: projectPlaybackPosition(activeRoom.playback, now),
          updatedAtServerMs: now,
        };
      }
      detachFromRoom();
    });

    ws.on('error', () => {
      detachFromRoom();
    });
  });
}
