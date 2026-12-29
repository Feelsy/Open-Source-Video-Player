import { WatchHistoryEntry, WatchHistorySourceKind } from '../types';

export const APP_WATCH_HISTORY_STORAGE_KEY = 'velox_app_watch_history';
export const APP_WATCH_HISTORY_RECORDING_KEY = 'velox_app_history_recording';
const MAX_HISTORY_ENTRIES = 100;

export function buildHistoryEntryId(
  sourceKind: WatchHistorySourceKind,
  opts: { videoId?: string; url?: string; fileName?: string }
): string {
  if (sourceKind === 'youtube' && opts.videoId) {
    return `yt:${opts.videoId}`;
  }
  if (sourceKind === 'vimeo' && opts.videoId) {
    return `vm:${opts.videoId}`;
  }
  if (sourceKind === 'file' && opts.fileName) {
    return `file:${opts.fileName.trim().toLowerCase()}`;
  }
  return `url:${(opts.url || opts.fileName || 'unknown').trim()}`;
}

export function getHistoryThumbnail(
  sourceKind: WatchHistorySourceKind,
  videoId?: string,
  explicitThumbnailUrl?: string
): string | undefined {
  if (explicitThumbnailUrl && typeof explicitThumbnailUrl === 'string') {
    const trimmed = explicitThumbnailUrl.trim();
    if (/^https?:\/\//i.test(trimmed) || /^data:image\/(jpeg|jpg|webp|png);base64,/i.test(trimmed)) {
      return trimmed;
    }
  }
  if (sourceKind === 'youtube' && videoId) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
  }
  return undefined;
}

/**
 * Extracts a compact JPEG thumbnail frame from a playable HTML5 <video> element.
 * Returns undefined if metadata is unavailable or CORS taints the canvas.
 */
export function captureVideoFrameThumbnail(
  video: HTMLVideoElement | null | undefined,
  maxWidth = 280
): string | undefined {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return undefined;
  }
  try {
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const width = Math.max(16, Math.round(video.videoWidth * scale));
    const height = Math.max(16, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    // Guard localStorage quota: keep frames compact (~32 KB max)
    if (dataUrl.length > 32_000) return undefined;
    return dataUrl;
  } catch {
    return undefined;
  }
}

/**
 * Extracts a compact JPEG preview frame from a CORS-accessible direct video URL.
 */
export async function extractFrameThumbnailFromVideoUrl(
  rawUrl: string,
  seekSec = 1.5
): Promise<string | undefined> {
  if (typeof document === 'undefined' || !rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return undefined;
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let done = false;
    const finish = (result: string | undefined) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(undefined), 5000);
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const target =
        video.duration && Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(Math.max(0.25, seekSec), Math.max(0.25, video.duration * 0.15))
          : 0;
      try {
        if (target > 0) {
          video.currentTime = target;
        } else {
          finish(captureVideoFrameThumbnail(video));
        }
      } catch {
        finish(captureVideoFrameThumbnail(video));
      }
    };
    video.onseeked = () => finish(captureVideoFrameThumbnail(video));
    video.onerror = () => finish(undefined);
    video.src = rawUrl;
  });
}

export function getHistoryFaviconUrls(entry: WatchHistoryEntry): string[] {
  if (entry.sourceKind === 'file') return [];
  const platform = getHistoryEntryPlatform(entry);
  let domain = platform.domainHint;
  if ((!domain || domain === 'web' || domain === '.m3u8' || domain === 'device') && entry.url) {
    try {
      domain = new URL(entry.url).hostname.replace(/^www\./, '');
    } catch {
      domain = '';
    }
  }
  if (!domain || !domain.includes('.') || domain === '.m3u8') {
    return [];
  }
  const safeDomain = domain.replace(/[^a-zA-Z0-9.-]/g, '').toLowerCase();
  if (
    !safeDomain ||
    safeDomain === 'localhost' ||
    safeDomain.endsWith('.local') ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(safeDomain)
  ) {
    return [];
  }
  return [
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(safeDomain)}&sz=64`,
    `https://${safeDomain}/favicon.ico`,
  ];
}

export function upsertWatchHistoryEntry(
  list: WatchHistoryEntry[],
  incoming: {
    id: string;
    sourceKind: WatchHistorySourceKind;
    title: string;
    url?: string;
    videoId?: string;
    hostname?: string;
    thumbnailUrl?: string;
    watchedAt: number;
    lastPositionSec?: number;
    durationSec?: number;
    playbackSpeed: number;
    incrementWatchCount: boolean;
    completed?: boolean;
  }
): WatchHistoryEntry[] {
  const existing = list.find((item) => item.id === incoming.id);
  const nextDuration =
    incoming.durationSec !== undefined && incoming.durationSec > 0
      ? incoming.durationSec
      : (existing?.durationSec ?? 0);
  const nextPos =
    incoming.lastPositionSec !== undefined
      ? Math.max(0, incoming.lastPositionSec)
      : (existing?.lastPositionSec ?? 0);
  const computedCompleted =
    typeof incoming.completed === 'boolean'
      ? incoming.completed
      : nextDuration > 0 && nextPos >= nextDuration - Math.max(4, nextDuration * 0.03);
  const isGenericTitle = (val: string) =>
    !val ||
    val === 'Odysee Video' ||
    val === 'Rumble Video' ||
    val === 'BitChute Video' ||
    val.startsWith('YouTube · ') ||
    val.startsWith('Vimeo · ') ||
    val.startsWith('BitChute · ');

  const nextEntry: WatchHistoryEntry = {
    id: incoming.id,
    sourceKind: incoming.sourceKind,
    title:
      incoming.title && !isGenericTitle(incoming.title)
        ? incoming.title
        : existing?.title || incoming.title,
    url: incoming.url || existing?.url,
    videoId: incoming.videoId || existing?.videoId,
    hostname: incoming.hostname || existing?.hostname,
    thumbnailUrl: incoming.thumbnailUrl || existing?.thumbnailUrl,
    watchedAt: incoming.watchedAt,
    lastPositionSec: nextPos,
    durationSec: nextDuration,
    playbackSpeed: incoming.playbackSpeed,
    watchCount: incoming.incrementWatchCount
      ? (existing?.watchCount ?? 0) + 1
      : (existing?.watchCount ?? 1),
    completed: computedCompleted,
  };

  const remaining = list.filter((item) => item.id !== incoming.id);
  return [nextEntry, ...remaining]
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .slice(0, MAX_HISTORY_ENTRIES);
}

export function computeWatchPercent(positionSec: number, durationSec: number): number {
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((positionSec / durationSec) * 100)));
}

export function formatClockSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const whole = Math.floor(sec);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatHistoryTimestamp(ts: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return 'Earlier';
  }
}

export function isEntryFinished(entry: WatchHistoryEntry | null | undefined): boolean {
  if (!entry) return false;
  if (entry.completed) return true;
  if (entry.durationSec > 0) {
    const endBuffer = Math.max(4, entry.durationSec * 0.03);
    if (entry.lastPositionSec >= entry.durationSec - endBuffer) return true;
  }
  return false;
}

export function resolveResumePosition(entry: WatchHistoryEntry | null | undefined): number {
  if (!entry) return 0;
  if (!Number.isFinite(entry.lastPositionSec) || entry.lastPositionSec < 3) return 0;
  if (isEntryFinished(entry)) return 0;
  return entry.lastPositionSec;
}

export function canResumeEntry(entry: WatchHistoryEntry): boolean {
  if (!entry.url) return false;
  return resolveResumePosition(entry) >= 3;
}

export interface WatchHistoryPlatformStat {
  key: string;
  label: string;
  watchedSec: number;
  count: number;
  sharePercent: number;
}

export interface WatchHistoryDailyPoint {
  dateKey: string;
  dayLabel: string;
  watchedSec: number;
  count: number;
}

export interface WatchHistoryStats {
  totalVideos: number;
  totalPlays: number;
  completedCount: number;
  completionRatePct: number;
  totalWatchedMediaSec: number;
  totalRealTimeSec: number;
  timeSavedBySpeedSec: number;
  avgPlaybackSpeed: number;
  activeDaysCount: number;
  currentStreakDays: number;
  longestSessionSec: number;
  topPlatforms: WatchHistoryPlatformStat[];
  last7Days: WatchHistoryDailyPoint[];
}

export function formatDurationCompact(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0m';
  const totalSec = Math.round(sec);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const remSec = totalSec % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return remSec >= 30 ? `${mins + 1}m` : `${mins}m`;
  }
  return `${remSec}s`;
}

function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeWatchHistoryStats(
  entries: WatchHistoryEntry[],
  now = Date.now()
): WatchHistoryStats {
  let totalPlays = 0;
  let completedCount = 0;
  let totalWatchedMediaSec = 0;
  let totalRealTimeSec = 0;
  let weightedSpeedSum = 0;
  let longestSessionSec = 0;
  const platformMap = new Map<string, { label: string; watchedSec: number; count: number }>();
  const dayMap = new Map<string, { watchedSec: number; count: number }>();

  for (const entry of entries) {
    const plays = Math.max(1, Number.isFinite(entry.watchCount) ? Math.round(entry.watchCount) : 1);
    totalPlays += plays;

    const finished = isEntryFinished(entry);
    if (finished) completedCount += 1;

    const singleWatched =
      finished && entry.durationSec > 0
        ? entry.durationSec
        : entry.durationSec > 0
          ? Math.min(entry.durationSec, Math.max(0, entry.lastPositionSec))
          : Math.max(0, entry.lastPositionSec);

    const mediaSecForEntry = singleWatched * plays;
    const speed = Math.max(0.25, Math.min(20, Number.isFinite(entry.playbackSpeed) ? entry.playbackSpeed : 1));
    const realSecForEntry = mediaSecForEntry / speed;

    totalWatchedMediaSec += mediaSecForEntry;
    totalRealTimeSec += realSecForEntry;
    weightedSpeedSum += speed * Math.max(1, mediaSecForEntry);
    if (singleWatched > longestSessionSec) {
      longestSessionSec = singleWatched;
    }

    const platform = getHistoryEntryPlatform(entry);
    const existingPlat = platformMap.get(platform.key);
    if (existingPlat) {
      existingPlat.watchedSec += mediaSecForEntry;
      existingPlat.count += 1;
    } else {
      platformMap.set(platform.key, {
        label: platform.label,
        watchedSec: mediaSecForEntry,
        count: 1,
      });
    }

    if (Number.isFinite(entry.watchedAt) && entry.watchedAt > 0) {
      const key = toLocalDateKey(entry.watchedAt);
      const dayBucket = dayMap.get(key);
      if (dayBucket) {
        dayBucket.watchedSec += singleWatched;
        dayBucket.count += 1;
      } else {
        dayMap.set(key, { watchedSec: singleWatched, count: 1 });
      }
    }
  }

  const timeSavedBySpeedSec = totalWatchedMediaSec - totalRealTimeSec;
  const totalWeight = entries.reduce((acc, e) => {
    const plays = Math.max(1, Number.isFinite(e.watchCount) ? Math.round(e.watchCount) : 1);
    const finished = isEntryFinished(e);
    const single =
      finished && e.durationSec > 0
        ? e.durationSec
        : e.durationSec > 0
          ? Math.min(e.durationSec, Math.max(0, e.lastPositionSec))
          : Math.max(0, e.lastPositionSec);
    return acc + Math.max(1, single * plays);
  }, 0);
  const avgPlaybackSpeed = entries.length > 0 && totalWeight > 0 ? weightedSpeedSum / totalWeight : 1;

  // Build consecutive daily streak ending today or yesterday
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  let currentStreakDays = 0;
  for (let offset = 0; offset < 365; offset++) {
    const d = new Date(today.getTime() - offset * 86_400_000);
    const key = toLocalDateKey(d.getTime());
    if (dayMap.has(key)) {
      currentStreakDays += 1;
    } else if (offset === 0) {
      // Allow streak to continue if user watched yesterday
      continue;
    } else {
      break;
    }
  }

  const last7Days: WatchHistoryDailyPoint[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(today.getTime() - offset * 86_400_000);
    const key = toLocalDateKey(d.getTime());
    const bucket = dayMap.get(key);
    last7Days.push({
      dateKey: key,
      dayLabel: d.toLocaleDateString(undefined, { weekday: 'short' }),
      watchedSec: bucket?.watchedSec || 0,
      count: bucket?.count || 0,
    });
  }

  const topPlatforms: WatchHistoryPlatformStat[] = Array.from(platformMap.entries())
    .map(([key, val]) => ({
      key,
      label: val.label,
      watchedSec: val.watchedSec,
      count: val.count,
      sharePercent:
        totalWatchedMediaSec > 0
          ? Math.round((val.watchedSec / totalWatchedMediaSec) * 100)
          : Math.round((val.count / Math.max(1, entries.length)) * 100),
    }))
    .sort((a, b) => (b.watchedSec !== a.watchedSec ? b.watchedSec - a.watchedSec : b.count - a.count))
    .slice(0, 4);

  return {
    totalVideos: entries.length,
    totalPlays,
    completedCount,
    completionRatePct:
      entries.length > 0 ? Math.round((completedCount / entries.length) * 100) : 0,
    totalWatchedMediaSec,
    totalRealTimeSec,
    timeSavedBySpeedSec,
    avgPlaybackSpeed,
    activeDaysCount: dayMap.size,
    currentStreakDays,
    longestSessionSec,
    topPlatforms,
    last7Days,
  };
}

export interface HistoryDomainFacet {
  key: string;
  label: string;
  domainHint: string;
  count: number;
}

const KNOWN_PLATFORMS: Array<{
  match: (host: string) => boolean;
  key: string;
  label: string;
  domainHint: string;
}> = [
  {
    match: (h) =>
      h === 'youtube.com' ||
      h.endsWith('.youtube.com') ||
      h === 'youtu.be' ||
      h === 'youtube-nocookie.com' ||
      h.endsWith('.youtube-nocookie.com'),
    key: 'youtube.com',
    label: 'YouTube',
    domainHint: 'youtube.com',
  },
  {
    match: (h) => h === 'twitch.tv' || h.endsWith('.twitch.tv'),
    key: 'twitch.tv',
    label: 'Twitch',
    domainHint: 'twitch.tv',
  },
  {
    match: (h) => h === 'vimeo.com' || h.endsWith('.vimeo.com'),
    key: 'vimeo.com',
    label: 'Vimeo',
    domainHint: 'vimeo.com',
  },
  {
    match: (h) => h === 'odysee.com' || h.endsWith('.odysee.com') || h === 'lbry.tv',
    key: 'odysee.com',
    label: 'Odysee',
    domainHint: 'odysee.com',
  },
  {
    match: (h) => h === 'rumble.com' || h.endsWith('.rumble.com'),
    key: 'rumble.com',
    label: 'Rumble',
    domainHint: 'rumble.com',
  },
  {
    match: (h) => h === 'bitchute.com' || h.endsWith('.bitchute.com'),
    key: 'bitchute.com',
    label: 'BitChute',
    domainHint: 'bitchute.com',
  },
  {
    match: (h) => h === 'duckduckgo.com' || h.endsWith('.duckduckgo.com'),
    key: 'duckduckgo.com',
    label: 'DuckDuckGo',
    domainHint: 'duckduckgo.com',
  },
  {
    match: (h) => h === 'udemy.com' || h.endsWith('.udemy.com'),
    key: 'udemy.com',
    label: 'Udemy',
    domainHint: 'udemy.com',
  },
  {
    match: (h) => h === 'reddit.com' || h.endsWith('.reddit.com') || h === 'redd.it',
    key: 'reddit.com',
    label: 'Reddit',
    domainHint: 'reddit.com',
  },
  {
    match: (h) => h === 'x.com' || h === 'twitter.com' || h.endsWith('.twitter.com'),
    key: 'x.com',
    label: 'X / Twitter',
    domainHint: 'x.com',
  },
  {
    match: (h) => h === 'tiktok.com' || h.endsWith('.tiktok.com'),
    key: 'tiktok.com',
    label: 'TikTok',
    domainHint: 'tiktok.com',
  },
  {
    match: (h) => h === 'netflix.com' || h.endsWith('.netflix.com'),
    key: 'netflix.com',
    label: 'Netflix',
    domainHint: 'netflix.com',
  },
];

export function getHistoryEntryPlatform(entry: WatchHistoryEntry): {
  key: string;
  label: string;
  domainHint: string;
} {
  if (entry.sourceKind === 'file') {
    return { key: 'local-file', label: 'Local File', domainHint: 'device' };
  }

  const rawHost = (entry.hostname || '').trim().toLowerCase().replace(/^www\./, '');

  if (entry.sourceKind === 'youtube') {
    return { key: 'youtube.com', label: 'YouTube', domainHint: 'youtube.com' };
  }
  if (entry.sourceKind === 'vimeo') {
    return { key: 'vimeo.com', label: 'Vimeo', domainHint: 'vimeo.com' };
  }

  if (rawHost) {
    const known = KNOWN_PLATFORMS.find((p) => p.match(rawHost));
    if (known) {
      return { key: known.key, label: known.label, domainHint: known.domainHint };
    }
    return { key: rawHost, label: rawHost, domainHint: rawHost };
  }

  if (entry.sourceKind === 'hls') {
    return { key: 'hls-stream', label: 'HLS Stream', domainHint: '.m3u8' };
  }
  return { key: 'direct-url', label: 'Direct Stream', domainHint: 'web' };
}

export function buildHistoryDomainFacets(entries: WatchHistoryEntry[]): HistoryDomainFacet[] {
  const map = new Map<string, HistoryDomainFacet>();

  for (const entry of entries) {
    const platform = getHistoryEntryPlatform(entry);
    const existing = map.get(platform.key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(platform.key, { ...platform, count: 1 });
    }
  }

  const watchedFacets = Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.label.localeCompare(b.label);
  });

  // Always offer flagship platform pills for 1-tap platform filtering
  const quickPlatforms: Array<{ key: string; label: string; domainHint: string }> = [
    { key: 'youtube.com', label: 'YouTube', domainHint: 'youtube.com' },
    { key: 'odysee.com', label: 'Odysee', domainHint: 'odysee.com' },
    { key: 'rumble.com', label: 'Rumble', domainHint: 'rumble.com' },
    { key: 'bitchute.com', label: 'BitChute', domainHint: 'bitchute.com' },
    { key: 'vimeo.com', label: 'Vimeo', domainHint: 'vimeo.com' },
    { key: 'twitch.tv', label: 'Twitch', domainHint: 'twitch.tv' },
  ];

  for (const qp of quickPlatforms) {
    if (!map.has(qp.key)) {
      watchedFacets.push({ ...qp, count: 0 });
    }
  }

  return watchedFacets;
}

export function matchesHistoryFilters(
  entry: WatchHistoryEntry,
  opts: {
    categoryFilter: 'all' | 'streams' | 'youtube' | 'files';
    selectedDomain: string | null;
    domainQuery: string;
    searchQuery: string;
  }
): boolean {
  if (opts.categoryFilter === 'youtube' && entry.sourceKind !== 'youtube') return false;
  if (opts.categoryFilter === 'files' && entry.sourceKind !== 'file') return false;
  if (
    opts.categoryFilter === 'streams' &&
    entry.sourceKind !== 'hls' &&
    entry.sourceKind !== 'url' &&
    entry.sourceKind !== 'vimeo'
  ) {
    return false;
  }

  const platform = getHistoryEntryPlatform(entry);

  if (opts.selectedDomain && platform.key !== opts.selectedDomain) {
    return false;
  }

  const dq = opts.domainQuery.trim().toLowerCase();
  if (dq) {
    const matchesDomain =
      platform.key.toLowerCase().includes(dq) ||
      platform.label.toLowerCase().includes(dq) ||
      platform.domainHint.toLowerCase().includes(dq) ||
      (entry.hostname || '').toLowerCase().includes(dq) ||
      (entry.url || '').toLowerCase().includes(dq);
    if (!matchesDomain) return false;
  }

  const sq = opts.searchQuery.trim().toLowerCase();
  if (sq) {
    const matchesText =
      entry.title.toLowerCase().includes(sq) ||
      platform.label.toLowerCase().includes(sq) ||
      (entry.hostname || '').toLowerCase().includes(sq);
    if (!matchesText) return false;
  }

  return true;
}

