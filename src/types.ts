export type AppTab =
  | 'studio'
  | 'multisync'
  | 'history'
  | 'bridge'
  | 'sites'
  | 'guide'
  | 'settings'
  | 'security'
  | 'admin';

export type VeloxThemeId =
  | 'cyber-dark'
  | 'daylight'
  | 'high-contrast'
  | 'eye-care-dark'
  | 'amoled-oled'
  | 'warm-amber'
  | 'forest-night';

export type ThemeMode = 'manual' | 'system';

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

export type QueueSourceBadge =
  | 'YouTube'
  | 'Vimeo'
  | 'Twitch'
  | 'X'
  | 'TikTok'
  | 'Telegram'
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
  | 'Drive'
  | 'HLS'
  | 'Direct'
  | 'Webpage';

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
  allowAutoGeneratedChapters: boolean;
  showChaptersPanel: boolean;
  chaptersPanelHeight: number;
  hideAiContent: boolean;
  aiHideThreshold: number;
  hiddenAiChannels: string[];
  dataSaverEnabled: boolean;
  dataSaverMaxQuality: VideoQualityTier;
  bufferingPreset: BufferingPresetId;
  autoBufferControlEnabled: boolean;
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
  uiFontScale: UiFontScaleId;
  uiDensity: UiDensityId;
  uiCornerStyle: UiCornerStyleId;
  uiBackdropStyle: UiBackdropStyleId;
  uiReducedMotion: boolean;
  themeMode: ThemeMode;
  calmModeEnabled: boolean;
  cinematicWashEnabled: boolean;
  pointerGlowEnabled: boolean;
  speedFlashEnabled: boolean;
  defaultLandingTab: LandingTabId;
  showMobileNavLabels: boolean;
  compactHeaderEnabled: boolean;
  fastForwardModeEnabled: boolean;
  liveDeviceSyncEnabled: boolean;
}

export type UiFontScaleId = 'compact' | 'default' | 'large' | 'xl';

export type UiDensityId = 'compact' | 'comfortable' | 'spacious';

export type UiCornerStyleId = 'chamfered' | 'rounded' | 'sharp';

export type UiBackdropStyleId = 'grid' | 'wash' | 'plain';

export type LandingTabId = Exclude<AppTab, 'admin'>;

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
  senderName?: string;
  fileName?: string;
  approvalStatus?: 'pending' | 'accepted';
  createdAt: number;
}

export interface LinkShareRequest {
  id: string;
  senderUid: string;
  senderName: string;
  recipientEmail: string;
  title: string;
  url: string;
  sourceKind: 'link' | 'file-bundle';
  fileName: string;
  note: string;
  playbackSpeed: number;
  resumeSec: number;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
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

export type UserAvatarPresetId =
  | 'none'
  | 'cyan-orbit'
  | 'violet-pulse'
  | 'emerald-grid'
  | 'amber-flare'
  | 'rose-prism'
  | 'slate-mono';

export interface UserCustomization {
  displayName: string;
  photoURL?: string;
  avatarPresetId: UserAvatarPresetId;
  accentColor: string;
  defaultSpeed: number;
}

export type UserSyncDocId = 'preferences' | 'presets' | 'queue' | 'history' | 'handoff';

export type DevicePlatform = 'desktop' | 'mobile' | 'tablet';

export interface PairedDeviceRecord {
  deviceId: string;
  label: string;
  platform: DevicePlatform;
  browser: string;
  os: string;
  lastSeenAtMs: number;
  updatedAt?: number;
}

export interface PlaybackHandoffPayload {
  fromDeviceId: string;
  fromDeviceLabel: string;
  fromPlatform: DevicePlatform;
  targetDeviceId: string; // 'all' or specific deviceId
  url: string;
  title: string;
  positionSec: number;
  playbackSpeed: number;
  sentAtMs: number;
}

export type CloudSyncStatus =
  | 'signed-out'
  | 'unverified'
  | 'loading'
  | 'syncing'
  | 'synced'
  | 'error';

export interface YouTubeEmbedErrorInfo {
  code: number;
  reason: 'age-or-embed-restricted' | 'invalid-id' | 'not-found' | 'html5-error' | 'unknown';
  message: string;
}

export interface VeloxUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  avatarPresetId?: UserAvatarPresetId;
  accentColor?: string;
  defaultSpeed?: number;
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

export type TranscriptSourceKind = 'youtube-captions' | 'gemini-ai';

export type TranscriptOverlaySize = 'sm' | 'md' | 'lg';

export interface TranscriptCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface TranscriptTrackOption {
  languageCode: string;
  name: string;
  isAutoGenerated: boolean;
}

export type SubtitleDisplayMode = 'both' | 'translated' | 'original';

export interface SavedTranslation {
  targetLanguageCode: string;
  targetLanguageLabel: string;
  detectedSourceCode: string;
  detectedSourceLabel: string;
  /** Keyed by original cue index as string (JSON-safe for IndexedDB). */
  lines: Record<string, string>;
  translatedAt: number;
}

export interface SavedTranscript {
  videoKey: string;
  source: TranscriptSourceKind;
  title: string;
  languageCode: string;
  languageLabel: string;
  isAutoGenerated: boolean;
  durationSec: number;
  cues: TranscriptCue[];
  availableTracks?: TranscriptTrackOption[];
  translations?: Record<string, SavedTranslation>;
  savedAt: number;
}

export type WatchRoomSourceType =
  | 'sample'
  | 'file'
  | 'url'
  | 'hls'
  | 'youtube'
  | 'vimeo'
  | 'twitch'
  | 'tiktok'
  | 'telegram'
  | 'embed';

export interface WatchRoomMedia {
  url: string;
  sourceType: WatchRoomSourceType;
  title: string;
  videoId?: string;
  thumbnailUrl?: string;
}

export interface WatchRoomPlaybackState {
  isPlaying: boolean;
  positionSec: number;
  speed: number;
  updatedAtServerMs: number;
}

export interface WatchRoomParticipant {
  id: string;
  nickname: string;
  isHost: boolean;
  joinedAt: number;
}

export interface WatchRoomSuggestion {
  id: string;
  url: string;
  title: string;
  note?: string;
  suggestedById: string;
  suggestedByName: string;
  status: 'pending' | 'approved' | 'skipped';
  createdAt: number;
}

export interface WatchRoomQueueItem {
  id: string;
  url: string;
  title: string;
  addedByName: string;
  addedAt: number;
}

export interface WatchRoomSnapshot {
  code: string;
  hostParticipantId: string;
  hostConnected: boolean;
  media: WatchRoomMedia;
  playback: WatchRoomPlaybackState;
  participants: WatchRoomParticipant[];
  queue: WatchRoomQueueItem[];
  suggestions: WatchRoomSuggestion[];
  createdAt: number;
  updatedAt: number;
  serverTimeMs: number;
}

export type RecoveryLadderStep =
  | 'idle'
  | 'retry-segment'
  | 'step-down-quality'
  | 'hls-relay'
  | 'failed';

export interface PlaybackHealthReport {
  id: string;
  title: string;
  host: string;
  sourceKind: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  startedAt: number;
  endedAt: number;
  durationSec: number;
  totalStallMs: number;
  stallCount: number;
  avgSpeed: number;
  minSpeed: number;
  qualitySwitches: number;
  recoverySteps: string[];
  relayUsed: boolean;
  avgBitrateBps: number;
  currentPresetId: BufferingPresetId;
  recommendedPresetId: BufferingPresetId;
  recommendationReason: string;
}

export type StreamPlaybackMode = 'direct' | 'proxy' | 'relay' | 'embed';
export type StreamTelemetryEventKind = 'start' | 'first_frame' | 'stall' | 'fatal_error';
export type TelemetryDeviceClass = 'mobile' | 'tablet' | 'desktop';
export type TrackedFeatureKey =
  | 'cloud_sync'
  | 'offline_download'
  | 'share_code'
  | 'transcript_generation'
  | 'casting';

export interface ScrubbedTrailEntry {
  ts: number;
  category: string;
  message: string;
}

export interface AdminCrashGroupRecord {
  fingerprint: string;
  appVersion: string;
  screen: string;
  source: string;
  errorText: string;
  cleanedStack: string;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  trail: ScrubbedTrailEntry[];
}

export interface AdminRouteMetricRow {
  route: string;
  method: string;
  requests: number;
  errors5xx: number;
  slowCount: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface AdminHealthHistorySample {
  checkedAt: number;
  status: 'healthy' | 'degraded';
  memoryPct: number;
  rssBytes: number;
  cpuLoad1m: number;
  activeJobs: number;
  maxJobs: number;
  diskFreePct: number | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
}

export interface AdminHealthAlertRecord {
  id: string;
  kind: 'degraded' | 'memory' | 'jobs' | 'disk';
  severity: 'warning' | 'critical';
  title: string;
  detail: string;
  createdAt: number;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
}

export interface AdminStreamStatRow {
  host: string;
  mode: StreamPlaybackMode;
  starts: number;
  firstFrames: number;
  stalls: number;
  fatalErrors: number;
  lastEventAt: number;
}

export interface AdminOutageLogRow {
  id: string;
  endpoint: 'server' | 'firebase';
  status: 'slow' | 'offline';
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  latencyMs: number | null;
}

export interface AdminPerfP75Row {
  screen: string;
  deviceType: TelemetryDeviceClass;
  sampleCount: number;
  pageLoadP75Ms: number | null;
  inputDelayP75Ms: number | null;
  clsP75: number | null;
  longTaskP75: number | null;
  ttffP75Ms: number | null;
  updatedAt: number;
}

export interface AdminFeatureOutcomeRow {
  feature: TrackedFeatureKey;
  tries: number;
  failures: number;
  lastFailureAt: number | null;
  lastError: string;
}

export interface AdminDiagnosticsSnapshot {
  generatedAt: number;
  crashes: AdminCrashGroupRecord[];
  routes1h: AdminRouteMetricRow[];
  routes24h: AdminRouteMetricRow[];
  healthHistory: AdminHealthHistorySample[];
  alerts: AdminHealthAlertRecord[];
  unacknowledgedAlertCount: number;
  streams: AdminStreamStatRow[];
  outages: AdminOutageLogRow[];
  perf: AdminPerfP75Row[];
  features: AdminFeatureOutcomeRow[];
}

