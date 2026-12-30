import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  WatchRoomMedia,
  WatchRoomPlaybackState,
  WatchRoomSnapshot,
} from '../types';

const NICKNAME_STORAGE_KEY = 'velox_watch_room_nickname_v1';
const HOST_TOKENS_STORAGE_KEY = 'velox_watch_room_host_tokens_v1';
const WATCH_ROOM_WS_PATH = '/api/watch-rooms/ws';
const PING_INTERVAL_MS = 20_000;

export type WatchRoomConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface WatchRoomPreview {
  code: string;
  title: string;
  sourceType: string;
  thumbnailUrl?: string;
  participantCount: number;
  hostConnected: boolean;
  isPlaying: boolean;
}

function readStoredNickname(): string {
  try {
    return (localStorage.getItem(NICKNAME_STORAGE_KEY) || '').trim().slice(0, 32);
  } catch {
    return '';
  }
}

function saveStoredNickname(nickname: string): void {
  try {
    localStorage.setItem(NICKNAME_STORAGE_KEY, nickname.trim().slice(0, 32));
  } catch {
    // Ignore storage errors
  }
}

function readHostTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(HOST_TOKENS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveHostToken(code: string, token: string): void {
  try {
    const next = { ...readHostTokens(), [code.toUpperCase()]: token };
    localStorage.setItem(HOST_TOKENS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function removeHostToken(code: string): void {
  try {
    const next = { ...readHostTokens() };
    delete next[code.toUpperCase()];
    localStorage.setItem(HOST_TOKENS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${WATCH_ROOM_WS_PATH}`;
}

export function buildWatchRoomInviteUrl(code: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code.toUpperCase());
  return url.toString();
}

export function readInviteCodeFromLocation(): string {
  try {
    const raw = new URLSearchParams(window.location.search).get('room') || '';
    const cleaned = raw.trim().toUpperCase();
    return /^[A-Z2-9]{6}$/.test(cleaned) ? cleaned : '';
  } catch {
    return '';
  }
}

export function clearInviteCodeFromLocation(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API issues
  }
}

interface UseWatchRoomOptions {
  onRemotePlayback?: (playback: WatchRoomPlaybackState, projectedPositionSec: number) => void;
  onRemoteMedia?: (media: WatchRoomMedia, playback: WatchRoomPlaybackState) => void;
  onNotice?: (message: string) => void;
}

export function useWatchRoom(options: UseWatchRoomOptions = {}) {
  const [nickname, setNicknameState] = useState<string>(() => readStoredNickname());
  const [status, setStatus] = useState<WatchRoomConnectionStatus>('idle');
  const [room, setRoom] = useState<WatchRoomSnapshot | null>(null);
  const [participantId, setParticipantId] = useState<string>('');
  const [isHost, setIsHost] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() =>
    readInviteCodeFromLocation()
  );

  const wsRef = useRef<WebSocket | null>(null);
  const activeCodeRef = useRef<string>('');
  const activeNicknameRef = useRef<string>('');
  const activeHostTokenRef = useRef<string>('');
  const serverTimeOffsetMsRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const intentionalCloseRef = useRef<boolean>(false);
  const pingTimerRef = useRef<number | null>(null);
  const lastMediaUrlRef = useRef<string>('');
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const setNickname = useCallback((value: string) => {
    const trimmed = value.slice(0, 32);
    setNicknameState(trimmed);
    saveStoredNickname(trimmed);
  }, []);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  const sendRaw = useCallback((payload: unknown): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const getProjectedPositionSec = useCallback(
    (playback?: WatchRoomPlaybackState | null): number => {
      const target = playback ?? room?.playback;
      if (!target) return 0;
      if (!target.isPlaying) return target.positionSec;
      const estimatedServerNow = Date.now() + serverTimeOffsetMsRef.current;
      const elapsedSec = Math.max(0, (estimatedServerNow - target.updatedAtServerMs) / 1000);
      return Math.max(0, target.positionSec + elapsedSec * target.speed);
    },
    [room?.playback]
  );

  const connectSocket = useCallback(
    (code: string, userNickname: string, hostToken?: string) => {
      const normalizedCode = code.trim().toUpperCase();
      const safeName = userNickname.trim().slice(0, 32) || 'Guest';
      const resolvedToken = hostToken || readHostTokens()[normalizedCode] || '';

      intentionalCloseRef.current = false;
      activeCodeRef.current = normalizedCode;
      activeNicknameRef.current = safeName;
      activeHostTokenRef.current = resolvedToken;

      clearTimers();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }

      setError('');
      setStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

      let socket: WebSocket;
      try {
        socket = new WebSocket(buildWsUrl());
      } catch {
        setStatus('error');
        setError('Could not open a real-time watch room connection.');
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => {
        if (wsRef.current !== socket) return;
        reconnectAttemptRef.current = 0;
        sendRaw({
          type: 'room:join',
          code: normalizedCode,
          nickname: safeName,
          hostToken: resolvedToken || undefined,
          clientSentAt: Date.now(),
        });

        pingTimerRef.current = window.setInterval(() => {
          sendRaw({ type: 'room:ping', clientSentAt: Date.now() });
        }, PING_INTERVAL_MS);
      };

      socket.onmessage = (event) => {
        if (wsRef.current !== socket) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'room:pong') {
          const sent = Number(msg.clientSentAt);
          const serverMs = Number(msg.serverTimeMs);
          if (Number.isFinite(sent) && Number.isFinite(serverMs)) {
            const now = Date.now();
            const midpoint = sent + (now - sent) / 2;
            serverTimeOffsetMsRef.current = serverMs - midpoint;
          }
          return;
        }

        if (msg.type === 'room:joined') {
          const sent = Number(msg.clientSentAt);
          const serverMs = Number(msg.serverTimeMs);
          if (Number.isFinite(sent) && Number.isFinite(serverMs)) {
            const now = Date.now();
            serverTimeOffsetMsRef.current = serverMs - (sent + (now - sent) / 2);
          }
          const joinedRoom = msg.room as WatchRoomSnapshot;
          const amHost = msg.isHost === true;
          setParticipantId(String(msg.participantId || ''));
          setIsHost(amHost);
          setRoom(joinedRoom);
          setStatus('connected');
          setError('');
          setPendingInviteCode('');
          lastMediaUrlRef.current = joinedRoom.media.url;
          if (!amHost) {
            optionsRef.current.onRemoteMedia?.(joinedRoom.media, joinedRoom.playback);
          }
          return;
        }

        if (msg.type === 'room:state') {
          const nextRoom = msg.room as WatchRoomSnapshot;
          setRoom(nextRoom);
          const mediaChanged = nextRoom.media.url !== lastMediaUrlRef.current;
          if (mediaChanged) {
            lastMediaUrlRef.current = nextRoom.media.url;
            optionsRef.current.onRemoteMedia?.(nextRoom.media, nextRoom.playback);
          }
          return;
        }

        if (msg.type === 'room:playback') {
          const nextPlayback = msg.playback as WatchRoomPlaybackState;
          const serverMs = Number(msg.serverTimeMs);
          setRoom((prev) => (prev ? { ...prev, playback: nextPlayback, serverTimeMs: serverMs || Date.now() } : prev));
          if (!activeHostTokenRef.current) {
            const estimatedNow = Date.now() + serverTimeOffsetMsRef.current;
            const projected = nextPlayback.isPlaying
              ? Math.max(
                  0,
                  nextPlayback.positionSec +
                    Math.max(0, (estimatedNow - nextPlayback.updatedAtServerMs) / 1000) *
                      nextPlayback.speed
                )
              : nextPlayback.positionSec;
            optionsRef.current.onRemotePlayback?.(nextPlayback, projected);
          }
          return;
        }

        if (msg.type === 'room:closed') {
          const reason = typeof msg.reason === 'string' ? msg.reason : 'This watch room has ended.';
          intentionalCloseRef.current = true;
          clearTimers();
          removeHostToken(normalizedCode);
          clearInviteCodeFromLocation();
          activeCodeRef.current = '';
          activeHostTokenRef.current = '';
          setRoom(null);
          setIsHost(false);
          setParticipantId('');
          setStatus('idle');
          setError(reason);
          optionsRef.current.onNotice?.(reason);
          return;
        }

        if (msg.type === 'room:error') {
          const message = typeof msg.message === 'string' ? msg.message : 'Watch room error.';
          setError(message);
          optionsRef.current.onNotice?.(message);
          if (!activeCodeRef.current || /not found|expired|full/i.test(message)) {
            intentionalCloseRef.current = true;
            setStatus('error');
          }
        }
      };

      socket.onclose = () => {
        if (wsRef.current !== socket) return;
        wsRef.current = null;
        clearTimers();
        if (intentionalCloseRef.current || !activeCodeRef.current) {
          return;
        }
        const delayMs = Math.min(10_000, 900 * Math.pow(1.7, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        setStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          connectSocket(
            activeCodeRef.current,
            activeNicknameRef.current,
            activeHostTokenRef.current || undefined
          );
        }, delayMs);
      };

      socket.onerror = () => {
        // onclose handles reconnect / error status cleanly
      };
    },
    [clearTimers, sendRaw]
  );

  const createRoom = useCallback(
    async (
      media: WatchRoomMedia,
      hostNickname: string,
      playback?: { isPlaying: boolean; positionSec: number; speed: number }
    ): Promise<{ ok: boolean; code?: string; error?: string }> => {
      const safeName = hostNickname.trim().slice(0, 32) || 'Host';
      setNickname(safeName);
      setError('');
      setStatus('connecting');

      try {
        const res = await fetch('/api/watch-rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nickname: safeName,
            media,
            playback,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          code?: string;
          hostToken?: string;
          error?: string;
        };
        if (!res.ok || !data.code || !data.hostToken) {
          const msg = data.error || 'Could not start a watch room for this video.';
          setStatus('error');
          setError(msg);
          return { ok: false, error: msg };
        }
        saveHostToken(data.code, data.hostToken);
        connectSocket(data.code, safeName, data.hostToken);
        return { ok: true, code: data.code };
      } catch {
        const msg = 'Network error while creating the watch room.';
        setStatus('error');
        setError(msg);
        return { ok: false, error: msg };
      }
    },
    [connectSocket, setNickname]
  );

  const lookupRoom = useCallback(async (rawCode: string): Promise<WatchRoomPreview | null> => {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(code)) return null;
    try {
      const res = await fetch(`/api/watch-rooms/${encodeURIComponent(code)}`);
      if (!res.ok) return null;
      return (await res.json()) as WatchRoomPreview;
    } catch {
      return null;
    }
  }, []);

  const joinRoom = useCallback(
    (rawCode: string, guestNickname: string) => {
      const code = rawCode.trim().toUpperCase();
      if (!/^[A-Z2-9]{6}$/.test(code)) {
        setError('Enter a valid 6-character room code.');
        return false;
      }
      const safeName = guestNickname.trim().slice(0, 32);
      if (!safeName) {
        setError('Enter a nickname to join the room.');
        return false;
      }
      setNickname(safeName);
      connectSocket(code, safeName);
      return true;
    },
    [connectSocket, setNickname]
  );

  const leaveRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    sendRaw({ type: 'room:leave' });
    clearTimers();
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Left room');
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    clearInviteCodeFromLocation();
    activeCodeRef.current = '';
    activeHostTokenRef.current = '';
    setRoom(null);
    setIsHost(false);
    setParticipantId('');
    setStatus('idle');
    setError('');
  }, [clearTimers, sendRaw]);

  const closeRoom = useCallback(() => {
    if (!isHost) {
      leaveRoom();
      return;
    }
    intentionalCloseRef.current = true;
    sendRaw({ type: 'room:close' });
    const code = activeCodeRef.current;
    if (code) removeHostToken(code);
    clearTimers();
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Closed by host');
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    clearInviteCodeFromLocation();
    activeCodeRef.current = '';
    activeHostTokenRef.current = '';
    setRoom(null);
    setIsHost(false);
    setParticipantId('');
    setStatus('idle');
    setError('');
  }, [clearTimers, isHost, leaveRoom, sendRaw]);

  const broadcastPlayback = useCallback(
    (isPlaying: boolean, positionSec: number, speed: number) => {
      if (!isHost || status !== 'connected') return;
      sendRaw({
        type: 'playback:update',
        isPlaying,
        positionSec: Math.max(0, Number.isFinite(positionSec) ? positionSec : 0),
        speed: Math.min(20, Math.max(0.1, Number.isFinite(speed) ? speed : 1)),
      });
    },
    [isHost, sendRaw, status]
  );

  const broadcastMedia = useCallback(
    (media: WatchRoomMedia, opts?: { isPlaying?: boolean; positionSec?: number }) => {
      if (!isHost || status !== 'connected') return;
      lastMediaUrlRef.current = media.url;
      sendRaw({
        type: 'media:set',
        media,
        isPlaying: opts?.isPlaying,
        positionSec: opts?.positionSec,
      });
    },
    [isHost, sendRaw, status]
  );

  const suggestVideo = useCallback(
    (url: string, title?: string, note?: string) => {
      return sendRaw({
        type: 'suggestion:add',
        url: url.trim(),
        title: title?.trim() || undefined,
        note: note?.trim() || undefined,
      });
    },
    [sendRaw]
  );

  const approveSuggestion = useCallback(
    (suggestionId: string, mode: 'queue' | 'play-now') => {
      if (!isHost) return false;
      return sendRaw({ type: 'suggestion:approve', suggestionId, mode });
    },
    [isHost, sendRaw]
  );

  const skipSuggestion = useCallback(
    (suggestionId: string) => {
      if (!isHost) return false;
      return sendRaw({ type: 'suggestion:skip', suggestionId });
    },
    [isHost, sendRaw]
  );

  const playQueueItem = useCallback(
    (itemId: string) => {
      if (!isHost) return false;
      return sendRaw({ type: 'queue:play', itemId });
    },
    [isHost, sendRaw]
  );

  const removeQueueItem = useCallback(
    (itemId: string) => {
      if (!isHost) return false;
      return sendRaw({ type: 'queue:remove', itemId });
    },
    [isHost, sendRaw]
  );

  const dismissPendingInvite = useCallback(() => {
    setPendingInviteCode('');
    clearInviteCodeFromLocation();
  }, []);

  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      clearTimers();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }
    };
  }, [clearTimers]);

  return {
    nickname,
    setNickname,
    status,
    room,
    participantId,
    isHost,
    error,
    setError,
    pendingInviteCode,
    dismissPendingInvite,
    inRoom: Boolean(room),
    createRoom,
    lookupRoom,
    joinRoom,
    leaveRoom,
    closeRoom,
    broadcastPlayback,
    broadcastMedia,
    suggestVideo,
    approveSuggestion,
    skipSuggestion,
    playQueueItem,
    removeQueueItem,
    getProjectedPositionSec,
  };
}
