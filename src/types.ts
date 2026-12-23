export type AppTab =
  | 'studio'
  | 'multisync'
  | 'history'
  | 'bridge'
  | 'sites'
  | 'guide'
  | 'settings'
  | 'admin';

export type VeloxThemeId =
  | 'cyber-dark'
  | 'eye-care-dark'
  | 'amoled-oled'
  | 'warm-amber'
  | 'forest-night';

export type YouTubeRatingValue = 'like' | 'dislike' | 'none';

export interface YouTubeVideoEngagement {
  videoId: string;
  likes: number;
  dislikes: number;
  dislikeSource: 'ryd' | 'unavailable';
  userRating: YouTubeRatingValue;
}

export type PitchMode = 'natural' | 'vocal-boost' | 'raw-rate';

export type VideoQualityTier =
  | 'auto'
  | '144'
  | '240'
  | '360'
  | '480'
  | '720'
  | '1080'
  | '1440'
  | '2160';

export interface SpeedPreset {
  id: string;
  label: string;
  speed: number;
}

export interface SiteRule {
  id: string;
  domain: string;
  name: string;
  defaultSpeed: number;
  preservePitch: boolean;
  antiResetGuard: boolean;
  hybridFrameBridge: boolean;
  vocalCompressor: boolean;
  enabled: boolean;
}

export interface BrowserLaunchProfile {
  id: string;
  name: string;
  platform: string;
  launchSpeed: number;
}

export interface InjectorConfig {
  maxSpeed: number;
  defaultSpeed: number;
  preservePitch: boolean;
  antiResetGuard: boolean;
  vocalCompressor: boolean;
  autoPictureInPicture: boolean;
  sponsorBlockEnabled?: boolean;
  blockVideoAds?: boolean;
  hudPosition: 'bottom-right' | 'bottom-left' | 'top-right';
  selectedTargetId?: string;
  appLaunchSpeeds?: BrowserLaunchProfile[];
}

export interface EngineTelemetry {
  currentTime: number;
  duration: number;
  effectiveSpeed: number;
  nativeRate: number;
  frameBridgeActive: boolean;
  browserMaxRate: number;
  audioConnected: boolean;
  isPlaying: boolean;
  isPiP: boolean;
}

export type QueueSourceBadge = 'YouTube' | 'Vimeo' | 'HLS' | 'Direct' | 'Webpage';

export interface QueueItem {
  id: string;
  url: string;
  title: string;
  hostname: string;
  sourceKind: QueueSourceBadge;
  addedAt: number;
  thumbnailUrl?: string;
  channelTitle?: string;
  durationLabel?: string;
  durationSec?: number;
}

export interface BookmarkCollection {
  id: string;
  name: string;
  items: QueueItem[];
  createdAt: number;
}

export interface YouTubeChannelProfile {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  likesPlaylistId?: string;
}

export interface YouTubePlaylistSummary {
  id: string;
  title: string;
  itemCount: number;
  privacyStatus?: string;
  thumbnailUrl?: string;
  isLikes?: boolean;
}

export type SponsorCategory =
  | 'sponsor'
  | 'selfpromo'
  | 'interaction'
  | 'intro'
  | 'outro'
  | 'preview'
  | 'filler'
  | 'music_offtopic';

export interface SponsorSegment {
  UUID: string;
  segment: [number, number];
  category: SponsorCategory;
  actionType: 'skip' | 'mute' | 'full' | 'poi';
  videoDuration: number;
}

export interface AdBlockConfig {
  sponsorBlockEnabled: boolean;
  sponsorCategories: SponsorCategory[];
  autoSkipSponsors: boolean;
  blockVideoAds: boolean;
  filterHlsAds: boolean;
  stripTrackingParams: boolean;
}

export interface AdBlockStats {
  segmentsSkipped: number;
  timeSavedSec: number;
  trackersStripped: number;
  adsBlocked: number;
}

export interface UpNextVideoItem {
  videoId: string;
  url: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
  durationLabel?: string;
  publishedAt?: string;
  source: 'subscription' | 'liked' | 'playlist';
}

export type WatchHistorySourceKind = 'youtube' | 'vimeo' | 'hls' | 'url' | 'file';

export interface WatchHistoryEntry {
  id: string;
  sourceKind: WatchHistorySourceKind;
  title: string;
  url?: string;
  videoId?: string;
  hostname?: string;
  thumbnailUrl?: string;
  watchedAt: number;
  lastPositionSec: number;
  durationSec: number;
  playbackSpeed: number;
  watchCount: number;
  completed?: boolean;
}

export type BufferingPresetId = 'low-data' | 'balanced' | 'smooth-20x' | 'max-preload';

export type ShortcutActionId =
  | 'playPause'
  | 'speedUp'
  | 'speedDown'
  | 'resetSpeed'
  | 'seekBack'
  | 'seekForward'
  | 'muteToggle'
  | 'pipToggle'
  | 'loopToggle'
  | 'screenshot'
  | 'nextVideo'
  | 'prevVideo';

export type KeyboardShortcutMap = Record<ShortcutActionId, string>;

export interface LinkPreviewData {
  url: string;
  title: string;
  channel: string;
  durationSec: number | null;
  durationLabel: string;
  thumbnailUrl: string;
  kind: 'youtube' | 'vimeo' | 'hls' | 'direct' | 'webpage';
  videoId?: string;
  descriptionSnippet?: string;
}

export interface VeloxAppSettings {
  animatedThumbnails: boolean;
  scrubberPreviewsEnabled: boolean;
  linkPreviewsEnabled: boolean;
  autoLoadYouTubeChapters: boolean;
  showChaptersPanel: boolean;
  chaptersPanelHeight: number;
  hideAiContent: boolean;
  aiHideThreshold: number;
  hiddenAiChannels: string[];
  dataSaverEnabled: boolean;
  dataSaverMaxQuality: VideoQualityTier;
  bufferingPreset: BufferingPresetId;
  keyboardShortcutsEnabled: boolean;
  keyboardShortcuts: KeyboardShortcutMap;
  strictHttpsOnly?: boolean;
  skipStepSeconds: 5 | 10;
  autoResumePlayback: boolean;
  audioOnlyMode: boolean;
  monoAudioEnabled: boolean;
  loudnessNormalizeEnabled: boolean;
  showYouTubeEndScreens: boolean;
  showEndScreenRecommendations: boolean;
  hideEndScreenRecommendations: boolean;
  showUpNextBeforeEnd: boolean;
  autoplayCountdownSec: number;
  controlsAutoHideSec: 0 | 2 | 3 | 5;
  videoClarityPreset: VideoClarityPreset;
  videoBrightness: number;
  videoContrast: number;
  theaterModeEnabled: boolean;
  videoSaturation: number;
  videoGamma: number;
  videoAspectCrop: VideoAspectCropId;
  repeatVideoEnabled: boolean;
  frameStepFps: 24 | 30 | 60;
  pluginChromiumEnabled: boolean;
  pluginFirefoxAmoEnabled: boolean;
  pluginUserscriptBridgeEnabled: boolean;
  trustedExtensions: TrustedExtensionEntry[];
  backgroundTabThrottleEnabled: boolean;
  backgroundTabMode: BackgroundTabThrottleMode;
  ambilightEnabled: boolean;
  ambilightBlurPx: number;
  ambilightBrightness: number;
  ambilightSaturation: number;
  pipControlIds: PipControlId[];
  pipCornerSnap: PipCornerSnap;
  lowLatencyLiveEnabled: boolean;
  lowLatencyTargetSec: number;
  dynamicThreadScalingEnabled: boolean;
  maxWorkerThreadsCap: number;
}

export type BackgroundTabThrottleMode = 'drop-video' | 'pause-all' | 'off';

export type PipControlId =
  | 'play-pause'
  | 'rewind-10'
  | 'forward-10'
  | 'prev-track'
  | 'next-track'
  | 'mute'
  | 'subtitles'
  | 'speed-cycle';

export type PipCornerSnap = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface VideoTimestampNote {
  id: string;
  videoKey: string;
  videoTitle: string;
  timestampSec: number;
  text: string;
  markerColor: string;
  sketchDataUrl?: string;
  createdAt: number;
}

export type ExtensionStoreKind = 'chrome' | 'edge' | 'firefox' | 'userscript';

export interface TrustedExtensionEntry {
  id: string;
  name: string;
  store: ExtensionStoreKind;
  url: string;
  enabled: boolean;
}

export type VideoClarityPreset = 'standard' | 'crisp' | 'brighten' | 'cinema';

export type VideoAspectCropId = 'none' | '16:9' | '4:3' | '21:9' | '1:1' | '9:16';

export interface YouTubeEndScreenElement {
  id: string;
  style: 'VIDEO' | 'CHANNEL' | 'PLAYLIST' | 'WEBSITE' | 'OTHER';
  title: string;
  subtitle?: string;
  thumbnailUrl?: string;
  videoId?: string;
  targetUrl?: string;
  startMs: number;
  endMs: number;
  left: number;
  top: number;
  width: number;
  aspectRatio?: number;
}

export interface RecommendedVideoItem {
  id: string;
  url: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
  durationLabel?: string;
  viewCountText?: string;
  publishedTimeText?: string;
  source: 'youtube-related' | 'endscreen' | 'up-next' | 'queue' | 'offline';
  videoId?: string;
}

export interface VideoDetailsMetadata {
  sourceKind: 'youtube' | 'vimeo' | 'webpage' | 'direct' | 'hls' | 'file' | 'sample';
  videoId?: string;
  url?: string;
  title: string;
  description: string;
  channelName: string;
  channelUrl?: string;
  channelAvatarUrl?: string;
  subscriberCountText?: string;
  viewCount?: number | null;
  viewCountText?: string;
  likeCount?: number | null;
  dislikeCount?: number | null;
  dislikeSource?: 'ryd' | 'unavailable';
  publishDate?: string | null;
  uploadDate?: string | null;
  relativeAgeText?: string;
  durationSec?: number | null;
  category?: string;
  keywords?: string[];
  isLive?: boolean;
  isFamilySafe?: boolean;
  thumbnailUrl?: string;
  endScreenElements?: YouTubeEndScreenElement[];
  recommendations?: RecommendedVideoItem[];
  extraFacts?: Array<{ label: string; value: string }>;
  fetchedAt: number;
}

export interface LocalShareBundle {
  version: 1;
  shareCode?: string;
  id: string;
  title: string;
  sourceKind: 'youtube' | 'vimeo' | 'hls' | 'url' | 'file' | 'sample';
  sourceUrl?: string;
  videoId?: string;
  channelName?: string;
  thumbnailUrl?: string;
  descriptionSnippet?: string;
  durationSec?: number;
  resumeSec: number;
  playbackSpeed: number;
  audioOnlyMode?: boolean;
  monoAudioEnabled?: boolean;
  loudnessNormalizeEnabled?: boolean;
  includeHostLink: boolean;
  hostWebsiteUrl?: string;
  embeddedMediaDataUrl?: string;
  embeddedMimeType?: string;
  note?: string;
  createdAt: number;
}

export type VideoChapterSource =
  | 'youtube-description'
  | 'youtube-auto'
  | 'sample'
  | 'track'
  | 'custom';

export interface VideoChapter {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  isAutoGenerated?: boolean;
  source: VideoChapterSource;
}

export interface OfflineVideoRecord {
  id: string;
  title: string;
  sourceUrl?: string;
  sourceKind: 'file' | 'url' | 'hls';
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  thumbnailUrl?: string;
  savedAt: number;
  lastPositionSec: number;
}

export type VideoClipCaptureMethod = 'range-render' | 'live-stream' | 'tab-capture';

export interface SavedVideoClip {
  id: string;
  title: string;
  sourceLabel: string;
  sourceUrl?: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  playbackSpeed: number;
  mimeType: string;
  sizeBytes: number;
  captureMethod: VideoClipCaptureMethod;
  thumbnailDataUrl?: string;
  createdAt: number;
}

export interface LiveChatMessage {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorBadge?: 'owner' | 'moderator' | 'member';
  message: string;
  timestampText: string;
  isSuperChat?: boolean;
  amountText?: string;
  receivedAt: number;
}

export interface LiveChatResponse {
  provider: 'youtube' | 'twitch' | 'webpage' | 'none';
  isLive: boolean;
  title?: string;
  viewerCountText?: string;
  channelName?: string;
  messages: LiveChatMessage[];
  continuation?: string | null;
  apiKey?: string | null;
  clientVersion?: string | null;
  pollIntervalMs?: number;
  embedChatUrl?: string | null;
  note?: string;
}

export type AdminRole = 'owner' | 'admin' | 'moderator' | 'viewer' | 'user';
export type StaffRole = 'owner' | 'admin' | 'moderator' | 'viewer';
export type UserAccountStatus = 'active' | 'suspended';

export type AdminSectionId = 'users' | 'flags' | 'rules' | 'health' | 'audit';

export interface VeloxUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: AdminRole;
  status: UserAccountStatus;
  inviteId?: string;
  createdAt: number;
  lastSeenAt: number;
  updatedBy: string;
}

export interface RoleInviteRecord {
  id: string;
  email: string;
  role: 'admin' | 'moderator' | 'viewer';
  note: string;
  createdAt: number;
  createdBy: string;
}

export interface GlobalFeatureConfig {
  multiSyncEnabled: boolean;
  pluginEcosystemEnabled: boolean;
  ambilightDefault: boolean;
  lowLatencyLiveDefault: boolean;
  dynamicThreadScalingDefault: boolean;
  sponsorBlockDefault: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  globalMaxSpeed: number;
  defaultAutoplayCountdownSec: number;
  defaultBufferingPreset: BufferingPresetId;
  updatedAt: number;
  updatedBy: string;
}

export interface GlobalSiteRuleRecord {
  id: string;
  domain: string;
  name: string;
  defaultSpeed: number;
  preservePitch: boolean;
  antiResetGuard: boolean;
  hybridFrameBridge: boolean;
  vocalCompressor: boolean;
  enabled: boolean;
  updatedAt: number;
  updatedBy: string;
}

export type ExtensionAllowStatus = 'approved' | 'review' | 'blocked';

export interface ExtensionAllowRecord {
  id: string;
  name: string;
  store: ExtensionStoreKind;
  extensionUrl: string;
  status: ExtensionAllowStatus;
  notes: string;
  updatedAt: number;
  updatedBy: string;
}

export type AuditModule = 'users' | 'flags' | 'rules' | 'extensions' | 'server';

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: StaffRole;
  module: AuditModule;
  action: string;
  targetId: string;
  targetLabel: string;
  summary: string;
  beforeSnapshot: Record<string, string | number | boolean | null>;
  afterSnapshot: Record<string, string | number | boolean | null>;
  createdAt: number;
}

export interface AdminMediaJobRecord {
  id: string;
  kind: 'probe' | 'encode';
  status: 'running' | 'completed' | 'failed';
  detail: string;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
}

export interface AdminServerHealthSnapshot {
  status: 'healthy' | 'degraded';
  checkedAt: number;
  uptimeSec: number;
  nodeVersion: string;
  platform: string;
  cpuCount: number;
  loadAvg: [number, number, number];
  memory: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    rssBytes: number;
    heapUsedBytes: number;
  };
  media: {
    ffmpegAvailable: boolean;
    ffprobeAvailable: boolean;
    encoders: {
      h264: boolean;
      vp9: boolean;
      aac: boolean;
      opus: boolean;
    };
    activeJobs: number;
    maxConcurrentJobs: number;
    maxInputBytes: number;
    recentJobs: AdminMediaJobRecord[];
  };
  shares: {
    activeCount: number;
    maxCapacity: number;
  };
  callerRole: StaffRole;
}


