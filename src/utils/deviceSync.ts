import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DevicePlatform,
  PairedDeviceRecord,
  PlaybackHandoffPayload,
} from '../types';
import {
  firebaseDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';

export const DEVICE_ID_STORAGE_KEY = 'velox_device_id_v1';
export const DEVICE_LABEL_STORAGE_KEY = 'velox_device_label_v1';
export const DEVICE_HEARTBEAT_STORAGE_KEY = 'velox_device_last_heartbeat_v1';
export const DEVICE_HEARTBEAT_MIN_INTERVAL_MS = 5 * 60 * 1000;
export const HANDOFF_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_PLATFORMS = new Set<DevicePlatform>(['desktop', 'mobile', 'tablet']);

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += input[i];
    }
  }
  return out;
}

export function sanitizeDeviceText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = stripControlChars(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeDeviceLabel(raw: unknown, fallback = 'Velox Device'): string {
  return sanitizeDeviceText(raw, 80, fallback);
}

export function isValidDeviceId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length >= 4 &&
    id.length <= 64 &&
    VALID_ID_RE.test(id)
  );
}

function generateRandomDeviceId(): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `dev-${hex}`;
}

export function getOrCreateLocalDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (isValidDeviceId(existing)) return existing;
    const created = generateRandomDeviceId();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateRandomDeviceId();
  }
}

export interface DetectedDeviceInfo {
  platform: DevicePlatform;
  browser: string;
  os: string;
  defaultLabel: string;
}

export function detectDeviceInfo(
  userAgentInput?: string,
  maxTouchPointsInput?: number,
  platformInput?: string
): DetectedDeviceInfo {
  const ua =
    userAgentInput ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const maxTouchPoints =
    maxTouchPointsInput ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
  const plat =
    platformInput ??
    (typeof navigator !== 'undefined' ? navigator.platform || '' : '');

  const isIPad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1) || /iPad/i.test(plat);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isAndroidTablet = isAndroid && !/Mobile/i.test(ua);
  const isTablet = isIPad || isAndroidTablet || /Tablet|PlayBook|Silk/i.test(ua);
  const isMobile =
    !isTablet &&
    (isIPhone ||
      (isAndroid && /Mobile/i.test(ua)) ||
      /Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(ua));

  const platform: DevicePlatform = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let os = 'Unknown OS';
  if (isIPad) os = 'iPadOS';
  else if (isIPhone) os = 'iOS';
  else if (isAndroid) os = 'Android';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua) || /FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/CriOS/i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\//i.test(ua))) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const platformNoun =
    platform === 'tablet' ? 'Tablet' : platform === 'mobile' ? 'Phone' : 'Desktop';
  const defaultLabel = sanitizeDeviceLabel(
    os !== 'Unknown OS' ? `${os} ${browser}` : `${platformNoun} (${browser})`,
    `Velox ${platformNoun}`
  );

  return {
    platform,
    browser: sanitizeDeviceText(browser, 48, 'Browser'),
    os: sanitizeDeviceText(os, 48, 'Unknown OS'),
    defaultLabel,
  };
}

export function getLocalDeviceLabel(): string {
  const info = detectDeviceInfo();
  try {
    const saved = localStorage.getItem(DEVICE_LABEL_STORAGE_KEY);
    if (saved && saved.trim()) {
      return sanitizeDeviceLabel(saved, info.defaultLabel);
    }
  } catch {
    // Ignore storage read error
  }
  return info.defaultLabel;
}

export function setLocalDeviceLabel(label: string): string {
  const info = detectDeviceInfo();
  const clean = sanitizeDeviceLabel(label, info.defaultLabel);
  try {
    localStorage.setItem(DEVICE_LABEL_STORAGE_KEY, clean);
  } catch {
    // Ignore storage write error
  }
  return clean;
}

export function isSafeHttpUrlForSync(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return false;
  return /^https?:\/\/.+/i.test(trimmed);
}

export function shouldSendHeartbeat(
  lastSentMs: number,
  nowMs: number,
  force = false
): boolean {
  if (force) return true;
  if (!Number.isFinite(lastSentMs) || lastSentMs <= 0) return true;
  return nowMs - lastSentMs >= DEVICE_HEARTBEAT_MIN_INTERVAL_MS;
}

function getStoredHeartbeatMs(): number {
  try {
    const raw = localStorage.getItem(DEVICE_HEARTBEAT_STORAGE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function setStoredHeartbeatMs(ms: number): void {
  try {
    localStorage.setItem(DEVICE_HEARTBEAT_STORAGE_KEY, String(Math.round(ms)));
  } catch {
    // Ignore storage write error
  }
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  return 0;
}

export function buildDevicePayload(
  uid: string,
  deviceId: string,
  labelOverride?: string,
  nowMs = Date.now()
): {
  ownerId: string;
  deviceId: string;
  label: string;
  platform: DevicePlatform;
  browser: string;
  os: string;
  lastSeenAtMs: number;
} {
  const info = detectDeviceInfo();
  const label = sanitizeDeviceLabel(
    labelOverride ?? getLocalDeviceLabel(),
    info.defaultLabel
  );
  return {
    ownerId: uid,
    deviceId,
    label,
    platform: info.platform,
    browser: info.browser,
    os: info.os,
    lastSeenAtMs: Math.min(9999999999999, Math.max(0, Math.round(nowMs))),
  };
}

export async function upsertCurrentDevice(
  uid: string,
  options: { force?: boolean; labelOverride?: string } = {}
): Promise<boolean> {
  if (!uid) return false;
  const nowMs = Date.now();
  const lastMs = getStoredHeartbeatMs();
  if (!shouldSendHeartbeat(lastMs, nowMs, Boolean(options.force || options.labelOverride))) {
    return false;
  }

  const deviceId = getOrCreateLocalDeviceId();
  if (options.labelOverride) {
    setLocalDeviceLabel(options.labelOverride);
  }
  const payload = buildDevicePayload(uid, deviceId, options.labelOverride, nowMs);
  const path = `users/${uid}/devices/${deviceId}`;

  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'devices', deviceId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    setStoredHeartbeatMs(nowMs);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return false;
}

export async function renamePairedDevice(
  uid: string,
  deviceId: string,
  newLabel: string
): Promise<string> {
  if (!uid || !isValidDeviceId(deviceId)) {
    throw new Error('Invalid device identifier.');
  }
  const cleanLabel = sanitizeDeviceLabel(newLabel, 'Velox Device');
  const localId = getOrCreateLocalDeviceId();
  if (deviceId === localId) {
    setLocalDeviceLabel(cleanLabel);
  }

  const path = `users/${uid}/devices/${deviceId}`;
  const nowMs = Math.min(9999999999999, Math.max(0, Math.round(Date.now())));
  try {
    await updateDoc(doc(firebaseDb, 'users', uid, 'devices', deviceId), {
      label: cleanLabel,
      lastSeenAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return cleanLabel;
}

export async function removePairedDevice(
  uid: string,
  deviceId: string
): Promise<void> {
  if (!uid || !isValidDeviceId(deviceId)) return;
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(firebaseDb, 'users', uid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePairedDevices(
  uid: string,
  onDevices: (devices: PairedDeviceRecord[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const colPath = `users/${uid}/devices`;
  const q = query(
    collection(firebaseDb, 'users', uid, 'devices'),
    where('ownerId', '==', uid),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const devices: PairedDeviceRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const deviceId = typeof d.deviceId === 'string' ? d.deviceId : docSnap.id;
        if (!isValidDeviceId(deviceId)) return;
        const rawPlatform = d.platform as DevicePlatform;
        devices.push({
          deviceId,
          label: sanitizeDeviceLabel(d.label, 'Velox Device'),
          platform: VALID_PLATFORMS.has(rawPlatform) ? rawPlatform : 'desktop',
          browser: sanitizeDeviceText(d.browser, 48, 'Browser'),
          os: sanitizeDeviceText(d.os, 48, 'Unknown OS'),
          lastSeenAtMs:
            typeof d.lastSeenAtMs === 'number' && Number.isFinite(d.lastSeenAtMs)
              ? Math.round(d.lastSeenAtMs)
              : toMillis(d.updatedAt),
          updatedAt: toMillis(d.updatedAt),
        });
      });
      devices.sort((a, b) => b.lastSeenAtMs - a.lastSeenAtMs);
      onDevices(devices);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    }
  );
}

export function sanitizeHandoffPayload(input: {
  fromDeviceId: string;
  fromDeviceLabel: string;
  fromPlatform: DevicePlatform;
  targetDeviceId: string;
  url: string;
  title: string;
  positionSec: number;
  playbackSpeed: number;
  sentAtMs?: number;
}): PlaybackHandoffPayload | null {
  if (!isSafeHttpUrlForSync(input.url)) return null;
  if (!isValidDeviceId(input.fromDeviceId)) return null;

  const targetClean =
    input.targetDeviceId === 'all' || isValidDeviceId(input.targetDeviceId)
      ? input.targetDeviceId
      : 'all';

  const safePos = Number.isFinite(input.positionSec)
    ? Math.max(0, Math.min(86400, Math.round(input.positionSec * 10) / 10))
    : 0;

  const safeSpeed = Number.isFinite(input.playbackSpeed)
    ? Math.max(0.25, Math.min(20, Math.round(input.playbackSpeed * 100) / 100))
    : 1;

  const sentAtMs = Math.min(
    9999999999999,
    Math.max(0, Math.round(input.sentAtMs ?? Date.now()))
  );

  return {
    fromDeviceId: input.fromDeviceId,
    fromDeviceLabel: sanitizeDeviceLabel(input.fromDeviceLabel, 'Another Device'),
    fromPlatform: VALID_PLATFORMS.has(input.fromPlatform) ? input.fromPlatform : 'desktop',
    targetDeviceId: targetClean,
    url: input.url.trim(),
    title: sanitizeDeviceText(input.title, 200, 'Video'),
    positionSec: safePos,
    playbackSpeed: safeSpeed,
    sentAtMs,
  };
}

export async function sendPlaybackHandoff(
  uid: string,
  input: {
    targetDeviceId: string;
    url: string;
    title: string;
    positionSec: number;
    playbackSpeed: number;
  }
): Promise<PlaybackHandoffPayload> {
  const fromDeviceId = getOrCreateLocalDeviceId();
  const fromDeviceLabel = getLocalDeviceLabel();
  const info = detectDeviceInfo();

  const sanitized = sanitizeHandoffPayload({
    fromDeviceId,
    fromDeviceLabel,
    fromPlatform: info.platform,
    targetDeviceId: input.targetDeviceId,
    url: input.url,
    title: input.title,
    positionSec: input.positionSec,
    playbackSpeed: input.playbackSpeed,
    sentAtMs: Date.now(),
  });

  if (!sanitized) {
    throw new Error('Only http(s) video links can be sent to another device.');
  }

  const path = `users/${uid}/sync/handoff`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'sync', 'handoff'), {
      ownerId: uid,
      kind: 'handoff',
      version: 1,
      ...sanitized,
      clientUpdatedAt: sanitized.sentAtMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return sanitized;
}

export async function clearPlaybackHandoff(uid: string): Promise<void> {
  if (!uid) return;
  const path = `users/${uid}/sync/handoff`;
  try {
    await deleteDoc(doc(firebaseDb, 'users', uid, 'sync', 'handoff'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function isHandoffForDevice(
  handoff: PlaybackHandoffPayload,
  localDeviceId: string,
  nowMs = Date.now(),
  dismissedSentAtMs = 0
): boolean {
  if (!handoff.url || !isSafeHttpUrlForSync(handoff.url)) return false;
  if (handoff.fromDeviceId === localDeviceId) return false;
  if (handoff.sentAtMs <= dismissedSentAtMs) return false;
  if (nowMs - handoff.sentAtMs > HANDOFF_MAX_AGE_MS) return false;
  if (
    handoff.targetDeviceId &&
    handoff.targetDeviceId !== 'all' &&
    handoff.targetDeviceId !== localDeviceId
  ) {
    return false;
  }
  return true;
}

export function subscribePlaybackHandoff(
  uid: string,
  localDeviceId: string,
  onHandoff: (handoff: PlaybackHandoffPayload | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const path = `users/${uid}/sync/handoff`;
  return onSnapshot(
    doc(firebaseDb, 'users', uid, 'sync', 'handoff'),
    (snap) => {
      if (!snap.exists()) {
        onHandoff(null);
        return;
      }
      if (snap.metadata.hasPendingWrites) return;
      const d = snap.data();
      const parsed = sanitizeHandoffPayload({
        fromDeviceId: String(d.fromDeviceId || ''),
        fromDeviceLabel: String(d.fromDeviceLabel || 'Another Device'),
        fromPlatform: (d.fromPlatform as DevicePlatform) || 'desktop',
        targetDeviceId: String(d.targetDeviceId || 'all'),
        url: String(d.url || ''),
        title: String(d.title || 'Video'),
        positionSec: Number(d.positionSec || 0),
        playbackSpeed: Number(d.playbackSpeed || 1),
        sentAtMs: Number(d.sentAtMs || toMillis(d.updatedAt)),
      });
      if (!parsed || !isHandoffForDevice(parsed, localDeviceId)) {
        onHandoff(null);
        return;
      }
      onHandoff(parsed);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export function formatRelativeDeviceTime(ms: number, nowMs = Date.now()): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Never';
  const diffSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (diffSec < 60) return 'Active now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}
