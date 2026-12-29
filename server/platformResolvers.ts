/**
 * Modular server-side video resolvers for popular websites plus universal oEmbed/JSON-LD discovery.
 * Every outbound request and returned stream/embed URL is validated through the caller's SSRF guards
 * and strict allowlists.
 */

export interface FallbackEmbedInfo {
  kind: 'tiktok' | 'telegram' | 'embed';
  videoId?: string;
  embedUrl?: string;
  provider?: string;
  originalUrl: string;
  title: string;
}

export interface UniversalResolvedMedia {
  kind: 'direct' | 'hls' | 'embed' | 'tiktok' | 'telegram';
  streamUrl?: string;
  embedUrl?: string;
  videoId?: string;
  originalUrl: string;
  title: string;
  description?: string;
  channelName?: string;
  channelUrl?: string;
  thumbnailUrl?: string;
  durationSec?: number | null;
  proxyRecommended?: boolean;
  fallbackEmbed?: FallbackEmbedInfo;
  provider: string;
}

export interface ResolverDeps {
  validatePublicHttpUrl: (rawUrl: string) => Promise<URL>;
  safePublicFetch: (
    initialUrl: string,
    opts: {
      method?: 'GET' | 'HEAD' | 'POST';
      body?: string;
      timeoutMs: number;
      maxRedirects?: number;
      headers?: Record<string, string>;
    }
  ) => Promise<{ response: globalThis.Response; finalUrl: URL }>;
  readResponseTextWithLimit: (
    response: globalThis.Response,
    maxBytes: number,
    timeoutMs?: number
  ) => Promise<string>;
  resolveCandidateUrl: (candidate: string, baseUrl: string) => string | null;
  stripDangerousKeys: (value: unknown) => unknown;
  decodeHtmlEntitiesPlain: (val: string) => string;
  parseDurationLabelToSec: (label: string) => number | null;
  browserUserAgent: string;
}

export const ALLOWED_EMBED_ORIGINS = new Set<string>([
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://player.twitch.tv',
  'https://clips.twitch.tv',
  'https://www.tiktok.com',
  'https://t.me',
  'https://www.dailymotion.com',
  'https://geo.dailymotion.com',
  'https://streamable.com',
  'https://player.bilibili.com',
  'https://rumble.com',
  'https://www.bitchute.com',
  'https://bitchute.com',
  'https://odysee.com',
  'https://archive.org',
  'https://www.instagram.com',
  'https://www.facebook.com',
  'https://www.loom.com',
  'https://player.kick.com',
  'https://drive.google.com',
]);

export function isAllowedEmbedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_EMBED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

export function getExtraPlatformStreamHeaders(hostname: string): Record<string, string> | null {
  const lower = hostname.toLowerCase();
  const matches = (suffixes: string[]) =>
    suffixes.some((s) => lower === s || lower.endsWith(`.${s}`));

  if (matches(['redd.it', 'redditmedia.com', 'redditstatic.com'])) {
    return { Referer: 'https://www.reddit.com/', Origin: 'https://www.reddit.com' };
  }
  if (
    matches(['bilivideo.com', 'hdslb.com']) ||
    (matches(['biliapi.net', 'akamaized.net']) && lower.includes('bili'))
  ) {
    return { Referer: 'https://www.bilibili.com/', Origin: 'https://www.bilibili.com' };
  }
  if (matches(['dmcdn.net', 'dailymotion.com'])) {
    return { Referer: 'https://www.dailymotion.com/' };
  }
  if (matches(['streamable.com'])) {
    return { Referer: 'https://streamable.com/' };
  }
  if (matches(['cdninstagram.com', 'fbcdn.net', 'instagram.com'])) {
    return { Referer: 'https://www.instagram.com/' };
  }
  if (matches(['rumble.com', 'rmbl.ws'])) {
    return { Referer: 'https://rumble.com/' };
  }
  if (matches(['bitchute.com', 'bitchute.net', 'bitchute.org'])) {
    return { Referer: 'https://www.bitchute.com/', Origin: 'https://www.bitchute.com' };
  }
  if (matches(['bsky.app', 'bsky.social'])) {
    return { Referer: 'https://bsky.app/' };
  }
  if (matches(['imgur.com'])) {
    return { Referer: 'https://imgur.com/' };
  }
  if (matches(['odycdn.com', 'odysee.com', 'lbry.tv'])) {
    return { Referer: 'https://odysee.com/' };
  }
  if (matches(['archive.org'])) {
    return { Referer: 'https://archive.org/' };
  }
  return null;
}

function unescapeJsonUrl(raw: string): string {
  return raw
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003D/gi, '=')
    .replace(/\\u003F/gi, '?')
    .replace(/\\\//g, '/')
    .replace(/&amp;/gi, '&')
    .trim();
}

function parseIsoDurationSec(iso: string | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return null;
  const total = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return Number.isFinite(total) && total > 0 ? Math.round(total) : null;
}

async function resolveTwitchVodOrClip(
  url: URL,
  _deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'clips.twitch.tv') {
    const slug = url.pathname.split('/').filter(Boolean)[0];
    if (slug && /^[A-Za-z0-9_-]{4,120}$/.test(slug)) {
      const embedUrl = `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&autoplay=true`;
      return {
        provider: 'Twitch Clip',
        kind: 'embed',
        embedUrl,
        originalUrl: `https://clips.twitch.tv/${slug}`,
        title: `Twitch Clip · ${slug}`,
        channelName: 'Twitch',
      };
    }
  }
  if (host === 'twitch.tv' || host === 'm.twitch.tv') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'videos' && parts[1] && /^\d{4,20}$/.test(parts[1])) {
      const videoId = parts[1];
      return {
        provider: 'Twitch VOD',
        kind: 'embed',
        embedUrl: `https://player.twitch.tv/?video=${encodeURIComponent(videoId)}&autoplay=true`,
        originalUrl: `https://www.twitch.tv/videos/${videoId}`,
        title: `Twitch Video · ${videoId}`,
        channelName: 'Twitch',
      };
    }
    const clipIdx = parts.findIndex((p) => p.toLowerCase() === 'clip');
    if (clipIdx >= 0 && parts[clipIdx + 1] && /^[A-Za-z0-9_-]{4,120}$/.test(parts[clipIdx + 1])) {
      const slug = parts[clipIdx + 1];
      return {
        provider: 'Twitch Clip',
        kind: 'embed',
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&autoplay=true`,
        originalUrl: url.toString(),
        title: `Twitch Clip · ${slug}`,
        channelName: parts[0] && clipIdx > 0 ? parts[0] : 'Twitch',
      };
    }
  }
  return null;
}

async function resolveRedditVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | { error: string } | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const isReddit =
    host === 'reddit.com' ||
    host === 'old.reddit.com' ||
    host === 'new.reddit.com' ||
    host === 'm.reddit.com' ||
    host === 'redd.it' ||
    host === 'v.redd.it';
  if (!isReddit) return null;

  // Direct v.redd.it video link
  if (host === 'v.redd.it') {
    const vidId = url.pathname.split('/').filter(Boolean)[0];
    if (vidId && /^[A-Za-z0-9]{6,20}$/.test(vidId)) {
      const hlsUrl = `https://v.redd.it/${vidId}/HLSPlaylist.m3u8`;
      return {
        provider: 'Reddit',
        kind: 'hls',
        streamUrl: hlsUrl,
        originalUrl: url.toString(),
        title: `Reddit Video · ${vidId}`,
        channelName: 'Reddit',
        proxyRecommended: false,
      };
    }
  }

  let canonicalUrl = url.toString();
  if (host === 'redd.it' || /\/s\/[A-Za-z0-9]+/.test(url.pathname)) {
    try {
      const { response, finalUrl } = await deps.safePublicFetch(canonicalUrl, {
        timeoutMs: 6500,
        maxRedirects: 5,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'text/html,*/*;q=0.8' },
      });
      await response.body?.cancel().catch(() => {});
      canonicalUrl = finalUrl.toString();
    } catch {
      // Proceed with original URL
    }
  }

  try {
    const cu = new URL(canonicalUrl);
    const cleanPath = cu.pathname.replace(/\/+$/, '');
    const jsonUrl = `https://www.reddit.com${cleanPath}.json?raw_json=1`;
    const { response } = await deps.safePublicFetch(jsonUrl, {
      timeoutMs: 7000,
      maxRedirects: 3,
      headers: {
        'User-Agent': 'VeloxMediaResolver/1.0 (+https://velox.app)',
        Accept: 'application/json',
      },
    });
    if (response.ok) {
      const text = await deps.readResponseTextWithLimit(response, 800_000);
      const parsed = deps.stripDangerousKeys(JSON.parse(text)) as Array<{
        data?: {
          children?: Array<{
            data?: {
              title?: string;
              selftext?: string;
              subreddit_name_prefixed?: string;
              author?: string;
              thumbnail?: string;
              url_overridden_by_dest?: string;
              secure_media?: {
                reddit_video?: {
                  hls_url?: string;
                  fallback_url?: string;
                  duration?: number;
                };
              };
              media?: {
                reddit_video?: {
                  hls_url?: string;
                  fallback_url?: string;
                  duration?: number;
                };
              };
              crosspost_parent_list?: Array<{
                secure_media?: {
                  reddit_video?: { hls_url?: string; fallback_url?: string; duration?: number };
                };
              }>;
              preview?: {
                reddit_video_preview?: { hls_url?: string; fallback_url?: string; duration?: number };
                images?: Array<{ source?: { url?: string } }>;
              };
            };
          }>;
        };
      }>;
      const post = parsed?.[0]?.data?.children?.[0]?.data;
      if (post) {
        const rv =
          post.secure_media?.reddit_video ||
          post.media?.reddit_video ||
          post.crosspost_parent_list?.[0]?.secure_media?.reddit_video ||
          post.preview?.reddit_video_preview;
        const rawStream = rv?.hls_url || rv?.fallback_url || '';
        const title = post.title ? deps.decodeHtmlEntitiesPlain(post.title).slice(0, 120) : 'Reddit Video';
        const thumbRaw = post.preview?.images?.[0]?.source?.url || post.thumbnail || '';
        const thumb =
          thumbRaw && /^https?:\/\//i.test(thumbRaw)
            ? deps.resolveCandidateUrl(thumbRaw, canonicalUrl) || undefined
            : undefined;
        const channelName = post.subreddit_name_prefixed || (post.author ? `u/${post.author}` : 'Reddit');
        if (rawStream) {
          const safeStream = await deps.validatePublicHttpUrl(unescapeJsonUrl(rawStream));
          const isHls = safeStream.pathname.toLowerCase().includes('.m3u8');
          return {
            provider: 'Reddit',
            kind: isHls ? 'hls' : 'direct',
            streamUrl: safeStream.toString(),
            originalUrl: `https://www.reddit.com${cleanPath}`,
            title,
            description: post.selftext ? post.selftext.slice(0, 300) : undefined,
            channelName,
            thumbnailUrl: thumb,
            durationSec:
              typeof rv?.duration === 'number' && Number.isFinite(rv.duration) && rv.duration > 0
                ? rv.duration
                : null,
            proxyRecommended: false,
          };
        }
        return { error: 'That Reddit post does not contain a direct Reddit-hosted video.' };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall through to HTML v.redd.it check
  }

  // Fallback: scrape page HTML for v.redd.it HLS playlist
  try {
    const { response } = await deps.safePublicFetch(canonicalUrl, {
      timeoutMs: 7000,
      maxRedirects: 3,
      headers: { 'User-Agent': deps.browserUserAgent, Accept: 'text/html,*/*;q=0.8' },
    });
    if (response.ok) {
      const html = await deps.readResponseTextWithLimit(response, 800_000);
      const hlsMatch = html.match(/https?:\/\/v\.redd\.it\/([A-Za-z0-9]{6,20})\/HLSPlaylist\.m3u8[^"'\s<>]*/i);
      if (hlsMatch?.[0]) {
        const safeStream = await deps.validatePublicHttpUrl(unescapeJsonUrl(hlsMatch[0]));
        const titleTag = html.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1];
        return {
          provider: 'Reddit',
          kind: 'hls',
          streamUrl: safeStream.toString(),
          originalUrl: canonicalUrl,
          title: titleTag ? deps.decodeHtmlEntitiesPlain(titleTag) : 'Reddit Video',
          channelName: 'Reddit',
          proxyRecommended: false,
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall through to clear error
  }

  return { error: 'Could not extract video from that Reddit link. Make sure the post is public and contains a video.' };
}

async function resolveBlueskyVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | { error: string } | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'bsky.app') return null;

  const match = url.pathname.match(/^\/profile\/([A-Za-z0-9.:_-]{3,120})\/post\/([A-Za-z0-9]{6,32})/);
  if (!match) return null;
  const [, handle, rkey] = match;
  const atUri = `at://${handle}/app.bsky.feed.post/${rkey}`;

  try {
    const apiUrl = `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(atUri)}&depth=0`;
    const { response } = await deps.safePublicFetch(apiUrl, {
      timeoutMs: 6500,
      maxRedirects: 2,
      headers: { 'User-Agent': 'VeloxMediaResolver/1.0', Accept: 'application/json' },
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { error: 'Could not reach that Bluesky post. Make sure it is public.' };
    }
    const text = await deps.readResponseTextWithLimit(response, 350_000);
    const data = deps.stripDangerousKeys(JSON.parse(text)) as {
      thread?: {
        post?: {
          author?: { handle?: string; displayName?: string };
          record?: { text?: string };
          embed?: {
            $type?: string;
            playlist?: string;
            thumbnail?: string;
            media?: { playlist?: string; thumbnail?: string };
          };
        };
      };
    };
    const post = data?.thread?.post;
    const playlist = post?.embed?.playlist || post?.embed?.media?.playlist;
    if (!playlist) {
      return { error: 'That Bluesky post does not contain a video.' };
    }
    const safeStream = await deps.validatePublicHttpUrl(playlist);
    const authorName = post?.author?.displayName || (post?.author?.handle ? `@${post.author.handle}` : 'Bluesky');
    const body = post?.record?.text?.trim() || '';
    const thumb = post?.embed?.thumbnail || post?.embed?.media?.thumbnail;
    return {
      provider: 'Bluesky',
      kind: 'hls',
      streamUrl: safeStream.toString(),
      originalUrl: `https://bsky.app/profile/${handle}/post/${rkey}`,
      title: body ? `${authorName}: ${body.slice(0, 90)}` : `Bluesky · ${authorName}`,
      description: body || undefined,
      channelName: post?.author?.handle ? `${authorName} (@${post.author.handle})` : authorName,
      channelUrl: post?.author?.handle ? `https://bsky.app/profile/${post.author.handle}` : undefined,
      thumbnailUrl: thumb ? deps.resolveCandidateUrl(thumb, url.toString()) || undefined : undefined,
      proxyRecommended: false,
    };
  } catch {
    return { error: 'Unable to load video from that Bluesky link.' };
  }
}

async function resolveDailymotionVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  let videoId = '';
  if (host === 'dai.ly') {
    const seg = url.pathname.split('/').filter(Boolean)[0];
    if (seg && /^[A-Za-z0-9]{4,16}$/.test(seg)) videoId = seg;
  } else if (host === 'dailymotion.com' || host === 'geo.dailymotion.com') {
    const m = url.pathname.match(/\/(?:video|embed\/video|player)\/([A-Za-z0-9]{4,16})/);
    if (m) videoId = m[1];
  }
  if (!videoId) return null;

  const embedUrl = `https://www.dailymotion.com/embed/video/${encodeURIComponent(videoId)}?autoplay=1`;
  const canonicalUrl = `https://www.dailymotion.com/video/${videoId}`;

  try {
    const { response } = await deps.safePublicFetch(
      `https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(videoId)}`,
      {
        timeoutMs: 6500,
        maxRedirects: 2,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 350_000))
      ) as {
        title?: string;
        duration?: number;
        owner?: { screenname?: string; url?: string };
        posters?: Record<string, string>;
        qualities?: Record<string, Array<{ type?: string; url?: string }>>;
      };
      const autoList = data.qualities?.auto || [];
      const hls = autoList.find((q) => typeof q.url === 'string' && q.url.includes('.m3u8'));
      const mp4 = Object.values(data.qualities || {})
        .flat()
        .find((q) => typeof q.url === 'string' && (q.type || '').includes('mp4'));
      const rawStream = hls?.url || mp4?.url || '';
      const thumb = data.posters?.['720'] || data.posters?.['480'] || data.posters?.['240'] || undefined;
      const title = data.title || `Dailymotion · ${videoId}`;
      if (rawStream) {
        const safeStream = await deps.validatePublicHttpUrl(rawStream);
        return {
          provider: 'Dailymotion',
          kind: safeStream.pathname.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: canonicalUrl,
          title,
          channelName: data.owner?.screenname || 'Dailymotion',
          channelUrl: data.owner?.url || undefined,
          thumbnailUrl: thumb ? deps.resolveCandidateUrl(thumb, canonicalUrl) || undefined : undefined,
          durationSec:
            typeof data.duration === 'number' && data.duration > 0 ? data.duration : null,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'embed',
            embedUrl,
            provider: 'Dailymotion',
            originalUrl: canonicalUrl,
            title,
          },
        };
      }
      return {
        provider: 'Dailymotion',
        kind: 'embed',
        embedUrl,
        originalUrl: canonicalUrl,
        title,
        channelName: data.owner?.screenname || 'Dailymotion',
        thumbnailUrl: thumb ? deps.resolveCandidateUrl(thumb, canonicalUrl) || undefined : undefined,
        durationSec: typeof data.duration === 'number' && data.duration > 0 ? data.duration : null,
      };
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to official Dailymotion embed player
  }

  return {
    provider: 'Dailymotion',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title: `Dailymotion · ${videoId}`,
    channelName: 'Dailymotion',
  };
}

async function resolveStreamableVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'streamable.com') return null;
  const m = url.pathname.match(/^\/(?:e\/|o\/)?([A-Za-z0-9]{4,16})(?:\/|$)/);
  if (!m) return null;
  const code = m[1];
  const canonicalUrl = `https://streamable.com/${code}`;
  const embedUrl = `https://streamable.com/e/${encodeURIComponent(code)}?autoplay=1`;

  try {
    const { response } = await deps.safePublicFetch(
      `https://api.streamable.com/videos/${encodeURIComponent(code)}`,
      {
        timeoutMs: 6500,
        maxRedirects: 2,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 200_000))
      ) as {
        title?: string;
        thumbnail_url?: string;
        files?: {
          mp4?: { url?: string; duration?: number };
          'mp4-mobile'?: { url?: string; duration?: number };
        };
      };
      const rawFile = data.files?.mp4?.url || data.files?.['mp4-mobile']?.url || '';
      const normalized = rawFile.startsWith('//') ? `https:${rawFile}` : rawFile;
      const thumb = data.thumbnail_url
        ? deps.resolveCandidateUrl(
            data.thumbnail_url.startsWith('//') ? `https:${data.thumbnail_url}` : data.thumbnail_url,
            canonicalUrl
          ) || undefined
        : undefined;
      const dur = data.files?.mp4?.duration || data.files?.['mp4-mobile']?.duration || null;
      const title = data.title || `Streamable · ${code}`;
      if (normalized) {
        const safeStream = await deps.validatePublicHttpUrl(normalized);
        return {
          provider: 'Streamable',
          kind: 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: canonicalUrl,
          title,
          channelName: 'Streamable',
          thumbnailUrl: thumb,
          durationSec: typeof dur === 'number' && dur > 0 ? dur : null,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'embed',
            embedUrl,
            provider: 'Streamable',
            originalUrl: canonicalUrl,
            title,
          },
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to embed
  }

  return {
    provider: 'Streamable',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title: `Streamable · ${code}`,
    channelName: 'Streamable',
  };
}

async function resolveArchiveOrgVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'archive.org') return null;
  const m = url.pathname.match(/^\/(?:details|embed|download)\/([A-Za-z0-9._-]{3,160})/);
  if (!m) return null;
  const identifier = m[1];
  const canonicalUrl = `https://archive.org/details/${identifier}`;
  const embedUrl = `https://archive.org/embed/${encodeURIComponent(identifier)}`;

  try {
    const { response } = await deps.safePublicFetch(
      `https://archive.org/metadata/${encodeURIComponent(identifier)}`,
      {
        timeoutMs: 7000,
        maxRedirects: 2,
        headers: { 'User-Agent': 'VeloxMediaResolver/1.0', Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 1_200_000))
      ) as {
        metadata?: {
          title?: string | string[];
          creator?: string | string[];
          description?: string | string[];
        };
        files?: Array<{ name?: string; format?: string; length?: string; size?: string }>;
      };
      const meta = data.metadata || {};
      const titleVal = Array.isArray(meta.title) ? meta.title[0] : meta.title;
      const creatorVal = Array.isArray(meta.creator) ? meta.creator[0] : meta.creator;
      const descVal = Array.isArray(meta.description) ? meta.description[0] : meta.description;
      const files = Array.isArray(data.files) ? data.files : [];
      const videoCandidates = files
        .filter((f) => typeof f.name === 'string' && /\.(mp4|webm|ogv|m4v|mov)$/i.test(f.name))
        .sort((a, b) => {
          const score = (f: { name?: string; format?: string }) => {
            const fmt = (f.format || '').toLowerCase();
            if (fmt.includes('h.264') || (f.name || '').toLowerCase().endsWith('.mp4')) return 3;
            if ((f.name || '').toLowerCase().endsWith('.webm')) return 2;
            return 1;
          };
          return score(b) - score(a);
        });
      const chosen = videoCandidates[0];
      const title = titleVal ? deps.decodeHtmlEntitiesPlain(String(titleVal)).slice(0, 120) : identifier;
      const thumb = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
      if (chosen?.name) {
        const encodedFile = chosen.name.split('/').map(encodeURIComponent).join('/');
        const streamUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedFile}`;
        const safeStream = await deps.validatePublicHttpUrl(streamUrl);
        const durNum = chosen.length ? Number(chosen.length) : NaN;
        const dur =
          Number.isFinite(durNum) && durNum > 0
            ? durNum
            : chosen.length
              ? deps.parseDurationLabelToSec(chosen.length)
              : null;
        return {
          provider: 'Internet Archive',
          kind: 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: canonicalUrl,
          title,
          description: descVal ? deps.decodeHtmlEntitiesPlain(String(descVal)).slice(0, 300) : undefined,
          channelName: creatorVal ? String(creatorVal) : 'Internet Archive',
          thumbnailUrl: thumb,
          durationSec: dur,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'embed',
            embedUrl,
            provider: 'Internet Archive',
            originalUrl: canonicalUrl,
            title,
          },
        };
      }
      return {
        provider: 'Internet Archive',
        kind: 'embed',
        embedUrl,
        originalUrl: canonicalUrl,
        title,
        channelName: creatorVal ? String(creatorVal) : 'Internet Archive',
        thumbnailUrl: thumb,
      };
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to embed
  }

  return {
    provider: 'Internet Archive',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title: `Internet Archive · ${identifier}`,
    channelName: 'Internet Archive',
  };
}

async function resolveRumbleVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'rumble.com') return null;

  const directEmbedMatch = url.pathname.match(/^\/embed\/(v[A-Za-z0-9]+)/);
  let embedId = directEmbedMatch ? directEmbedMatch[1] : '';
  let title = '';
  let author = 'Rumble';
  let thumb: string | undefined;

  if (!embedId) {
    try {
      const { response } = await deps.safePublicFetch(
        `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(url.toString())}`,
        {
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
        }
      );
      if (response.ok) {
        const oe = deps.stripDangerousKeys(
          JSON.parse(await deps.readResponseTextWithLimit(response, 100_000))
        ) as { html?: string; title?: string; author_name?: string; thumbnail_url?: string };
        const idMatch = (oe.html || '').match(/rumble\.com\/embed\/(v[A-Za-z0-9]+)/i);
        if (idMatch) embedId = idMatch[1];
        if (oe.title) title = oe.title;
        if (oe.author_name) author = oe.author_name;
        if (oe.thumbnail_url) thumb = deps.resolveCandidateUrl(oe.thumbnail_url, url.toString()) || undefined;
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Ignore oEmbed failure
    }
  }

  if (!embedId) return null;
  const embedUrl = `https://rumble.com/embed/${encodeURIComponent(embedId)}/`;

  try {
    const { response } = await deps.safePublicFetch(
      `https://rumble.com/embedJS/u3/?request=video&ver=2&v=${encodeURIComponent(embedId)}`,
      {
        timeoutMs: 6500,
        maxRedirects: 2,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 250_000))
      ) as {
        title?: string;
        duration?: number;
        i?: string;
        author?: { name?: string };
        ua?: {
          mp4?: Record<string, { url?: string }>;
          hls?: { auto?: { url?: string } };
        };
      };
      const mp4Map = data.ua?.mp4 || {};
      const preferredMp4 =
        mp4Map['1080']?.url ||
        mp4Map['720']?.url ||
        mp4Map['480']?.url ||
        mp4Map['360']?.url ||
        Object.values(mp4Map).find((v) => typeof v?.url === 'string')?.url;
      const rawStream = preferredMp4 || data.ua?.hls?.auto?.url || '';
      const resolvedTitle = data.title || title || `Rumble · ${embedId}`;
      const resolvedAuthor = data.author?.name || author;
      const resolvedThumb = data.i
        ? deps.resolveCandidateUrl(data.i, url.toString()) || thumb
        : thumb;
      if (rawStream) {
        const safeStream = await deps.validatePublicHttpUrl(rawStream);
        return {
          provider: 'Rumble',
          kind: safeStream.pathname.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
          streamUrl: safeStream.toString(),
          originalUrl: url.toString(),
          title: resolvedTitle,
          channelName: resolvedAuthor,
          thumbnailUrl: resolvedThumb,
          durationSec:
            typeof data.duration === 'number' && data.duration > 0 ? data.duration : null,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'embed',
            embedUrl,
            provider: 'Rumble',
            originalUrl: url.toString(),
            title: resolvedTitle,
          },
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to embed iframe
  }

  return {
    provider: 'Rumble',
    kind: 'embed',
    embedUrl,
    originalUrl: url.toString(),
    title: title || `Rumble · ${embedId}`,
    channelName: author,
    thumbnailUrl: thumb,
  };
}

async function resolveBilibiliVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'bilibili.com' && host !== 'm.bilibili.com' && host !== 'player.bilibili.com' && host !== 'b23.tv') {
    return null;
  }

  let canonicalUrl = url.toString();
  if (host === 'b23.tv') {
    try {
      const { response, finalUrl } = await deps.safePublicFetch(canonicalUrl, {
        timeoutMs: 6500,
        maxRedirects: 5,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'text/html,*/*;q=0.8' },
      });
      await response.body?.cancel().catch(() => {});
      canonicalUrl = finalUrl.toString();
    } catch {
      return null;
    }
  }

  const bvMatch = canonicalUrl.match(/(BV[0-9A-Za-z]{10})/);
  const bvid = bvMatch ? bvMatch[1] : '';
  if (!bvid) return null;

  const embedUrl = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&high_quality=1&autoplay=1`;
  let title = `Bilibili · ${bvid}`;
  let author = 'Bilibili';
  let thumb: string | undefined;
  let durationSec: number | null = null;
  let cid: number | null = null;

  try {
    const { response } = await deps.safePublicFetch(
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
      {
        timeoutMs: 6000,
        maxRedirects: 2,
        headers: {
          'User-Agent': deps.browserUserAgent,
          Referer: 'https://www.bilibili.com/',
          Accept: 'application/json',
        },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 300_000))
      ) as {
        code?: number;
        data?: {
          title?: string;
          pic?: string;
          duration?: number;
          cid?: number;
          owner?: { name?: string };
        };
      };
      if (data?.code === 0 && data.data) {
        if (data.data.title) title = data.data.title;
        if (data.data.owner?.name) author = data.data.owner.name;
        if (data.data.pic) {
          thumb = deps.resolveCandidateUrl(data.data.pic.replace(/^http:/, 'https:'), canonicalUrl) || undefined;
        }
        if (typeof data.data.duration === 'number' && data.data.duration > 0) {
          durationSec = data.data.duration;
        }
        if (typeof data.data.cid === 'number') cid = data.data.cid;
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Proceed to embed fallback
  }

  if (cid) {
    try {
      const { response } = await deps.safePublicFetch(
        `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&fnval=1&platform=html5&high_quality=1`,
        {
          timeoutMs: 6000,
          maxRedirects: 2,
          headers: {
            'User-Agent': deps.browserUserAgent,
            Referer: 'https://www.bilibili.com/',
            Accept: 'application/json',
          },
        }
      );
      if (response.ok) {
        const data = deps.stripDangerousKeys(
          JSON.parse(await deps.readResponseTextWithLimit(response, 200_000))
        ) as { code?: number; data?: { durl?: Array<{ url?: string }> } };
        const rawStream = data?.code === 0 ? data.data?.durl?.[0]?.url : undefined;
        if (rawStream) {
          const safeStream = await deps.validatePublicHttpUrl(rawStream);
          return {
            provider: 'Bilibili',
            kind: 'direct',
            streamUrl: safeStream.toString(),
            originalUrl: `https://www.bilibili.com/video/${bvid}`,
            title,
            channelName: author,
            thumbnailUrl: thumb,
            durationSec,
            proxyRecommended: true,
            fallbackEmbed: {
              kind: 'embed',
              embedUrl,
              provider: 'Bilibili',
              originalUrl: `https://www.bilibili.com/video/${bvid}`,
              title,
            },
          };
        }
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Fall back to official Bilibili embed player
    }
  }

  return {
    provider: 'Bilibili',
    kind: 'embed',
    embedUrl,
    originalUrl: `https://www.bilibili.com/video/${bvid}`,
    title,
    channelName: author,
    thumbnailUrl: thumb,
    durationSec,
  };
}

async function resolveKickVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'kick.com' && host !== 'player.kick.com') return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const slug = parts[0]?.toLowerCase();
  if (!slug || !/^[a-z0-9_]{2,32}$/.test(slug)) return null;
  if (['categories', 'browse', 'following', 'search', 'settings', 'video'].includes(slug)) {
    return null;
  }

  const embedUrl = `https://player.kick.com/${encodeURIComponent(slug)}`;
  try {
    const { response } = await deps.safePublicFetch(
      `https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`,
      {
        timeoutMs: 6000,
        maxRedirects: 2,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const data = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 300_000))
      ) as {
        playback_url?: string;
        user?: { username?: string; profile_pic?: string };
        livestream?: { session_title?: string; thumbnail?: { url?: string } };
      };
      const title = data.livestream?.session_title || `Kick · ${data.user?.username || slug}`;
      const thumb = data.livestream?.thumbnail?.url || data.user?.profile_pic || undefined;
      if (typeof data.playback_url === 'string' && data.playback_url) {
        const safeStream = await deps.validatePublicHttpUrl(data.playback_url);
        return {
          provider: 'Kick',
          kind: 'hls',
          streamUrl: safeStream.toString(),
          originalUrl: `https://kick.com/${slug}`,
          title,
          channelName: data.user?.username || slug,
          thumbnailUrl: thumb ? deps.resolveCandidateUrl(thumb, url.toString()) || undefined : undefined,
          proxyRecommended: false,
          fallbackEmbed: {
            kind: 'embed',
            embedUrl,
            provider: 'Kick',
            originalUrl: `https://kick.com/${slug}`,
            title,
          },
        };
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to embed
  }

  return {
    provider: 'Kick',
    kind: 'embed',
    embedUrl,
    originalUrl: `https://kick.com/${slug}`,
    title: `Kick · ${slug}`,
    channelName: slug,
  };
}

async function resolveInstagramVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (
    host !== 'instagram.com' &&
    host !== 'instagr.am' &&
    host !== 'ddinstagram.com' &&
    host !== 'threads.net' &&
    host !== 'threads.com'
  ) {
    return null;
  }

  const m = url.pathname.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,24})/);
  if (!m) return null;
  const code = m[1];
  const isReel = /\/reels?\//.test(url.pathname);
  const canonicalUrl = `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${code}/`;
  const embedUrl = `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${encodeURIComponent(code)}/embed/`;

  // Attempt direct MP4 extraction via embed HTML (works for many public posts/reels)
  for (const probeUrl of [
    `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${encodeURIComponent(code)}/embed/captioned/`,
    canonicalUrl,
  ]) {
    try {
      const { response } = await deps.safePublicFetch(probeUrl, {
        timeoutMs: 6500,
        maxRedirects: 2,
        headers: {
          'User-Agent': deps.browserUserAgent,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        continue;
      }
      const html = await deps.readResponseTextWithLimit(response, 800_000);
      const vidMatch =
        html.match(/"video_url"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
        html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i);
      const thumbMatch =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/"display_url"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i);
      const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
      const title = titleMatch?.[1]
        ? deps.decodeHtmlEntitiesPlain(titleMatch[1]).slice(0, 120)
        : `Instagram ${isReel ? 'Reel' : 'Post'} · ${code}`;
      const thumb = thumbMatch?.[1]
        ? deps.resolveCandidateUrl(unescapeJsonUrl(thumbMatch[1]), canonicalUrl) || undefined
        : undefined;

      if (vidMatch?.[1]) {
        const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(vidMatch[1]), canonicalUrl);
        if (candidate) {
          const safeStream = await deps.validatePublicHttpUrl(candidate);
          return {
            provider: host.includes('threads') ? 'Threads' : 'Instagram',
            kind: 'direct',
            streamUrl: safeStream.toString(),
            originalUrl: canonicalUrl,
            title,
            channelName: host.includes('threads') ? 'Threads' : 'Instagram',
            thumbnailUrl: thumb,
            proxyRecommended: true,
            fallbackEmbed: {
              kind: 'embed',
              embedUrl,
              provider: 'Instagram',
              originalUrl: canonicalUrl,
              title,
            },
          };
        }
      }
    } catch {
      // Try next probe or embed fallback
    }
  }

  return {
    provider: host.includes('threads') ? 'Threads' : 'Instagram',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title: `Instagram ${isReel ? 'Reel' : 'Video'} · ${code}`,
    channelName: host.includes('threads') ? 'Threads' : 'Instagram',
  };
}

async function resolveFacebookVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (
    host !== 'facebook.com' &&
    host !== 'm.facebook.com' &&
    host !== 'web.facebook.com' &&
    host !== 'fb.watch'
  ) {
    return null;
  }

  let canonicalUrl = url.toString();
  if (host === 'fb.watch' || url.pathname.includes('/share/')) {
    try {
      const { response, finalUrl } = await deps.safePublicFetch(canonicalUrl, {
        timeoutMs: 7000,
        maxRedirects: 5,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'text/html,*/*;q=0.8' },
      });
      await response.body?.cancel().catch(() => {});
      canonicalUrl = finalUrl.toString();
    } catch {
      // Proceed with original URL
    }
  }

  const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(canonicalUrl)}&show_text=false&autoplay=true`;

  try {
    const { response } = await deps.safePublicFetch(canonicalUrl, {
      timeoutMs: 7000,
      maxRedirects: 3,
      headers: {
        'User-Agent': deps.browserUserAgent,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    if (response.ok) {
      const html = await deps.readResponseTextWithLimit(response, 1_200_000);
      const vidMatch =
        html.match(/"browser_native_hd_url"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
        html.match(/"browser_native_sd_url"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
        html.match(/"playable_url_quality_hd"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
        html.match(/"playable_url"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i) ||
        html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i);
      const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
      const title = titleMatch?.[1]
        ? deps.decodeHtmlEntitiesPlain(titleMatch[1]).slice(0, 120)
        : 'Facebook Video';
      if (vidMatch?.[1]) {
        const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(vidMatch[1]), canonicalUrl);
        if (candidate) {
          const safeStream = await deps.validatePublicHttpUrl(candidate);
          return {
            provider: 'Facebook',
            kind: 'direct',
            streamUrl: safeStream.toString(),
            originalUrl: canonicalUrl,
            title,
            channelName: 'Facebook',
            proxyRecommended: true,
            fallbackEmbed: {
              kind: 'embed',
              embedUrl,
              provider: 'Facebook',
              originalUrl: canonicalUrl,
              title,
            },
          };
        }
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall back to official Facebook video plugin embed
  }

  return {
    provider: 'Facebook',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title: 'Facebook Video',
    channelName: 'Facebook',
  };
}

async function resolveImgurVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'imgur.com' && host !== 'i.imgur.com') return null;

  if (url.pathname.toLowerCase().endsWith('.gifv')) {
    const mp4Url = `https://i.imgur.com${url.pathname.replace(/\.gifv$/i, '.mp4')}`;
    const safeStream = await deps.validatePublicHttpUrl(mp4Url);
    return {
      provider: 'Imgur',
      kind: 'direct',
      streamUrl: safeStream.toString(),
      originalUrl: url.toString(),
      title: 'Imgur Video',
      channelName: 'Imgur',
      proxyRecommended: false,
    };
  }

  const singleMatch = url.pathname.match(/^\/([A-Za-z0-9]{5,12})$/);
  if (singleMatch && host === 'imgur.com') {
    const id = singleMatch[1];
    return {
      provider: 'Imgur',
      kind: 'direct',
      streamUrl: `https://i.imgur.com/${id}.mp4`,
      originalUrl: url.toString(),
      title: `Imgur · ${id}`,
      channelName: 'Imgur',
      proxyRecommended: false,
    };
  }

  return null;
}

async function resolveBitchuteVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'bitchute.com' && host !== 'old.bitchute.com' && host !== 'm.bitchute.com') {
    return null;
  }

  const idMatch = url.pathname.match(/^\/(?:video|embed)\/([A-Za-z0-9_-]{6,32})(?:\/|$)/i);
  if (!idMatch) return null;
  const videoId = idMatch[1];
  const canonicalUrl = `https://www.bitchute.com/video/${encodeURIComponent(videoId)}/`;
  const embedUrl = `https://www.bitchute.com/embed/${encodeURIComponent(videoId)}/`;

  let title = `BitChute · ${videoId}`;
  let author = 'BitChute';
  let thumb: string | undefined;
  let durationSec: number | null = null;
  let description: string | undefined;
  let directStreamUrl: string | undefined;

  // 1. Try BitChute public API for video details + direct media_url
  try {
    const [detailRes, mediaRes] = await Promise.allSettled([
      deps.safePublicFetch('https://api.bitchute.com/api/beta/video', {
        method: 'POST',
        body: JSON.stringify({ video_id: videoId }),
        timeoutMs: 5500,
        maxRedirects: 2,
        headers: {
          'User-Agent': deps.browserUserAgent,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: 'https://www.bitchute.com',
          Referer: canonicalUrl,
        },
      }),
      deps.safePublicFetch('https://api.bitchute.com/api/beta/video/media', {
        method: 'POST',
        body: JSON.stringify({ video_id: videoId }),
        timeoutMs: 5500,
        maxRedirects: 2,
        headers: {
          'User-Agent': deps.browserUserAgent,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: 'https://www.bitchute.com',
          Referer: canonicalUrl,
        },
      }),
    ]);

    if (detailRes.status === 'fulfilled' && detailRes.value.response.ok) {
      const detail = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(detailRes.value.response, 200_000))
      ) as {
        video_name?: string;
        description?: string;
        thumbnail_url?: string;
        duration?: string | number;
        channel?: { channel_name?: string };
      };
      if (detail.video_name) title = deps.decodeHtmlEntitiesPlain(detail.video_name).slice(0, 120);
      if (detail.description) description = deps.decodeHtmlEntitiesPlain(detail.description).slice(0, 300);
      if (detail.channel?.channel_name) author = deps.decodeHtmlEntitiesPlain(detail.channel.channel_name).slice(0, 80);
      if (detail.thumbnail_url) {
        thumb = deps.resolveCandidateUrl(detail.thumbnail_url, canonicalUrl) || undefined;
      }
      if (typeof detail.duration === 'number' && detail.duration > 0) {
        durationSec = Math.round(detail.duration);
      } else if (typeof detail.duration === 'string') {
        durationSec = deps.parseDurationLabelToSec(detail.duration);
      }
    } else if (detailRes.status === 'fulfilled') {
      await detailRes.value.response.body?.cancel().catch(() => {});
    }

    if (mediaRes.status === 'fulfilled' && mediaRes.value.response.ok) {
      const media = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(mediaRes.value.response, 100_000))
      ) as { media_url?: string; media_type?: string };
      if (typeof media.media_url === 'string' && media.media_url.trim()) {
        const candidate = deps.resolveCandidateUrl(media.media_url, canonicalUrl);
        if (candidate) {
          const safe = await deps.validatePublicHttpUrl(candidate);
          directStreamUrl = safe.toString();
        }
      }
    } else if (mediaRes.status === 'fulfilled') {
      await mediaRes.value.response.body?.cancel().catch(() => {});
    }
  } catch {
    // Fall through to HTML scraping + official embed fallback
  }

  // 2. Scrape watch/embed page HTML if direct stream or thumbnail is still missing
  if (!directStreamUrl || !thumb || title === `BitChute · ${videoId}`) {
    for (const pageUrl of [canonicalUrl, embedUrl]) {
      try {
        const { response } = await deps.safePublicFetch(pageUrl, {
          timeoutMs: 6000,
          maxRedirects: 3,
          headers: {
            'User-Agent': deps.browserUserAgent,
            Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          },
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          continue;
        }
        const html = await deps.readResponseTextWithLimit(response, 600_000);
        if (title === `BitChute · ${videoId}`) {
          const tMatch =
            html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<title[^>]*>([^<]{1,160})<\/title>/i);
          if (tMatch?.[1]) {
            title = deps.decodeHtmlEntitiesPlain(tMatch[1]).replace(/\s*\|\s*BitChute\s*$/i, '').slice(0, 120) || title;
          }
        }
        if (!thumb) {
          const imgMatch =
            html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<video[^>]+poster=["']([^"']+)["']/i);
          if (imgMatch?.[1]) {
            thumb = deps.resolveCandidateUrl(unescapeJsonUrl(imgMatch[1]), pageUrl) || undefined;
          }
        }
        if (!description) {
          const descMatch = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
          if (descMatch?.[1]) {
            description = deps.decodeHtmlEntitiesPlain(descMatch[1]).slice(0, 300);
          }
        }
        if (!directStreamUrl) {
          const srcMatch =
            html.match(/<source[^>]+src=["'](https?:\/\/[^"']+\.(?:mp4|webm|m3u8)[^"']*)["']/i) ||
            html.match(/["']media_url["']\s*:\s*["']((?:https?:\\?\/\\?\/)[^"']+\.(?:mp4|webm|m3u8)[^"']*)["']/i) ||
            html.match(/https?:\/\/seed\d+\.bitchute\.com\/[^"'\s<>]+\.mp4[^"'\s<>]*/i) ||
            html.match(/https?:\/\/[a-z0-9-]+\.bitchute\.com\/[^"'\s<>]+\.mp4[^"'\s<>]*/i);
          const rawCandidate = srcMatch?.[1] || srcMatch?.[0];
          if (rawCandidate) {
            const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(rawCandidate), pageUrl);
            if (candidate) {
              const safe = await deps.validatePublicHttpUrl(candidate);
              directStreamUrl = safe.toString();
            }
          }
        }
        if (directStreamUrl && thumb) break;
      } catch {
        // Continue to next page probe
      }
    }
  }

  if (directStreamUrl) {
    return {
      provider: 'BitChute',
      kind: directStreamUrl.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
      streamUrl: directStreamUrl,
      originalUrl: canonicalUrl,
      title,
      description,
      channelName: author,
      thumbnailUrl: thumb,
      durationSec,
      proxyRecommended: false,
      fallbackEmbed: {
        kind: 'embed',
        embedUrl,
        provider: 'BitChute',
        originalUrl: canonicalUrl,
        title,
      },
    };
  }

  return {
    provider: 'BitChute',
    kind: 'embed',
    embedUrl,
    originalUrl: canonicalUrl,
    title,
    description,
    channelName: author,
    thumbnailUrl: thumb,
    durationSec,
  };
}

function buildOdyseeLbryUriFromUrl(url: URL): string | null {
  let cleanPath = url.pathname;
  if (cleanPath.startsWith('/$/embed/')) {
    cleanPath = cleanPath.slice('/$/embed'.length);
  }
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length === 0 || segments[0] === '$') return null;
  try {
    const decoded = segments.map((s) => decodeURIComponent(s).replace(/:([A-Za-z0-9]+)$/, '#$1'));
    const joined = decoded.join('/');
    return joined ? `lbry://${joined}` : null;
  } catch {
    return null;
  }
}

async function resolveOdyseeVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'odysee.com' && host !== 'lbry.tv') return null;

  const safePath = url.pathname.replace(/[\r\n\t]/g, '');
  const embedPath = safePath.startsWith('/$/embed')
    ? safePath
    : `/$/embed${safePath.startsWith('/') ? '' : '/'}${safePath}`;
  const embedUrlObj = new URL(embedPath, 'https://odysee.com');
  embedUrlObj.search = '';
  embedUrlObj.hash = '';
  const fallbackEmbedUrl = embedUrlObj.toString();

  let title = 'Odysee Video';
  let channelName = 'Odysee';
  let channelUrl: string | undefined;
  let thumb: string | undefined;
  let description: string | undefined;
  let durationSec: number | null = null;
  let directStreamUrl: string | undefined;

  // 1. Try Odysee's public LBRY JSON-RPC backend (direct stream + canonical thumbnail/metadata)
  const lbryUri = buildOdyseeLbryUriFromUrl(url);
  if (lbryUri) {
    try {
      const { response } = await deps.safePublicFetch(
        'https://api.na-backend.odysee.com/api/v1/proxy?m=resolve',
        {
          method: 'POST',
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'resolve',
            params: { urls: [lbryUri] },
            id: 1,
          }),
          timeoutMs: 6500,
          maxRedirects: 2,
          headers: {
            'User-Agent': deps.browserUserAgent,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Origin: 'https://odysee.com',
            Referer: 'https://odysee.com/',
          },
        }
      );
      if (response.ok) {
        const rpc = deps.stripDangerousKeys(
          JSON.parse(await deps.readResponseTextWithLimit(response, 350_000))
        ) as {
          result?: Record<
            string,
            {
              claim_id?: string;
              name?: string;
              canonical_url?: string;
              signing_channel?: {
                name?: string;
                canonical_url?: string;
                value?: { title?: string };
              };
              value?: {
                title?: string;
                description?: string;
                thumbnail?: { url?: string };
                video?: { duration?: number };
                audio?: { duration?: number };
              };
            }
          >;
        };
        const claim = rpc.result ? Object.values(rpc.result)[0] : undefined;
        if (claim && !('error' in claim)) {
          if (claim.value?.title) {
            title = deps.decodeHtmlEntitiesPlain(claim.value.title).slice(0, 120);
          }
          if (claim.value?.description) {
            description = deps.decodeHtmlEntitiesPlain(claim.value.description).slice(0, 300);
          }
          if (claim.value?.thumbnail?.url) {
            thumb = deps.resolveCandidateUrl(claim.value.thumbnail.url, url.toString()) || undefined;
          }
          const chName = claim.signing_channel?.value?.title || claim.signing_channel?.name;
          if (chName) channelName = deps.decodeHtmlEntitiesPlain(chName).slice(0, 80);
          if (claim.signing_channel?.canonical_url) {
            channelUrl = `https://odysee.com/${claim.signing_channel.canonical_url.replace(/^lbry:\/\//, '').replace(/#/g, ':')}`;
          }
          const rawDur = claim.value?.video?.duration || claim.value?.audio?.duration;
          if (typeof rawDur === 'number' && Number.isFinite(rawDur) && rawDur > 0) {
            durationSec = Math.round(rawDur);
          }
          const getUri = claim.canonical_url || lbryUri;
          try {
            const { response: getRes } = await deps.safePublicFetch(
              'https://api.na-backend.odysee.com/api/v1/proxy?m=get',
              {
                method: 'POST',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  method: 'get',
                  params: { uri: getUri, save_file: false },
                  id: 2,
                }),
                timeoutMs: 6500,
                maxRedirects: 2,
                headers: {
                  'User-Agent': deps.browserUserAgent,
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Origin: 'https://odysee.com',
                  Referer: 'https://odysee.com/',
                },
              }
            );
            if (getRes.ok) {
              const streamRpc = deps.stripDangerousKeys(
                JSON.parse(await deps.readResponseTextWithLimit(getRes, 150_000))
              ) as { result?: { streaming_url?: string } };
              const rawStreaming = streamRpc.result?.streaming_url;
              if (typeof rawStreaming === 'string' && rawStreaming.trim()) {
                const candidate = deps.resolveCandidateUrl(rawStreaming, url.toString());
                if (candidate) {
                  const safe = await deps.validatePublicHttpUrl(candidate);
                  directStreamUrl = safe.toString();
                }
              }
            } else {
              await getRes.body?.cancel().catch(() => {});
            }
          } catch {
            // Fall through to HTML metadata / embed fallback
          }
        }
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Fall through to HTML scraping
    }
  }

  // 2. HTML fallback for og:video, JSON-LD, and uploaded thumbnail
  if (!directStreamUrl || !thumb || title === 'Odysee Video') {
    try {
      const { response } = await deps.safePublicFetch(url.toString(), {
        timeoutMs: 7000,
        maxRedirects: 3,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'text/html,*/*;q=0.8' },
      });
      if (response.ok) {
        const html = await deps.readResponseTextWithLimit(response, 600_000);
        const ld = extractJsonLdVideoFromHtml(html, url.toString(), deps);
        if (ld) {
          if (title === 'Odysee Video' && ld.title) title = ld.title;
          if (!thumb && ld.thumbnailUrl) thumb = ld.thumbnailUrl;
          if (!description && ld.description) description = ld.description;
          if (!durationSec && ld.durationSec) durationSec = ld.durationSec;
          if (!directStreamUrl && ld.streamUrl) {
            try {
              const safeLd = await deps.validatePublicHttpUrl(ld.streamUrl);
              directStreamUrl = safeLd.toString();
            } catch {
              // Continue to og:video / thumbnail metadata extraction
            }
          }
        }
        const vidMatch =
          html.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/"contentUrl"\s*:\s*"((?:https?:\\?\/\\?\/)[^"]+)"/i);
        const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
        const thumbMatch =
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
        if (title === 'Odysee Video' && titleMatch?.[1]) {
          title = deps.decodeHtmlEntitiesPlain(titleMatch[1]).slice(0, 120) || title;
        }
        if (!thumb && thumbMatch?.[1]) {
          thumb = deps.resolveCandidateUrl(unescapeJsonUrl(thumbMatch[1]), url.toString()) || undefined;
        }
        if (!directStreamUrl && vidMatch?.[1]) {
          const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(vidMatch[1]), url.toString());
          if (candidate) {
            try {
              const safeStream = await deps.validatePublicHttpUrl(candidate);
              if (
                /\.(mp4|webm|m3u8)(\?|$)/i.test(safeStream.pathname) ||
                safeStream.hostname.includes('odycdn')
              ) {
                directStreamUrl = safeStream.toString();
              } else if (isAllowedEmbedUrl(safeStream.toString())) {
                return {
                  provider: 'Odysee',
                  kind: 'embed',
                  embedUrl: safeStream.toString(),
                  originalUrl: url.toString(),
                  title,
                  description,
                  channelName,
                  channelUrl,
                  thumbnailUrl: thumb,
                  durationSec,
                };
              }
            } catch {
              // Keep extracted thumbnail/title and fall back to official embed
            }
          }
        }
      } else {
        await response.body?.cancel().catch(() => {});
      }
    } catch {
      // Fall back to embed
    }
  }

  if (directStreamUrl) {
    return {
      provider: 'Odysee',
      kind: directStreamUrl.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
      streamUrl: directStreamUrl,
      originalUrl: url.toString(),
      title,
      description,
      channelName,
      channelUrl,
      thumbnailUrl: thumb,
      durationSec,
      proxyRecommended: false,
      fallbackEmbed: isAllowedEmbedUrl(fallbackEmbedUrl)
        ? {
            kind: 'embed',
            embedUrl: fallbackEmbedUrl,
            provider: 'Odysee',
            originalUrl: url.toString(),
            title,
          }
        : undefined,
    };
  }

  if (isAllowedEmbedUrl(fallbackEmbedUrl)) {
    return {
      provider: 'Odysee',
      kind: 'embed',
      embedUrl: fallbackEmbedUrl,
      originalUrl: url.toString(),
      title,
      description,
      channelName,
      channelUrl,
      thumbnailUrl: thumb,
      durationSec,
    };
  }
  return null;
}

async function resolveLoomVideo(
  url: URL,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'loom.com') return null;
  const m = url.pathname.match(/^\/(?:share|embed)\/([A-Za-z0-9]{16,40})/);
  if (!m) return null;
  const id = m[1];
  const embedUrl = `https://www.loom.com/embed/${encodeURIComponent(id)}?autoplay=1`;
  let title = `Loom Video · ${id.slice(0, 8)}`;
  let thumb: string | undefined;
  let durationSec: number | null = null;

  try {
    const { response } = await deps.safePublicFetch(
      `https://www.loom.com/v1/oembed?url=${encodeURIComponent(`https://www.loom.com/share/${id}`)}`,
      {
        timeoutMs: 5500,
        maxRedirects: 2,
        headers: { 'User-Agent': deps.browserUserAgent, Accept: 'application/json' },
      }
    );
    if (response.ok) {
      const oe = deps.stripDangerousKeys(
        JSON.parse(await deps.readResponseTextWithLimit(response, 80_000))
      ) as { title?: string; thumbnail_url?: string; duration?: number };
      if (oe.title) title = oe.title;
      if (oe.thumbnail_url) thumb = deps.resolveCandidateUrl(oe.thumbnail_url, url.toString()) || undefined;
      if (typeof oe.duration === 'number' && oe.duration > 0) durationSec = oe.duration;
    } else {
      await response.body?.cancel().catch(() => {});
    }
  } catch {
    // Proceed with default embed metadata
  }

  return {
    provider: 'Loom',
    kind: 'embed',
    embedUrl,
    originalUrl: `https://www.loom.com/share/${id}`,
    title,
    channelName: 'Loom',
    thumbnailUrl: thumb,
    durationSec,
  };
}

async function resolveGoogleDriveVideo(
  url: URL,
  _deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'drive.google.com') return null;
  const m =
    url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{12,80})/) ||
    (url.searchParams.get('id') ? [url.searchParams.get('id')!, url.searchParams.get('id')!] : null);
  if (!m || !m[1] || !/^[A-Za-z0-9_-]{12,80}$/.test(m[1])) return null;
  const id = m[1];
  return {
    provider: 'Google Drive',
    kind: 'embed',
    embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`,
    originalUrl: `https://drive.google.com/file/d/${id}/view`,
    title: 'Google Drive Video',
    channelName: 'Google Drive',
  };
}

export async function resolveExtendedPlatformVideo(
  rawUrl: string,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | { error: string } | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const resolvers: Array<
    (u: URL, d: ResolverDeps) => Promise<UniversalResolvedMedia | { error: string } | null>
  > = [
    resolveTwitchVodOrClip,
    resolveRedditVideo,
    resolveBlueskyVideo,
    resolveDailymotionVideo,
    resolveStreamableVideo,
    resolveArchiveOrgVideo,
    resolveRumbleVideo,
    resolveBitchuteVideo,
    resolveBilibiliVideo,
    resolveKickVideo,
    resolveInstagramVideo,
    resolveFacebookVideo,
    resolveImgurVideo,
    resolveOdyseeVideo,
    resolveLoomVideo,
    resolveGoogleDriveVideo,
  ];

  for (const fn of resolvers) {
    const res = await fn(parsed, deps);
    if (res) return res;
  }
  return null;
}

/**
 * Discovers oEmbed endpoints advertised by arbitrary websites (PeerTube, WordPress, news sites, etc.)
 * and extracts embedded video iframe URLs or direct streams.
 */
export async function discoverOembedMediaFromHtml(
  html: string,
  baseUrl: string,
  deps: ResolverDeps
): Promise<UniversalResolvedMedia | null> {
  const linkMatch =
    html.match(/<link[^>]+type=["']application\/json\+oembed["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+type=["']application\/json\+oembed["']/i);
  if (!linkMatch?.[1]) return null;

  const oembedUrl = deps.resolveCandidateUrl(unescapeJsonUrl(linkMatch[1]), baseUrl);
  if (!oembedUrl) return null;

  try {
    const { response } = await deps.safePublicFetch(oembedUrl, {
      timeoutMs: 4500,
      maxRedirects: 2,
      headers: { 'User-Agent': 'VeloxMediaResolver/1.0', Accept: 'application/json' },
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const oe = deps.stripDangerousKeys(
      JSON.parse(await deps.readResponseTextWithLimit(response, 100_000))
    ) as {
      type?: string;
      title?: string;
      author_name?: string;
      provider_name?: string;
      thumbnail_url?: string;
      duration?: number;
      html?: string;
    };
    const iframeMatch = (oe.html || '').match(/<iframe[^>]+src=["']([^"']+)["']/i);
    if (iframeMatch?.[1]) {
      const iframeSrc = deps.resolveCandidateUrl(unescapeJsonUrl(iframeMatch[1]), baseUrl);
      if (iframeSrc && isAllowedEmbedUrl(iframeSrc)) {
        return {
          provider: oe.provider_name || new URL(baseUrl).hostname,
          kind: 'embed',
          embedUrl: iframeSrc,
          originalUrl: baseUrl,
          title: oe.title || new URL(baseUrl).hostname,
          channelName: oe.author_name || oe.provider_name || new URL(baseUrl).hostname,
          thumbnailUrl: oe.thumbnail_url
            ? deps.resolveCandidateUrl(oe.thumbnail_url, baseUrl) || undefined
            : undefined,
          durationSec:
            typeof oe.duration === 'number' && oe.duration > 0 ? oe.duration : null,
        };
      }
    }
  } catch {
    // Ignore oEmbed failure
  }
  return null;
}

/**
 * Extracts JSON-LD VideoObject metadata & direct contentUrl/embedUrl from arbitrary HTML pages.
 */
export function extractJsonLdVideoFromHtml(
  html: string,
  baseUrl: string,
  deps: ResolverDeps
): UniversalResolvedMedia | null {
  const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]{1,150000}?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    try {
      const rawJson = deps.stripDangerousKeys(JSON.parse(match[1].trim()));
      const stack: unknown[] = Array.isArray(rawJson) ? [...rawJson] : [rawJson];
      while (stack.length > 0) {
        const node = stack.shift();
        if (!node || typeof node !== 'object') continue;
        const obj = node as Record<string, unknown>;
        if (Array.isArray(obj['@graph'])) {
          stack.push(...obj['@graph']);
        }
        const typeVal = obj['@type'];
        const isVideo =
          typeVal === 'VideoObject' ||
          (Array.isArray(typeVal) && typeVal.includes('VideoObject'));
        if (!isVideo) continue;

        const title =
          typeof obj.name === 'string'
            ? deps.decodeHtmlEntitiesPlain(obj.name).slice(0, 120)
            : new URL(baseUrl).hostname;
        const description =
          typeof obj.description === 'string'
            ? deps.decodeHtmlEntitiesPlain(obj.description).slice(0, 300)
            : undefined;
        const thumbRaw = Array.isArray(obj.thumbnailUrl)
          ? obj.thumbnailUrl[0]
          : obj.thumbnailUrl;
        const thumbnailUrl =
          typeof thumbRaw === 'string'
            ? deps.resolveCandidateUrl(thumbRaw, baseUrl) || undefined
            : undefined;
        const durationSec = parseIsoDurationSec(
          typeof obj.duration === 'string' ? obj.duration : undefined
        );

        if (typeof obj.contentUrl === 'string' && obj.contentUrl.trim()) {
          const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(obj.contentUrl), baseUrl);
          if (candidate && /\.(mp4|webm|mov|m4v|ogv|m3u8)(\?|$)/i.test(candidate)) {
            return {
              provider: new URL(baseUrl).hostname.replace(/^www\./, ''),
              kind: candidate.toLowerCase().includes('.m3u8') ? 'hls' : 'direct',
              streamUrl: candidate,
              originalUrl: baseUrl,
              title,
              description,
              thumbnailUrl,
              durationSec,
            };
          }
        }
        if (typeof obj.embedUrl === 'string' && obj.embedUrl.trim()) {
          const candidate = deps.resolveCandidateUrl(unescapeJsonUrl(obj.embedUrl), baseUrl);
          if (candidate && isAllowedEmbedUrl(candidate)) {
            return {
              provider: new URL(candidate).hostname.replace(/^www\./, ''),
              kind: 'embed',
              embedUrl: candidate,
              originalUrl: baseUrl,
              title,
              description,
              thumbnailUrl,
              durationSec,
            };
          }
        }
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }
  return null;
}
