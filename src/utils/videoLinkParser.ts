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

/**
 * Unwraps DuckDuckGo redirect/video-search links (uddg, iai, u) and
 * Brave Search redirect links so pasted search result URLs resolve cleanly.
 */
function unwrapSearchEngineUrl(url: URL, enforceHttps = false, depth = 0): URL {
  if (depth > 2) return url;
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
      url.searchParams.get('v');
    if (candidate) {
      try {
        const inner = parseSafeHttpUrl(decodeURIComponent(candidate), { enforceHttps });
        if (inner) {
          return unwrapSearchEngineUrl(inner, enforceHttps, depth + 1);
        }
      } catch {
        // Ignore invalid inner parameter
      }
    }
  }

  if (host === 'search.brave.com') {
    const candidate = url.searchParams.get('url') || url.searchParams.get('u');
    if (candidate) {
      try {
        const inner = parseSafeHttpUrl(decodeURIComponent(candidate), { enforceHttps });
        if (inner) {
          return unwrapSearchEngineUrl(inner, enforceHttps, depth + 1);
        }
      } catch {
        // Ignore invalid inner parameter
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

export function isLikelySearchQuery(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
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
    return { error: 'Paste a video URL or type keywords to search on DuckDuckGo.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { error: 'Paste a video URL or type keywords to search on DuckDuckGo.' };
  }

  if (trimmed.length > 2048 || hasControlChars(trimmed)) {
    return { error: 'Link is too long or contains unsupported control characters.' };
  }

  if (/^(javascript|vbscript|data|file|about):/i.test(trimmed)) {
    return { error: 'Only HTTP and HTTPS video links are supported.' };
  }

  if (isLikelySearchQuery(trimmed)) {
    return {
      error:
        'That looks like search keywords. Use "Search on DuckDuckGo" below, or paste a full video link.',
    };
  }

  const hasExplicitHttp = /^http:\/\//i.test(trimmed);
  if (options?.strictHttpsOnly && hasExplicitHttp) {
    return { error: 'Strict HTTPS mode is enabled. Use an https:// link or turn off HTTPS-only in Settings.' };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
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
