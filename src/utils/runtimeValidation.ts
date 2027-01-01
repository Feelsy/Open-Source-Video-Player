import { z } from 'zod';
import { guardedSetStorageItem } from './storageGuard';
import type {
  AdBlockConfig,
  AdBlockStats,
  BookmarkCollection,
  InjectorConfig,
  QueueItem,
  SiteRule,
  SpeedPreset,
  VideoQualityTier,
  WatchHistoryEntry,
} from '../types.ts';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export function hasControlChars(value: string): boolean {
  return CONTROL_CHAR_RE.test(value);
}

/**
 * Recursively strips prototype-pollution keys and limits JSON nesting depth.
 */
export function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => stripDangerousKeys(entry, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    out[key] = stripDangerousKeys(val, depth + 1);
  }
  return out;
}

export function safeJsonParse<T>(
  raw: string,
  schema?: z.ZodType<T>,
  maxBytes = 512_000
): T | null {
  if (typeof raw !== 'string' || !raw || raw.length > maxBytes) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    const cleaned = stripDangerousKeys(parsed);
    if (!schema) {
      return cleaned as T;
    }
    const result = schema.safeParse(cleaned);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function loadValidatedStorage<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
  maxBytes = 512_000
): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = safeJsonParse(raw, schema, maxBytes);
    return parsed !== null ? parsed : fallback;
  } catch {
    return fallback;
  }
}

type StorageFailureReporter = (key: string, err: unknown) => void;
let storageFailureReporter: StorageFailureReporter | null = null;

export function setStorageFailureReporter(reporter: StorageFailureReporter | null): void {
  storageFailureReporter = reporter;
}

export function safeSetStorageItem(key: string, value: string): boolean {
  return guardedSetStorageItem(key, value, (failedKey, err) => {
    storageFailureReporter?.(failedKey, err);
  });
}

export function sanitizePlainText(value: unknown, maxLength = 200): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeFileName(value: unknown, fallback = 'velox-export'): string {
  const base = sanitizePlainText(value, 96)
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
  return base || fallback;
}

export function parseSafeHttpUrl(
  rawUrl: string,
  options?: { enforceHttps?: boolean; maxLength?: number }
): URL | null {
  if (typeof rawUrl !== 'string') return null;
  const maxLength = options?.maxLength ?? 2048;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > maxLength || hasControlChars(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const allowedProtocols = options?.enforceHttps
    ? parsed.protocol === 'https:'
    : parsed.protocol === 'http:' || parsed.protocol === 'https:';

  if (!allowedProtocols) {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  return parsed;
}

export function isSafeHttpUrl(
  rawUrl: string,
  options?: { enforceHttps?: boolean; maxLength?: number }
): boolean {
  return parseSafeHttpUrl(rawUrl, options) !== null;
}

/**
 * Validates media/thumbnail image URLs rendered in <img> or <video> tags.
 * Explicitly blocks javascript:, vbscript:, data:text/html, and data:image/svg+xml.
 */
export function sanitizeSafeMediaSrc(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4_500_000 || hasControlChars(trimmed)) {
    return undefined;
  }

  if (trimmed.startsWith('blob:')) {
    return trimmed;
  }

  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  const httpUrl = parseSafeHttpUrl(trimmed, { maxLength: 2048 });
  return httpUrl ? httpUrl.toString() : undefined;
}

// ============================================================================
// API & PostMessage Boundary Schemas
// ============================================================================

export const YouTubeId11Schema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{11}$/, 'Invalid YouTube video ID.');

export const ApiUrlPayloadSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Provide a valid HTTP or HTTPS link.')
    .max(2048, 'URL exceeds maximum length.')
    .refine((val) => !hasControlChars(val), 'URL contains invalid control characters.'),
});

export const ApiYouTubeChaptersQuerySchema = z.object({
  videoId: YouTubeId11Schema,
});

export const ApiYouTubeTranscriptQuerySchema = z.object({
  videoId: YouTubeId11Schema,
  lang: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,20}$/, 'Invalid language code.')
    .optional(),
});

export const ApiAiTranscriptUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Provide a valid HTTP or HTTPS media link.')
    .max(2048, 'URL exceeds maximum length.')
    .refine((val) => !hasControlChars(val), 'URL contains invalid control characters.'),
  title: z.string().trim().max(200).optional(),
});

export const ApiVideoDetailsQuerySchema = z.object({
  videoId: YouTubeId11Schema.optional(),
  url: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((val) => !hasControlChars(val), 'URL contains invalid control characters.')
    .optional(),
});

export const ApiLiveChatQuerySchema = z.object({
  videoId: YouTubeId11Schema.optional(),
  channel: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,25}$/, 'Invalid channel handle.')
    .optional(),
  url: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((val) => !hasControlChars(val), 'URL contains invalid control characters.')
    .optional(),
  continuation: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((val) => !hasControlChars(val), 'Invalid continuation token.')
    .optional(),
  apiKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{20,80}$/, 'Invalid client key format.')
    .optional(),
  clientVersion: z
    .string()
    .trim()
    .regex(/^[0-9.]{3,24}$/, 'Invalid client version format.')
    .optional(),
  embedDomain: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9.-]{1,120}$/, 'Invalid embed domain.')
    .optional(),
});

export const LocalShareCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^VX-[A-Z0-9]{4,8}$/, 'Invalid share code format.');

export const LocalShareCreatePayloadSchema = z.object({
  title: z.string().trim().min(1).max(200),
  sourceKind: z.enum(['youtube', 'vimeo', 'hls', 'url', 'file', 'sample']),
  sourceUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((val) => val === '' || isSafeHttpUrl(val), 'Invalid stream URL.')
    .optional(),
  videoId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{4,24}$/)
    .optional(),
  channelName: z.string().trim().max(120).optional(),
  thumbnailUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((val) => val === '' || sanitizeSafeMediaSrc(val) !== undefined, 'Invalid thumbnail URL.')
    .optional(),
  descriptionSnippet: z.string().max(800).optional(),
  durationSec: z.number().finite().min(0).max(864000).optional(),
  resumeSec: z.number().finite().min(0).max(864000),
  playbackSpeed: z.number().finite().min(0.25).max(20),
  audioOnlyMode: z.boolean().optional(),
  monoAudioEnabled: z.boolean().optional(),
  loudnessNormalizeEnabled: z.boolean().optional(),
  includeHostLink: z.boolean(),
  hostWebsiteUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((val) => val === '' || isSafeHttpUrl(val), 'Invalid host URL.')
    .optional(),
  note: z.string().trim().max(320).optional(),
});

export const LocalShareBundleFileSchema = z.object({
  version: z.literal(1),
  shareCode: z.string().max(24).optional(),
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  sourceKind: z.enum(['youtube', 'vimeo', 'hls', 'url', 'file', 'sample']),
  sourceUrl: z
    .string()
    .max(2048)
    .refine((val) => val === '' || isSafeHttpUrl(val))
    .optional(),
  videoId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{4,24}$/)
    .optional(),
  channelName: z.string().max(120).optional(),
  thumbnailUrl: z
    .string()
    .max(2048)
    .refine((val) => val === '' || sanitizeSafeMediaSrc(val) !== undefined)
    .optional(),
  descriptionSnippet: z.string().max(800).optional(),
  durationSec: z.number().finite().min(0).max(864000).optional(),
  resumeSec: z.number().finite().min(0).max(864000),
  playbackSpeed: z.number().finite().min(0.25).max(20),
  audioOnlyMode: z.boolean().optional(),
  monoAudioEnabled: z.boolean().optional(),
  loudnessNormalizeEnabled: z.boolean().optional(),
  includeHostLink: z.boolean(),
  hostWebsiteUrl: z
    .string()
    .max(2048)
    .refine((val) => val === '' || isSafeHttpUrl(val))
    .optional(),
  embeddedMediaDataUrl: z
    .string()
    .max(20_000_000)
    .refine((val) => /^data:(video|audio)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(val))
    .optional(),
  embeddedMimeType: z.string().max(100).optional(),
  note: z.string().max(320).optional(),
  senderName: z.string().max(120).optional(),
  fileName: z.string().max(160).optional(),
  approvalStatus: z.enum(['pending', 'accepted']).optional(),
  createdAt: z.number().finite().nonnegative(),
});

export const LocalShareInboxArraySchema = z.array(LocalShareBundleFileSchema).max(60);

export const VimeoPostMessageSchema = z.object({
  event: z.enum(['ready', 'play', 'pause', 'finish', 'playProgress', 'progress']).optional(),
  data: z
    .object({
      seconds: z.number().finite().min(0).max(864000).optional(),
      duration: z.number().finite().min(0).max(864000).optional(),
      percent: z.number().finite().min(0).max(1).optional(),
    })
    .optional(),
});

// ============================================================================
// Client State & Persisted Storage Schemas
// ============================================================================

const SafeHttpUrlStringSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((val) => isSafeHttpUrl(val));

export const SpeedPresetSchema: z.ZodType<SpeedPreset> = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(24),
  speed: z.number().finite().min(0.1).max(20),
});

export const SpeedPresetsArraySchema = z.array(SpeedPresetSchema).max(40);

export const SiteRuleSchema: z.ZodType<SiteRule> = z.object({
  id: z.string().min(1).max(64),
  domain: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(120),
  defaultSpeed: z.number().finite().min(0.25).max(20),
  preservePitch: z.boolean(),
  antiResetGuard: z.boolean(),
  hybridFrameBridge: z.boolean(),
  vocalCompressor: z.boolean(),
  enabled: z.boolean(),
});

export const SiteRulesArraySchema = z.array(SiteRuleSchema).max(100);

const BrowserLaunchProfileSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  platform: z.string().max(120),
  launchSpeed: z.number().finite().min(0.25).max(20),
});

export const InjectorConfigSchema: z.ZodType<InjectorConfig> = z.object({
  maxSpeed: z.number().finite().min(4).max(20),
  defaultSpeed: z.number().finite().min(0.25).max(20),
  preservePitch: z.boolean(),
  antiResetGuard: z.boolean(),
  vocalCompressor: z.boolean(),
  autoPictureInPicture: z.boolean(),
  sponsorBlockEnabled: z.boolean().optional(),
  blockVideoAds: z.boolean().optional(),
  hudPosition: z.enum(['bottom-right', 'bottom-left', 'top-right']),
  selectedTargetId: z.string().max(64).optional(),
  appLaunchSpeeds: z.array(BrowserLaunchProfileSchema).max(30).optional(),
});

export const QueueItemSchema: z.ZodType<QueueItem> = z.object({
  id: z.string().min(1).max(120),
  url: SafeHttpUrlStringSchema,
  title: z.string().max(200),
  hostname: z.string().max(160),
  sourceKind: z.enum([
    'YouTube',
    'Vimeo',
    'Twitch',
    'X',
    'TikTok',
    'Telegram',
    'Reddit',
    'Bluesky',
    'Dailymotion',
    'Streamable',
    'Instagram',
    'Facebook',
    'Archive',
    'Kick',
    'Bilibili',
    'Rumble',
    'BitChute',
    'Odysee',
    'Loom',
    'Imgur',
    'Drive',
    'HLS',
    'Direct',
    'Webpage',
  ]),
  addedAt: z.number().finite().nonnegative(),
  thumbnailUrl: z
    .string()
    .max(2048)
    .refine((val) => sanitizeSafeMediaSrc(val) !== undefined)
    .optional(),
  channelTitle: z.string().max(120).optional(),
  durationLabel: z.string().max(32).optional(),
  durationSec: z.number().finite().min(0).max(864000).optional(),
});

export const QueueItemsArraySchema = z.array(QueueItemSchema).max(300);

export const BookmarkCollectionSchema: z.ZodType<BookmarkCollection> = z.object({
  id: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(120),
  items: z.array(QueueItemSchema).max(300),
  createdAt: z.number().finite().nonnegative(),
});

export const BookmarkCollectionsArraySchema = z.array(BookmarkCollectionSchema).max(100);

export const RecentLinkSchema = z.object({
  url: SafeHttpUrlStringSchema,
  label: z.string().max(200),
});

export const RecentLinksArraySchema = z.array(RecentLinkSchema).max(40);

export const WatchHistoryEntrySchema: z.ZodType<WatchHistoryEntry> = z.object({
  id: z.string().min(1).max(240),
  sourceKind: z.enum(['youtube', 'vimeo', 'hls', 'url', 'file']),
  title: z.string().max(240),
  url: SafeHttpUrlStringSchema.optional(),
  videoId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{2,64}$/)
    .optional(),
  hostname: z.string().max(160).optional(),
  thumbnailUrl: z
    .string()
    .max(50_000)
    .refine((val) => {
      const trimmed = val.trim();
      if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
        return trimmed.length <= 50_000;
      }
      return trimmed.length <= 2048 && parseSafeHttpUrl(trimmed, { maxLength: 2048 }) !== null;
    })
    .optional(),
  watchedAt: z.number().finite().nonnegative(),
  lastPositionSec: z.number().finite().min(0).max(864000),
  durationSec: z.number().finite().min(0).max(864000),
  playbackSpeed: z.number().finite().min(0.1).max(20),
  watchCount: z.number().finite().int().min(1).max(1_000_000),
  completed: z.boolean().optional(),
});

export const WatchHistoryArraySchema = z.array(WatchHistoryEntrySchema).max(120);

export const AdBlockConfigSchema: z.ZodType<AdBlockConfig> = z.object({
  sponsorBlockEnabled: z.boolean(),
  sponsorCategories: z
    .array(
      z.enum([
        'sponsor',
        'selfpromo',
        'interaction',
        'intro',
        'outro',
        'preview',
        'filler',
        'music_offtopic',
      ])
    )
    .max(12),
  autoSkipSponsors: z.boolean(),
  blockVideoAds: z.boolean(),
  filterHlsAds: z.boolean(),
  stripTrackingParams: z.boolean(),
});

export const AdBlockStatsSchema: z.ZodType<AdBlockStats> = z.object({
  segmentsSkipped: z.number().finite().min(0),
  timeSavedSec: z.number().finite().min(0),
  trackersStripped: z.number().finite().min(0),
  adsBlocked: z.number().finite().min(0),
});

export const OfflineQueueSchema = z.array(z.string().trim().min(1).max(160)).max(250);

const VideoQualityTierSchema: z.ZodType<VideoQualityTier> = z.enum([
  'auto',
  '144',
  '240',
  '360',
  '480',
  '720',
  '1080',
  '1440',
  '2160',
]);

export const VideoQualityTierValueSchema = VideoQualityTierSchema;

export const KeyboardShortcutMapSchema = z.object({
  playPause: z.string().max(40),
  speedUp: z.string().max(40),
  speedDown: z.string().max(40),
  resetSpeed: z.string().max(40),
  seekBack: z.string().max(40),
  seekForward: z.string().max(40),
  muteToggle: z.string().max(40),
  pipToggle: z.string().max(40),
  loopToggle: z.string().max(40),
  screenshot: z.string().max(40),
  nextVideo: z.string().max(40),
  prevVideo: z.string().max(40),
});

export const VeloxSettingsSchema = z.object({
  animatedThumbnails: z.boolean().optional(),
  scrubberPreviewsEnabled: z.boolean().optional(),
  linkPreviewsEnabled: z.boolean().optional(),
  autoLoadYouTubeChapters: z.boolean().optional(),
  allowAutoGeneratedChapters: z.boolean().optional(),
  showChaptersPanel: z.boolean().optional(),
  chaptersPanelHeight: z.number().finite().min(150).max(560).optional(),
  hideAiContent: z.boolean().optional(),
  aiHideThreshold: z.number().finite().min(20).max(90).optional(),
  hiddenAiChannels: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
  dataSaverEnabled: z.boolean().optional(),
  dataSaverMaxQuality: z.enum(['144', '240', '360', '480']).optional(),
  bufferingPreset: z.enum(['low-data', 'balanced', 'smooth-20x', 'max-preload']).optional(),
  keyboardShortcutsEnabled: z.boolean().optional(),
  keyboardShortcuts: KeyboardShortcutMapSchema.partial().optional(),
  strictHttpsOnly: z.boolean().optional(),
  skipStepSeconds: z.union([z.literal(5), z.literal(10)]).optional(),
  autoResumePlayback: z.boolean().optional(),
  audioOnlyMode: z.boolean().optional(),
  monoAudioEnabled: z.boolean().optional(),
  loudnessNormalizeEnabled: z.boolean().optional(),
  showYouTubeEndScreens: z.boolean().optional(),
  showEndScreenRecommendations: z.boolean().optional(),
  hideEndScreenRecommendations: z.boolean().optional(),
  showUpNextBeforeEnd: z.boolean().optional(),
  autoplayCountdownSec: z.number().finite().min(3).max(15).optional(),
  controlsAutoHideSec: z.union([z.literal(0), z.literal(2), z.literal(3), z.literal(5)]).optional(),
  videoClarityPreset: z.enum(['standard', 'crisp', 'brighten', 'cinema']).optional(),
  videoBrightness: z.number().finite().min(70).max(140).optional(),
  videoContrast: z.number().finite().min(70).max(140).optional(),
  theaterModeEnabled: z.boolean().optional(),
  videoSaturation: z.number().finite().min(0).max(200).optional(),
  videoGamma: z.number().finite().min(0.5).max(2.2).optional(),
  videoAspectCrop: z.enum(['none', '16:9', '4:3', '21:9', '1:1', '9:16']).optional(),
  repeatVideoEnabled: z.boolean().optional(),
  frameStepFps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional(),
  pluginChromiumEnabled: z.boolean().optional(),
  pluginFirefoxAmoEnabled: z.boolean().optional(),
  pluginUserscriptBridgeEnabled: z.boolean().optional(),
  trustedExtensions: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120),
        name: z.string().trim().min(1).max(120),
        store: z.enum(['chrome', 'edge', 'firefox', 'userscript']),
        url: z.string().trim().min(1).max(1024),
        enabled: z.boolean(),
      })
    )
    .max(50)
    .optional(),
  backgroundTabThrottleEnabled: z.boolean().optional(),
  backgroundTabMode: z.enum(['drop-video', 'pause-all', 'off']).optional(),
  ambilightEnabled: z.boolean().optional(),
  ambilightBlurPx: z.number().finite().min(12).max(96).optional(),
  ambilightBrightness: z.number().finite().min(40).max(180).optional(),
  ambilightSaturation: z.number().finite().min(50).max(250).optional(),
  pipControlIds: z
    .array(
      z.enum([
        'play-pause',
        'rewind-10',
        'forward-10',
        'prev-track',
        'next-track',
        'mute',
        'subtitles',
        'speed-cycle',
      ])
    )
    .min(2)
    .max(4)
    .optional(),
  pipCornerSnap: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left']).optional(),
  lowLatencyLiveEnabled: z.boolean().optional(),
  lowLatencyTargetSec: z.number().finite().min(1).max(3).optional(),
  dynamicThreadScalingEnabled: z.boolean().optional(),
  maxWorkerThreadsCap: z.number().finite().min(0).max(16).optional(),
  uiFontScale: z.enum(['compact', 'default', 'large', 'xl']).optional(),
  uiDensity: z.enum(['compact', 'comfortable', 'spacious']).optional(),
  uiCornerStyle: z.enum(['chamfered', 'rounded', 'sharp']).optional(),
  uiBackdropStyle: z.enum(['grid', 'wash', 'plain', 'full', 'subtle', 'minimal']).optional(),
  uiReducedMotion: z.boolean().optional(),
  themeMode: z.enum(['manual', 'system']).optional(),
  calmModeEnabled: z.boolean().optional(),
  cinematicWashEnabled: z.boolean().optional(),
  pointerGlowEnabled: z.boolean().optional(),
  speedFlashEnabled: z.boolean().optional(),
  defaultLandingTab: z
    .enum(['studio', 'multisync', 'history', 'bridge', 'sites', 'guide', 'settings'])
    .optional(),
  showMobileNavLabels: z.boolean().optional(),
  compactHeaderEnabled: z.boolean().optional(),
  fastForwardModeEnabled: z.boolean().optional(),
});

export const VeloxCustomizationBackupSchema = z.object({
  app: z.literal('velox').optional(),
  version: z.literal(1),
  exportedAt: z.number().finite().nonnegative().optional(),
  themeId: z
    .enum([
      'cyber-dark',
      'daylight',
      'high-contrast',
      'eye-care-dark',
      'amoled-oled',
      'warm-amber',
      'forest-night',
    ])
    .optional(),
  eyeComfortDim: z.boolean().optional(),
  accentColor: z.string().max(16).optional(),
  defaultSpeed: z.number().finite().min(0.25).max(20).optional(),
  settings: VeloxSettingsSchema.optional(),
  presets: SpeedPresetsArraySchema.optional(),
});

export const VideoTimestampNoteSchema = z.object({
  id: z.string().trim().min(1).max(120),
  videoKey: z.string().trim().min(1).max(512),
  videoTitle: z.string().max(240),
  timestampSec: z.number().finite().min(0).max(864000),
  text: z.string().max(4000),
  markerColor: z.string().trim().min(4).max(16),
  sketchDataUrl: z.string().max(200_000).optional(),
  createdAt: z.number().finite().min(0),
});

export const TimestampNotesArraySchema = z.array(VideoTimestampNoteSchema).max(500);

const ImportedBookmarkEntrySchema = z.union([
  z.string().trim().min(1).max(2048),
  z.object({
    url: z.string().trim().min(1).max(2048).optional(),
    titleUrl: z.string().trim().min(1).max(2048).optional(),
    title: z.string().max(240).optional(),
    name: z.string().max(240).optional(),
  }),
]);

export const JsonBookmarkImportSchema = z.union([
  z.array(ImportedBookmarkEntrySchema).max(200),
  z.object({
    name: z.string().max(120).optional(),
    items: z.array(ImportedBookmarkEntrySchema).max(200),
  }),
]);
