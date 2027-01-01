import { addBreadcrumb } from './reliabilityLog';
import { setUpdateGuardCrashNotifier } from './telemetryClient';

declare const __VELOX_APP_VERSION__: string | undefined;

const UPDATE_GUARD_STORAGE_KEY = 'velox_update_guard_v1';

export interface UpdateGuardState {
  activeVersion: string;
  previousVersion: string | null;
  trialVersion: string | null;
  trialStartedAt: number | null;
  startupVerified: boolean;
  firstPlaybackVerified: boolean;
  crashCountsByVersion: Record<string, number>;
  blockedVersions: string[];
  lastBlockedReason: string;
}

function getCurrentVersion(): string {
  return typeof __VELOX_APP_VERSION__ !== 'undefined' ? __VELOX_APP_VERSION__ : '1.0.0';
}

function defaultState(): UpdateGuardState {
  return {
    activeVersion: getCurrentVersion(),
    previousVersion: null,
    trialVersion: null,
    trialStartedAt: null,
    startupVerified: false,
    firstPlaybackVerified: false,
    crashCountsByVersion: {},
    blockedVersions: [],
    lastBlockedReason: '',
  };
}

let cachedState: UpdateGuardState | null = null;
const listeners = new Set<() => void>();

function readState(): UpdateGuardState {
  if (cachedState) return cachedState;
  const fallback = defaultState();
  if (typeof window === 'undefined') {
    cachedState = fallback;
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(UPDATE_GUARD_STORAGE_KEY);
    if (!raw) {
      cachedState = fallback;
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<UpdateGuardState>;
    cachedState = {
      ...fallback,
      ...parsed,
      crashCountsByVersion:
        parsed.crashCountsByVersion && typeof parsed.crashCountsByVersion === 'object'
          ? parsed.crashCountsByVersion
          : {},
      blockedVersions: Array.isArray(parsed.blockedVersions)
        ? parsed.blockedVersions.filter((v): v is string => typeof v === 'string').slice(-10)
        : [],
    };
    return cachedState;
  } catch {
    cachedState = fallback;
    return fallback;
  }
}

function writeState(next: UpdateGuardState): void {
  cachedState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UPDATE_GUARD_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }
  listeners.forEach((fn) => fn());
}

export function subscribeUpdateGuard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getUpdateGuardState(): UpdateGuardState {
  return { ...readState() };
}

export function isUpdateBlockedForVersion(versionHint?: string | null): boolean {
  const s = readState();
  if (s.blockedVersions.length === 0) return false;
  if (versionHint) return s.blockedVersions.includes(versionHint);
  // If we don't know the incoming SW version string yet, suppress re-offering if a recent update failed
  // until the app version advances past the blocked version
  const latestBlocked = s.blockedVersions[s.blockedVersions.length - 1];
  return Boolean(latestBlocked && latestBlocked !== s.activeVersion);
}

export function initUpdateHealthGuard(): void {
  const current = getCurrentVersion();
  const s = readState();
  if (s.activeVersion !== current) {
    // A new build has loaded — begin trial verification
    writeState({
      ...s,
      previousVersion: s.activeVersion,
      activeVersion: current,
      trialVersion: current,
      trialStartedAt: Date.now(),
      startupVerified: false,
      firstPlaybackVerified: false,
    });
    addBreadcrumb('update', `Started health check for version ${current}`);
  } else if (s.trialVersion === current && !s.startupVerified) {
    // Healthy startup reached after brief boot stabilization
    window.setTimeout(() => {
      const latest = readState();
      if (latest.trialVersion === current && !latest.startupVerified) {
        writeState({ ...latest, startupVerified: true });
      }
    }, 3500);
  }

  setUpdateGuardCrashNotifier(() => {
    recordUpdateGuardCrash('Runtime crash detected during update health check.');
  });
}

export function markUpdateStartupHealthy(): void {
  const s = readState();
  const current = getCurrentVersion();
  if (s.trialVersion === current && !s.startupVerified) {
    writeState({ ...s, startupVerified: true });
    if (s.firstPlaybackVerified) {
      completeTrialIfHealthy();
    }
  }
}

export function markUpdateFirstPlaybackHealthy(): void {
  const s = readState();
  const current = getCurrentVersion();
  if (s.trialVersion === current && !s.firstPlaybackVerified) {
    writeState({ ...s, firstPlaybackVerified: true });
    if (s.startupVerified) {
      completeTrialIfHealthy();
    }
  }
}

function completeTrialIfHealthy(): void {
  const s = readState();
  if (!s.trialVersion) return;
  const doneVersion = s.trialVersion;
  writeState({
    ...s,
    trialVersion: null,
    trialStartedAt: null,
    startupVerified: true,
    firstPlaybackVerified: true,
    blockedVersions: s.blockedVersions.filter((v) => v !== doneVersion),
  });
  addBreadcrumb('update', `Version ${doneVersion} passed startup and playback checks`);
}

export function recordUpdateGuardCrash(reason: string): void {
  const s = readState();
  const current = getCurrentVersion();
  const nextCounts = {
    ...s.crashCountsByVersion,
    [current]: (s.crashCountsByVersion[current] || 0) + 1,
  };
  const prevCrashes = s.previousVersion ? s.crashCountsByVersion[s.previousVersion] || 0 : 0;
  const inTrial = s.trialVersion === current;
  const shouldBlock = inTrial || nextCounts[current] > Math.max(prevCrashes + 1, 2);

  const nextBlocked = new Set(s.blockedVersions);
  let lastBlockedReason = s.lastBlockedReason;
  if (shouldBlock) {
    nextBlocked.add(current);
    lastBlockedReason = reason.slice(0, 140);
    addBreadcrumb('update', `Blocked faulty update version ${current}`);
  }

  writeState({
    ...s,
    crashCountsByVersion: nextCounts,
    blockedVersions: [...nextBlocked].slice(-10),
    lastBlockedReason,
  });
}

export function recordUpdatePendingReload(targetVersionLabel = 'pending'): void {
  const s = readState();
  writeState({
    ...s,
    trialVersion: targetVersionLabel,
    trialStartedAt: Date.now(),
    startupVerified: false,
    firstPlaybackVerified: false,
  });
}

export function blockPendingUpdate(reason: string): void {
  const s = readState();
  const target = s.trialVersion || `blocked-after-${s.activeVersion}`;
  const nextBlocked = new Set(s.blockedVersions);
  nextBlocked.add(target);
  writeState({
    ...s,
    trialVersion: null,
    trialStartedAt: null,
    blockedVersions: [...nextBlocked].slice(-10),
    lastBlockedReason: reason.slice(0, 140),
  });
  addBreadcrumb('update', `Paused offering update (${target}): ${reason}`);
}

export function clearBlockedUpdates(): void {
  const s = readState();
  writeState({
    ...s,
    blockedVersions: [],
    lastBlockedReason: '',
  });
}
