import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  QueueItem,
  UpNextVideoItem,
  YouTubeChannelProfile,
  YouTubePlaylistSummary,
  YouTubeRatingValue,
  YouTubeVideoEngagement,
} from '../types';

export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube'] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of YOUTUBE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  include_granted_scopes: 'true',
  prompt: 'select_account',
});

let isSigningIn = false;
// Keep OAuth access tokens strictly in memory (never in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;

export class YouTubeAuthExpiredError extends Error {
  constructor(message = 'Your Google YouTube session expired. Sign in again to continue syncing.') {
    super(message);
    this.name = 'YouTubeAuthExpiredError';
  }
}

export function initYouTubeAuth(
  onAuthSuccess: (user: User, token: string) => void,
  onSignedOut: () => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onSignedOut();
    }
  });
}

export async function signInWithYouTube(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in completed, but no YouTube access token was returned.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutYouTube(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function clearCachedYouTubeToken(): void {
  cachedAccessToken = null;
}

export function getCachedYouTubeToken(): string | null {
  return cachedAccessToken;
}

async function youtubeApiFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new YouTubeAuthExpiredError();
  }

  const rawText = await res.text();
  if (res.status === 204 || !rawText.trim()) {
    if (!res.ok) {
      throw new Error(`YouTube API request failed (${res.status}).`);
    }
    return undefined as T;
  }

  const data = JSON.parse(rawText) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data.error?.message || `YouTube API request failed (${res.status}).`);
  }
  return data;
}

interface YTChannelsResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      customUrl?: string;
      thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
    };
    contentDetails?: {
      relatedPlaylists?: {
        likes?: string;
      };
    };
  }>;
}

interface YTPlaylistsResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
    };
    contentDetails?: {
      itemCount?: number;
    };
    status?: {
      privacyStatus?: string;
    };
  }>;
}

interface YTPlaylistItemsResponse {
  items?: Array<{
    snippet?: {
      title?: string;
      resourceId?: { videoId?: string };
      videoOwnerChannelTitle?: string;
    };
    contentDetails?: {
      videoId?: string;
    };
  }>;
}

export async function fetchMyYouTubeChannel(
  accessToken: string
): Promise<YouTubeChannelProfile | null> {
  const data = await youtubeApiFetch<YTChannelsResponse>(
    'channels?part=snippet,contentDetails&mine=true',
    accessToken
  );
  const channel = data.items?.[0];
  if (!channel) return null;
  return {
    id: channel.id,
    title: channel.snippet?.title || 'YouTube Channel',
    customUrl: channel.snippet?.customUrl,
    thumbnailUrl:
      channel.snippet?.thumbnails?.medium?.url || channel.snippet?.thumbnails?.default?.url,
    likesPlaylistId: channel.contentDetails?.relatedPlaylists?.likes || undefined,
  };
}

export async function fetchMyYouTubePlaylists(
  accessToken: string,
  likesPlaylistId?: string
): Promise<YouTubePlaylistSummary[]> {
  const data = await youtubeApiFetch<YTPlaylistsResponse>(
    'playlists?part=snippet,contentDetails,status&mine=true&maxResults=25',
    accessToken
  );

  const playlists: YouTubePlaylistSummary[] = (data.items || []).map((pl) => ({
    id: pl.id,
    title: pl.snippet?.title || 'Untitled Playlist',
    itemCount: pl.contentDetails?.itemCount ?? 0,
    privacyStatus: pl.status?.privacyStatus,
    thumbnailUrl: pl.snippet?.thumbnails?.medium?.url || pl.snippet?.thumbnails?.default?.url,
  }));

  if (likesPlaylistId && !playlists.some((p) => p.id === likesPlaylistId)) {
    playlists.unshift({
      id: likesPlaylistId,
      title: 'Liked Videos',
      itemCount: 0,
      privacyStatus: 'private',
      isLikes: true,
    });
  }

  return playlists;
}

export async function fetchYouTubePlaylistVideos(
  accessToken: string,
  playlistId: string,
  maxResults = 25
): Promise<QueueItem[]> {
  const params = new URLSearchParams({
    part: 'snippet,contentDetails',
    playlistId,
    maxResults: String(maxResults),
  });
  const data = await youtubeApiFetch<YTPlaylistItemsResponse>(
    `playlistItems?${params.toString()}`,
    accessToken
  );

  const now = Date.now();
  const items: QueueItem[] = [];
  for (const [idx, entry] of (data.items || []).entries()) {
    const videoId = entry.contentDetails?.videoId || entry.snippet?.resourceId?.videoId;
    const title = entry.snippet?.title;
    if (!videoId || title === 'Deleted video' || title === 'Private video') continue;
    items.push({
      id: `q-yt-${now}-${idx}-${videoId}`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title: title || `YouTube · ${videoId}`,
      hostname: 'youtube.com',
      sourceKind: 'YouTube',
      addedAt: now + idx,
    });
  }
  return items;
}

export const VELOX_HISTORY_PLAYLIST_TITLE = 'Velox Watch History';

export async function findOrCreateVeloxHistoryPlaylist(
  accessToken: string
): Promise<YouTubePlaylistSummary> {
  const existing = await fetchMyYouTubePlaylists(accessToken);
  const match = existing.find(
    (p) => p.title.toLowerCase() === VELOX_HISTORY_PLAYLIST_TITLE.toLowerCase()
  );
  if (match) return match;

  const created = await youtubeApiFetch<{
    id: string;
    snippet?: { title?: string };
    status?: { privacyStatus?: string };
  }>('playlists?part=snippet,status', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      snippet: {
        title: VELOX_HISTORY_PLAYLIST_TITLE,
        description: 'Videos watched through the Velox high-speed player.',
      },
      status: {
        privacyStatus: 'private',
      },
    }),
  });

  return {
    id: created.id,
    title: created.snippet?.title || VELOX_HISTORY_PLAYLIST_TITLE,
    itemCount: 0,
    privacyStatus: created.status?.privacyStatus || 'private',
  };
}

export async function recordVideoToYouTubePlaylist(
  accessToken: string,
  playlistId: string,
  videoId: string
): Promise<void> {
  await youtubeApiFetch('playlistItems?part=snippet', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      snippet: {
        playlistId,
        resourceId: {
          kind: 'youtube#video',
          videoId,
        },
      },
    }),
  });
}

export function parseIsoDurationToClock(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return '';
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  if (hours === 0 && mins === 0 && secs === 0) return '';
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface YTSubscriptionsResponse {
  items?: Array<{
    snippet?: {
      title?: string;
      resourceId?: { channelId?: string };
    };
  }>;
}

interface YTChannelsUploadsResponse {
  items?: Array<{
    id: string;
    contentDetails?: {
      relatedPlaylists?: {
        uploads?: string;
      };
    };
  }>;
}

interface YTVideosListResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      thumbnails?: {
        medium?: { url?: string };
        high?: { url?: string };
        default?: { url?: string };
      };
    };
    contentDetails?: {
      duration?: string;
    };
    status?: {
      embeddable?: boolean;
    };
  }>;
}

export async function fetchYouTubeUpNextFeed(
  accessToken: string,
  options?: {
    excludeVideoId?: string | null;
    excludeIds?: string[];
    filter?: 'all' | 'subscriptions' | 'account';
  }
): Promise<UpNextVideoItem[]> {
  const filter = options?.filter || 'all';
  const excluded = new Set<string>(options?.excludeIds || []);
  if (options?.excludeVideoId) excluded.add(options.excludeVideoId);

  const candidates = new Map<
    string,
    {
      videoId: string;
      title: string;
      channelTitle: string;
      thumbnailUrl?: string;
      publishedAt?: string;
      source: 'subscription' | 'liked' | 'playlist';
    }
  >();

  // 1. Draw fresh uploads from the user's subscribed YouTube channels
  if (filter === 'all' || filter === 'subscriptions') {
    const subsData = await youtubeApiFetch<YTSubscriptionsResponse>(
      'subscriptions?part=snippet&mine=true&order=relevance&maxResults=12',
      accessToken
    );
    const channelIds = (subsData.items || [])
      .map((s) => s.snippet?.resourceId?.channelId)
      .filter((id): id is string => Boolean(id));

    if (channelIds.length > 0) {
      const chParams = new URLSearchParams({
        part: 'contentDetails',
        id: channelIds.slice(0, 12).join(','),
        maxResults: '12',
      });
      const chData = await youtubeApiFetch<YTChannelsUploadsResponse>(
        `channels?${chParams.toString()}`,
        accessToken
      );

      const uploadPlaylistIds = (chData.items || [])
        .map((c) => c.contentDetails?.relatedPlaylists?.uploads)
        .filter((pid): pid is string => Boolean(pid))
        .slice(0, 6);

      const playlistResults = await Promise.allSettled(
        uploadPlaylistIds.map((playlistId) =>
          youtubeApiFetch<{
            items?: Array<{
              snippet?: {
                title?: string;
                channelTitle?: string;
                publishedAt?: string;
                thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
                resourceId?: { videoId?: string };
              };
              contentDetails?: { videoId?: string; videoPublishedAt?: string };
            }>;
          }>(
            `playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=3`,
            accessToken
          )
        )
      );

      for (const result of playlistResults) {
        if (result.status !== 'fulfilled') continue;
        for (const entry of result.value.items || []) {
          const vid = entry.contentDetails?.videoId || entry.snippet?.resourceId?.videoId;
          const title = entry.snippet?.title;
          if (!vid || excluded.has(vid) || title === 'Deleted video' || title === 'Private video') {
            continue;
          }
          if (!candidates.has(vid)) {
            candidates.set(vid, {
              videoId: vid,
              title: title || `YouTube · ${vid}`,
              channelTitle: entry.snippet?.channelTitle || 'Subscribed Channel',
              thumbnailUrl:
                entry.snippet?.thumbnails?.medium?.url || entry.snippet?.thumbnails?.default?.url,
              publishedAt: entry.contentDetails?.videoPublishedAt || entry.snippet?.publishedAt,
              source: 'subscription',
            });
          }
        }
      }
    }
  }

  // 2. Draw from the user's liked videos feed (when filter includes account or subscriptions are empty)
  const likedItems: UpNextVideoItem[] = [];
  if (filter === 'all' || filter === 'account' || candidates.size === 0) {
    try {
      const likesData = await youtubeApiFetch<YTVideosListResponse>(
        'videos?part=snippet,contentDetails,status&myRating=like&maxResults=12',
        accessToken
      );
      for (const item of likesData.items || []) {
        if (item.status?.embeddable === false) continue;
        if (!item.id || excluded.has(item.id)) continue;
        const durationLabel = parseIsoDurationToClock(item.contentDetails?.duration);
        likedItems.push({
          videoId: item.id,
          url: `https://www.youtube.com/watch?v=${item.id}`,
          title: item.snippet?.title || `YouTube · ${item.id}`,
          channelTitle: item.snippet?.channelTitle || 'YouTube',
          thumbnailUrl:
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.default?.url,
          durationLabel: durationLabel || undefined,
          publishedAt: item.snippet?.publishedAt,
          source: 'liked',
        });
      }
    } catch (err) {
      if (err instanceof YouTubeAuthExpiredError) throw err;
    }
  }

  // Enrich subscription candidates with duration + embeddable filter in a single batch videos.list call
  const subIds = Array.from(candidates.keys()).slice(0, 20);
  const subResults: UpNextVideoItem[] = [];
  if (subIds.length > 0) {
    const vParams = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      id: subIds.join(','),
      maxResults: '20',
    });
    const details = await youtubeApiFetch<YTVideosListResponse>(
      `videos?${vParams.toString()}`,
      accessToken
    );
    for (const v of details.items || []) {
      if (v.status?.embeddable === false) continue;
      const base = candidates.get(v.id);
      if (!base) continue;
      subResults.push({
        videoId: v.id,
        url: `https://www.youtube.com/watch?v=${v.id}`,
        title: v.snippet?.title || base.title,
        channelTitle: v.snippet?.channelTitle || base.channelTitle,
        thumbnailUrl:
          v.snippet?.thumbnails?.medium?.url ||
          v.snippet?.thumbnails?.default?.url ||
          base.thumbnailUrl,
        durationLabel: parseIsoDurationToClock(v.contentDetails?.duration) || undefined,
        publishedAt: v.snippet?.publishedAt || base.publishedAt,
        source: 'subscription',
      });
    }
    subResults.sort((a, b) => {
      const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tb - ta;
    });
  }

  if (filter === 'subscriptions') {
    return subResults.slice(0, 16);
  }
  if (filter === 'account') {
    return likedItems.slice(0, 16);
  }

  // Merge subscription uploads first, followed by non-duplicate liked feed videos
  const seen = new Set(subResults.map((s) => s.videoId));
  const merged = [...subResults];
  for (const item of likedItems) {
    if (!seen.has(item.videoId)) {
      seen.add(item.videoId);
      merged.push(item);
    }
  }
  return merged.slice(0, 18);
}

export function computeLikeDislikeRatio(
  likes: number,
  dislikes: number
): { likePercent: number; dislikePercent: number; total: number } {
  const safeLikes = Number.isFinite(likes) ? Math.max(0, Math.round(likes)) : 0;
  const safeDislikes = Number.isFinite(dislikes) ? Math.max(0, Math.round(dislikes)) : 0;
  const total = safeLikes + safeDislikes;
  if (total === 0) {
    return { likePercent: 0, dislikePercent: 0, total: 0 };
  }
  const likePercent = Math.round((safeLikes / total) * 1000) / 10;
  const dislikePercent = Math.round((100 - likePercent) * 10) / 10;
  return { likePercent, dislikePercent, total };
}

export async function fetchYouTubeVideoEngagement(
  videoId: string,
  accessToken?: string | null
): Promise<YouTubeVideoEngagement> {
  let likes = 0;
  let dislikes = 0;
  let dislikeSource: 'ryd' | 'unavailable' = 'unavailable';
  let userRating: YouTubeRatingValue = 'none';

  const rydPromise = fetch(
    `https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`
  )
    .then(async (res) => {
      if (!res.ok) return null;
      return (await res.json()) as { likes?: number; dislikes?: number };
    })
    .catch(() => null);

  const statsPromise = accessToken
    ? youtubeApiFetch<{
        items?: Array<{ statistics?: { likeCount?: string } }>;
      }>(`videos?part=statistics&id=${encodeURIComponent(videoId)}`, accessToken)
    : Promise.resolve(null);

  const ratingPromise = accessToken
    ? youtubeApiFetch<{
        items?: Array<{ rating?: string }>;
      }>(`videos/getRating?id=${encodeURIComponent(videoId)}`, accessToken)
    : Promise.resolve(null);

  const [rydData, statsData, ratingData] = await Promise.all([
    rydPromise,
    statsPromise,
    ratingPromise,
  ]);

  if (rydData) {
    if (typeof rydData.likes === 'number' && rydData.likes >= 0) {
      likes = Math.round(rydData.likes);
    }
    if (typeof rydData.dislikes === 'number' && rydData.dislikes >= 0) {
      dislikes = Math.round(rydData.dislikes);
      dislikeSource = 'ryd';
    }
  }

  const officialLikeStr = statsData?.items?.[0]?.statistics?.likeCount;
  if (officialLikeStr !== undefined) {
    const parsedLikes = Number(officialLikeStr);
    if (Number.isFinite(parsedLikes) && parsedLikes >= 0) {
      likes = Math.round(parsedLikes);
    }
  }

  const rawRating = ratingData?.items?.[0]?.rating;
  if (rawRating === 'like' || rawRating === 'dislike' || rawRating === 'none') {
    userRating = rawRating;
  }

  return {
    videoId,
    likes,
    dislikes,
    dislikeSource,
    userRating,
  };
}

export async function rateYouTubeVideo(
  accessToken: string,
  videoId: string,
  rating: YouTubeRatingValue
): Promise<void> {
  const params = new URLSearchParams({
    id: videoId,
    rating,
  });
  await youtubeApiFetch<void>(`videos/rate?${params.toString()}`, accessToken, {
    method: 'POST',
  });
}

