import { stripTrackingParamsFromUrl } from './adBlocker';
import { hasControlChars, parseSafeHttpUrl, sanitizePlainText } from './runtimeValidation';

export type ResolvedVideoSource =
  | {
      kind: 'youtube';
      videoId: string;
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    }
  | {
      kind: 'vimeo';
      videoId: string;
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    }
  | {
      kind: 'twitch';
      channel: string;
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    }
  | {
      kind: 'hls';
      streamUrl: string;
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    }
  | {
      kind: 'direct';
      streamUrl: string;
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    }
  | {
      kind: 'needs-server-resolve';
      originalUrl: string;
      label: string;
      strippedTrackerCount?: number;
    };

export function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{6,15}$/.test(id) ? id : null;
  }
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (url.pathname === '/watch') {
      const v = url.searchParams.get('v');
      return v && /^[a-zA-Z0-9_-]{6,15}$/.test(v) ? v : null;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed')
    ) {
      return /^[a-zA-Z0-9_-]{6,15}$/.test(parts[1]) ? parts[1] : null;
    }
  }
  return null;
}

export function extractVimeoId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const match = url.pathname.match(/\/(?:video\/)?(\d{5,15})/);
    return match ? match[1] : null;
  }
  return null;
}

const TWITCH_RESERVED_PATHS = new Set([
  'directory',
  'downloads',
  'jobs',
  'p',
  'payments',
  'popout',
  'search',
  'settings',
  'store',
  'subscriptions',
  'turbo',
  'videos',
  'wallet',
]);

export function extractTwitchChannel(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'twitch.tv' && host !== 'm.twitch.tv') return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length !== 1) return null;
  const candidate = parts[0].toLowerCase();
  if (TWITCH_RESERVED_PATHS.has(candidate)) return null;
  return /^[a-z0-9_]{3,25}$/.test(candidate) ? candidate : null;
}

const TWITTER_HOSTS = new Set([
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

export function extractTwitterTweetInfo(
  url: URL
): { tweetId: string; username?: string } | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (!TWITTER_HOSTS.has(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const statusIdx = parts.findIndex((p) => p.toLowerCase() === 'status' || p.toLowerCase() === 'statuses');
  if (statusIdx === -1 || statusIdx + 1 >= parts.length) return null;
  const tweetId = parts[statusIdx + 1];
  if (!/^\d{5,25}$/.test(tweetId)) return null;
  const username =
    statusIdx > 0 && parts[statusIdx - 1].toLowerCase() !== 'i' && /^[A-Za-z0-9_]{1,32}$/.test(parts[statusIdx - 1])
      ? parts[statusIdx - 1]
      : undefined;
  return { tweetId, username };
}

const TELEGRAM_HOSTS = new Set(['t.me', 'telegram.me', 'telegram.dog']);
const TELEGRAM_RESERVED_CHANNELS = new Set([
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

export function extractTelegramPostInfo(
  url: URL
): { channel: string; postId: string; postPath: string } | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (!TELEGRAM_HOSTS.has(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const offset = parts[0]?.toLowerCase() === 's' ? 1 : 0;
  if (parts.length < offset + 2) return null;
  const channel = parts[offset];
  if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(channel)) return null;
  if (TELEGRAM_RESERVED_CHANNELS.has(channel.toLowerCase())) return null;

  // Support t.me/<channel>/<postId> and forum topic t.me/<channel>/<topicId>/<postId>
  const third = parts[offset + 2];
  const second = parts[offset + 1];
  if (third && /^\d{1,12}$/.test(second) && /^\d{1,12}$/.test(third)) {
    return { channel, postId: third, postPath: `${channel}/${second}/${third}` };
  }
  if (/^\d{1,12}$/.test(second)) {
    return { channel, postId: second, postPath: `${channel}/${second}` };
  }
  return null;
}

const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

export function extractTikTokUrlInfo(
  url: URL
): { videoId?: string; username?: string; isShortLink: boolean } | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (!TIKTOK_HOSTS.has(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    return parts.length >= 1 ? { isShortLink: true } : null;
  }
  if (parts[0] === 't' && parts[1]) {
    return { isShortLink: true };
  }
  const vidMatch = url.pathname.match(/\/@([A-Za-z0-9_.-]{1,40})\/video\/(\d{6,25})/);
  if (vidMatch) {
    return { username: vidMatch[1], videoId: vidMatch[2], isShortLink: false };
  }
  const embedMatch = url.pathname.match(/\/(?:embed\/v2|player\/v1|v)\/(\d{6,25})/);
  if (embedMatch) {
    return { videoId: embedMatch[1], isShortLink: false };
  }
  return null;
}

export interface KnownVideoSiteInfo {
  label: string;
  badge:
    | 'Twitch'
    | 'Reddit'
    | 'Bluesky'
    | 'Dailymotion'
    | 'Streamable'
    | 'Instagram'
    | 'Facebook'
    | 'Archive'
    | 'Kick'
    | 'Bilibili'
    | 'Rumble'
    | 'BitChute'
    | 'Odysee'
    | 'Loom'
    | 'Imgur'
    | 'Drive';
}

export function detectKnownVideoSite(url: URL): KnownVideoSiteInfo | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const path = url.pathname;
  if (host === 'clips.twitch.tv' || ((host === 'twitch.tv' || host === 'm.twitch.tv') && (/^\/videos\/\d+/.test(path) || /\/clip\//.test(path)))) {
    return { label: 'Twitch', badge: 'Twitch' };
  }
  if (host === 'reddit.com' || host === 'old.reddit.com' || host === 'new.reddit.com' || host === 'm.reddit.com' || host === 'redd.it' || host === 'v.redd.it') {
    return { label: 'Reddit', badge: 'Reddit' };
  }
  if (host === 'bsky.app' && /^\/profile\/[^/]+\/post\/[^/]+/.test(path)) {
    return { label: 'Bluesky', badge: 'Bluesky' };
  }
  if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
    return { label: 'Dailymotion', badge: 'Dailymotion' };
  }
  if (host === 'streamable.com') {
    return { label: 'Streamable', badge: 'Streamable' };
  }
  if (host === 'instagram.com' || host === 'instagr.am' || host === 'ddinstagram.com' || host === 'threads.net' || host === 'threads.com') {
    return { label: host.includes('threads') ? 'Threads' : 'Instagram', badge: 'Instagram' };
  }
  if (host === 'facebook.com' || host === 'm.facebook.com' || host === 'web.facebook.com' || host === 'fb.watch') {
    return { label: 'Facebook', badge: 'Facebook' };
  }
  if (host === 'archive.org' && /^\/(?:details|embed|download)\//.test(path)) {
    return { label: 'Internet Archive', badge: 'Archive' };
  }
  if (host === 'kick.com' || host === 'player.kick.com') {
    return { label: 'Kick', badge: 'Kick' };
  }
  if (host === 'bilibili.com' || host === 'm.bilibili.com' || host === 'player.bilibili.com' || host === 'b23.tv') {
    return { label: 'Bilibili', badge: 'Bilibili' };
  }
  if (host === 'rumble.com') {
    return { label: 'Rumble', badge: 'Rumble' };
  }
  if (host === 'bitchute.com' || host === 'old.bitchute.com' || host === 'm.bitchute.com') {
    return { label: 'BitChute', badge: 'BitChute' };
  }
  if (host === 'odysee.com' || host === 'lbry.tv') {
    return { label: 'Odysee', badge: 'Odysee' };
  }
  if (host === 'loom.com') {
    return { label: 'Loom', badge: 'Loom' };
  }
  if (host === 'imgur.com' || host === 'i.imgur.com') {
    return { label: 'Imgur', badge: 'Imgur' };
  }
  if (host === 'drive.google.com') {
    return { label: 'Google Drive', badge: 'Drive' };
  }
  return null;
}

function safeDecodeRedirectCandidate(raw: string): string {
  let decoded = raw.trim();
  for (let i = 0; i < 2; i += 1) {
    if (!/%[0-9a-fA-F]{2}/.test(decoded)) break;
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded;
}

/**
 * Unwraps DuckDuckGo redirect/video-search links (uddg, iai, u, v, url, target, r)
 * and other search redirect wrappers so pasted result URLs resolve directly to the video.
 */
function unwrapSearchEngineUrl(url: URL, enforceHttps = false, depth = 0): URL {
  if (depth > 3) return url;
  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  if (
    host === 'duckduckgo.com' ||
    host === 'html.duckduckgo.com' ||
    host === 'lite.duckduckgo.com' ||
    host === 'duck.com'
  ) {
    const candidate =
      url.searchParams.get('uddg') ||
      url.searchParams.get('iai') ||
      url.searchParams.get('u') ||
      url.searchParams.get('v') ||
      url.searchParams.get('url') ||
      url.searchParams.get('target') ||
      url.searchParams.get('r') ||
      url.searchParams.get('ru') ||
      (url.hash && /^#https?:\/\//i.test(url.hash) ? url.hash.slice(1) : '');
    if (candidate) {
      const inner = parseSafeHttpUrl(safeDecodeRedirectCandidate(candidate), { enforceHttps });
      if (inner) {
        return unwrapSearchEngineUrl(inner, enforceHttps, depth + 1);
      }
    }
  }

  if (host === 'search.brave.com') {
    const candidate = url.searchParams.get('url') || url.searchParams.get('u');
    if (candidate) {
      const inner = parseSafeHttpUrl(safeDecodeRedirectCandidate(candidate), { enforceHttps });
      if (inner) {
        return unwrapSearchEngineUrl(inner, enforceHttps, depth + 1);
      }
    }
  }

  return url;
}

function normalizeCloudLinks(url: URL): string {
  const host = url.hostname.toLowerCase();
  if (host.includes('dropbox.com')) {
    const cloned = new URL(url.toString());
    cloned.searchParams.delete('dl');
    cloned.searchParams.set('raw', '1');
    return cloned.toString();
  }
  if (host === 'github.com' && url.pathname.includes('/blob/')) {
    return url
      .toString()
      .replace('https://github.com/', 'https://raw.githubusercontent.com/')
      .replace('/blob/', '/');
  }
  return url.toString();
}

/**
 * Extracts the first HTTP/HTTPS URL or recognizable bare domain link from pasted text
 * (e.g. mobile share text containing a title + URL, markdown links, or whitespace).
 */
export function extractFirstUrlFromText(rawInput: string): string | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const stripTrailingPunct = (value: string) =>
    value.replace(/[),.;\]}>'"]+$/g, '').replace(/^[<(\["']+/g, '');

  // Explicit http(s) URL anywhere in text
  const explicitMatch = trimmed.match(/https?:\/\/[^\s<>"'`]+/i);
  if (explicitMatch) {
    const cleaned = stripTrailingPunct(explicitMatch[0]);
    if (cleaned) return cleaned;
  }

  // Known bare domain link without scheme (possibly with surrounding share text)
  const bareMatch = trimmed.match(
    /\b(?:(?:www|m|music|player|mobile|old|new|web|vm|vt|clips|i|v)\.)?(?:youtu\.be|youtube\.com|youtube-nocookie\.com|vimeo\.com|twitch\.tv|x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com|tiktok\.com|t\.me|telegram\.me|telegram\.dog|reddit\.com|redd\.it|bsky\.app|dailymotion\.com|dai\.ly|streamable\.com|instagram\.com|instagr\.am|threads\.net|threads\.com|facebook\.com|fb\.watch|archive\.org|rumble\.com|bitchute\.com|bilibili\.com|b23\.tv|kick\.com|odysee\.com|lbry\.tv|loom\.com|imgur\.com|drive\.google\.com|dropbox\.com|github\.com|raw\.githubusercontent\.com)\/[^\s<>"'`]+/i
  );
  if (bareMatch) {
    const cleaned = stripTrailingPunct(bareMatch[0]);
    if (cleaned) return cleaned;
  }

  // Single token that looks like a domain/path URL (e.g. example.com/video.mp4)
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(trimmed)) {
    return stripTrailingPunct(trimmed);
  }

  return null;
}

export function isLikelySearchQuery(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (extractFirstUrlFromText(trimmed)) return false;
  if (/\s/.test(trimmed)) return true;
  return !trimmed.includes('.');
}

export function buildDuckDuckGoVideoSearchUrl(query: string): string {
  const params = new URLSearchParams({
    q: sanitizePlainText(query, 240),
    iax: 'videos',
    ia: 'videos',
  });
  return `https://duckduckgo.com/?${params.toString()}`;
}

export function parseVideoLink(
  rawInput: string,
  options?: { stripTrackers?: boolean; strictHttpsOnly?: boolean }
): ResolvedVideoSource | { error: string } {
  if (typeof rawInput !== 'string') {
    return { error: 'Paste a valid video URL to play.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { error: 'Paste a valid video URL to play.' };
  }

  if (trimmed.length > 2048 || hasControlChars(trimmed)) {
    return { error: 'Link is too long or contains unsupported control characters.' };
  }

  if (/^(javascript|vbscript|data|file|about):/i.test(trimmed)) {
    return { error: 'Only HTTP and HTTPS video links are supported.' };
  }

  const extractedCandidate = extractFirstUrlFromText(trimmed);
  if (!extractedCandidate) {
    return {
      error:
        'No playable video link found in that text. Paste a link from YouTube, Odysee, Rumble, BitChute, Vimeo, X, TikTok, Telegram, Reddit, or any webpage with video.',
    };
  }

  const hasExplicitHttp = /^http:\/\//i.test(extractedCandidate);
  if (options?.strictHttpsOnly && hasExplicitHttp) {
    return { error: 'Strict HTTPS mode is enabled. Use an https:// link or turn off HTTPS-only in Settings.' };
  }

  const withScheme = /^https?:\/\//i.test(extractedCandidate)
    ? extractedCandidate
    : `https://${extractedCandidate}`;
  const parsedInitial = parseSafeHttpUrl(withScheme, {
    enforceHttps: Boolean(options?.strictHttpsOnly),
  });
  if (!parsedInitial) {
    return { error: 'Enter a valid HTTP/HTTPS link without embedded credentials.' };
  }

  let parsed = unwrapSearchEngineUrl(parsedInitial, Boolean(options?.strictHttpsOnly));

  let strippedTrackerCount = 0;
  if (options?.stripTrackers !== false) {
    const stripped = stripTrackingParamsFromUrl(parsed.toString());
    strippedTrackerCount = stripped.removedCount + (stripped.unwrapped ? 1 : 0);
    const cleanedUrl = parseSafeHttpUrl(stripped.cleanUrl, {
      enforceHttps: Boolean(options?.strictHttpsOnly),
    });
    if (cleanedUrl) {
      parsed = cleanedUrl;
    }
  }

  const ytId = extractYouTubeId(parsed);
  if (ytId) {
    return {
      kind: 'youtube',
      videoId: ytId,
      originalUrl: parsed.toString(),
      label: `YouTube · ${ytId}`,
      strippedTrackerCount,
    };
  }

  const vimeoId = extractVimeoId(parsed);
  if (vimeoId) {
    return {
      kind: 'vimeo',
      videoId: vimeoId,
      originalUrl: parsed.toString(),
      label: `Vimeo · ${vimeoId}`,
      strippedTrackerCount,
    };
  }

  const twitchChannel = extractTwitchChannel(parsed);
  if (twitchChannel) {
    return {
      kind: 'twitch',
      channel: twitchChannel,
      originalUrl: parsed.toString(),
      label: `Twitch Live · ${twitchChannel}`,
      strippedTrackerCount,
    };
  }

  const normalized = normalizeCloudLinks(parsed);
  const lowerPath = parsed.pathname.toLowerCase();

  if (lowerPath.endsWith('.m3u8') || parsed.search.toLowerCase().includes('.m3u8')) {
    return {
      kind: 'hls',
      streamUrl: normalized,
      originalUrl: parsed.toString(),
      label: parsed.hostname,
      strippedTrackerCount,
    };
  }

  if (
    /\.(mp4|webm|mov|m4v|ogv|ogg|mp3|wav|m4a|aac)(\?|$)/i.test(lowerPath) ||
    parsed.hostname.includes('dropbox.com') ||
    parsed.hostname === 'raw.githubusercontent.com'
  ) {
    return {
      kind: 'direct',
      streamUrl: normalized,
      originalUrl: parsed.toString(),
      label: parsed.hostname,
      strippedTrackerCount,
    };
  }

  const twitterInfo = extractTwitterTweetInfo(parsed);
  if (twitterInfo) {
    return {
      kind: 'needs-server-resolve',
      originalUrl: parsed.toString(),
      label: twitterInfo.username ? `X · @${twitterInfo.username}` : `X · ${twitterInfo.tweetId}`,
      strippedTrackerCount,
    };
  }

  const telegramInfo = extractTelegramPostInfo(parsed);
  if (telegramInfo) {
    return {
      kind: 'needs-server-resolve',
      originalUrl: parsed.toString(),
      label: `Telegram · @${telegramInfo.channel}/${telegramInfo.postId}`,
      strippedTrackerCount,
    };
  }

  const tiktokInfo = extractTikTokUrlInfo(parsed);
  if (tiktokInfo) {
    return {
      kind: 'needs-server-resolve',
      originalUrl: parsed.toString(),
      label: tiktokInfo.username
        ? `TikTok · @${tiktokInfo.username}`
        : tiktokInfo.videoId
          ? `TikTok · ${tiktokInfo.videoId}`
          : 'TikTok Video',
      strippedTrackerCount,
    };
  }

  const knownSite = detectKnownVideoSite(parsed);
  if (knownSite) {
    return {
      kind: 'needs-server-resolve',
      originalUrl: parsed.toString(),
      label: `${knownSite.label} · ${parsed.hostname.replace(/^www\./, '')}`,
      strippedTrackerCount,
    };
  }

  return {
    kind: 'needs-server-resolve',
    originalUrl: parsed.toString(),
    label: parsed.hostname,
    strippedTrackerCount,
  };
}
