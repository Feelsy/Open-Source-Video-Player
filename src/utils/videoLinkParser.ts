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
    /\b(?:(?:www|m|music|player)\.)?(?:youtu\.be|youtube\.com|youtube-nocookie\.com|vimeo\.com|twitch\.tv|dropbox\.com|github\.com|raw\.githubusercontent\.com|dailymotion\.com|streamable\.com|archive\.org)\/[^\s<>"'`]+/i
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
        'No playable video link found in that text. Paste a full URL (YouTube, Vimeo, Twitch, .mp4, .m3u8, or video webpage).',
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

  return {
    kind: 'needs-server-resolve',
    originalUrl: parsed.toString(),
    label: parsed.hostname,
    strippedTrackerCount,
  };
}
