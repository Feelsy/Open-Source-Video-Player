import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Activity,
  AlertTriangle,
  AudioWaveform,
  Camera,
  Captions,
  Cast,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  Gauge,
  HardDriveDownload,
  Headphones,
  ImagePlus,
  Inbox,
  Layers,
  Link2,
  ListMusic,
  ListPlus,
  ListTree,
  Loader2,
  Lock,
  Maximize,
  Maximize2,
  MessageSquare,
  Minimize,
  Minus,
  Monitor,
  Pause,
  PenTool,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  Settings,
  Share2,
  SkipBack,
  SkipForward,
  Sliders,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  StickyNote,
  Tablet,
  Tv,
  Unlock,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wrench,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import {
  AdBlockConfig,
  AdBlockStats,
  BookmarkCollection,
  LinkPreviewData,
  LinkShareRequest,
  LocalShareBundle,
  OfflineVideoRecord,
  PairedDeviceRecord,
  PitchMode,
  PlaybackHandoffPayload,
  PlaybackHealthReport,
  QueueItem,
  RecommendedVideoItem,
  RecoveryLadderStep,
  SavedVideoClip,
  ShortcutActionId,
  SpeedPreset,
  SponsorCategory,
  SponsorSegment,
  UpNextVideoItem,
  VeloxAppSettings,
  VideoChapter,
  VideoDetailsMetadata,
  VideoQualityTier,
  WatchHistoryEntry,
  WatchHistorySourceKind,
  YouTubeChannelProfile,
  YouTubeEmbedErrorInfo,
  YouTubePlaylistSummary,
  YouTubeRatingValue,
  YouTubeVideoEngagement,
} from '../types';
import {
  AudioDSPChain,
  applyPitchPreservation,
  attachAudioDSP,
  createSpeechCadenceWavUrl,
  detectBrowserMaxPlaybackRate,
  tickLoudnessNormalizer,
  updateDSPProfile,
  updateLoudnessNormalization,
  updateMonoAudio,
  updateVolumeBoost,
} from '../utils/speedEngine';
import {
  assessAiContentLikelihood,
  normalizeChannelKey,
  shouldHideAiItem,
} from '../utils/aiContentDetector';
import {
  getBufferingPresetSpec,
  resolveEffectiveStreamQuality,
} from '../utils/bufferingPresets';
import {
  formatShortcutDisplay,
  isEditableEventTarget,
  matchShortcutAction,
} from '../utils/keyboardShortcuts';
import {
  fetchLinkPreview,
  getInstantFallbackPreview,
} from '../utils/linkPreview';
import { mountVeloxPreviewHud } from '../utils/crossBrowserPayloads';
import {
  addFullscreenChangeListener,
  buildAspectCropClipPath,
  buildVideoClarityFilter,
  clampSeekTarget,
  DEFAULT_DVR_RANGE,
  DvrRangeState,
  exitAnyFullscreen,
  formatBehindLive,
  getEmbedLiveDvrRange,
  getFullscreenElement,
  getMediaDvrRange,
  requestElementFullscreen,
  seekMediaElement,
} from '../utils/platformCompat';
import {
  AdBlockConfigSchema,
  AdBlockStatsSchema,
  BookmarkCollectionsArraySchema,
  loadValidatedStorage,
  QueueItemsArraySchema,
  RecentLinksArraySchema,
  safeSetStorageItem,
  VideoQualityTierValueSchema,
} from '../utils/runtimeValidation';
import {
  buildDuckDuckGoVideoSearchUrl,
  isLikelySearchQuery,
  parseVideoLink,
} from '../utils/videoLinkParser';
import {
  checkRemoteLinkCompatibility,
  CompatibilityReport,
  evaluateLinkCompatibilityLocal,
  mergeCompatibilityReports,
} from '../utils/fileCompatibility';
import { parseBookmarkOrLinkBatch } from '../utils/queueParser';
import {
  DEFAULT_ADBLOCK_CONFIG,
} from '../utils/adBlocker';
import {
  fetchSponsorSegments,
  getSponsorCategoryMeta,
} from '../utils/sponsorBlock';
import {
  formatHeightLabel,
} from '../utils/videoQuality';
import {
  buildHistoryEntryId,
  captureVideoFrameThumbnail,
  formatClockSec,
  getHistoryThumbnail,
  resolveResumePosition,
  upsertWatchHistoryEntry,
} from '../utils/appWatchHistory';
import {
  dataUrlToBlob,
  fetchServerShareCode,
  loadLocalShareInbox,
  saveLocalShareInbox,
} from '../utils/localShare';
import {
  deleteLinkShare,
  respondToLinkShare,
  subscribeIncomingLinkShares,
  subscribeSentLinkShares,
} from '../utils/linkShareService';
import { requestSafeLinkOpen } from '../utils/safeLinkGuard';
import { recordVideoFirstFramePerf } from '../utils/perfWatch';
import { reportStreamEvent } from '../utils/telemetryClient';
import { markUpdateFirstPlaybackHealthy } from '../utils/updateHealthGuard';
import {
  SAMPLE_REFERENCE_CHAPTERS,
  fetchYouTubeVideoChapters,
  normalizeChapterBounds,
  parseChaptersFromDescription,
} from '../utils/videoChapters';
import {
  OFFLINE_AUTONEXT_KEY,
  deleteOfflineVideo,
  downloadRemoteMediaToBlob,
  getOfflineVideoBlob,
  saveOfflineVideoBlob,
  suggestDownloadFilename,
  triggerDeviceFileDownload,
  updateOfflineVideoPosition,
} from '../utils/offlineVault';
import {
  clearCachedYouTubeToken,
  fetchMyYouTubeChannel,
  fetchMyYouTubePlaylists,
  fetchYouTubeUpNextFeed,
  fetchYouTubeVideoEngagement,
  initYouTubeAuth,
  rateYouTubeVideo,
  signInWithYouTube,
  signOutYouTube,
  YouTubeAuthExpiredError,
} from '../utils/youtubeAuth';
import {
  CapturedScreenshot,
  ScreenshotCorsError,
  captureDisplayFramePng,
  captureElementFramePng,
  formatScreenshotFilename,
} from '../utils/screenshotCapture';
import { listSavedClips } from '../utils/videoClipper';
import {
  BatterySnapshot,
  computeThreadPoolPlan,
  probeBatterySnapshot,
} from '../utils/threadPoolScaler';
import { AmbilightBackdrop } from './AmbilightBackdrop';
import { EmbedPlayer } from './EmbedPlayer';
import { FloatingMiniPlayer } from './FloatingMiniPlayer';
import { CollapsibleSection } from './CollapsibleSection';
import {
  DrawStencilImage,
  FullscreenAnnotationOverlay,
  TempOverlayImage,
} from './FullscreenAnnotationOverlay';
import { LinkPreviewCard } from './LinkPreviewCard';
import { LinkQueueSpot } from './LinkQueueSpot';
import { SubtitleOverlay } from './SubtitleOverlay';
import { useTranscriptEngine } from '../hooks/useTranscriptEngine';
import { findActiveCueIndex } from '../utils/transcriptFormats';
import {
  AutoplayCountdownOverlay,
  EndedRecommendationsOverlay,
  EndScreenAnnotationsOverlay,
  UpNextOutroCard,
} from './PlayerOverlays';
import { CyberAudioVisualizerDeck } from './player/CyberAudioVisualizerDeck';
import { useWatchRoom } from '../hooks/useWatchRoom';
import { AudioClipSheet } from './player/AudioClipSheet';
import { ChaptersDrawer } from './player/ChaptersDrawer';
import { FullscreenToolsSheet, FullscreenToolTab } from './player/FullscreenToolsSheet';
import { YouTubeRecoveryOverlay } from './player/YouTubeRecoveryOverlay';
import {
  ReactiveVideoTitle,
  resolveOriginalVideoUrl,
} from './player/ReactiveVideoTitle';
import { useHlsStream } from '../hooks/useHlsStream';
import { useAudioClipSync } from '../hooks/useAudioClipSync';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  addBreadcrumb,
  extractSafeHost,
  setDiagnosticContext,
} from '../utils/reliabilityLog';
import { saveSessionPatch } from '../utils/sessionRestore';
import {
  deleteDownloadJob,
  ResumableDownloadJob,
  runResumableDownloadJob,
} from '../utils/resumableDownload';
import { runWithUndo } from '../utils/undoAction';
import { notifyToast } from './ToastProvider';
import { PlayerMenuPage, PlayerSettingsMenu } from './PlayerSettingsMenu';
import { PlaybackHealthCard } from './PlaybackHealthCard';
import { ScrubberPreview, ScrubberPreviewState } from './ScrubberPreview';
import { ShaderCanvasOverlay } from './ShaderCanvasOverlay';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';
import { TimestampNotesPanel } from './TimestampNotesPanel';
import { UpNextFeedPanel } from './UpNextFeedPanel';
import { VideoChaptersPanel } from './VideoChaptersPanel';
import { VideoDetailsPanel } from './VideoDetailsPanel';
import {
  buildVideoTransformCss,
  DEFAULT_VIDEO_TRANSFORM,
  isDefaultVideoTransform,
  VideoTransformState,
} from './VideoTransformPanel';
import { YouTubeRatingBar } from './YouTubeRatingBar';
import {
  recommendBufferingPreset,
  savePlaybackHealthReport,
} from '../utils/playbackHealth';
import {
  clearPreloadedNextItem,
  getPreloadedNextItem,
  preloadNextQueueItem,
} from '../utils/nextVideoPreloader';

// Lazy-load secondary player overlays, drawers, and modals to keep initial player chunk lean
const CastToTvModal = lazy(() =>
  import('./CastToTvModal').then((m) => ({ default: m.CastToTvModal }))
);
const LiveChatPanel = lazy(() =>
  import('./LiveChatPanel').then((m) => ({ default: m.LiveChatPanel }))
);
const OfflineLibraryPanel = lazy(() =>
  import('./OfflineLibraryPanel').then((m) => ({ default: m.OfflineLibraryPanel }))
);
const TranscriptDrawer = lazy(() =>
  import('./TranscriptDrawer').then((m) => ({ default: m.TranscriptDrawer }))
);
const WavelengthAnalyzerPanel = lazy(() =>
  import('./player/WavelengthAnalyzerPanel').then((m) => ({
    default: m.WavelengthAnalyzerPanel,
  }))
);
const WatchRoomPanel = lazy(() =>
  import('./WatchRoomPanel').then((m) => ({ default: m.WatchRoomPanel }))
);
const ShareVideoModal = lazy(() =>
  import('./ShareVideoModal').then((m) => ({ default: m.ShareVideoModal }))
);
const SponsorBlockPanel = lazy(() =>
  import('./SponsorBlockPanel').then((m) => ({ default: m.SponsorBlockPanel }))
);
const StatsForNerdsOverlay = lazy(() =>
  import('./StatsForNerdsOverlay').then((m) => ({ default: m.StatsForNerdsOverlay }))
);
const VideoClipperPanel = lazy(() =>
  import('./VideoClipperPanel').then((m) => ({ default: m.VideoClipperPanel }))
);
const YouTubeSyncPanel = lazy(() =>
  import('./YouTubeSyncPanel').then((m) => ({ default: m.YouTubeSyncPanel }))
);

interface SpeedLabProps {
  isActiveTab?: boolean;
  presets: SpeedPreset[];
  onSavePreset: (speed: number) => void;
  onDeletePreset: (id: string) => void;
  onRestoreDefaultPresets?: () => void;
  onApplyPresetBundle?: (bundle: SpeedPreset[]) => void;
  onOpenBridge: () => void;
  onOpenSettings: () => void;
  autoPictureInPicture: boolean;
  onToggleAutoPictureInPicture: () => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
  appSettings: VeloxAppSettings;
  onUpdateAppSettings: React.Dispatch<React.SetStateAction<VeloxAppSettings>>;
  offlineRecords: OfflineVideoRecord[];
  offlineQueue: string[];
  onSetOfflineQueue: React.Dispatch<React.SetStateAction<string[]>>;
  onRefreshOfflineRecords: () => Promise<void>;
  onUpdateAppHistory: React.Dispatch<React.SetStateAction<WatchHistoryEntry[]>>;
  appHistory: WatchHistoryEntry[];
  recordAppHistory: boolean;
  activeHistoryId: string | null;
  onSetActiveHistoryId: (id: string | null) => void;
  historyPlayRequest: { entry: WatchHistoryEntry; resumeFromSaved: boolean; nonce: number } | null;
  historyPlayNextRequest?: { entry: WatchHistoryEntry; nonce: number } | null;
  historyQueueRequest: { entry: WatchHistoryEntry; nonce: number } | null;
  historyFileRequest: { file: File; nonce: number } | null;
  defaultUserSpeed?: number;
  onQueueChange?: (items: QueueItem[]) => void;
  cloudQueuePayload?: { items: QueueItem[]; nonce: number } | null;
  authUser?: {
    uid: string;
    email?: string | null;
    emailVerified?: boolean;
    displayName?: string | null;
  } | null;
  senderDisplayName?: string;
  onSignIn?: () => void;
  canCrossDeviceSync?: boolean;
  pairedDevices?: PairedDeviceRecord[];
  localDeviceId?: string;
  incomingHandoff?: PlaybackHandoffPayload | null;
  onSendToDevice?: (payload: {
    targetDeviceId: string;
    url: string;
    title: string;
    positionSec: number;
    playbackSpeed: number;
  }) => Promise<void>;
  onDismissHandoff?: (sentAtMs: number) => void;
  initialSessionVideo?: {
    url: string;
    title?: string;
    positionSec: number;
    speed: number;
  } | null;
}

type MediaSourceType =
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

interface RecentLink {
  url: string;
  label: string;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const secs = sec % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

export const SpeedLab: React.FC<SpeedLabProps> = ({
  isActiveTab = true,
  presets,
  onSavePreset,
  onDeletePreset,
  onRestoreDefaultPresets,
  onApplyPresetBundle,
  onOpenBridge,
  onOpenSettings,
  autoPictureInPicture,
  onToggleAutoPictureInPicture,
  autoNext,
  onToggleAutoNext,
  appSettings,
  onUpdateAppSettings,
  offlineRecords,
  offlineQueue,
  onSetOfflineQueue,
  onRefreshOfflineRecords,
  onUpdateAppHistory,
  appHistory,
  recordAppHistory,
  activeHistoryId,
  onSetActiveHistoryId,
  historyPlayRequest,
  historyPlayNextRequest = null,
  historyQueueRequest,
  historyFileRequest,
  defaultUserSpeed = 1,
  onQueueChange,
  cloudQueuePayload,
  authUser = null,
  senderDisplayName,
  onSignIn,
  canCrossDeviceSync = false,
  pairedDevices = [],
  localDeviceId = '',
  incomingHandoff = null,
  onSendToDevice,
  onDismissHandoff,
  initialSessionVideo = null,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const samplePipVideoRef = useRef<HTMLVideoElement | null>(null);
  const samplePipStreamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dspRef = useRef<AudioDSPChain | null>(null);
  const dspMediaElRef = useRef<HTMLMediaElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceType, setSourceType] = useState<MediaSourceType>('sample');
  const [sampleUrl, setSampleUrl] = useState<string>('');
  const [customUrlInput, setCustomUrlInput] = useState<string>('');
  const [activeMediaUrl, setActiveMediaUrl] = useState<string>('');
  const [embedVideoId, setEmbedVideoId] = useState<string>('');
  const [embedUrl, setEmbedUrl] = useState<string>('');
  const [embedProvider, setEmbedProvider] = useState<string>('');
  const [showSupportedSites, setShowSupportedSites] = useState<boolean>(false);
  const [sourceLabel, setSourceLabel] = useState<string>('Reference Speech Cadence');
  const [urlError, setUrlError] = useState<string>('');
  const [ytEmbedError, setYtEmbedError] = useState<YouTubeEmbedErrorInfo | null>(null);
  const [isPlayerLocked, setIsPlayerLocked] = useState<boolean>(false);
  const [lockPulse, setLockPulse] = useState<boolean>(false);
  const [exitFullscreenArmed, setExitFullscreenArmed] = useState<boolean>(false);
  const actionCooldownRef = useRef<Map<string, number>>(new Map());
  const fullscreenBusyRef = useRef<boolean>(false);
  const exitGuardTimerRef = useRef<number | null>(null);
  const lockPulseTimerRef = useRef<number | null>(null);
  const unlockHoldTimerRef = useRef<number | null>(null);
  const unlockLastTapRef = useRef<number>(0);
  const applyingCloudQueueRef = useRef<boolean>(false);
  const lastCloudQueueNonceRef = useRef<number>(0);
  const [isResolvingLink, setIsResolvingLink] = useState<boolean>(false);
  const [linkCompat, setLinkCompat] = useState<CompatibilityReport | null>(null);
  const [isCheckingCompat, setIsCheckingCompat] = useState<boolean>(false);
  const [recentLinks, setRecentLinks] = useState<RecentLink[]>(() =>
    loadValidatedStorage('velox_recent_links', RecentLinksArraySchema, [])
  );
  const [queue, setQueue] = useState<QueueItem[]>(() =>
    loadValidatedStorage('velox_queue', QueueItemsArraySchema, [])
  );
  const [collections, setCollections] = useState<BookmarkCollection[]>(() =>
    loadValidatedStorage('velox_collections', BookmarkCollectionsArraySchema, [])
  );
  const [chapters, setChapters] = useState<VideoChapter[]>(SAMPLE_REFERENCE_CHAPTERS);
  const [chaptersLoading, setChaptersLoading] = useState<boolean>(false);
  const [chaptersAutoGenerated, setChaptersAutoGenerated] = useState<boolean>(false);
  const [activeLoopChapterId, setActiveLoopChapterId] = useState<string | null>(null);

  const [castModalOpen, setCastModalOpen] = useState<boolean>(false);
  const [tvModeActive, setTvModeActive] = useState<boolean>(false);
  const [shareModalOpen, setShareModalOpen] = useState<boolean>(false);
  const [shareModalTab, setShareModalTab] = useState<'share' | 'receive'>('share');
  const [shareInbox, setShareInbox] = useState<LocalShareBundle[]>(() => loadLocalShareInbox());
  const [cloudIncomingShares, setCloudIncomingShares] = useState<LinkShareRequest[]>([]);
  const [cloudSentShares, setCloudSentShares] = useState<LinkShareRequest[]>([]);
  const [busyBannerShareId, setBusyBannerShareId] = useState<string | null>(null);
  const [proxyAudioEnabled, setProxyAudioEnabled] = useState<boolean>(false);
  const [videoDetails, setVideoDetails] = useState<VideoDetailsMetadata | null>(null);
  const [videoDetailsLoading, setVideoDetailsLoading] = useState<boolean>(false);
  const [videoDetailsError, setVideoDetailsError] = useState<string>('');
  const [resumedNotice, setResumedNotice] = useState<{ sec: number; title: string } | null>(null);
  const [hasEnded, setHasEnded] = useState<boolean>(false);
  const hasEndedRef = useRef<boolean>(false);
  hasEndedRef.current = hasEnded;
  const handleMediaEndedRef = useRef<() => void>(() => {});
  const replayGuardUntilRef = useRef<number>(0);
  const clipReplayEndRef = useRef<number | null>(null);
  const [activeClipRange, setActiveClipRange] = useState<{
    start: number;
    end: number;
    isClipping: boolean;
  } | null>(null);
  const [autoplayCountdown, setAutoplayCountdown] = useState<number | null>(null);
  const [autoplayCancelled, setAutoplayCancelled] = useState<boolean>(false);
  const [upNextDismissedFor, setUpNextDismissedFor] = useState<string>('');
  const [forceEndScreenPreview, setForceEndScreenPreview] = useState<boolean>(false);
  const [privateMode, setPrivateMode] = useState<boolean>(false);
  const [videoTransform, setVideoTransform] = useState<VideoTransformState>(
    DEFAULT_VIDEO_TRANSFORM
  );
  const [isPanningVideo, setIsPanningVideo] = useState<boolean>(false);
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState<boolean>(false);
  const [settingsMenuPageRequest, setSettingsMenuPageRequest] = useState<{
    page: PlayerMenuPage;
    nonce: number;
  } | null>(null);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [hudInteracting, setHudInteracting] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const skipIndicatorTimerRef = useRef<number | null>(null);
  const skipTargetRef = useRef<{ target: number; ts: number } | null>(null);
  const [skipIndicator, setSkipIndicator] = useState<{
    deltaSec: number;
    direction: 'forward' | 'back';
    nonce: number;
  } | null>(null);
  const [gestureFeedback, setGestureFeedback] = useState<{
    label: string;
    nonce: number;
  } | null>(null);
  const gestureFeedbackTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ ts: number; side: 'left' | 'right' } | null>(null);
  const touchGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startVolume: number;
    rectWidth: number;
    rectHeight: number;
    mode: 'pending' | 'volume' | 'cancelled';
    moved: boolean;
  } | null>(null);
  const [drawMode, setDrawMode] = useState<boolean>(false);
  const [overlayImage, setOverlayImage] = useState<TempOverlayImage | null>(null);
  const [drawStencil, setDrawStencil] = useState<DrawStencilImage | null>(null);
  const [fullscreenToolsMenuOpen, setFullscreenToolsMenuOpen] = useState<boolean>(false);
  const [fullscreenShareMenuOpen, setFullscreenShareMenuOpen] = useState<boolean>(false);
  const [syncTargetsExpanded, setSyncTargetsExpanded] = useState<boolean>(false);
  const [fullscreenToolsTab, setFullscreenToolsTab] = useState<FullscreenToolTab | null>(null);
  const fullscreenToolsMenuRef = useRef<HTMLDivElement | null>(null);
  const fullscreenShareMenuRef = useRef<HTMLDivElement | null>(null);
  const overlayImageInputRef = useRef<HTMLInputElement | null>(null);
  const overlayGifInputRef = useRef<HTMLInputElement | null>(null);
  const [showStatsOverlay, setShowStatsOverlay] = useState<boolean>(false);
  const [showMiniPlayer, setShowMiniPlayer] = useState<boolean>(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState<boolean>(false);
  const [isTabThrottled, setIsTabThrottled] = useState<boolean>(false);
  const [batterySnapshot, setBatterySnapshot] = useState<BatterySnapshot>({
    supported: false,
    level: null,
    charging: null,
  });
  const [customShaderSource, setCustomShaderSource] = useState<string>('');
  const [customShaderEnabled, setCustomShaderEnabled] = useState<boolean>(false);
  const [customShaderError, setCustomShaderError] = useState<string>('');
  const repeatVideoRef = useRef<boolean>(appSettings.repeatVideoEnabled);
  repeatVideoRef.current = appSettings.repeatVideoEnabled;
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);
  const [dvrRange, setDvrRange] = useState<DvrRangeState>(DEFAULT_DVR_RANGE);
  const [showLiveChat, setShowLiveChat] = useState<boolean>(false);
  const [showTranscriptDrawer, setShowTranscriptDrawer] = useState<boolean>(false);
  const [watchRoomOpen, setWatchRoomOpen] = useState<boolean>(false);
  const [playerPanelsOpen, setPlayerPanelsOpen] = useState<{
    speed: boolean;
    audio: boolean;
    chapters: boolean;
    wavelength: boolean;
  }>(() => {
    const defaults = { speed: false, audio: false, chapters: false, wavelength: false };
    try {
      const raw = localStorage.getItem('velox_speedlab_player_panels_v2');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      return {
        speed: parsed.speed === true,
        audio: parsed.audio === true,
        chapters: parsed.chapters === true,
        wavelength: parsed.wavelength === true,
      };
    } catch {
      return defaults;
    }
  });
  const togglePlayerPanel = (key: 'speed' | 'audio' | 'chapters' | 'wavelength') => {
    setPlayerPanelsOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      safeSetStorageItem('velox_speedlab_player_panels_v2', JSON.stringify(next));
      return next;
    });
  };
  const [libraryPanelsOpen, setLibraryPanelsOpen] = useState<{
    queue: boolean;
    offline: boolean;
  }>(() => {
    const defaults = { queue: false, offline: false };
    try {
      const raw = localStorage.getItem('velox_speedlab_library_panels_v1');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      return {
        queue: parsed.queue === true,
        offline: parsed.offline === true,
      };
    } catch {
      return defaults;
    }
  });
  const toggleLibraryPanel = (key: 'queue' | 'offline') => {
    setLibraryPanelsOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      safeSetStorageItem('velox_speedlab_library_panels_v1', JSON.stringify(next));
      return next;
    });
  };
  const [openToolbarMenu, setOpenToolbarMenu] = useState<'library' | 'controls' | 'share' | 'view' | null>(null);
  const toolbarMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openToolbarMenu) {
      setSyncTargetsExpanded(false);
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (toolbarMenuRef.current && !toolbarMenuRef.current.contains(event.target as Node)) {
        setOpenToolbarMenu(null);
        setSyncTargetsExpanded(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenToolbarMenu(null);
        setSyncTargetsExpanded(false);
      }
    };
    const handleWindowBlur = () => {
      setOpenToolbarMenu(null);
      setSyncTargetsExpanded(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [openToolbarMenu]);
  useEffect(() => {
    if (!fullscreenToolsMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        fullscreenToolsMenuRef.current &&
        !fullscreenToolsMenuRef.current.contains(event.target as Node)
      ) {
        setFullscreenToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFullscreenToolsMenuOpen(false);
      }
    };
    const handleWindowBlur = () => {
      setFullscreenToolsMenuOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [fullscreenToolsMenuOpen]);
  useEffect(() => {
    if (!fullscreenShareMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        fullscreenShareMenuRef.current &&
        !fullscreenShareMenuRef.current.contains(event.target as Node)
      ) {
        setFullscreenShareMenuOpen(false);
        setSyncTargetsExpanded(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFullscreenShareMenuOpen(false);
        setSyncTargetsExpanded(false);
      }
    };
    const handleWindowBlur = () => {
      setFullscreenShareMenuOpen(false);
      setSyncTargetsExpanded(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [fullscreenShareMenuOpen]);
  const [activeLocalFile, setActiveLocalFile] = useState<File | null>(null);
  const [liveViewerText, setLiveViewerText] = useState<string>('');
  const [liveChatDetectedLive, setLiveChatDetectedLive] = useState<boolean>(false);
  const [liveChatHasData, setLiveChatHasData] = useState<boolean>(false);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const controlsHideTimerRef = useRef<number | null>(null);
  const isScrubbingRef = useRef<boolean>(false);
  isScrubbingRef.current = isScrubbing;
  const isLiveStreamRef = useRef<boolean>(false);
  const lastTimeEmitRef = useRef<number>(0);
  const scrubRafRef = useRef<number | null>(null);
  const pendingScrubValRef = useRef<number | null>(null);
  const [audioClipSheetOpen, setAudioClipSheetOpen] = useState<boolean>(false);
  const [chaptersDrawerOpen, setChaptersDrawerOpen] = useState<boolean>(false);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const appHistoryRef = useRef<WatchHistoryEntry[]>(appHistory);
  appHistoryRef.current = appHistory;

  const [activeOfflineId, setActiveOfflineId] = useState<string | null>(null);
  const [offlineAutoAdvance, setOfflineAutoAdvance] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(OFFLINE_AUTONEXT_KEY);
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [isDownloadingOffline, setIsDownloadingOffline] = useState<boolean>(false);
  const [downloadProgressPct, setDownloadProgressPct] = useState<number | null>(null);
  const [downloadReceivedMb, setDownloadReceivedMb] = useState<number>(0);
  const [downloadError, setDownloadError] = useState<string>('');

  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [activeOriginalUrl, setActiveOriginalUrl] = useState<string>('');
  const [registerWatchHistory, setRegisterWatchHistory] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('velox_yt_register_history');
      return saved ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [videoQuality, setVideoQuality] = useState<VideoQualityTier>(() => {
    try {
      const saved = localStorage.getItem('velox_video_quality');
      const parsed = VideoQualityTierValueSchema.safeParse(saved);
      return parsed.success ? parsed.data : 'auto';
    } catch {
      return 'auto';
    }
  });
  const [activeQualityLabel, setActiveQualityLabel] = useState<string>('');
  const [availableQualityLabels, setAvailableQualityLabels] = useState<string[]>([]);
  const [nativeDimensions, setNativeDimensions] = useState<{ width: number; height: number } | null>(
    null
  );
  const effectiveVideoQuality = resolveEffectiveStreamQuality(
    videoQuality,
    appSettings.dataSaverEnabled,
    appSettings.dataSaverMaxQuality
  );
  const effectiveBufferingSpec = getBufferingPresetSpec(
    appSettings.bufferingPreset,
    appSettings.dataSaverEnabled
  );
  const effectiveAnimatedThumbnails =
    appSettings.animatedThumbnails && !appSettings.dataSaverEnabled;

  const videoQualityRef = useRef<VideoQualityTier>(effectiveVideoQuality);
  videoQualityRef.current = effectiveVideoQuality;
  const [urlPreview, setUrlPreview] = useState<LinkPreviewData | null>(null);
  const [isLoadingUrlPreview, setIsLoadingUrlPreview] = useState<boolean>(false);
  const [previewDismissedFor, setPreviewDismissedFor] = useState<string>('');
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);
  const [loopStart, setLoopStart] = useState<number>(0);
  const [loopEnd, setLoopEnd] = useState<number>(24);
  const loopResetPendingRef = useRef<boolean>(false);
  const loopConfigRef = useRef({ enabled: loopEnabled, start: loopStart, end: loopEnd });
  loopConfigRef.current = { enabled: loopEnabled, start: loopStart, end: loopEnd };

  const resolvedDefaultSpeed =
    typeof defaultUserSpeed === 'number' &&
    Number.isFinite(defaultUserSpeed) &&
    defaultUserSpeed >= 0.25 &&
    defaultUserSpeed <= 20
      ? Math.round(defaultUserSpeed * 100) / 100
      : 1;
  const [speed, setSpeed] = useState<number>(resolvedDefaultSpeed);
  const [hasFirstFrame, setHasFirstFrame] = useState<boolean>(false);
  const [speedFlash, setSpeedFlash] = useState<{ speed: number; nonce: number } | null>(null);
  const prevSpeedRef = useRef<number>(resolvedDefaultSpeed);
  const speedFlashNonceRef = useRef<number>(0);

  useEffect(() => {
    if (Math.abs(prevSpeedRef.current - speed) < 0.001) return;
    prevSpeedRef.current = speed;
    if (!appSettings.speedFlashEnabled) return;
    speedFlashNonceRef.current += 1;
    const nonce = speedFlashNonceRef.current;
    setSpeedFlash({ speed, nonce });
    const timer = window.setTimeout(() => {
      setSpeedFlash((curr) => (curr && curr.nonce === nonce ? null : curr));
    }, 820);
    return () => window.clearTimeout(timer);
  }, [speed, appSettings.speedFlashEnabled]);

  const [pitchMode, setPitchMode] = useState<PitchMode>('vocal-boost');
  const [clarityBoost, setClarityBoost] = useState<number>(70);
  const [volumeBoost, setVolumeBoost] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('velox_volume_boost');
      const parsed = saved ? Number(saved) : 100;
      return Number.isFinite(parsed) ? Math.max(0, Math.min(400, parsed)) : 100;
    } catch {
      return 100;
    }
  });
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(24);
  const [bufferedRanges, setBufferedRanges] = useState<Array<{ start: number; end: number }>>([]);
  const updateBufferedRangesIfChanged = useCallback(
    (nextRanges: Array<{ start: number; end: number }>) => {
      setBufferedRanges((prev) => {
        if (prev.length === nextRanges.length) {
          let identical = true;
          for (let i = 0; i < prev.length; i++) {
            if (
              Math.abs(prev[i].start - nextRanges[i].start) > 0.05 ||
              Math.abs(prev[i].end - nextRanges[i].end) > 0.05
            ) {
              identical = false;
              break;
            }
          }
          if (identical) return prev;
        }
        return nextRanges;
      });
    },
    []
  );
  const [recoveryStatus, setRecoveryStatus] = useState<{
    step: RecoveryLadderStep;
    detail: string;
  } | null>(null);
  const [latestHealthReport, setLatestHealthReport] = useState<PlaybackHealthReport | null>(
    null
  );
  const preloadTriggeredKeyRef = useRef<string>('');
  const sessionHealthRef = useRef<{
    key: string;
    title: string;
    host: string;
    sourceKind: PlaybackHealthReport['sourceKind'];
    startedAt: number;
    stallStartMs: number | null;
    totalStallMs: number;
    stallCount: number;
    speedSum: number;
    speedSamples: number;
    minSpeed: number;
    qualitySwitches: number;
    recoverySteps: string[];
    relayUsed: boolean;
    bitrateSum: number;
    bitrateSamples: number;
    finalized: boolean;
  }>({
    key: '',
    title: '',
    host: '',
    sourceKind: 'sample',
    startedAt: Date.now(),
    stallStartMs: null,
    totalStallMs: 0,
    stallCount: 0,
    speedSum: 0,
    speedSamples: 0,
    minSpeed: resolvedDefaultSpeed,
    qualitySwitches: 0,
    recoverySteps: [],
    relayUsed: false,
    bitrateSum: 0,
    bitrateSamples: 0,
    finalized: false,
  });

  const finalizeSessionHealthReport = useCallback(
    (forceOnExit = false) => {
      const s = sessionHealthRef.current;
      if (!s.key || s.finalized) return;
      const now = Date.now();
      const extraStall = s.stallStartMs !== null ? Math.max(0, now - s.stallStartMs) : 0;
      const totalStallMs = s.totalStallMs + extraStall;
      const elapsedSec = Math.max(0, (now - s.startedAt) / 1000);
      if (forceOnExit) {
        if (elapsedSec < 5 || (s.stallCount === 0 && s.recoverySteps.length === 0)) {
          return;
        }
      } else if (elapsedSec < 2 && s.speedSamples === 0) {
        return;
      }

      s.finalized = true;
      s.stallStartMs = null;
      const avgSpeed = s.speedSamples > 0 ? s.speedSum / s.speedSamples : speed;
      const minSpeed = s.speedSamples > 0 ? s.minSpeed : speed;
      const avgBitrateBps = s.bitrateSamples > 0 ? s.bitrateSum / s.bitrateSamples : 0;
      const rec = recommendBufferingPreset({
        totalStallMs,
        stallCount: s.stallCount,
        avgSpeed,
        durationSec: duration > 0 ? duration : elapsedSec,
        avgBitrateBps,
        currentPresetId: appSettings.bufferingPreset,
      });
      const report: PlaybackHealthReport = {
        id: `hr-${now}-${Math.random().toString(36).slice(2, 7)}`,
        title: s.title || 'Playback Session',
        host: s.host,
        sourceKind: s.sourceKind,
        startedAt: s.startedAt,
        endedAt: now,
        durationSec: duration > 0 ? duration : elapsedSec,
        totalStallMs,
        stallCount: s.stallCount,
        avgSpeed: Math.round(avgSpeed * 100) / 100,
        minSpeed: Math.round(minSpeed * 100) / 100,
        qualitySwitches: s.qualitySwitches,
        recoverySteps: s.recoverySteps.slice(-8),
        relayUsed: s.relayUsed,
        avgBitrateBps: Math.round(avgBitrateBps),
        currentPresetId: appSettings.bufferingPreset,
        recommendedPresetId: rec.presetId,
        recommendationReason: rec.reason,
      };
      savePlaybackHealthReport(report);
      setLatestHealthReport(report);
    },
    [appSettings.bufferingPreset, duration, speed]
  );

  const handleHlsRecoveryStep = useCallback((step: RecoveryLadderStep, detail: string) => {
    if (step === 'idle') {
      setRecoveryStatus(null);
      return;
    }
    setRecoveryStatus({ step, detail });
    const s = sessionHealthRef.current;
    if (s.recoverySteps[s.recoverySteps.length - 1] !== detail) {
      s.recoverySteps.push(detail);
    }
    if (step === 'hls-relay') {
      s.relayUsed = true;
    }
  }, []);

  const handleHlsQualitySwitch = useCallback((_label: string) => {
    sessionHealthRef.current.qualitySwitches += 1;
  }, []);

  const handleHlsBandwidthSample = useCallback((bps: number) => {
    if (!Number.isFinite(bps) || bps <= 0) return;
    sessionHealthRef.current.bitrateSum += bps;
    sessionHealthRef.current.bitrateSamples += 1;
  }, []);

  const syncBufferedFromMedia = useCallback(
    (media: HTMLMediaElement | null) => {
      if (!media || !media.buffered) {
        updateBufferedRangesIfChanged([]);
        return;
      }
      const next: Array<{ start: number; end: number }> = [];
      for (let i = 0; i < media.buffered.length; i++) {
        const start = media.buffered.start(i);
        const end = media.buffered.end(i);
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
          next.push({ start, end });
        }
      }
      updateBufferedRangesIfChanged(next);
      if (isLiveStreamRef.current) {
        const nextDvr = getMediaDvrRange(media, media.currentTime || 0, true);
        setDvrRange((prev) => {
          if (
            prev.isLive === nextDvr.isLive &&
            prev.isSeekable === nextDvr.isSeekable &&
            prev.atLiveEdge === nextDvr.atLiveEdge &&
            Math.abs(prev.start - nextDvr.start) < 0.5 &&
            Math.abs(prev.end - nextDvr.end) < 0.5 &&
            Math.abs(prev.behindLiveSec - nextDvr.behindLiveSec) < 0.5
          ) {
            return prev;
          }
          return nextDvr;
        });
      }
    },
    [updateBufferedRangesIfChanged]
  );
  const [seekToRequest, setSeekToRequest] = useState<number | null>(null);
  const seekRequestSeqRef = useRef<number>(0);
  const [seekRequestSeq, setSeekRequestSeq] = useState<number>(0);
  const issueEmbedSeek = useCallback((targetSec: number) => {
    seekRequestSeqRef.current += 1;
    setSeekToRequest(targetSec);
    setSeekRequestSeq(seekRequestSeqRef.current);
  }, []);
  const [scrubberPreview, setScrubberPreview] = useState<ScrubberPreviewState | null>(null);
  const [browserMaxRate, setBrowserMaxRate] = useState<number>(16);
  const [dspActive, setDspActive] = useState<boolean>(false);
  const [hudNotice, setHudNotice] = useState<string>('');
  const [capturedShot, setCapturedShot] = useState<CapturedScreenshot | null>(null);
  const [screenshotError, setScreenshotError] = useState<string>('');
  const [screenshotNeedsTabCapture, setScreenshotNeedsTabCapture] = useState<boolean>(false);
  const [isCapturingTabFrame, setIsCapturingTabFrame] = useState<boolean>(false);
  const [screenshotCopied, setScreenshotCopied] = useState<boolean>(false);
  const [savedClips, setSavedClips] = useState<SavedVideoClip[]>([]);
  const [clipperOpen, setClipperOpen] = useState<boolean>(false);
  const clipperSectionRef = useRef<HTMLDivElement | null>(null);
  const refreshSavedClips = useCallback(async () => {
    const list = await listSavedClips();
    setSavedClips(list);
  }, []);
  useEffect(() => {
    void refreshSavedClips();
  }, [refreshSavedClips]);
  const [isPipActive, setIsPipActive] = useState<boolean>(false);
  const [pipNotice, setPipNotice] = useState<string>('');
  const [showAdShieldPanel, setShowAdShieldPanel] = useState<boolean>(false);
  const [adBlockConfig, setAdBlockConfig] = useState<AdBlockConfig>(() =>
    loadValidatedStorage('velox_adblock_config', AdBlockConfigSchema, DEFAULT_ADBLOCK_CONFIG)
  );
  const [adBlockStats, setAdBlockStats] = useState<AdBlockStats>(() =>
    loadValidatedStorage('velox_adblock_stats', AdBlockStatsSchema, {
      segmentsSkipped: 0,
      timeSavedSec: 0,
      trackersStripped: 0,
      adsBlocked: 0,
    })
  );
  const [sponsorSegments, setSponsorSegments] = useState<SponsorSegment[]>([]);
  const [isLoadingSponsorSegments, setIsLoadingSponsorSegments] = useState<boolean>(false);
  const [sponsorSegmentsError, setSponsorSegmentsError] = useState<string>('');
  const [ignoredSponsorUuids, setIgnoredSponsorUuids] = useState<string[]>([]);
  const [lastSkippedNotice, setLastSkippedNotice] = useState<SponsorSegment | null>(null);

  // Shared YouTube Account + Up Next Feed state
  const [ytCheckingAuth, setYtCheckingAuth] = useState<boolean>(true);
  const [ytNeedsAuth, setYtNeedsAuth] = useState<boolean>(true);
  const [ytAccessToken, setYtAccessToken] = useState<string | null>(null);
  const [ytIsSigningIn, setYtIsSigningIn] = useState<boolean>(false);
  const [ytChannel, setYtChannel] = useState<YouTubeChannelProfile | null>(null);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [ytLoadingAccount, setYtLoadingAccount] = useState<boolean>(false);
  const [ytAuthError, setYtAuthError] = useState<string>('');
  const [upNextVideos, setUpNextVideos] = useState<UpNextVideoItem[]>([]);
  const [upNextLoading, setUpNextLoading] = useState<boolean>(false);
  const [upNextError, setUpNextError] = useState<string>('');
  const [upNextFilter, setUpNextFilter] = useState<'all' | 'subscriptions' | 'account'>('all');
  const [upNextRefreshNonce, setUpNextRefreshNonce] = useState<number>(0);
  const playedUpNextIdsRef = useRef<string[]>([]);
  const [ytEngagement, setYtEngagement] = useState<YouTubeVideoEngagement | null>(null);
  const [ytEngagementLoading, setYtEngagementLoading] = useState<boolean>(false);
  const [ytRatingSubmitting, setYtRatingSubmitting] = useState<boolean>(false);
  const [ytEngagementError, setYtEngagementError] = useState<string>('');
  const [ytEngagementRefreshNonce, setYtEngagementRefreshNonce] = useState<number>(0);

  const [embedInitialSeekSec, setEmbedInitialSeekSec] = useState<number | undefined>(undefined);
  const pendingResumeSecRef = useRef<number | null>(null);
  const lastOfflinePosPersistAtRef = useRef<number>(0);
  const tvCompanionBootedRef = useRef<boolean>(false);

  const autoPipRef = useRef<boolean>(autoPictureInPicture);
  autoPipRef.current = autoPictureInPicture;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const watchRoomSeekBroadcastRef = useRef<((posSec: number) => void) | null>(null);
  const isApplyingRemoteSyncRef = useRef<boolean>(false);
  const sourceTypeRef = useRef<MediaSourceType>(sourceType);
  sourceTypeRef.current = sourceType;
  const activeMediaUrlRef = useRef<string>(activeMediaUrl);
  activeMediaUrlRef.current = activeMediaUrl;
  const loadNonceRef = useRef<number>(0);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const autoPlayTimerRef = useRef<number | null>(null);
  const pendingAutoPlayRef = useRef<boolean>(false);
  const dspByElementRef = useRef<WeakMap<HTMLMediaElement, AudioDSPChain>>(new WeakMap());
  const activeHistoryIdRef = useRef<string | null>(activeHistoryId);
  activeHistoryIdRef.current = activeHistoryId;
  const proxyAutoTriedForRef = useRef<string>('');
  const pendingFallbackEmbedRef = useRef<{
    kind: 'tiktok' | 'telegram' | 'embed';
    videoId?: string;
    embedUrl?: string;
    provider?: string;
    originalUrl: string;
    title: string;
  } | null>(null);

  const cancelPendingLoadEffects = useCallback(() => {
    resolveAbortRef.current?.abort();
    resolveAbortRef.current = null;
    pendingAutoPlayRef.current = false;
    pendingFallbackEmbedRef.current = null;
    if (autoPlayTimerRef.current !== null) {
      window.clearTimeout(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    safeSetStorageItem('velox_recent_links', JSON.stringify(recentLinks));
  }, [recentLinks]);

  useEffect(() => {
    safeSetStorageItem('velox_queue', JSON.stringify(queue));
    if (applyingCloudQueueRef.current) {
      applyingCloudQueueRef.current = false;
      return;
    }
    onQueueChange?.(queue);
  }, [queue, onQueueChange]);

  useEffect(() => {
    if (!cloudQueuePayload || cloudQueuePayload.nonce === lastCloudQueueNonceRef.current) return;
    lastCloudQueueNonceRef.current = cloudQueuePayload.nonce;
    applyingCloudQueueRef.current = true;
    setQueue(cloudQueuePayload.items);
  }, [cloudQueuePayload]);

  // Clear user-scoped in-memory lists immediately when signing out on a shared browser
  useEffect(() => {
    const onSessionReset = () => {
      applyingCloudQueueRef.current = true;
      setQueue([]);
      setRecentLinks([]);
      setCollections([]);
      setShareInbox([]);
      setCloudIncomingShares([]);
      setCloudSentShares([]);
      setProxyAudioEnabled(false);
      setRecoveryStatus(null);
      setLatestHealthReport(null);
      clearPreloadedNextItem();
    };
    const onSnapshotRestored = () => {
      applyingCloudQueueRef.current = true;
      setQueue(loadValidatedStorage('velox_queue', QueueItemsArraySchema, []));
    };
    const onStorageSync = (e: StorageEvent) => {
      if (e.key === 'velox_queue') {
        applyingCloudQueueRef.current = true;
        setQueue(loadValidatedStorage('velox_queue', QueueItemsArraySchema, []));
      }
    };
    window.addEventListener('velox:session-reset', onSessionReset);
    window.addEventListener('velox:snapshot-restored', onSnapshotRestored);
    window.addEventListener('storage', onStorageSync);
    return () => {
      window.removeEventListener('velox:session-reset', onSessionReset);
      window.removeEventListener('velox:snapshot-restored', onSnapshotRestored);
      window.removeEventListener('storage', onStorageSync);
    };
  }, []);

  // Clear YouTube recovery overlay whenever the loaded source changes
  useEffect(() => {
    setYtEmbedError(null);
  }, [sourceType, embedVideoId, registerWatchHistory, privateMode]);

  // Disarm exit-fullscreen guard and clear lock timers cleanly on unmount or exit
  useEffect(() => {
    if (!isFullscreen && exitFullscreenArmed) {
      setExitFullscreenArmed(false);
    }
  }, [isFullscreen, exitFullscreenArmed]);

  useEffect(() => {
    return () => {
      if (exitGuardTimerRef.current !== null) window.clearTimeout(exitGuardTimerRef.current);
      if (lockPulseTimerRef.current !== null) window.clearTimeout(lockPulseTimerRef.current);
      if (unlockHoldTimerRef.current !== null) window.clearTimeout(unlockHoldTimerRef.current);
    };
  }, []);

  const runGuardedAction = useCallback(
    (key: string, action: () => void, cooldownMs = 260) => {
      const now = performance.now();
      const last = actionCooldownRef.current.get(key) ?? 0;
      if (now - last < cooldownMs) return;
      actionCooldownRef.current.set(key, now);
      action();
    },
    []
  );

  const pulseLockedNotice = useCallback(() => {
    setLockPulse(true);
    if (lockPulseTimerRef.current !== null) window.clearTimeout(lockPulseTimerRef.current);
    lockPulseTimerRef.current = window.setTimeout(() => setLockPulse(false), 900);
  }, []);

  const lockPlayerControls = useCallback(() => {
    runGuardedAction(
      'lock-toggle',
      () => {
        setIsSettingsMenuOpen(false);
        setChaptersDrawerOpen(false);
        setAudioClipSheetOpen(false);
        setDrawMode(false);
        setIsPlayerLocked(true);
      },
      250
    );
  }, [runGuardedAction]);

  const handleUnlockTap = useCallback(() => {
    const now = performance.now();
    if (now - unlockLastTapRef.current <= 520) {
      unlockLastTapRef.current = 0;
      setIsPlayerLocked(false);
      setLockPulse(false);
      return;
    }
    unlockLastTapRef.current = now;
    pulseLockedNotice();
  }, [pulseLockedNotice]);

  const startUnlockHold = useCallback(() => {
    if (unlockHoldTimerRef.current !== null) window.clearTimeout(unlockHoldTimerRef.current);
    unlockHoldTimerRef.current = window.setTimeout(() => {
      unlockHoldTimerRef.current = null;
      setIsPlayerLocked(false);
      setLockPulse(false);
    }, 450);
  }, []);

  const cancelUnlockHold = useCallback(() => {
    if (unlockHoldTimerRef.current !== null) {
      window.clearTimeout(unlockHoldTimerRef.current);
      unlockHoldTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    safeSetStorageItem('velox_collections', JSON.stringify(collections));
  }, [collections]);

  useEffect(() => {
    safeSetStorageItem(OFFLINE_AUTONEXT_KEY, String(offlineAutoAdvance));
  }, [offlineAutoAdvance]);

  useEffect(() => {
    safeSetStorageItem('velox_yt_register_history', String(registerWatchHistory));
  }, [registerWatchHistory]);

  useEffect(() => {
    safeSetStorageItem('velox_video_quality', videoQuality);
  }, [videoQuality]);

  useEffect(() => {
    safeSetStorageItem('velox_adblock_config', JSON.stringify(adBlockConfig));
  }, [adBlockConfig]);

  useEffect(() => {
    safeSetStorageItem('velox_adblock_stats', JSON.stringify(adBlockStats));
  }, [adBlockStats]);

  useEffect(() => {
    safeSetStorageItem('velox_volume_boost', String(volumeBoost));
  }, [volumeBoost]);

  const lastHistoryPersistAtRef = useRef<number>(0);

  useEffect(() => {
    saveLocalShareInbox(shareInbox);
  }, [shareInbox]);

  // Subscribe to real-time incoming & sent direct link requests when signed in with verified email
  useEffect(() => {
    if (!authUser?.uid || !authUser.email || !authUser.emailVerified) {
      setCloudIncomingShares([]);
      setCloudSentShares([]);
      return;
    }
    const unsubIncoming = subscribeIncomingLinkShares(authUser.email, (items) => {
      setCloudIncomingShares(items);
    });
    const unsubSent = subscribeSentLinkShares(authUser.uid, (items) => {
      setCloudSentShares(items);
    });
    return () => {
      unsubIncoming();
      unsubSent();
    };
  }, [authUser?.uid, authUser?.email, authUser?.emailVerified]);

  const lookupAutoResumeSec = (
    sourceKind: WatchHistorySourceKind,
    opts: { videoId?: string; url?: string; fileName?: string },
    skipForPrivate = false
  ): number => {
    if (skipForPrivate || privateMode || !appSettings.autoResumePlayback) return 0;
    const id = buildHistoryEntryId(sourceKind, opts);
    const existing = appHistoryRef.current.find((item) => item.id === id);
    return resolveResumePosition(existing);
  };

  // Fetch rich video metadata (description, channel, subscribers, views, dates, end screens, recommendations)
  useEffect(() => {
    if (sourceType === 'sample') {
      setVideoDetails({
        sourceKind: 'sample',
        title: 'Reference Speech Cadence',
        channelName: 'Velox Audio Lab',
        description:
          'Built-in studio speech cadence clip for testing pitch-preserved speed curves (0.25x–20x), mono audio downmixing, loudness normalization, volume boost, and loop sections.',
        extraFacts: [{ label: 'Format', value: 'Reference WAV' }],
        endScreenElements: [],
        recommendations: [],
        fetchedAt: Date.now(),
      });
      setVideoDetailsError('');
      setVideoDetailsLoading(false);
      return;
    }

    if (sourceType === 'file') {
      setVideoDetails({
        sourceKind: 'file',
        title: sourceLabel || 'Local Video File',
        channelName: 'Local Device Storage',
        description:
          'Playing directly from your device with zero external uploads. Full Web Audio processing (mono downmix, loudness normalization, vocal clarity, and 400% volume boost) is available.',
        extraFacts: [{ label: 'Storage', value: activeOfflineId ? 'Offline Vault' : 'Local File' }],
        endScreenElements: [],
        recommendations: [],
        fetchedAt: Date.now(),
      });
      setVideoDetailsError('');
      setVideoDetailsLoading(false);
      return;
    }

    if (sourceType === 'twitch') {
      setVideoDetails({
        sourceKind: 'webpage',
        url: activeOriginalUrl || `https://www.twitch.tv/${embedVideoId}`,
        title: sourceLabel || `${embedVideoId} · Twitch Live`,
        channelName: embedVideoId || 'Twitch Channel',
        description:
          'Streaming live directly from Twitch with docked live chat. Use the Chat button inside the player controls to toggle chat visibility.',
        isLive: true,
        extraFacts: [{ label: 'Platform', value: 'Twitch Live' }],
        endScreenElements: [],
        recommendations: [],
        fetchedAt: Date.now(),
      });
      setVideoDetailsError('');
      setVideoDetailsLoading(false);
      return;
    }

    const queryParams = new URLSearchParams();
    if (sourceType === 'youtube' && embedVideoId) {
      queryParams.set('videoId', embedVideoId);
    } else if (activeOriginalUrl) {
      queryParams.set('url', activeOriginalUrl);
    } else if (activeMediaUrl && !activeMediaUrl.startsWith('blob:')) {
      queryParams.set('url', activeMediaUrl);
    } else {
      setVideoDetails(null);
      setVideoDetailsError('');
      setVideoDetailsLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setVideoDetailsLoading(true);
    setVideoDetailsError('');

    fetch(`/api/video-details?${queryParams.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json()) as {
          details?: VideoDetailsMetadata;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.details) {
          setVideoDetailsError(data.error || 'Could not load extra video details.');
          return;
        }
        setVideoDetails(data.details);
        if (data.details.title) {
          setSourceLabel((prev) =>
            !prev ||
            prev.startsWith('YouTube · ') ||
            prev.startsWith('Vimeo · ') ||
            prev === 'Direct Video' ||
            prev === 'HLS Stream'
              ? data.details!.title
              : prev
          );
        }
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setVideoDetailsError('Extra video details could not be loaded right now.');
      })
      .finally(() => {
        if (!cancelled) setVideoDetailsLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sourceType, embedVideoId, activeOriginalUrl, activeMediaUrl, activeOfflineId]);

  // Periodically persist watch position, duration, and speed for the active Velox history entry
  useEffect(() => {
    if (!recordAppHistory || privateMode || !activeHistoryId || sourceType === 'sample') return;
    if (currentTime <= 0 && duration <= 0) return;

    const now = Date.now();
    if (isPlaying && now - lastHistoryPersistAtRef.current < 10_000) return;
    lastHistoryPersistAtRef.current = now;

    onUpdateAppHistory((prev) => {
      const existing = prev.find((item) => item.id === activeHistoryId);
      if (!existing) return prev;
      return upsertWatchHistoryEntry(prev, {
        id: existing.id,
        sourceKind: existing.sourceKind,
        title: existing.title,
        url: existing.url,
        videoId: existing.videoId,
        hostname: existing.hostname,
        thumbnailUrl: existing.thumbnailUrl,
        watchedAt: now,
        lastPositionSec: currentTime,
        durationSec: duration > 0 ? duration : existing.durationSec,
        playbackSpeed: speed,
        incrementWatchCount: false,
      });
    });
  }, [
    recordAppHistory,
    privateMode,
    activeHistoryId,
    sourceType,
    currentTime,
    duration,
    speed,
    isPlaying,
    onUpdateAppHistory,
  ]);

  // Periodically persist playback resume position for the active offline video
  useEffect(() => {
    if (!activeOfflineId || sourceType !== 'file') return;
    if (currentTime <= 0 && duration <= 0) return;
    const now = Date.now();
    if (isPlaying && now - lastOfflinePosPersistAtRef.current < 2000) return;
    lastOfflinePosPersistAtRef.current = now;

    void updateOfflineVideoPosition(activeOfflineId, currentTime, duration).then(() => {
      if (!isPlaying) {
        void onRefreshOfflineRecords();
      }
    });
  }, [activeOfflineId, sourceType, currentTime, duration, isPlaying, onRefreshOfflineRecords]);

  // Load Video Chapters automatically when source switches
  useEffect(() => {
    setActiveLoopChapterId(null);

    if (sourceType === 'sample') {
      setChapters(normalizeChapterBounds(SAMPLE_REFERENCE_CHAPTERS, duration || 24, 'sample'));
      setChaptersAutoGenerated(false);
      setChaptersLoading(false);
      return;
    }

    if (sourceType === 'youtube' && embedVideoId) {
      if (!appSettings.autoLoadYouTubeChapters) {
        setChapters([]);
        setChaptersAutoGenerated(false);
        setChaptersLoading(false);
        return;
      }

      let cancelled = false;
      setChaptersLoading(true);
      setChaptersAutoGenerated(false);

      fetchYouTubeVideoChapters(embedVideoId, duration, ytAccessToken)
        .then((res) => {
          if (cancelled) return;
          setChapters(res.chapters);
          setChaptersAutoGenerated(res.isAutoGenerated);
        })
        .catch(() => {
          if (!cancelled) {
            setChapters([]);
            setChaptersAutoGenerated(false);
          }
        })
        .finally(() => {
          if (!cancelled) setChaptersLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    setChapters([]);
    setChaptersAutoGenerated(false);
    setChaptersLoading(false);
  }, [sourceType, embedVideoId, activeMediaUrl, appSettings.autoLoadYouTubeChapters]);

  // Extract timestamp chapters from non-YouTube video descriptions when available
  useEffect(() => {
    if (sourceType === 'youtube' || sourceType === 'sample') return;
    const desc = videoDetails?.description?.trim();
    if (!desc) return;
    const parsed = parseChaptersFromDescription(desc, duration, 'youtube-description');
    if (parsed.length === 0) return;
    setChapters((prev) => (prev.length > 0 ? prev : parsed));
  }, [sourceType, videoDetails?.description, duration]);

  // Keep chapter upper bounds synchronized once full media duration is known
  useEffect(() => {
    if (duration <= 0) return;
    setChapters((prev) =>
      prev.length > 0
        ? normalizeChapterBounds(
            prev,
            duration,
            prev[0]?.source || 'custom',
            Boolean(prev.some((c) => c.isAutoGenerated))
          )
        : prev
    );
  }, [duration]);

  const handleYouTubeSessionExpired = useCallback((message: string) => {
    clearCachedYouTubeToken();
    setYtAccessToken(null);
    setYtNeedsAuth(true);
    setYtAuthError(message);
    setUpNextError(message);
  }, []);

  const loadYouTubeAccount = useCallback(
    async (token: string) => {
      setYtLoadingAccount(true);
      setYtAuthError('');
      try {
        const profile = await fetchMyYouTubeChannel(token);
        setYtChannel(profile);
        const list = await fetchMyYouTubePlaylists(token, profile?.likesPlaylistId);
        setYtPlaylists(list);
      } catch (err) {
        if (err instanceof YouTubeAuthExpiredError) {
          handleYouTubeSessionExpired(err.message);
        } else {
          setYtAuthError(
            err instanceof Error ? err.message : 'Unable to load your YouTube channel data.'
          );
        }
      } finally {
        setYtLoadingAccount(false);
      }
    },
    [handleYouTubeSessionExpired]
  );

  useEffect(() => {
    const unsubscribe = initYouTubeAuth(
      (_user, token) => {
        setYtAccessToken(token);
        setYtNeedsAuth(false);
        setYtCheckingAuth(false);
        void loadYouTubeAccount(token);
      },
      () => {
        setYtAccessToken(null);
        setYtChannel(null);
        setYtPlaylists([]);
        setUpNextVideos([]);
        setYtNeedsAuth(true);
        setYtCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [loadYouTubeAccount]);

  const activeYouTubeVideoId = sourceType === 'youtube' ? embedVideoId : null;

  useEffect(() => {
    if (!ytAccessToken || ytNeedsAuth) {
      setUpNextVideos([]);
      setUpNextLoading(false);
      return;
    }

    let cancelled = false;
    setUpNextLoading(true);
    setUpNextError('');

    fetchYouTubeUpNextFeed(ytAccessToken, {
      excludeVideoId: activeYouTubeVideoId,
      excludeIds: playedUpNextIdsRef.current,
      filter: upNextFilter,
    })
      .then((items) => {
        if (!cancelled) {
          setUpNextVideos(items);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof YouTubeAuthExpiredError) {
          handleYouTubeSessionExpired(err.message);
        } else {
          setUpNextError(
            err instanceof Error ? err.message : 'Could not load your YouTube Up Next feed.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setUpNextLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    ytAccessToken,
    ytNeedsAuth,
    upNextFilter,
    activeYouTubeVideoId,
    upNextRefreshNonce,
    handleYouTubeSessionExpired,
  ]);

  useEffect(() => {
    if (!activeYouTubeVideoId) {
      setYtEngagement(null);
      setYtEngagementError('');
      setYtEngagementLoading(false);
      return;
    }

    let cancelled = false;
    setYtEngagementLoading(true);
    setYtEngagementError('');

    fetchYouTubeVideoEngagement(activeYouTubeVideoId, ytAccessToken)
      .then((data) => {
        if (!cancelled) {
          setYtEngagement(data);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof YouTubeAuthExpiredError) {
          handleYouTubeSessionExpired(err.message);
        } else {
          setYtEngagementError(
            err instanceof Error ? err.message : 'Unable to fetch YouTube likes and dislikes.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setYtEngagementLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeYouTubeVideoId, ytAccessToken, ytEngagementRefreshNonce, handleYouTubeSessionExpired]);

  const handleYouTubeSignIn = useCallback(async () => {
    setYtIsSigningIn(true);
    setYtAuthError('');
    setUpNextError('');
    try {
      const { accessToken: token } = await signInWithYouTube();
      setYtAccessToken(token);
      setYtNeedsAuth(false);
      await loadYouTubeAccount(token);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.';
      setYtAuthError(msg);
      setUpNextError(msg);
    } finally {
      setYtIsSigningIn(false);
    }
  }, [loadYouTubeAccount]);

  const handleYouTubeSignOut = useCallback(async () => {
    setYtAuthError('');
    setUpNextError('');
    await signOutYouTube();
    setYtAccessToken(null);
    setYtChannel(null);
    setYtPlaylists([]);
    setUpNextVideos([]);
    playedUpNextIdsRef.current = [];
    setYtNeedsAuth(true);
  }, []);

  const handlePlaylistCreated = useCallback((pl: YouTubePlaylistSummary) => {
    setYtPlaylists((prev) => (prev.some((p) => p.id === pl.id) ? prev : [pl, ...prev]));
  }, []);

  // Fetch SponsorBlock community segments whenever a YouTube video loads or categories change
  useEffect(() => {
    if (sourceType !== 'youtube' || !embedVideoId || !adBlockConfig.sponsorBlockEnabled) {
      setSponsorSegments([]);
      setSponsorSegmentsError('');
      setIsLoadingSponsorSegments(false);
      return;
    }

    let cancelled = false;
    setIsLoadingSponsorSegments(true);
    setSponsorSegmentsError('');

    fetchSponsorSegments(embedVideoId, adBlockConfig.sponsorCategories)
      .then((segs) => {
        if (!cancelled) {
          setSponsorSegments(segs);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSponsorSegments([]);
          setSponsorSegmentsError(
            err instanceof Error ? err.message : 'Unable to reach SponsorBlock.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingSponsorSegments(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceType, embedVideoId, adBlockConfig.sponsorBlockEnabled, adBlockConfig.sponsorCategories]);

  // Keep repeat section bounds strictly within the loaded video's duration
  useEffect(() => {
    const maxDur = Math.max(0.5, duration);
    if (loopResetPendingRef.current && duration > 0) {
      setLoopStart(0);
      setLoopEnd(maxDur);
      loopResetPendingRef.current = false;
      return;
    }
    setLoopStart((prevStart) => {
      const clampedStart = Math.max(0, Math.min(prevStart, Math.max(0, maxDur - 0.5)));
      setLoopEnd((prevEnd) => {
        const baseline = prevEnd <= 0 ? maxDur : prevEnd;
        return Math.min(maxDur, Math.max(clampedStart + 0.5, baseline));
      });
      return clampedStart;
    });
  }, [duration]);

  useEffect(() => {
    setBrowserMaxRate(detectBrowserMaxPlaybackRate());
    const url = createSpeechCadenceWavUrl();
    setSampleUrl(url);
    return () => {
      URL.revokeObjectURL(url);
      if (activeMediaUrlRef.current && activeMediaUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(activeMediaUrlRef.current);
      }
      cancelPendingLoadEffects();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (dspRef.current) {
        dspRef.current.context.close().catch(() => {});
        dspRef.current = null;
      }
      if (samplePipStreamRef.current) {
        samplePipStreamRef.current.getTracks().forEach((t) => t.stop());
        samplePipStreamRef.current = null;
      }
    };
  }, [cancelPendingLoadEffects]);

  const getActiveMedia = (): HTMLMediaElement | null => {
    if (sourceType === 'sample') return audioRef.current;
    if (sourceType === 'file' || sourceType === 'url' || sourceType === 'hls') return videoRef.current;
    return null;
  };

  // Resilient HLS & direct-media attachment via modular hook
  const handleHlsAdsBlocked = useCallback((count: number) => {
    setAdBlockStats((prev) => ({
      ...prev,
      adsBlocked: prev.adsBlocked + count,
    }));
  }, []);

  const tryActivateFallbackEmbed = useCallback((): boolean => {
    const fallback = pendingFallbackEmbedRef.current;
    if (!fallback) return false;
    pendingFallbackEmbedRef.current = null;
    pendingAutoPlayRef.current = false;
    setUrlError('');
    setProxyAudioEnabled(false);
    if (fallback.kind === 'embed' && fallback.embedUrl) {
      setSourceType('embed');
      setEmbedVideoId(fallback.embedUrl);
      setEmbedUrl(fallback.embedUrl);
      setEmbedProvider(fallback.provider || 'Embedded Video');
    } else if (fallback.videoId) {
      setSourceType(fallback.kind);
      setEmbedVideoId(fallback.videoId);
      setEmbedUrl('');
      setEmbedProvider(fallback.kind === 'tiktok' ? 'TikTok' : 'Telegram');
    } else {
      return false;
    }
    setActiveMediaUrl('');
    setSourceLabel((prev) => fallback.title || prev);
    setIsPlaying(true);
    setCurrentTime(0);
    setDuration(0);
    return true;
  }, []);

  useHlsStream({
    videoRef,
    hlsRef,
    sourceType:
      sourceType === 'tiktok' || sourceType === 'telegram' || sourceType === 'embed'
        ? 'url'
        : sourceType,
    activeMediaUrl,
    proxyAudioEnabled,
    bufferingPreset: appSettings.bufferingPreset,
    autoBufferControlEnabled: appSettings.autoBufferControlEnabled,
    playbackSpeed: speed,
    dataSaverEnabled: appSettings.dataSaverEnabled,
    lowLatencyLiveEnabled: appSettings.lowLatencyLiveEnabled,
    lowLatencyTargetSec: appSettings.lowLatencyTargetSec,
    dynamicThreadScalingEnabled: appSettings.dynamicThreadScalingEnabled,
    maxWorkerThreadsCap: appSettings.maxWorkerThreadsCap,
    nativeDimensions,
    batterySnapshot,
    isTabThrottled,
    adBlockConfig,
    effectiveVideoQuality,
    videoQualityRef,
    syncBufferedFromMedia,
    setActiveQualityLabel,
    setAvailableQualityLabels,
    setNativeDimensions,
    setIsBuffering,
    setBufferedRanges,
    setDvrRange,
    setUrlError,
    onAdsBlocked: handleHlsAdsBlocked,
    onFatalError: tryActivateFallbackEmbed,
    onRecoveryStep: handleHlsRecoveryStep,
    onQualitySwitch: handleHlsQualitySwitch,
    onBandwidthSample: handleHlsBandwidthSample,
  });

  // Client-side local audio clip engine (replace or layer over video, synced to speed/seek)
  const audioClip = useAudioClipSync({
    isPlaying,
    currentTime,
    speed,
    isMuted,
    masterVolume: Math.min(1, volumeBoost / 100),
    preservePitch: pitchMode !== 'raw-rate',
  });

  // Mute underlying HTML5 media whenever a custom audio clip is in Replace mode
  useEffect(() => {
    const media = getActiveMedia();
    if (!media) return;
    media.muted = isMuted || audioClip.isReplacingVideoAudio;
  }, [isMuted, audioClip.isReplacingVideoAudio, sourceType, activeMediaUrl]);

  // Close audio clip sheet cleanly on Escape key
  useEffect(() => {
    if (!audioClipSheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAudioClipSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audioClipSheetOpen]);

  // Close chapters slide-over drawer cleanly on Escape key
  useEffect(() => {
    if (!chaptersDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setChaptersDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chaptersDrawerOpen]);

  // Real battery / hardware probe for dynamic thread-pool scaling
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void probeBatterySnapshot().then((snap) => {
        if (alive) setBatterySnapshot(snap);
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Intelligent background tab throttling (drop visual rendering while keeping audio, or pause all)
  useEffect(() => {
    const mode = appSettings.backgroundTabThrottleEnabled
      ? appSettings.backgroundTabMode
      : 'off';
    const handleVisibility = () => {
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      if (mode === 'off') {
        setIsTabThrottled(false);
        return;
      }
      setIsTabThrottled(hidden);
      if (hidden && mode === 'pause-all') {
        const media = getActiveMedia();
        if (media && !media.paused) {
          media.pause();
        }
        setIsPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    handleVisibility();
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [appSettings.backgroundTabThrottleEnabled, appSettings.backgroundTabMode]);

  // Sync playbackRate, pitch preservation, and Web Audio DSP whenever controls change
  useEffect(() => {
    const media = getActiveMedia();
    if (!media) return;

    const preserve = pitchMode !== 'raw-rate';
    applyPitchPreservation(media, preserve);

    const targetNative = Math.min(speed, browserMaxRate);
    try {
      media.playbackRate = targetNative;
    } catch {
      // Ignore if browser rejects extreme rate
    }

    updateDSPProfile(dspRef.current, pitchMode, speed, clarityBoost);
    updateMonoAudio(dspRef.current, appSettings.monoAudioEnabled);
    updateLoudnessNormalization(dspRef.current, appSettings.loudnessNormalizeEnabled);
    updateVolumeBoost(dspRef.current, volumeBoost, isMuted);
    if (!dspActive) {
      try {
        media.volume = isMuted ? 0 : Math.min(1, Math.max(0, volumeBoost / 100));
      } catch {
        // Ignore read-only volume environments
      }
    }
  }, [
    speed,
    pitchMode,
    clarityBoost,
    volumeBoost,
    isMuted,
    dspActive,
    browserMaxRate,
    sourceType,
    activeMediaUrl,
    appSettings.monoAudioEnabled,
    appSettings.loudnessNormalizeEnabled,
  ]);

  // Frame-step bridge for HTML5 media above the browser's native playbackRate ceiling (e.g. 16x -> 20x)
  useEffect(() => {
    let rafId = 0;
    let lastTime = 0;

    const tick = (now: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const media = getActiveMedia();
      if (media && !media.paused && !media.ended) {
        const loop = loopConfigRef.current;
        const clipEnd = clipReplayEndRef.current;
        if (clipEnd !== null && media.currentTime >= clipEnd) {
          clipReplayEndRef.current = null;
          media.pause();
          media.currentTime = clipEnd;
          setCurrentTime(clipEnd);
          setIsPlaying(false);
          lastTime = now;
          rafId = requestAnimationFrame(tick);
          return;
        }
        if (
          appSettings.fastForwardModeEnabled &&
          speed > browserMaxRate &&
          Number.isFinite(media.duration) &&
          media.duration > 0
        ) {
          if (lastTime > 0) {
            const dt = (now - lastTime) / 1000;
            const extraRate = speed - browserMaxRate;
            if (dt > 0 && dt < 0.25) {
              const nextTime = media.currentTime + extraRate * dt;
              if (clipEnd !== null && nextTime >= clipEnd) {
                clipReplayEndRef.current = null;
                media.pause();
                media.currentTime = clipEnd;
                setCurrentTime(clipEnd);
                setIsPlaying(false);
              } else if (loop.enabled && loop.end > loop.start && nextTime >= loop.end) {
                media.currentTime = loop.start;
              } else if (nextTime >= media.duration) {
                if (loop.enabled) {
                  media.currentTime = loop.start;
                } else if (repeatVideoRef.current) {
                  media.currentTime = 0;
                } else if (!hasEndedRef.current && now >= replayGuardUntilRef.current) {
                  media.pause();
                  media.currentTime = media.duration;
                  setCurrentTime(media.duration);
                  handleMediaEndedRef.current();
                }
              } else {
                media.currentTime = nextTime;
              }
            }
          }
          lastTime = now;
        } else {
          lastTime = 0;
        }
        if (
          loop.enabled &&
          loop.end > loop.start &&
          (media.currentTime >= loop.end || media.currentTime < loop.start - 0.25)
        ) {
          media.currentTime = loop.start;
        }
        if (!isScrubbingRef.current && now - lastTimeEmitRef.current >= 80) {
          lastTimeEmitRef.current = now;
          setCurrentTime(media.currentTime);
        }
        if (dspRef.current?.normActive && Math.floor(now / 250) !== Math.floor(lastNormTick / 250)) {
          lastNormTick = now;
          tickLoudnessNormalizer(dspRef.current);
        }
      } else {
        lastTime = 0;
      }
      rafId = requestAnimationFrame(tick);
    };
    let lastNormTick = 0;

    if (isActiveTab && (sourceType === 'sample' || sourceType === 'file' || sourceType === 'url' || sourceType === 'hls')) {
      rafId = requestAnimationFrame(tick);
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [speed, browserMaxRate, sourceType, isActiveTab, appSettings.fastForwardModeEnabled]);

  // Reference canvas visualizer & live audio spectrum renderer (runs only when sample tab is active & visible)
  useEffect(() => {
    if (!isActiveTab || sourceType !== 'sample') return;
    let animId = 0;
    const freqData = new Uint8Array(64);

    const renderFrame = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        animId = requestAnimationFrame(renderFrame);
        return;
      }
      const canvas = canvasRef.current;
      const media = getActiveMedia();
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = '#070910';
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = 'rgba(0, 240, 255, 0.06)';
          ctx.lineWidth = 1;
          for (let x = 0; x <= w; x += 48) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y <= h; y += 48) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          const t = media ? media.currentTime : 0;
          const dur =
            media && Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 24;

          if (dspRef.current) {
            dspRef.current.analyser.getByteFrequencyData(freqData);
            const barCount = 36;
            const barWidth = (w - 48) / barCount;
            for (let i = 0; i < barCount; i++) {
              const val = freqData[i] / 255;
              const barH = Math.max(3, val * (h * 0.36));
              ctx.fillStyle = val > 0.55 ? 'rgba(255, 42, 109, 0.78)' : 'rgba(0, 240, 255, 0.38)';
              ctx.fillRect(24 + i * barWidth, h - 18 - barH, Math.max(2, barWidth - 3), barH);
            }
          }

          const cx = w / 2;
          const cy = h / 2 - 14;
          const radius = Math.min(w, h) * 0.26;

          ctx.strokeStyle = '#182238';
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();

          const angle = ((t * 1.4) % 1) * Math.PI * 2 - Math.PI / 2;
          ctx.strokeStyle = speed > 12 ? '#FF2A6D' : '#00F0FF';
          ctx.lineWidth = 8;
          ctx.lineCap = 'butt';
          ctx.beginPath();
          ctx.arc(cx, cy, radius, angle - 0.9, angle);
          ctx.stroke();

          ctx.fillStyle = '#E6F1FF';
          ctx.textAlign = 'center';
          ctx.font = '700 28px "JetBrains Mono", monospace';
          ctx.fillText(`${speed.toFixed(2)}x`, cx, cy + 6);

          ctx.fillStyle = '#8A9BB8';
          ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(
            `${t.toFixed(1)}s / ${dur.toFixed(0)}s · ${pitchMode === 'raw-rate' ? 'Raw Pitch' : 'Pitch Preserved'}`,
            cx,
            cy + 30
          );
        }
      }
      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [sourceType, speed, pitchMode, isActiveTab]);

  const ensureDSPConnected = (media: HTMLMediaElement) => {
    // Only connect Web Audio MediaElementSource on same-origin / blob media so cross-origin videos never mute due to CORS
    const src = media.currentSrc || media.getAttribute('src') || '';
    const isSameOriginOrBlob =
      src.startsWith('blob:') || src.startsWith(window.location.origin);

    const existingChain = dspByElementRef.current.get(media);
    if (!isSameOriginOrBlob) {
      // If this element was previously bound to a DSP chain, resume & bypass its gain gently rather than muting audio
      if (existingChain) {
        if (existingChain.context.state === 'suspended') {
          existingChain.context.resume().catch(() => {});
        }
      }
      setDspActive(false);
      return;
    }

    if (existingChain) {
      dspRef.current = existingChain;
      dspMediaElRef.current = media;
      if (existingChain.context.state === 'suspended') {
        existingChain.context.resume().catch(() => {});
      }
      updateDSPProfile(existingChain, pitchMode, speed, clarityBoost);
      updateMonoAudio(existingChain, appSettings.monoAudioEnabled);
      updateLoudnessNormalization(existingChain, appSettings.loudnessNormalizeEnabled);
      updateVolumeBoost(existingChain, volumeBoost, isMuted);
      setDspActive(true);
      return;
    }

    // Never call createMediaElementSource a second time on an already-bound element; cache per element
    const chain = attachAudioDSP(media);
    if (chain) {
      dspByElementRef.current.set(media, chain);
      dspRef.current = chain;
      dspMediaElRef.current = media;
      updateDSPProfile(chain, pitchMode, speed, clarityBoost);
      updateMonoAudio(chain, appSettings.monoAudioEnabled);
      updateLoudnessNormalization(chain, appSettings.loudnessNormalizeEnabled);
      updateVolumeBoost(chain, volumeBoost, isMuted);
      setDspActive(true);
    } else {
      setDspActive(false);
    }
  };

  const captureActiveVideoHistoryThumbnail = (video: HTMLVideoElement | null) => {
    const targetId = activeHistoryIdRef.current;
    if (!recordAppHistory || privateMode || !targetId || !video) return;
    if (sourceType !== 'url' && sourceType !== 'file') return;
    const frameDataUrl = captureVideoFrameThumbnail(video);
    if (!frameDataUrl) return;
    onUpdateAppHistory((prev) => {
      const existing = prev.find((item) => item.id === targetId);
      if (!existing || existing.thumbnailUrl) return prev;
      return prev.map((item) =>
        item.id === targetId ? { ...item, thumbnailUrl: frameDataUrl } : item
      );
    });
  };

  const ensureSamplePipStreamReady = async (): Promise<HTMLVideoElement | null> => {
    const canvas = canvasRef.current;
    const pipVid = samplePipVideoRef.current;
    if (!canvas || !pipVid || typeof canvas.captureStream !== 'function') return null;
    if (!samplePipStreamRef.current) {
      try {
        const stream = canvas.captureStream(30);
        samplePipStreamRef.current = stream;
        pipVid.srcObject = stream;
      } catch {
        return null;
      }
    }
    try {
      if (pipVid.paused) {
        await pipVid.play();
      }
    } catch {
      // Ignore if browser blocks play outside gesture
    }
    return pipVid;
  };

  const getPipTargetVideo = async (): Promise<HTMLVideoElement | null> => {
    const st = sourceTypeRef.current;
    if (st === 'file' || st === 'url' || st === 'hls') {
      return videoRef.current;
    }
    if (st === 'sample') {
      return ensureSamplePipStreamReady();
    }
    return null;
  };

  const requestVideoPiP = async (target: HTMLVideoElement): Promise<boolean> => {
    const webkitTarget = target as HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
    };
    if (typeof target.requestPictureInPicture === 'function') {
      await target.requestPictureInPicture();
      return true;
    }
    if (
      typeof webkitTarget.webkitSupportsPresentationMode === 'function' &&
      webkitTarget.webkitSupportsPresentationMode('picture-in-picture') &&
      typeof webkitTarget.webkitSetPresentationMode === 'function'
    ) {
      webkitTarget.webkitSetPresentationMode('picture-in-picture');
      return true;
    }
    return false;
  };

  const exitActivePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      const targets = [videoRef.current, samplePipVideoRef.current];
      for (const vid of targets) {
        const webkitVid = vid as
          | (HTMLVideoElement & {
              webkitPresentationMode?: string;
              webkitSetPresentationMode?: (mode: string) => void;
            })
          | null;
        if (
          webkitVid &&
          webkitVid.webkitPresentationMode === 'picture-in-picture' &&
          typeof webkitVid.webkitSetPresentationMode === 'function'
        ) {
          webkitVid.webkitSetPresentationMode('inline');
        }
      }
    } catch {
      // Ignore exit errors
    }
  };

  // Tear down sample captureStream when switching to a real video/embed source, or prime when playing with Auto-PiP
  useEffect(() => {
    if (sourceType === 'sample' && isPlaying && autoPictureInPicture) {
      void ensureSamplePipStreamReady();
    }
  }, [sourceType, isPlaying, autoPictureInPicture]);

  useEffect(() => {
    if (sourceType !== 'sample' && samplePipStreamRef.current) {
      if (document.pictureInPictureElement === samplePipVideoRef.current) {
        void exitActivePiP();
      }
      samplePipStreamRef.current.getTracks().forEach((t) => t.stop());
      samplePipStreamRef.current = null;
      if (samplePipVideoRef.current) {
        samplePipVideoRef.current.srcObject = null;
      }
    }
    setPipNotice('');
  }, [sourceType]);

  // Sync native autoPictureInPicture property & PiP lifecycle listeners
  useEffect(() => {
    const targets = [videoRef.current, samplePipVideoRef.current].filter(
      (v): v is HTMLVideoElement => Boolean(v)
    );

    const onEnter = () => {
      setIsPipActive(true);
      setPipNotice('');
    };
    const onLeave = () => {
      setIsPipActive(false);
    };
    const onWebkitMode = (e: Event) => {
      const el = e.currentTarget as HTMLVideoElement & { webkitPresentationMode?: string };
      if (el.webkitPresentationMode) {
        setIsPipActive(el.webkitPresentationMode === 'picture-in-picture');
      }
    };

    for (const vid of targets) {
      if ('autoPictureInPicture' in vid) {
        try {
          (vid as HTMLVideoElement & { autoPictureInPicture: boolean }).autoPictureInPicture =
            autoPictureInPicture;
        } catch {
          // Ignore unsupported setter
        }
      }
      vid.addEventListener('enterpictureinpicture', onEnter);
      vid.addEventListener('leavepictureinpicture', onLeave);
      vid.addEventListener('webkitpresentationmodechanged', onWebkitMode);
    }

    return () => {
      for (const vid of targets) {
        vid.removeEventListener('enterpictureinpicture', onEnter);
        vid.removeEventListener('leavepictureinpicture', onLeave);
        vid.removeEventListener('webkitpresentationmodechanged', onWebkitMode);
      }
    };
  }, [autoPictureInPicture, sourceType, activeMediaUrl]);

  // Sync MediaSession metadata, play/pause handlers, and Chromium Auto-PiP handler
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      if ('MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: sourceLabel || 'Velox Video',
          artist: 'Velox Speed Engine',
        });
      }
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // Ignore MediaSession errors
    }
  }, [sourceLabel, isPlaying]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const isEmbed =
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed';

    const handleAutoEnterPiP = async () => {
      if (!autoPipRef.current) return;
      if (
        sourceTypeRef.current === 'youtube' ||
        sourceTypeRef.current === 'vimeo' ||
        sourceTypeRef.current === 'twitch'
      )
        return;
      if (document.pictureInPictureElement) return;
      const target = await getPipTargetVideo();
      if (!target) return;
      try {
        await requestVideoPiP(target);
      } catch {
        // Ignore if browser blocks PiP
      }
    };

    try {
      navigator.mediaSession.setActionHandler(
        'enterpictureinpicture' as MediaSessionAction,
        autoPictureInPicture && !isEmbed ? handleAutoEnterPiP : null
      );
    } catch {
      // enterpictureinpicture action is only supported on Chromium browsers
    }

    return () => {
      try {
        navigator.mediaSession.setActionHandler(
          'enterpictureinpicture' as MediaSessionAction,
          null
        );
      } catch {
        // Ignore
      }
    };
  }, [autoPictureInPicture, sourceType]);

  // Automatic Picture-in-Picture fallback when leaving the tab or app
  useEffect(() => {
    const attemptAutoPiPOnLeave = async () => {
      if (!autoPipRef.current) return;
      if (!isPlayingRef.current) return;
      if (
        sourceTypeRef.current === 'youtube' ||
        sourceTypeRef.current === 'vimeo' ||
        sourceTypeRef.current === 'twitch'
      )
        return;
      if (document.pictureInPictureElement) return;
      const target = await getPipTargetVideo();
      if (!target) return;
      try {
        await requestVideoPiP(target);
      } catch {
        // Browser may require active MediaSession or prior video gesture
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void attemptAutoPiPOnLeave();
      }
    };

    const handlePageHide = () => {
      void attemptAutoPiPOnLeave();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  const togglePlay = async () => {
    if (
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed'
    ) {
      if (
        sourceType !== 'twitch' &&
        (hasEndedRef.current ||
          (!isLiveStreamRef.current && duration > 0 && currentTime >= duration - 0.12 && !(loopEnabled && loopEnd > loopStart)))
      ) {
        handleReplayVideo();
        return;
      }
      setIsPlaying((prev) => !prev);
      return;
    }

    const media = getActiveMedia();
    if (!media) return;
    setUrlError('');

    const mediaDur = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : duration;
    if (
      media.ended ||
      (hasEndedRef.current && mediaDur > 0 && media.currentTime >= mediaDur - 0.12 && !(loopEnabled && loopEnd > loopStart))
    ) {
      handleReplayVideo();
      return;
    }

    if (media.paused) {
      ensureDSPConnected(media);
      if (sourceType === 'sample') {
        void ensureSamplePipStreamReady();
      }
      if (
        loopEnabled &&
        loopEnd > loopStart &&
        (media.currentTime < loopStart || media.currentTime >= loopEnd)
      ) {
        media.currentTime = loopStart;
      }
      try {
        await media.play();
        setIsPlaying(true);
      } catch {
        setUrlError('Playback was blocked or the media stream cannot be decoded by this browser.');
      }
    } else {
      media.pause();
      if (sourceType === 'sample' && samplePipVideoRef.current && !samplePipVideoRef.current.paused) {
        samplePipVideoRef.current.pause();
      }
      setIsPlaying(false);
    }
  };

  // Keep the device screen awake during active visible playback
  useWakeLock(isPlaying);

  // Sleep Timer state with optional 30-second volume fade-out
  const [sleepTimerMode, setSleepTimerMode] = useState<'off' | 'duration' | 'end-of-video'>('off');
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const [sleepTimerFadeEnabled, setSleepTimerFadeEnabled] = useState<boolean>(true);
  const sleepTimerEndsAtRef = useRef<number | null>(null);
  const sleepPreFadeVolumeRef = useRef<number | null>(null);

  const restoreSleepFadeVolume = useCallback(() => {
    if (sleepPreFadeVolumeRef.current !== null) {
      const saved = sleepPreFadeVolumeRef.current;
      sleepPreFadeVolumeRef.current = null;
      setVolumeBoost(saved);
    }
  }, []);

  const cancelSleepTimer = useCallback(() => {
    sleepTimerEndsAtRef.current = null;
    setSleepTimerMode('off');
    setSleepTimerRemainingSec(null);
    restoreSleepFadeVolume();
  }, [restoreSleepFadeVolume]);

  const setSleepTimerMinutes = useCallback(
    (minutes: number) => {
      const safeMins = Math.max(1, Math.min(480, Math.round(minutes)));
      restoreSleepFadeVolume();
      sleepTimerEndsAtRef.current = Date.now() + safeMins * 60_000;
      setSleepTimerMode('duration');
      setSleepTimerRemainingSec(safeMins * 60);
      addBreadcrumb('timer', `Sleep timer set for ${safeMins}m`);
      notifyToast({
        kind: 'info',
        title: `Sleep timer set for ${safeMins} min`,
        description: sleepTimerFadeEnabled
          ? 'Volume will fade out over the final 30 seconds.'
          : 'Playback will pause when time runs out.',
        durationMs: 3200,
      });
    },
    [restoreSleepFadeVolume, sleepTimerFadeEnabled]
  );

  const setSleepTimerEndOfVideo = useCallback(() => {
    restoreSleepFadeVolume();
    sleepTimerEndsAtRef.current = null;
    setSleepTimerMode('end-of-video');
    setSleepTimerRemainingSec(null);
    addBreadcrumb('timer', 'Sleep timer set for end of video');
    notifyToast({
      kind: 'info',
      title: 'Sleep timer: End of video',
      description: 'Playback will pause after this video finishes.',
      durationMs: 3200,
    });
  }, [restoreSleepFadeVolume]);

  const volumeBoostRef = useRef<number>(volumeBoost);
  volumeBoostRef.current = volumeBoost;

  useEffect(() => {
    if (sleepTimerMode !== 'duration' || sleepTimerEndsAtRef.current === null) return;
    const tick = () => {
      const endsAt = sleepTimerEndsAtRef.current;
      if (endsAt === null) return;
      const remaining = Math.max(0, (endsAt - Date.now()) / 1000);
      setSleepTimerRemainingSec(remaining);
      if (sleepTimerFadeEnabled && remaining <= 30 && remaining > 0) {
        if (sleepPreFadeVolumeRef.current === null) {
          sleepPreFadeVolumeRef.current = volumeBoostRef.current;
        }
        const ratio = Math.max(0, Math.min(1, remaining / 30));
        const faded = Math.round((sleepPreFadeVolumeRef.current || 100) * ratio);
        setVolumeBoost(faded);
      }
      if (remaining <= 0) {
        sleepTimerEndsAtRef.current = null;
        setSleepTimerMode('off');
        setSleepTimerRemainingSec(null);
        const media = getActiveMedia();
        if (media) media.pause();
        if (samplePipVideoRef.current && !samplePipVideoRef.current.paused) {
          samplePipVideoRef.current.pause();
        }
        setIsPlaying(false);
        restoreSleepFadeVolume();
        addBreadcrumb('timer', 'Sleep timer finished — paused playback');
        notifyToast({
          kind: 'info',
          title: 'Sleep timer finished',
          description: 'Playback paused and volume restored.',
          durationMs: 4500,
        });
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, sleepTimerFadeEnabled, restoreSleepFadeVolume]);

  // Keep diagnostic recovery context fresh (title + safe host only)
  useEffect(() => {
    const host = extractSafeHost(activeOriginalUrl || activeMediaUrl || sourceType);
    setDiagnosticContext({ videoTitle: sourceLabel || '', videoHost: host });
  }, [sourceLabel, activeOriginalUrl, activeMediaUrl, sourceType]);

  // Persist last active remote video for session restore (throttled)
  const lastSessionSaveRef = useRef<number>(0);
  useEffect(() => {
    if (sourceType === 'sample' || !activeOriginalUrl || activeMediaUrl.startsWith('blob:')) return;
    const now = Date.now();
    if (now - lastSessionSaveRef.current < 1500 && isPlaying) return;
    lastSessionSaveRef.current = now;
    saveSessionPatch({
      activeVideo: {
        url: activeOriginalUrl,
        title: sourceLabel || '',
        positionSec: Math.max(0, Math.round(currentTime)),
        speed,
      },
    });
  }, [sourceType, activeOriginalUrl, activeMediaUrl, sourceLabel, currentTime, speed, isPlaying]);

  const toggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      const media = getActiveMedia();
      if (media && sourceType !== 'youtube' && sourceType !== 'vimeo' && sourceType !== 'twitch') {
        media.muted = next || audioClip.isReplacingVideoAudio;
      }
      return next;
    });
  };

  const handleSeek = (val: number, options?: { fast?: boolean }) => {
    if (!Number.isFinite(val)) return;
    if (sourceType === 'twitch') return;

    clipReplayEndRef.current = null;
    replayGuardUntilRef.current = 0;
    hasEndedRef.current = false;
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);

    if (sourceType === 'youtube' || sourceType === 'vimeo') {
      const liveDvr =
        sourceType === 'youtube' && isLiveStreamRef.current
          ? getEmbedLiveDvrRange(currentTime, duration, true)
          : DEFAULT_DVR_RANGE;
      if (isLiveStreamRef.current && sourceType === 'youtube' && !liveDvr.isSeekable) {
        return;
      }
      const clamped = clampSeekTarget(val, liveDvr, duration);
      const isAtEnd = !isLiveStreamRef.current && duration > 0 && clamped >= duration - 0.12;
      const target = isAtEnd ? duration : clamped;
      setCurrentTime(target);
      issueEmbedSeek(target);
      if (liveDvr.isLive && liveDvr.isSeekable) {
        setDvrRange(getEmbedLiveDvrRange(target, duration, true));
      }
      if (isAtEnd && !options?.fast) {
        if (!loopEnabled && !appSettings.repeatVideoEnabled) {
          setIsPlaying(false);
        }
        handleMediaEnded();
      }
      if (!options?.fast && !isApplyingRemoteSyncRef.current) {
        watchRoomSeekBroadcastRef.current?.(target);
      }
      return;
    }

    const media = getActiveMedia();
    if (!media) return;
    const effectiveDur =
      Number.isFinite(media.duration) && media.duration > 0 ? media.duration : duration;
    const isAtEnd = !isLiveStreamRef.current && effectiveDur > 0 && val >= effectiveDur - 0.12;
    const seekVal = isAtEnd && !options?.fast ? effectiveDur : val;

    const applied = seekMediaElement(media, seekVal, {
      fast: options?.fast,
      isLive: isLiveStreamRef.current,
    });
    if (applied === null) return;
    setCurrentTime(applied);
    if (isLiveStreamRef.current) {
      setDvrRange(getMediaDvrRange(media, applied, true));
      return;
    }
    if (isAtEnd && !options?.fast) {
      if (!loopEnabled && !appSettings.repeatVideoEnabled) {
        if (!media.paused) {
          media.pause();
        }
        if (sourceType === 'sample' && samplePipVideoRef.current && !samplePipVideoRef.current.paused) {
          samplePipVideoRef.current.pause();
        }
        setIsPlaying(false);
      }
      handleMediaEnded();
    }
    if (!options?.fast && !isApplyingRemoteSyncRef.current) {
      watchRoomSeekBroadcastRef.current?.(applied);
    }
  };

  const lastEmbedScrubSeekAtRef = useRef<number>(0);

  const scheduleScrubSeek = (val: number) => {
    setScrubPreviewTime(val);
    pendingScrubValRef.current = val;
    if (scrubRafRef.current !== null) return;
    scrubRafRef.current = requestAnimationFrame(() => {
      scrubRafRef.current = null;
      const target = pendingScrubValRef.current;
      pendingScrubValRef.current = null;
      if (target === null) return;
      if (sourceType === 'youtube' || sourceType === 'vimeo') {
        const now = performance.now();
        if (now - lastEmbedScrubSeekAtRef.current < 110) return;
        lastEmbedScrubSeekAtRef.current = now;
        handleSeek(target, { fast: true });
        return;
      }
      handleSeek(target, { fast: true });
    });
  };

  const commitScrub = (finalVal?: number) => {
    if (scrubRafRef.current !== null) {
      cancelAnimationFrame(scrubRafRef.current);
      scrubRafRef.current = null;
    }
    const target = finalVal ?? pendingScrubValRef.current ?? scrubPreviewTime;
    pendingScrubValRef.current = null;
    isScrubbingRef.current = false;
    setIsScrubbing(false);
    setScrubPreviewTime(null);
    if (target !== null && Number.isFinite(target)) {
      handleSeek(target, { fast: false });
    }
  };

  const recordAppHistoryStart = (params: {
    sourceKind: WatchHistorySourceKind;
    title: string;
    url?: string;
    videoId?: string;
    fileName?: string;
    thumbnailUrl?: string;
    durationSec?: number;
    initialPositionSec?: number;
    skipForPrivate?: boolean;
  }) => {
    if (params.skipForPrivate || privateMode) {
      onSetActiveHistoryId(null);
      return;
    }
    const id = buildHistoryEntryId(params.sourceKind, {
      videoId: params.videoId,
      url: params.url,
      fileName: params.fileName,
    });
    onSetActiveHistoryId(id);
    if (!recordAppHistory) return;

    let hostname: string | undefined;
    if (params.url) {
      try {
        hostname = new URL(params.url).hostname.replace(/^www\./, '');
      } catch {
        hostname = undefined;
      }
    }

    lastHistoryPersistAtRef.current = Date.now();
    onUpdateAppHistory((prev) =>
      upsertWatchHistoryEntry(prev, {
        id,
        sourceKind: params.sourceKind,
        title: params.title,
        url: params.url,
        videoId: params.videoId,
        hostname,
        thumbnailUrl: getHistoryThumbnail(params.sourceKind, params.videoId, params.thumbnailUrl),
        durationSec:
          params.durationSec && params.durationSec > 0 ? params.durationSec : undefined,
        watchedAt: Date.now(),
        lastPositionSec: params.initialPositionSec ?? 0,
        playbackSpeed: speed,
        incrementWatchCount: true,
      })
    );
  };

  const loadLocalFile = (file: File, options?: { offlineRecordId?: string; resumeSec?: number }) => {
    loadNonceRef.current += 1;
    cancelPendingLoadEffects();
    setIsResolvingLink(false);
    setUrlError('');
    if (activeMediaUrl && activeMediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(activeMediaUrl);
    }
    const objectUrl = URL.createObjectURL(file);
    const autoSec =
      options?.resumeSec === undefined
        ? lookupAutoResumeSec('file', { fileName: file.name })
        : 0;
    const resumeAt =
      options?.resumeSec !== undefined
        ? options.resumeSec > 0
          ? options.resumeSec
          : 0
        : autoSec;
    pendingResumeSecRef.current = resumeAt > 0 ? resumeAt : null;
    setResumedNotice(resumeAt >= 3 ? { sec: resumeAt, title: file.name } : null);
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setUpNextDismissedFor('');
    setProxyAudioEnabled(false);
    setEmbedInitialSeekSec(undefined);
    setLoopEnabled(false);
    setActiveLoopChapterId(null);
    setLoopStart(0);
    loopResetPendingRef.current = true;
    setActiveQueueId(null);
    setActiveOfflineId(options?.offlineRecordId ?? null);
    setActiveOriginalUrl('');
    setActiveLocalFile(file);
    setSourceType('file');
    setActiveMediaUrl(objectUrl);
    setEmbedVideoId('');
    setEmbedUrl('');
    setEmbedProvider('');
    setYtEmbedError(null);
    setSourceLabel(file.name);
    setIsPlaying(false);
    setCurrentTime(resumeAt);
    setBufferedRanges([]);
    recordAppHistoryStart({
      sourceKind: 'file',
      title: file.name,
      fileName: file.name,
      initialPositionSec: resumeAt,
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadLocalFile(file);
  };

  const recordRecentLink = (url: string, label: string, skipForPrivate = false) => {
    if (skipForPrivate || privateMode) return;
    setRecentLinks((prev) => {
      const filtered = prev.filter((item) => item.url !== url);
      return [{ url, label }, ...filtered].slice(0, 6);
    });
  };

  const loadVideoUrl = async (
    rawInput: string,
    options?: {
      queueItemId?: string | null;
      titleOverride?: string;
      resumeSec?: number;
      privateOverride?: boolean;
    }
  ) => {
    const nonce = ++loadNonceRef.current;
    const isPrivateLoad = Boolean(options?.privateOverride ?? privateMode);
    if (options?.privateOverride) {
      setPrivateMode(true);
    }
    cancelPendingLoadEffects();
    setIsResolvingLink(false);
    setUrlError('');
    const parsed = parseVideoLink(rawInput, {
      stripTrackers: adBlockConfig.stripTrackingParams || isPrivateLoad,
      strictHttpsOnly: Boolean(appSettings.strictHttpsOnly),
    });
    if ('error' in parsed) {
      setUrlError(parsed.error);
      return;
    }
    if (parsed.strippedTrackerCount && parsed.strippedTrackerCount > 0) {
      setAdBlockStats((prev) => ({
        ...prev,
        trackersStripped: prev.trackersStripped + (parsed.strippedTrackerCount || 0),
      }));
    }
    setIgnoredSponsorUuids([]);
    setLastSkippedNotice(null);
    setActiveLocalFile(null);

    if (options && 'queueItemId' in options) {
      setActiveQueueId(options.queueItemId ?? null);
    } else {
      const matchingQueueItem = queue.find((q) => q.url === parsed.originalUrl);
      setActiveQueueId(matchingQueueItem ? matchingQueueItem.id : null);
    }
    setActiveOfflineId(null);
    setActiveOriginalUrl(parsed.originalUrl);

    if (activeMediaUrl && activeMediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(activeMediaUrl);
    }
    setLoopEnabled(false);
    setActiveLoopChapterId(null);
    setLoopStart(0);
    loopResetPendingRef.current = true;
    setBufferedRanges([]);
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setUpNextDismissedFor('');
    setProxyAudioEnabled(false);
    proxyAutoTriedForRef.current = '';
    pendingFallbackEmbedRef.current = null;
    pendingAutoPlayRef.current = false;
    setEmbedUrl('');
    setEmbedProvider('');
    setYtEmbedError(null);

    const autoSec =
      options?.resumeSec === undefined && !isPrivateLoad
        ? lookupAutoResumeSec(
            parsed.kind === 'youtube'
              ? 'youtube'
              : parsed.kind === 'vimeo'
                ? 'vimeo'
                : parsed.kind === 'hls'
                  ? 'hls'
                  : 'url',
            {
              videoId:
                parsed.kind === 'youtube' || parsed.kind === 'vimeo'
                  ? parsed.videoId
                  : undefined,
              url: parsed.originalUrl,
            },
            isPrivateLoad
          )
        : 0;
    const resumeAt =
      options?.resumeSec !== undefined
        ? options.resumeSec > 0
          ? options.resumeSec
          : 0
        : autoSec;
    pendingResumeSecRef.current = resumeAt > 0 ? resumeAt : null;

    const displayLabel = options?.titleOverride || parsed.label;
    setResumedNotice(resumeAt >= 3 ? { sec: resumeAt, title: displayLabel } : null);

    if (parsed.kind === 'youtube') {
      setEmbedInitialSeekSec(resumeAt > 0 ? resumeAt : undefined);
      setSourceType('youtube');
      setEmbedVideoId(parsed.videoId);
      setActiveMediaUrl('');
      setSourceLabel(displayLabel);
      setIsPlaying(true);
      setCurrentTime(resumeAt);
      setDspActive(false);
      recordRecentLink(parsed.originalUrl, displayLabel, isPrivateLoad);
      recordAppHistoryStart({
        sourceKind: 'youtube',
        title: displayLabel,
        url: parsed.originalUrl,
        videoId: parsed.videoId,
        initialPositionSec: resumeAt,
        skipForPrivate: isPrivateLoad,
      });
      return;
    }

    if (parsed.kind === 'vimeo') {
      setEmbedInitialSeekSec(resumeAt > 0 ? resumeAt : undefined);
      setSourceType('vimeo');
      setEmbedVideoId(parsed.videoId);
      setActiveMediaUrl('');
      setSourceLabel(displayLabel);
      setIsPlaying(true);
      setCurrentTime(resumeAt);
      setDspActive(false);
      setLiveChatDetectedLive(false);
      setLiveChatHasData(false);
      setShowLiveChat(false);
      recordRecentLink(parsed.originalUrl, displayLabel, isPrivateLoad);
      recordAppHistoryStart({
        sourceKind: 'vimeo',
        title: displayLabel,
        url: parsed.originalUrl,
        videoId: parsed.videoId,
        initialPositionSec: resumeAt,
        skipForPrivate: isPrivateLoad,
      });
      return;
    }

    if (parsed.kind === 'twitch') {
      setEmbedInitialSeekSec(undefined);
      setSourceType('twitch');
      setEmbedVideoId(parsed.channel);
      setActiveMediaUrl('');
      setSourceLabel(displayLabel);
      setIsPlaying(true);
      setCurrentTime(0);
      setDuration(0);
      setDspActive(false);
      setLiveChatDetectedLive(true);
      setLiveChatHasData(true);
      setShowLiveChat(true);
      recordRecentLink(parsed.originalUrl, displayLabel, isPrivateLoad);
      recordAppHistoryStart({
        sourceKind: 'url',
        title: displayLabel,
        url: parsed.originalUrl,
        initialPositionSec: 0,
        skipForPrivate: isPrivateLoad,
      });
      return;
    }

    if (parsed.kind === 'hls' || parsed.kind === 'direct') {
      setEmbedInitialSeekSec(undefined);
      setSourceType(parsed.kind === 'hls' ? 'hls' : 'url');
      setActiveMediaUrl(parsed.streamUrl);
      setEmbedVideoId('');
      setSourceLabel(displayLabel);
      setIsPlaying(false);
      setCurrentTime(resumeAt);
      recordRecentLink(parsed.originalUrl, displayLabel, isPrivateLoad);
      recordAppHistoryStart({
        sourceKind: parsed.kind === 'hls' ? 'hls' : 'url',
        title: displayLabel,
        url: parsed.originalUrl,
        initialPositionSec: resumeAt,
        skipForPrivate: isPrivateLoad,
      });
      // Auto-start playback once media can play
      pendingAutoPlayRef.current = true;
      return;
    }

    // Webpage link fallback: resolve hosted video via backend extractor
    const controller = new AbortController();
    resolveAbortRef.current = controller;
    setIsResolvingLink(true);
    try {
      const res = await fetch('/api/resolve-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: parsed.originalUrl }),
        signal: controller.signal,
      });
      if (loadNonceRef.current !== nonce) return;

      const data = (await res.json()) as {
        streamUrl?: string;
        embedUrl?: string;
        provider?: string;
        videoId?: string;
        channel?: string;
        originalUrl?: string;
        thumbnailUrl?: string;
        durationSec?: number;
        kind?: 'youtube' | 'vimeo' | 'twitch' | 'tiktok' | 'telegram' | 'embed' | 'hls' | 'direct';
        title?: string;
        proxyRecommended?: boolean;
        fallbackEmbed?: {
          kind: 'tiktok' | 'telegram' | 'embed';
          videoId?: string;
          embedUrl?: string;
          provider?: string;
          originalUrl: string;
          title: string;
        };
        error?: string;
      };
      if (loadNonceRef.current !== nonce) return;

      if (!res.ok) {
        setUrlError(
          data.error ||
            'No playable stream found on that webpage. Open it in your browser and launch the Velox Floating HUD.'
        );
        return;
      }

      const resolvedLabel = options?.titleOverride || data.title || parsed.label;
      const resolvedOriginUrl = data.originalUrl || parsed.originalUrl;

      if (data.kind === 'youtube' && data.videoId) {
        setActiveOriginalUrl(resolvedOriginUrl);
        setCustomUrlInput(resolvedOriginUrl);
        setEmbedInitialSeekSec(resumeAt > 0 ? resumeAt : undefined);
        setSourceType('youtube');
        setEmbedVideoId(data.videoId);
        setActiveMediaUrl('');
        setSourceLabel(resolvedLabel);
        setIsPlaying(true);
        setCurrentTime(resumeAt);
        setDspActive(false);
        recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
        recordAppHistoryStart({
          sourceKind: 'youtube',
          title: resolvedLabel,
          url: resolvedOriginUrl,
          videoId: data.videoId,
          initialPositionSec: resumeAt,
          skipForPrivate: isPrivateLoad,
        });
        return;
      }

      if (data.kind === 'vimeo' && data.videoId) {
        setActiveOriginalUrl(resolvedOriginUrl);
        setCustomUrlInput(resolvedOriginUrl);
        setEmbedInitialSeekSec(resumeAt > 0 ? resumeAt : undefined);
        setSourceType('vimeo');
        setEmbedVideoId(data.videoId);
        setActiveMediaUrl('');
        setSourceLabel(resolvedLabel);
        setIsPlaying(true);
        setCurrentTime(resumeAt);
        setDspActive(false);
        setLiveChatDetectedLive(false);
        setLiveChatHasData(false);
        setShowLiveChat(false);
        recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
        recordAppHistoryStart({
          sourceKind: 'vimeo',
          title: resolvedLabel,
          url: resolvedOriginUrl,
          videoId: data.videoId,
          initialPositionSec: resumeAt,
          skipForPrivate: isPrivateLoad,
        });
        return;
      }

      if (data.kind === 'twitch' && data.channel) {
        setActiveOriginalUrl(resolvedOriginUrl);
        setCustomUrlInput(resolvedOriginUrl);
        setEmbedInitialSeekSec(undefined);
        setSourceType('twitch');
        setEmbedVideoId(data.channel);
        setActiveMediaUrl('');
        setSourceLabel(resolvedLabel);
        setIsPlaying(true);
        setCurrentTime(0);
        setDuration(0);
        setDspActive(false);
        setLiveChatDetectedLive(true);
        setLiveChatHasData(true);
        setShowLiveChat(true);
        recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
        recordAppHistoryStart({
          sourceKind: 'url',
          title: resolvedLabel,
          url: resolvedOriginUrl,
          initialPositionSec: 0,
          skipForPrivate: isPrivateLoad,
        });
        return;
      }

      if ((data.kind === 'tiktok' || data.kind === 'telegram') && data.videoId) {
        setActiveOriginalUrl(resolvedOriginUrl);
        setCustomUrlInput(resolvedOriginUrl);
        setEmbedInitialSeekSec(undefined);
        setSourceType(data.kind);
        setEmbedVideoId(data.videoId);
        setEmbedUrl('');
        setEmbedProvider(data.kind === 'tiktok' ? 'TikTok' : 'Telegram');
        setActiveMediaUrl('');
        setSourceLabel(resolvedLabel);
        setIsPlaying(true);
        setCurrentTime(0);
        setDuration(0);
        setDspActive(false);
        setLiveChatDetectedLive(false);
        setLiveChatHasData(false);
        setShowLiveChat(false);
        recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
        recordAppHistoryStart({
          sourceKind: 'url',
          title: resolvedLabel,
          url: resolvedOriginUrl,
          thumbnailUrl: data.thumbnailUrl,
          durationSec: data.durationSec,
          initialPositionSec: 0,
          skipForPrivate: isPrivateLoad,
        });
        return;
      }

      if (data.kind === 'embed' && data.embedUrl) {
        setActiveOriginalUrl(resolvedOriginUrl);
        setCustomUrlInput(resolvedOriginUrl);
        setEmbedInitialSeekSec(undefined);
        setSourceType('embed');
        setEmbedVideoId(data.embedUrl);
        setEmbedUrl(data.embedUrl);
        setEmbedProvider(data.provider || 'Embedded Video');
        setActiveMediaUrl('');
        setSourceLabel(resolvedLabel);
        setIsPlaying(true);
        setCurrentTime(0);
        setDuration(data.durationSec && data.durationSec > 0 ? data.durationSec : 0);
        setDspActive(false);
        setLiveChatDetectedLive(false);
        setLiveChatHasData(false);
        setShowLiveChat(false);
        recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
        recordAppHistoryStart({
          sourceKind: 'url',
          title: resolvedLabel,
          url: resolvedOriginUrl,
          thumbnailUrl: data.thumbnailUrl,
          durationSec: data.durationSec,
          initialPositionSec: 0,
          skipForPrivate: isPrivateLoad,
        });
        return;
      }

      if (!data.streamUrl) {
        setUrlError(
          data.error ||
            'No playable stream found on that webpage. Open it in your browser and launch the Velox Floating HUD.'
        );
        return;
      }

      pendingFallbackEmbedRef.current = data.fallbackEmbed || null;
      if (data.proxyRecommended) {
        proxyAutoTriedForRef.current = data.streamUrl;
        setProxyAudioEnabled(true);
      }
      setEmbedInitialSeekSec(undefined);
      setSourceType(data.kind === 'hls' ? 'hls' : 'url');
      setActiveMediaUrl(data.streamUrl);
      setEmbedVideoId('');
      setEmbedUrl('');
      setEmbedProvider('');
      setSourceLabel(resolvedLabel);
      setIsPlaying(false);
      setCurrentTime(resumeAt);
      pendingAutoPlayRef.current = true;
      recordRecentLink(resolvedOriginUrl, resolvedLabel, isPrivateLoad);
      recordAppHistoryStart({
        sourceKind: data.kind === 'hls' ? 'hls' : 'url',
        title: resolvedLabel,
        url: resolvedOriginUrl,
        thumbnailUrl: data.thumbnailUrl,
        durationSec: data.durationSec,
        initialPositionSec: resumeAt,
        skipForPrivate: isPrivateLoad,
      });
    } catch (err) {
      if (
        loadNonceRef.current !== nonce ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setUrlError('Could not reach the link resolver. Check your connection or paste a direct video URL.');
    } finally {
      if (loadNonceRef.current === nonce) {
        resolveAbortRef.current = null;
        setIsResolvingLink(false);
      }
    }
  };

  const checkCompatibilityBeforeLoad = async (
    rawInput: string,
    opts?: { allowWarning?: boolean; skipRemote?: boolean }
  ): Promise<boolean> => {
    const trimmed = rawInput.trim();
    if (!trimmed) return false;

    const currentMatches =
      linkCompat &&
      trimmed === customUrlInput.trim() &&
      linkCompat.status !== 'idle' &&
      linkCompat.status !== 'checking' &&
      !isCheckingCompat;

    const local = currentMatches
      ? linkCompat
      : evaluateLinkCompatibilityLocal(trimmed, {
          strictHttpsOnly: Boolean(appSettings.strictHttpsOnly),
        });

    if (local.status === 'idle') {
      return true;
    }

    setLinkCompat(local);

    if (local.status === 'incompatible') {
      setUrlError(
        local.recommendation ? `${local.message} ${local.recommendation}` : local.message
      );
      return false;
    }

    if (local.status === 'warning' && !opts?.allowWarning) {
      return false;
    }

    if (!opts?.skipRemote && local.shouldRemoteProbe && local.normalizedUrl && !currentMatches) {
      setIsCheckingCompat(true);
      try {
        const remote = await checkRemoteLinkCompatibility(local.normalizedUrl);
        const merged = mergeCompatibilityReports(local, remote);
        setLinkCompat(merged);
        if (merged.status === 'incompatible') {
          setUrlError(
            merged.recommendation ? `${merged.message} ${merged.recommendation}` : merged.message
          );
          return false;
        }
        if (merged.status === 'warning' && !opts?.allowWarning) {
          return false;
        }
      } finally {
        setIsCheckingCompat(false);
      }
    }

    return true;
  };

  const handleLoadUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customUrlInput.trim();
    if (!trimmed) return;
    if (linkCompat && linkCompat.status === 'incompatible') {
      setUrlError(
        linkCompat.recommendation
          ? `${linkCompat.message} ${linkCompat.recommendation}`
          : linkCompat.message
      );
      return;
    }
    const local = evaluateLinkCompatibilityLocal(trimmed, {
      strictHttpsOnly: Boolean(appSettings.strictHttpsOnly),
    });
    if (local.status === 'incompatible') {
      setLinkCompat(local);
      setUrlError(
        local.recommendation ? `${local.message} ${local.recommendation}` : local.message
      );
      return;
    }
    void loadVideoUrl(trimmed);
  };

  const handleOneTapPaste = async () => {
    setUrlError('');
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setUrlError('Clipboard read permission unavailable—tap the link box and paste manually.');
        return;
      }
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (!trimmed) {
        setUrlError('Your clipboard is empty. Copy a video link first.');
        return;
      }
      setCustomUrlInput(trimmed);
      const canAutoPlay = await checkCompatibilityBeforeLoad(trimmed, { allowWarning: false });
      if (canAutoPlay) {
        await loadVideoUrl(trimmed);
      }
    } catch {
      setUrlError('Allow clipboard access or paste the link directly into the box.');
    }
  };

  const switchToSample = () => {
    loadNonceRef.current += 1;
    cancelPendingLoadEffects();
    setIsResolvingLink(false);
    setUrlError('');
    if (activeMediaUrl && activeMediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(activeMediaUrl);
    }
    pendingResumeSecRef.current = null;
    setResumedNotice(null);
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setUpNextDismissedFor('');
    setProxyAudioEnabled(false);
    setEmbedInitialSeekSec(undefined);
    onSetActiveHistoryId(null);
    setActiveOfflineId(null);
    setLoopEnabled(false);
    setActiveLoopChapterId(null);
    setLoopStart(0);
    loopResetPendingRef.current = true;
    setActiveQueueId(null);
    setActiveOriginalUrl('');
    setActiveLocalFile(null);
    setSourceType('sample');
    setEmbedVideoId('');
    setEmbedUrl('');
    setEmbedProvider('');
    setYtEmbedError(null);
    setActiveMediaUrl('');
    setSourceLabel('Reference Speech Cadence');
    setIsPlaying(false);
    setCurrentTime(0);
    setBufferedRanges([]);
    setShowLiveChat(false);
    setLiveChatDetectedLive(false);
    setLiveChatHasData(false);
    setLiveViewerText('');
  };

  const handlePlaySharedBundle = async (bundle: LocalShareBundle) => {
    setSpeed(Math.max(0.25, Math.min(20, bundle.playbackSpeed || 1)));
    onUpdateAppSettings((prev) => ({
      ...prev,
      audioOnlyMode: Boolean(bundle.audioOnlyMode),
      monoAudioEnabled: Boolean(bundle.monoAudioEnabled),
      loudnessNormalizeEnabled: Boolean(bundle.loudnessNormalizeEnabled),
    }));
    if (bundle.embeddedMediaDataUrl && bundle.embeddedMimeType) {
      try {
        const blob = await dataUrlToBlob(bundle.embeddedMediaDataUrl);
        const file = new File([blob], bundle.title || 'shared-video.mp4', {
          type: bundle.embeddedMimeType,
        });
        loadLocalFile(file, { resumeSec: bundle.resumeSec || 0 });
        return;
      } catch {
        setUrlError('Could not unpack the embedded media from this shared video bundle.');
      }
    }
    if (bundle.sourceUrl) {
      const targetUrl = bundle.sourceUrl;
      requestSafeLinkOpen({
        url: targetUrl,
        source: 'share',
        savedOriginUrl: bundle.hostWebsiteUrl,
        label: bundle.title,
        onApproved: (approvedUrl) => {
          setCustomUrlInput(approvedUrl);
          void loadVideoUrl(approvedUrl, {
            titleOverride: bundle.title,
            resumeSec: bundle.resumeSec || 0,
          });
        },
      });
    } else if (bundle.sourceKind === 'sample') {
      switchToSample();
    } else {
      setUrlError('This shared item does not include playable media.');
    }
  };

  // Boot Smart TV Companion mode & shared video link from query params (?tv=1&src=...&vxshare=...)
  useEffect(() => {
    if (tvCompanionBootedRef.current || typeof window === 'undefined') return;
    tvCompanionBootedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1') {
      setTvModeActive(true);
    }
    const spdParam = parseFloat(params.get('spd') || '');
    if (Number.isFinite(spdParam) && spdParam >= 0.25 && spdParam <= 20) {
      setSpeed(Math.round(spdParam * 100) / 100);
    }
    const shareCodeParam = params.get('vxshare');
    if (shareCodeParam) {
      void fetchServerShareCode(shareCodeParam)
        .then((bundle) => {
          const pendingBundle: LocalShareBundle = {
            ...bundle,
            approvalStatus: 'pending',
          };
          setShareInbox((prev) =>
            [pendingBundle, ...prev.filter((i) => i.id !== pendingBundle.id)].slice(0, 40)
          );
          setShareModalTab('receive');
          setShareModalOpen(true);
        })
        .catch(() => {
          setUrlError('Shared video code was not found or has expired.');
        });
      return;
    }
    const srcParam = params.get('src');
    const tParam = parseFloat(params.get('t') || '0');
    if (srcParam) {
      setCustomUrlInput(srcParam);
      void loadVideoUrl(srcParam, {
        resumeSec: Number.isFinite(tParam) && tParam > 0 ? tParam : 0,
      });
    }
  }, []);

  const focusPlayerStage = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = playerContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      el.focus({ preventScroll: true });
    });
  }, []);

  const showGestureLabel = useCallback((label: string, durationMs = 950) => {
    setGestureFeedback({ label, nonce: Date.now() });
    if (gestureFeedbackTimerRef.current !== null) {
      window.clearTimeout(gestureFeedbackTimerRef.current);
    }
    gestureFeedbackTimerRef.current = window.setTimeout(() => {
      setGestureFeedback(null);
      gestureFeedbackTimerRef.current = null;
    }, durationMs);
  }, []);

  const openPlayerMenuToPage = useCallback((page: PlayerMenuPage) => {
    setSettingsMenuPageRequest({ page, nonce: Date.now() });
    setIsSettingsMenuOpen(true);
    revealControls();
  }, []);

  const handlePlayQueueItem = (item: QueueItem) => {
    requestSafeLinkOpen({
      url: item.url,
      source: 'bookmark',
      savedOriginUrl: item.hostname ? `https://${item.hostname}` : undefined,
      label: item.title,
      onApproved: (approvedUrl) => {
        const preloaded = getPreloadedNextItem(item.id, approvedUrl);
        if (preloaded) {
          clearPreloadedNextItem();
        }
        setCustomUrlInput(approvedUrl);
        void loadVideoUrl(approvedUrl, {
          queueItemId: item.id,
          titleOverride: preloaded?.preview?.title || item.title,
        });
        focusPlayerStage();
      },
    });
  };

  useEffect(() => {
    if (!historyPlayRequest) return;
    const { entry, resumeFromSaved } = historyPlayRequest;
    if (!entry.url) return;
    const resumeSec = resumeFromSaved && entry.lastPositionSec > 0 ? entry.lastPositionSec : 0;
    setCustomUrlInput(entry.url);
    void loadVideoUrl(entry.url, {
      titleOverride: entry.title,
      resumeSec,
    });
    focusPlayerStage();
  }, [historyPlayRequest?.nonce, focusPlayerStage]);

  const didRestoreSessionVideoRef = useRef(false);
  useEffect(() => {
    if (didRestoreSessionVideoRef.current || !initialSessionVideo?.url) return;
    didRestoreSessionVideoRef.current = true;
    setCustomUrlInput(initialSessionVideo.url);
    if (Number.isFinite(initialSessionVideo.speed) && initialSessionVideo.speed >= 0.25) {
      setSpeed(Math.min(20, initialSessionVideo.speed));
    }
    addBreadcrumb('nav', 'Restored last video session');
    void loadVideoUrl(initialSessionVideo.url, {
      titleOverride: initialSessionVideo.title || undefined,
      resumeSec: initialSessionVideo.positionSec > 1 ? initialSessionVideo.positionSec : 0,
    });
  }, [initialSessionVideo]);

  useEffect(() => {
    if (!historyQueueRequest) return;
    const { entry } = historyQueueRequest;
    if (!entry.url) return;
    const host = (entry.hostname || '').toLowerCase();
    const badge: QueueItem['sourceKind'] =
      entry.sourceKind === 'youtube'
        ? 'YouTube'
        : entry.sourceKind === 'vimeo'
          ? 'Vimeo'
          : entry.sourceKind === 'hls'
            ? 'HLS'
            : host.includes('odysee.com') || host.includes('lbry.tv')
              ? 'Odysee'
              : host.includes('rumble.com')
                ? 'Rumble'
                : host.includes('bitchute.com')
                  ? 'BitChute'
                  : host.includes('twitch.tv')
                    ? 'Twitch'
                    : 'Direct';
    handleInsertLinks(
      [
        {
          id: `q-hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url: entry.url,
          title: entry.title,
          hostname: entry.hostname || 'video',
          sourceKind: badge,
          thumbnailUrl:
            entry.thumbnailUrl && /^https?:\/\//i.test(entry.thumbnailUrl)
              ? entry.thumbnailUrl
              : undefined,
          durationSec: entry.durationSec > 0 ? entry.durationSec : undefined,
          addedAt: Date.now(),
        },
      ],
      false
    );
  }, [historyQueueRequest?.nonce]);

  useEffect(() => {
    if (!historyPlayNextRequest) return;
    const { entry } = historyPlayNextRequest;
    if (!entry.url) return;
    const host = (entry.hostname || '').toLowerCase();
    const badge: QueueItem['sourceKind'] =
      entry.sourceKind === 'youtube'
        ? 'YouTube'
        : entry.sourceKind === 'vimeo'
          ? 'Vimeo'
          : entry.sourceKind === 'hls'
            ? 'HLS'
            : host.includes('odysee.com') || host.includes('lbry.tv')
              ? 'Odysee'
              : host.includes('rumble.com')
                ? 'Rumble'
                : host.includes('bitchute.com')
                  ? 'BitChute'
                  : host.includes('twitch.tv')
                    ? 'Twitch'
                    : 'Direct';
    const nextItem: QueueItem = {
      id: `q-hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: entry.url,
      title: entry.title,
      hostname: entry.hostname || 'video',
      sourceKind: badge,
      thumbnailUrl:
        entry.thumbnailUrl && /^https?:\/\//i.test(entry.thumbnailUrl)
          ? entry.thumbnailUrl
          : undefined,
      durationSec: entry.durationSec > 0 ? entry.durationSec : undefined,
      addedAt: Date.now(),
    };
    setQueue((prev) => {
      const filtered = prev.filter((q) => q.url !== nextItem.url);
      const activeIdx = activeQueueId ? filtered.findIndex((q) => q.id === activeQueueId) : -1;
      const insertAt = activeIdx >= 0 ? activeIdx + 1 : 0;
      const copy = [...filtered];
      copy.splice(insertAt, 0, nextItem);
      return copy;
    });
    notifyToast({
      kind: 'success',
      title: 'Queued to play next',
      description: entry.title,
    });
  }, [historyPlayNextRequest?.nonce, activeQueueId]);

  useEffect(() => {
    if (!historyFileRequest) return;
    loadLocalFile(historyFileRequest.file);
    focusPlayerStage();
  }, [historyFileRequest?.nonce, focusPlayerStage]);

  // Live Link Preview before opening when typing or pasting a URL in Speed Lab
  useEffect(() => {
    const trimmed = customUrlInput.trim();
    if (
      !appSettings.linkPreviewsEnabled ||
      !trimmed ||
      trimmed === activeOriginalUrl ||
      trimmed === previewDismissedFor
    ) {
      setUrlPreview(null);
      setIsLoadingUrlPreview(false);
      return;
    }

    const parsed = parseVideoLink(trimmed);
    if ('error' in parsed) {
      setUrlPreview(null);
      setIsLoadingUrlPreview(false);
      return;
    }

    const instant = getInstantFallbackPreview(trimmed);
    setUrlPreview(instant);
    setIsLoadingUrlPreview(true);

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchLinkPreview(trimmed)
        .then((rich) => {
          if (!cancelled && rich) {
            setUrlPreview(rich);
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoadingUrlPreview(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    customUrlInput,
    appSettings.linkPreviewsEnabled,
    activeOriginalUrl,
    previewDismissedFor,
  ]);

  // Pre-processing file & link compatibility check when typing or pasting in the link bar
  useEffect(() => {
    const trimmed = customUrlInput.trim();
    if (!trimmed || trimmed === activeOriginalUrl) {
      setLinkCompat(null);
      setIsCheckingCompat(false);
      return;
    }

    const local = evaluateLinkCompatibilityLocal(trimmed, {
      strictHttpsOnly: Boolean(appSettings.strictHttpsOnly),
    });

    if (local.status === 'idle') {
      setLinkCompat(null);
      setIsCheckingCompat(false);
      return;
    }

    setLinkCompat(local);

    if (!local.shouldRemoteProbe || !local.normalizedUrl) {
      setIsCheckingCompat(false);
      return;
    }

    setIsCheckingCompat(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void checkRemoteLinkCompatibility(local.normalizedUrl!, controller.signal)
        .then((remote) => {
          if (controller.signal.aborted) return;
          setLinkCompat(mergeCompatibilityReports(local, remote));
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsCheckingCompat(false);
          }
        });
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [customUrlInput, activeOriginalUrl, appSettings.strictHttpsOnly]);

  const handleHideChannel = useCallback(
    (channelName: string) => {
      const cleaned = channelName.trim();
      if (!cleaned) return;
      const key = normalizeChannelKey(cleaned);
      if (!key) return;
      onUpdateAppSettings((prev) => {
        if (prev.hiddenAiChannels.some((c) => normalizeChannelKey(c) === key)) {
          return prev;
        }
        return {
          ...prev,
          hiddenAiChannels: [cleaned, ...prev.hiddenAiChannels],
        };
      });
    },
    [onUpdateAppSettings]
  );

  const handleUpdateQueueItemMeta = useCallback((id: string, meta: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...meta } : q)));
  }, []);

  const handleInsertLinks = (newItems: QueueItem[], playFirstIfIdle: boolean) => {
    const existingUrls = new Set(queue.map((q) => q.url));
    const uniqueNew = newItems.filter((item) => !existingUrls.has(item.url));
    if (uniqueNew.length === 0) return;

    setQueue((prev) => [...prev, ...uniqueNew]);
    if (playFirstIfIdle && sourceType === 'sample') {
      handlePlayQueueItem(uniqueNew[0]);
    }

    if (appSettings.linkPreviewsEnabled && !appSettings.dataSaverEnabled) {
      uniqueNew
        .filter((item) => !item.channelTitle || !item.durationLabel)
        .slice(0, 8)
        .forEach((item) => {
          void fetchLinkPreview(item.url).then((rich) => {
            if (!rich) return;
            handleUpdateQueueItemMeta(item.id, {
              title: rich.title || item.title,
              thumbnailUrl: rich.thumbnailUrl || item.thumbnailUrl,
              channelTitle: rich.channel || item.channelTitle,
              durationLabel: rich.durationLabel || item.durationLabel,
              durationSec: rich.durationSec ?? item.durationSec,
            });
          });
        });
    }
  };

  const enqueueAcceptedLink = (url: string, title?: string) => {
    const parsedBatch = parseBookmarkOrLinkBatch(url);
    const baseItem = parsedBatch.items[0];
    if (!baseItem) {
      setUrlError('Could not add this link to the queue because the URL is invalid.');
      return;
    }
    handleInsertLinks(
      [
        {
          ...baseItem,
          id: `shared-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: (title || baseItem.title || 'Shared Link').slice(0, 160),
          addedAt: Date.now(),
        },
      ],
      false
    );
  };

  const handleAcceptCloudShare = async (item: LinkShareRequest, action: 'play' | 'queue') => {
    try {
      await respondToLinkShare(item.id, 'accepted');
      if (action === 'play') {
        requestSafeLinkOpen({
          url: item.url,
          source: 'share',
          label: item.title,
          onApproved: (approvedUrl) => {
            setCustomUrlInput(approvedUrl);
            setSpeed(Math.max(0.25, Math.min(20, item.playbackSpeed || 1)));
            void loadVideoUrl(approvedUrl, {
              titleOverride: item.title,
              resumeSec: item.resumeSec || 0,
            });
          },
        });
      } else {
        enqueueAcceptedLink(item.url, item.title);
      }
    } catch {
      setUrlError('Could not update this shared link request right now.');
    }
  };

  const handleDeclineCloudShare = async (item: LinkShareRequest) => {
    try {
      await respondToLinkShare(item.id, 'declined');
    } catch {
      setUrlError('Could not decline this shared link request right now.');
    }
  };

  const handleDeleteCloudShare = async (item: LinkShareRequest) => {
    try {
      await deleteLinkShare(item.id);
    } catch {
      setUrlError('Could not remove this shared link request.');
    }
  };

  const handleAcceptLocalPending = (bundle: LocalShareBundle, action: 'play' | 'queue') => {
    setShareInbox((prev) =>
      prev.map((i) => (i.id === bundle.id ? { ...i, approvalStatus: 'accepted' } : i))
    );
    if (action === 'play') {
      void handlePlaySharedBundle({ ...bundle, approvalStatus: 'accepted' });
    } else if (bundle.sourceUrl) {
      enqueueAcceptedLink(bundle.sourceUrl, bundle.title);
    }
  };

  const handleDeclineLocalPending = (id: string) => {
    setShareInbox((prev) => prev.filter((i) => i.id !== id));
  };

  const pendingCloudShares = cloudIncomingShares.filter((i) => i.status === 'pending');
  const pendingLocalShares = shareInbox.filter((i) => i.approvalStatus === 'pending');
  const totalPendingShareCount = pendingCloudShares.length + pendingLocalShares.length;

  const handleAddPreviewToQueue = (preview: LinkPreviewData) => {
    const parsed = parseBookmarkOrLinkBatch(preview.url);
    const baseItem = parsed.items[0];
    if (!baseItem) return;
    const enriched: QueueItem = {
      ...baseItem,
      title: preview.title || baseItem.title,
      thumbnailUrl: preview.thumbnailUrl || baseItem.thumbnailUrl,
      channelTitle: preview.channel || baseItem.channelTitle,
      durationLabel: preview.durationLabel || baseItem.durationLabel,
      durationSec: preview.durationSec ?? baseItem.durationSec,
    };
    handleInsertLinks([enriched], false);
    setUrlPreview(null);
    setPreviewDismissedFor(customUrlInput.trim());
  };

  const handleAddCurrentLinkToQueue = () => {
    if (!activeOriginalUrl) return;
    const parsed = parseBookmarkOrLinkBatch(activeOriginalUrl);
    if (parsed.items.length === 0) return;
    const newItem: QueueItem = {
      ...parsed.items[0],
      title: sourceLabel || parsed.items[0].title,
    };
    const existing = queue.find((q) => q.url === newItem.url);
    if (existing) {
      setActiveQueueId(existing.id);
      return;
    }
    setQueue((prev) => [...prev, newItem]);
    setActiveQueueId(newItem.id);
  };

  const handleMoveQueueItem = (id: string, direction: 'up' | 'down') => {
    setQueue((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleReorderQueueItem = (
    fromId: string,
    toId: string,
    placement: 'before' | 'after'
  ) => {
    if (fromId === toId) return;
    setQueue((prev) => {
      const fromIdx = prev.findIndex((item) => item.id === fromId);
      const toIdx = prev.findIndex((item) => item.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      let insertIdx = next.findIndex((item) => item.id === toId);
      if (placement === 'after') insertIdx += 1;
      next.splice(Math.max(0, Math.min(next.length, insertIdx)), 0, moved);
      return next;
    });
  };

  const handlePlayQueueItemNext = (item: QueueItem) => {
    setQueue((prev) => {
      const fromIdx = prev.findIndex((q) => q.id === item.id);
      if (fromIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      const activeIdx = activeQueueId ? next.findIndex((q) => q.id === activeQueueId) : -1;
      const insertIdx = activeIdx >= 0 ? activeIdx + 1 : 0;
      next.splice(insertIdx, 0, moved);
      return next;
    });
    notifyToast({
      kind: 'success',
      title: 'Moved to play next',
      description: item.title,
    });
  };

  const handleRemoveQueueItem = (id: string) => {
    const idx = queue.findIndex((item) => item.id === id);
    if (idx === -1) return;
    const removedItem = queue[idx];
    const wasActive = activeQueueId === id;
    runWithUndo({
      id: `remove-queue-${id}`,
      title: 'Removed from queue',
      description: removedItem.title || removedItem.hostname,
      onApply: () => {
        setQueue((prev) => prev.filter((item) => item.id !== id));
        if (wasActive) setActiveQueueId(null);
      },
      onUndo: () => {
        setQueue((prev) => {
          if (prev.some((item) => item.id === removedItem.id)) return prev;
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, removedItem);
          return next;
        });
        if (wasActive) setActiveQueueId(id);
      },
    });
  };

  const handleClearQueue = () => {
    setQueue([]);
    setActiveQueueId(null);
  };

  const handleSaveCollection = (name: string, items: QueueItem[]) => {
    const cleanName = name.trim();
    if (!cleanName || items.length === 0) return;
    const clonedItems = items.map((item, idx) => ({
      ...item,
      id: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    setCollections((prev) => [
      {
        id: `col-${Date.now()}`,
        name: cleanName,
        items: clonedItems,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
  };

  const handleLoadCollection = (
    collection: BookmarkCollection,
    mode: 'replace' | 'append'
  ) => {
    const freshItems = collection.items.map((item, idx) => ({
      ...item,
      id: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    if (freshItems.length === 0) return;

    if (mode === 'replace') {
      setQueue(freshItems);
      handlePlayQueueItem(freshItems[0]);
    } else {
      handleInsertLinks(freshItems, sourceType === 'sample');
    }
  };

  const handleDeleteCollection = (id: string) => {
    setCollections((prev) => prev.filter((c) => c.id !== id));
  };

  const handlePlayUpNextVideo = (item: UpNextVideoItem) => {
    const nextHistory = [
      item.videoId,
      ...playedUpNextIdsRef.current.filter((id) => id !== item.videoId),
    ].slice(0, 15);
    playedUpNextIdsRef.current = nextHistory;
    setUpNextVideos((prev) => prev.filter((v) => v.videoId !== item.videoId));
    setCustomUrlInput(item.url);
    void loadVideoUrl(item.url, { queueItemId: null, titleOverride: item.title });
  };

  const handleAddUpNextToQueue = (item: UpNextVideoItem) => {
    handleInsertLinks(
      [
        {
          id: `q-upnext-${Date.now()}-${item.videoId}`,
          url: item.url,
          title: item.title,
          hostname: 'youtube.com',
          sourceKind: 'YouTube',
          addedAt: Date.now(),
        },
      ],
      false
    );
  };

  const handleQueueAllUpNext = (items: UpNextVideoItem[]) => {
    if (items.length === 0) return;
    const now = Date.now();
    const mapped: QueueItem[] = items.map((item, idx) => ({
      id: `q-upnext-${now}-${idx}-${item.videoId}`,
      url: item.url,
      title: item.title,
      hostname: 'youtube.com',
      sourceKind: 'YouTube',
      addedAt: now + idx,
    }));
    handleInsertLinks(mapped, sourceType === 'sample');
  };

  const isQueueItemHiddenByAi = (item: QueueItem): boolean => {
    const assessment = assessAiContentLikelihood({
      title: item.title,
      channelTitle: item.channelTitle,
      url: item.url,
      hiddenChannels: appSettings.hiddenAiChannels,
    });
    return shouldHideAiItem(
      assessment,
      appSettings.hideAiContent,
      appSettings.aiHideThreshold
    );
  };

  const isUpNextHiddenByAi = (item: UpNextVideoItem): boolean => {
    const assessment = assessAiContentLikelihood({
      title: item.title,
      channelTitle: item.channelTitle,
      url: item.url,
      hiddenChannels: appSettings.hiddenAiChannels,
    });
    return shouldHideAiItem(
      assessment,
      appSettings.hideAiContent,
      appSettings.aiHideThreshold
    );
  };

  const stepQueue = (delta: -1 | 1) => {
    const playableUpNext = upNextVideos.filter((v) => !isUpNextHiddenByAi(v));
    if (delta > 0 && queue.length === 0 && playableUpNext.length > 0) {
      handlePlayUpNextVideo(playableUpNext[0]);
      return;
    }
    if (queue.length === 0) return;
    const idx = activeQueueId ? queue.findIndex((q) => q.id === activeQueueId) : -1;
    let cursor = idx === -1 ? (delta > 0 ? 0 : queue.length - 1) : idx + delta;
    while (cursor >= 0 && cursor < queue.length && isQueueItemHiddenByAi(queue[cursor])) {
      cursor += delta;
    }
    if (cursor >= 0 && cursor < queue.length) {
      handlePlayQueueItem(queue[cursor]);
    } else if (delta > 0 && playableUpNext.length > 0) {
      handlePlayUpNextVideo(playableUpNext[0]);
    }
  };

  // Sync native OS / browser PiP Media Session action handlers with user-configured PiP controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported MediaSessionAction in this browser
      }
    };
    const isEmbed =
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed';
    const pipSet = new Set(appSettings.pipControlIds);

    if (!isEmbed && pipSet.has('play-pause')) {
      setHandler('play', () => {
        const media = getActiveMedia();
        if (media && media.paused) void togglePlay();
      });
      setHandler('pause', () => {
        const media = getActiveMedia();
        if (media && !media.paused) void togglePlay();
      });
    } else {
      setHandler('play', null);
      setHandler('pause', null);
    }

    setHandler(
      'seekbackward',
      !isEmbed && pipSet.has('rewind-10')
        ? (details) => {
            const media = getActiveMedia();
            const base = media ? media.currentTime : 0;
            handleSeek(Math.max(0, base - (details.seekOffset ?? 10)));
          }
        : null
    );
    setHandler(
      'seekforward',
      !isEmbed && pipSet.has('forward-10')
        ? (details) => {
            const media = getActiveMedia();
            const base = media ? media.currentTime : 0;
            const max = media && Number.isFinite(media.duration) ? media.duration : base + 60;
            handleSeek(Math.min(max, base + (details.seekOffset ?? 10)));
          }
        : null
    );
    setHandler('previoustrack', pipSet.has('prev-track') ? () => stepQueue(-1) : null);
    setHandler('nexttrack', pipSet.has('next-track') ? () => stepQueue(1) : null);

    return () => {
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('seekbackward', null);
      setHandler('seekforward', null);
      setHandler('previoustrack', null);
      setHandler('nexttrack', null);
    };
  }, [sourceType, appSettings.pipControlIds, queue, upNextVideos]);

  const handlePlayOfflineVideo = async (record: OfflineVideoRecord, resume: boolean) => {
    const nonce = ++loadNonceRef.current;
    cancelPendingLoadEffects();
    setIsResolvingLink(false);
    setDownloadError('');
    setUrlError('');
    const blob = await getOfflineVideoBlob(record.id);
    if (loadNonceRef.current !== nonce) return;
    if (!blob) {
      setDownloadError('Offline video file was not found in local storage.');
      return;
    }

    if (activeMediaUrl && activeMediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(activeMediaUrl);
    }

    const objectUrl = URL.createObjectURL(blob);
    const isFinished =
      record.durationSec > 0 &&
      record.lastPositionSec >= record.durationSec - Math.max(4, record.durationSec * 0.03);
    const resumeSec =
      resume && !isFinished && record.lastPositionSec >= 3 ? record.lastPositionSec : 0;
    pendingResumeSecRef.current = resumeSec > 0 ? resumeSec : null;
    setResumedNotice(resumeSec >= 3 ? { sec: resumeSec, title: record.title } : null);
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setUpNextDismissedFor('');
    setProxyAudioEnabled(false);
    setEmbedInitialSeekSec(undefined);
    setLoopEnabled(false);
    setActiveLoopChapterId(null);
    setLoopStart(0);
    loopResetPendingRef.current = true;
    setActiveQueueId(null);
    setActiveOfflineId(record.id);
    setActiveOriginalUrl(record.sourceUrl || '');
    setSourceType('file');
    setActiveMediaUrl(objectUrl);
    setEmbedVideoId('');
    setEmbedUrl('');
    setEmbedProvider('');
    setYtEmbedError(null);
    setSourceLabel(record.title);
    setCurrentTime(resumeSec);
    setIsPlaying(false);
    setBufferedRanges([]);

    recordAppHistoryStart({
      sourceKind: 'file',
      title: record.title,
      url: record.sourceUrl || undefined,
      fileName: record.title,
      initialPositionSec: resumeSec,
    });

    pendingAutoPlayRef.current = true;
    focusPlayerStage();
  };

  const handlePlayOfflineQueue = () => {
    if (offlineQueue.length === 0) return;
    const first = offlineRecords.find((r) => r.id === offlineQueue[0]);
    if (first) {
      void handlePlayOfflineVideo(first, first.lastPositionSec > 1);
    }
  };

  const resolveActiveMediaBlob = async (): Promise<{ blob: Blob; mimeType: string } | null> => {
    if (sourceType === 'sample' && sampleUrl) {
      const res = await fetch(sampleUrl);
      const blob = await res.blob();
      return { blob, mimeType: blob.type || 'audio/wav' };
    }
    if (sourceType === 'file' && activeMediaUrl) {
      const res = await fetch(activeMediaUrl);
      const blob = await res.blob();
      return { blob, mimeType: blob.type || 'video/mp4' };
    }
    if (sourceType === 'url' && activeMediaUrl) {
      setDownloadProgressPct(0);
      setDownloadReceivedMb(0);
      return downloadRemoteMediaToBlob({
        url: activeMediaUrl,
        onProgress: (pct, receivedBytes) => {
          setDownloadReceivedMb(receivedBytes / (1024 * 1024));
          setDownloadProgressPct(pct);
        },
      });
    }
    return null;
  };

  const runOfflineDownloadWithJob = async (params: {
    jobId?: string;
    url: string;
    title: string;
  }) => {
    setDownloadError('');
    setIsDownloadingOffline(true);
    setDownloadProgressPct(0);
    setDownloadReceivedMb(0);
    try {
      const { job, blob } = await runResumableDownloadJob({
        id: params.jobId,
        url: params.url,
        title: params.title,
        onProgress: (p) => {
          setDownloadReceivedMb(p.bytesReceived / (1024 * 1024));
          setDownloadProgressPct(
            p.totalBytes > 0 ? Math.min(100, Math.round((p.bytesReceived / p.totalBytes) * 100)) : null
          );
        },
      });
      const record: OfflineVideoRecord = {
        id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: params.title || 'Saved Video',
        sourceUrl: params.url,
        sourceKind: 'url',
        mimeType: job.mimeType || blob.type || 'video/mp4',
        sizeBytes: blob.size,
        durationSec: duration > 0 ? duration : 0,
        lastPositionSec: currentTime > 0 ? currentTime : 0,
        savedAt: Date.now(),
      };
      await saveOfflineVideoBlob(record, blob);
      await deleteDownloadJob(job.id);
      await onRefreshOfflineRecords();
      onSetOfflineQueue((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]));
      notifyToast({
        kind: 'success',
        title: 'Saved to Offline Vault',
        description: record.title,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        notifyToast({
          kind: 'info',
          title: 'Download paused',
          description: 'Resume anytime from the Offline Queue.',
          durationMs: 3000,
        });
        return;
      }
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to save video for offline playback.'
      );
    } finally {
      setIsDownloadingOffline(false);
      setDownloadProgressPct(null);
    }
  };

  const handleResumeDownloadJob = (job: ResumableDownloadJob) => {
    void runOfflineDownloadWithJob({
      jobId: job.id,
      url: job.url,
      title: job.title,
    });
  };

  const handleSaveActiveOffline = async () => {
    setDownloadError('');
    if (
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed'
    ) {
      setDownloadError(
        'Embedded YouTube, Vimeo, and Twitch streams cannot be extracted for offline storage. Load a direct .mp4/.webm video link or add a local video file.'
      );
      return;
    }
    if (sourceType === 'hls') {
      setDownloadError(
        'Adaptive HLS (.m3u8) playlists split into many live chunks. Load a direct .mp4/.webm file or import a local video file for offline playback.'
      );
      return;
    }

    if (sourceType === 'url' && (activeOriginalUrl || activeMediaUrl)) {
      await runOfflineDownloadWithJob({
        url: activeOriginalUrl || activeMediaUrl,
        title: sourceLabel || 'Saved Video',
      });
      return;
    }

    setIsDownloadingOffline(true);
    setDownloadProgressPct(0);
    setDownloadReceivedMb(0);
    try {
      const resolved = await resolveActiveMediaBlob();
      if (!resolved) {
        setDownloadError('Load a direct video file or stream first.');
        return;
      }
      const record: OfflineVideoRecord = {
        id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: sourceLabel || 'Saved Video',
        sourceUrl: activeOriginalUrl || undefined,
        sourceKind: sourceType === 'url' ? 'url' : 'file',
        mimeType: resolved.mimeType,
        sizeBytes: resolved.blob.size,
        durationSec: duration > 0 ? duration : 0,
        lastPositionSec: currentTime > 0 ? currentTime : 0,
        savedAt: Date.now(),
      };
      await saveOfflineVideoBlob(record, resolved.blob);
      await onRefreshOfflineRecords();
      onSetOfflineQueue((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]));
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to save video for offline playback.'
      );
    } finally {
      setIsDownloadingOffline(false);
      setDownloadProgressPct(null);
    }
  };

  const handleDownloadActiveToDevice = async () => {
    setDownloadError('');
    if (
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed' ||
      sourceType === 'hls'
    ) {
      setDownloadError(
        'Direct device download works on .mp4/.webm links, local files, or reference audio clips.'
      );
      return;
    }

    setIsDownloadingOffline(true);
    setDownloadProgressPct(0);
    setDownloadReceivedMb(0);
    try {
      const resolved = await resolveActiveMediaBlob();
      if (!resolved) {
        setDownloadError('Load a playable video file or direct stream first.');
        return;
      }
      const filename = suggestDownloadFilename(sourceLabel || 'velox-video', resolved.mimeType);
      triggerDeviceFileDownload(resolved.blob, filename);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to download video file to your device.'
      );
    } finally {
      setIsDownloadingOffline(false);
      setDownloadProgressPct(null);
    }
  };

  const handleImportLocalToOffline = async (file: File) => {
    setDownloadError('');
    setIsDownloadingOffline(true);
    try {
      const record: OfflineVideoRecord = {
        id: `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: file.name,
        sourceKind: 'file',
        mimeType: file.type || 'video/mp4',
        sizeBytes: file.size,
        durationSec: 0,
        lastPositionSec: 0,
        savedAt: Date.now(),
      };
      await saveOfflineVideoBlob(record, file);
      await onRefreshOfflineRecords();
      onSetOfflineQueue((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]));
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Failed to store local video in Offline Vault.'
      );
    } finally {
      setIsDownloadingOffline(false);
    }
  };

  const handleMoveOfflineQueueItem = (id: string, dir: 'up' | 'down') => {
    onSetOfflineQueue((prev) => {
      const idx = prev.indexOf(id);
      if (idx === -1) return prev;
      const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handlePlayOfflineNext = (record: OfflineVideoRecord) => {
    onSetOfflineQueue((prev) => {
      const without = prev.filter((qId) => qId !== record.id);
      const activeIdx = activeOfflineId ? without.indexOf(activeOfflineId) : -1;
      const insertAt = activeIdx >= 0 ? activeIdx + 1 : 0;
      const next = [...without];
      next.splice(insertAt, 0, record.id);
      return next;
    });
    notifyToast({
      kind: 'success',
      title: 'Queued to play next offline',
      description: record.title,
    });
  };

  const handleRemoveFromOfflineQueue = (id: string) => {
    const idx = offlineQueue.indexOf(id);
    if (idx === -1) return;
    const rec = offlineRecords.find((r) => r.id === id);
    runWithUndo({
      id: `remove-offline-queue-${id}`,
      title: 'Removed from offline queue',
      description: rec?.title || 'Saved video',
      onApply: () => {
        onSetOfflineQueue((prev) => prev.filter((qId) => qId !== id));
      },
      onUndo: () => {
        onSetOfflineQueue((prev) => {
          if (prev.includes(id)) return prev;
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, id);
          return next;
        });
      },
    });
  };

  const handleDeleteOfflineVideo = async (id: string) => {
    await deleteOfflineVideo(id);
    onSetOfflineQueue((prev) => prev.filter((qId) => qId !== id));
    if (activeOfflineId === id) {
      setActiveOfflineId(null);
    }
    await onRefreshOfflineRecords();
  };

  const buildRecommendedItems = (): RecommendedVideoItem[] => {
    const seen = new Set<string>();
    const results: RecommendedVideoItem[] = [];
    const currentYt = sourceType === 'youtube' ? embedVideoId : '';

    const pushItem = (item: RecommendedVideoItem) => {
      if (!item.url || seen.has(item.url)) return;
      if (currentYt && item.videoId && item.videoId === currentYt) return;
      const aiCheck = assessAiContentLikelihood({
        title: item.title,
        channelTitle: item.channelTitle,
        url: item.url,
        hiddenChannels: appSettings.hiddenAiChannels,
      });
      if (shouldHideAiItem(aiCheck, appSettings.hideAiContent, appSettings.aiHideThreshold)) {
        return;
      }
      seen.add(item.url);
      results.push(item);
    };

    // Prioritize remaining queue items next
    if (queue.length > 0) {
      const idx = activeQueueId ? queue.findIndex((q) => q.id === activeQueueId) : -1;
      for (let i = idx + 1; i < queue.length; i++) {
        const q = queue[i];
        pushItem({
          id: `q-${q.id}`,
          videoId: q.sourceKind === 'YouTube' ? q.url.match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1] : undefined,
          url: q.url,
          title: q.title,
          channelTitle: q.channelTitle || q.hostname,
          thumbnailUrl: q.thumbnailUrl,
          durationLabel: q.durationLabel,
          source: 'queue',
        });
      }
    }

    // Authenticated Up Next feed
    for (const v of upNextVideos) {
      pushItem({
        id: `un-${v.videoId}`,
        videoId: v.videoId,
        url: v.url,
        title: v.title,
        channelTitle: v.channelTitle,
        thumbnailUrl: v.thumbnailUrl,
        durationLabel: v.durationLabel,
        source: 'up-next',
      });
    }

    // Public YouTube recommendations fetched with video details
    for (const rec of videoDetails?.recommendations || []) {
      pushItem(rec);
    }

    return results;
  };

  const recommendedItems = buildRecommendedItems();
  const nextPlayableRecommendation = recommendedItems[0] || null;
  const activeVideoKey = `${sourceType}:${embedVideoId || activeOriginalUrl || activeMediaUrl || 'sample'}`;
  const resolvedPosterUrl =
    videoDetails?.thumbnailUrl ||
    (sourceType === 'youtube' && embedVideoId
      ? `https://i.ytimg.com/vi/${encodeURIComponent(embedVideoId)}/hqdefault.jpg`
      : '');
  const showBlurredPoster = Boolean(
    resolvedPosterUrl &&
      sourceType !== 'sample' &&
      (!hasFirstFrame || isBuffering || ytEmbedError || urlError)
  );
  useEffect(() => {
    setHasFirstFrame(false);
  }, [activeVideoKey]);
  const originalVideoUrl = resolveOriginalVideoUrl({
    sourceType,
    activeOriginalUrl,
    activeMediaUrl,
    embedVideoId,
    detailsUrl: videoDetails?.url,
  });

  // Reset & finalize session health tracker whenever active video changes
  useEffect(() => {
    if (sessionHealthRef.current.key && sessionHealthRef.current.key !== activeVideoKey) {
      finalizeSessionHealthReport(true);
    }
    let host = '';
    const candidate = activeOriginalUrl || activeMediaUrl;
    if (candidate && /^https?:\/\//i.test(candidate)) {
      try {
        host = new URL(candidate).hostname.replace(/^www\./i, '');
      } catch {
        host = '';
      }
    }
    const kind: PlaybackHealthReport['sourceKind'] =
      sourceType === 'tiktok' || sourceType === 'telegram' || sourceType === 'embed'
        ? 'url'
        : sourceType;
    sessionHealthRef.current = {
      key: activeVideoKey,
      title: videoDetails?.title || sourceLabel || 'Playback Session',
      host,
      sourceKind: kind,
      startedAt: Date.now(),
      stallStartMs: null,
      totalStallMs: 0,
      stallCount: 0,
      speedSum: 0,
      speedSamples: 0,
      minSpeed: speed,
      qualitySwitches: 0,
      recoverySteps: [],
      relayUsed: false,
      bitrateSum: 0,
      bitrateSamples: 0,
      finalized: false,
    };
    setRecoveryStatus(null);
    preloadTriggeredKeyRef.current = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVideoKey]);

  // Track stall start/end transitions for playback health report
  useEffect(() => {
    const s = sessionHealthRef.current;
    if (isBuffering && isPlaying && !hasEnded) {
      if (s.stallStartMs === null) {
        s.stallStartMs = Date.now();
      }
    } else if (s.stallStartMs !== null) {
      const elapsed = Math.max(0, Date.now() - s.stallStartMs);
      s.stallStartMs = null;
      if (elapsed >= 250) {
        s.totalStallMs += elapsed;
        s.stallCount += 1;
      }
    }
  }, [isBuffering, isPlaying, hasEnded]);

  // Sample active playback speed periodically while playing
  useEffect(() => {
    if (!isPlaying || isBuffering || hasEnded) return;
    const sample = () => {
      const s = sessionHealthRef.current;
      s.speedSum += speed;
      s.speedSamples += 1;
      s.minSpeed = s.speedSamples === 1 ? speed : Math.min(s.minSpeed, speed);
    };
    sample();
    const timer = window.setInterval(sample, 2000);
    return () => window.clearInterval(timer);
  }, [isPlaying, isBuffering, hasEnded, speed]);

  // Quietly preload next queue item's metadata, optimized thumbnail & first chunk during final 20–30s
  useEffect(() => {
    if (queue.length === 0) {
      clearPreloadedNextItem();
      return;
    }
    if (!autoNext || appSettings.dataSaverEnabled || hasEnded || duration <= 35) return;
    const remaining = duration - currentTime;
    if (remaining > 30 || remaining <= 0) return;

    const currentIdx = activeQueueId ? queue.findIndex((q) => q.id === activeQueueId) : -1;
    const nextItem =
      currentIdx >= 0 && currentIdx + 1 < queue.length
        ? queue[currentIdx + 1]
        : queue.find((q) => q.id !== activeQueueId && q.url !== activeOriginalUrl);
    if (!nextItem) return;

    const preloadKey = `${activeVideoKey}->${nextItem.id}`;
    if (preloadTriggeredKeyRef.current === preloadKey) return;
    preloadTriggeredKeyRef.current = preloadKey;

    void preloadNextQueueItem(nextItem, {
      dataSaverEnabled: appSettings.dataSaverEnabled,
      allowStreamWarm: appSettings.bufferingPreset !== 'low-data',
    });
  }, [
    autoNext,
    appSettings.dataSaverEnabled,
    appSettings.bufferingPreset,
    hasEnded,
    duration,
    currentTime,
    queue,
    activeQueueId,
    activeOriginalUrl,
    activeVideoKey,
  ]);

  const transcript = useTranscriptEngine({
    sourceType:
      sourceType === 'tiktok' || sourceType === 'telegram' || sourceType === 'embed'
        ? 'url'
        : sourceType,
    videoId: embedVideoId || undefined,
    originalUrl: activeOriginalUrl || undefined,
    sampleUrl: sampleUrl || undefined,
    localFile: activeLocalFile,
    title: videoDetails?.title || sourceLabel,
    durationSec: duration,
    drawerOpen: showTranscriptDrawer,
  });
  const activeTranscriptCueIndex = findActiveCueIndex(
    transcript.cues,
    Math.max(0, currentTime - transcript.prefs.syncTimingOffsetSec)
  );
  const activeTranscriptCue =
    activeTranscriptCueIndex >= 0 ? transcript.cues[activeTranscriptCueIndex] : null;
  const activeTranslatedCueText =
    activeTranscriptCueIndex >= 0 && transcript.activeTranslation
      ? transcript.activeTranslation.lines[String(activeTranscriptCueIndex)] || ''
      : '';

  // Shared Watch Room (real-time host/guest playback sync across devices)
  const lastRoomMediaBroadcastRef = useRef('');
  const watchRoomCurrentUrl =
    activeOriginalUrl ||
    (sourceType === 'youtube' && embedVideoId
      ? `https://www.youtube.com/watch?v=${embedVideoId}`
      : sourceType === 'vimeo' && embedVideoId
        ? `https://vimeo.com/${embedVideoId}`
        : activeMediaUrl && /^https?:\/\//i.test(activeMediaUrl)
          ? activeMediaUrl
          : sourceType === 'sample'
            ? 'sample'
            : '');
  const canHostCurrentMedia = Boolean(watchRoomCurrentUrl);
  const isSyncableHttpUrl = Boolean(
    watchRoomCurrentUrl && /^https?:\/\//i.test(watchRoomCurrentUrl)
  );
  const canSendToDevice = Boolean(canCrossDeviceSync && onSendToDevice && isSyncableHttpUrl);
  const otherPairedDevices = pairedDevices.filter((d) => d.deviceId !== localDeviceId);
  const [deviceHandoffBusy, setDeviceHandoffBusy] = useState(false);
  const [deviceHandoffNotice, setDeviceHandoffNotice] = useState('');
  const [deviceHandoffError, setDeviceHandoffError] = useState('');

  const handleSendPlaybackToTarget = async (targetDeviceId: string) => {
    if (!onSendToDevice || !canSendToDevice) return;
    setDeviceHandoffBusy(true);
    setDeviceHandoffError('');
    try {
      await onSendToDevice({
        targetDeviceId,
        url: watchRoomCurrentUrl,
        title: sourceLabel || 'Video',
        positionSec: Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0,
        playbackSpeed: Number.isFinite(speed) ? speed : 1,
      });
      setFullscreenShareMenuOpen(false);
      setOpenToolbarMenu(null);
      setSyncTargetsExpanded(false);
      setDeviceHandoffNotice('Synced');
      window.setTimeout(() => setDeviceHandoffNotice(''), 2600);
    } catch (err) {
      setDeviceHandoffError(
        err instanceof Error ? err.message : 'Could not sync video to that device.'
      );
    } finally {
      setDeviceHandoffBusy(false);
    }
  };

  const renderSyncTargetsContent = (inFullscreen: boolean) => (
    <div
      onClick={(e) => e.stopPropagation()}
      className="mt-1 rounded-lg border border-[#1E2A42] bg-[#070910]/90 p-2 space-y-2 text-[var(--vx-text-primary)]"
    >
      {!canCrossDeviceSync ? (
        <div className="space-y-2">
          <p className="text-[11px] leading-relaxed text-slate-300">
            Sign in and verify your email to sync playback between your phone and computer.
          </p>
          <button
            type="button"
            onClick={() => {
              setFullscreenShareMenuOpen(false);
              setOpenToolbarMenu(null);
              setSyncTargetsExpanded(false);
              if (inFullscreen) {
                void exitAnyFullscreen(videoRef.current).finally(() => onOpenSettings());
              } else {
                onOpenSettings();
              }
            }}
            className="w-full rounded-md border border-[#00F0FF]/50 bg-[#00F0FF]/12 px-2.5 py-1.5 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 transition"
          >
            Open Account &amp; Sync
          </button>
        </div>
      ) : !isSyncableHttpUrl ? (
        <p className="text-[11px] leading-relaxed text-slate-300">
          Open a web video link (YouTube, Vimeo, HLS, or direct URL) to sync it to another device.
        </p>
      ) : (
        <>
          <p className="text-[11px] text-slate-400 truncate font-mono-tabular">
            At {formatTime(currentTime)} · {speed.toFixed(2).replace(/\.00$/, '')}x
          </p>
          {deviceHandoffError && (
            <div className="rounded border border-[#FF2A6D]/40 bg-[#FF2A6D]/10 px-2 py-1 text-[11px] text-[#FF85AB]">
              {deviceHandoffError}
            </div>
          )}
          <div className="space-y-1">
            <button
              type="button"
              role="menuitem"
              disabled={deviceHandoffBusy}
              onClick={() => void handleSendPlaybackToTarget('all')}
              className="flex w-full items-center gap-2 rounded-md border border-[#23304C] bg-[#151B2B] px-2.5 py-2 text-left text-xs text-white transition hover:border-[#00F0FF]/60 disabled:opacity-50"
            >
              <Cast className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
              <span className="truncate font-medium">All linked devices</span>
            </button>
            {otherPairedDevices.map((dev) => (
              <button
                key={dev.deviceId}
                type="button"
                role="menuitem"
                disabled={deviceHandoffBusy}
                onClick={() => void handleSendPlaybackToTarget(dev.deviceId)}
                className="flex w-full items-center gap-2 rounded-md border border-[#23304C] bg-[#0B101B] px-2.5 py-2 text-left text-xs text-slate-200 transition hover:border-[#00F0FF]/60 hover:text-white disabled:opacity-50"
              >
                {dev.platform === 'mobile' ? (
                  <Smartphone className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                ) : dev.platform === 'tablet' ? (
                  <Tablet className="w-3.5 h-3.5 text-[#FFC857] shrink-0" />
                ) : (
                  <Monitor className="w-3.5 h-3.5 text-[#00FF88] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{dev.label}</div>
                  <div className="truncate text-[10px] text-slate-400">
                    {dev.os} · {dev.browser}
                  </div>
                </div>
              </button>
            ))}
            {otherPairedDevices.length === 0 && (
              <p className="pt-0.5 text-[11px] text-slate-500">
                Pair your phone in Settings to target a specific device.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );

  const handleResumeFromHandoff = () => {
    if (!incomingHandoff || !incomingHandoff.url) return;
    const clampedSpeed = Math.min(20, Math.max(0.25, incomingHandoff.playbackSpeed || 1));
    setSpeed(clampedSpeed);
    setCustomUrlInput(incomingHandoff.url);
    void loadVideoUrl(incomingHandoff.url, {
      titleOverride: incomingHandoff.title,
      resumeSec: incomingHandoff.positionSec > 0 ? incomingHandoff.positionSec : 0,
    });
    onDismissHandoff?.(incomingHandoff.sentAtMs);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const watchRoom = useWatchRoom({
    onRemotePlayback: (playback, projectedSec) => {
      isApplyingRemoteSyncRef.current = true;
      try {
        setSpeed(Math.min(20, Math.max(0.25, playback.speed || 1)));
        const media = getActiveMedia();
        if (media && !isEmbedSource) {
          const drift = Math.abs((media.currentTime || 0) - projectedSec);
          if (drift > 1.2) {
            try {
              media.currentTime = projectedSec;
            } catch {
              // Ignore seek errors before metadata loads
            }
            setCurrentTime(projectedSec);
          }
          if (playback.isPlaying && media.paused) {
            void media.play().catch(() => {});
          } else if (!playback.isPlaying && !media.paused) {
            media.pause();
          }
        } else {
          const drift = Math.abs(currentTime - projectedSec);
          if (drift > 1.5) {
            handleSeek(projectedSec, { fast: true });
          }
        }
        setIsPlaying(playback.isPlaying);
      } finally {
        window.setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 120);
      }
    },
    onRemoteMedia: (media, playback) => {
      isApplyingRemoteSyncRef.current = true;
      try {
        if (media.url === 'sample') {
          setSourceType('sample');
        } else if (media.url && /^https?:\/\//i.test(media.url) && media.url !== watchRoomCurrentUrl) {
          setCustomUrlInput(media.url);
          void loadVideoUrl(media.url, { titleOverride: media.title });
        }
        setSpeed(Math.min(20, Math.max(0.25, playback.speed || 1)));
        setIsPlaying(playback.isPlaying);
      } finally {
        window.setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 250);
      }
    },
    onNotice: (msg) => {
      setHudNotice(msg);
    },
  });

  // Auto-open Watch Room panel when arriving via ?room=XXXXXX invite link or Multi-Sync action
  useEffect(() => {
    if (watchRoom.pendingInviteCode) {
      setWatchRoomOpen(true);
    }
  }, [watchRoom.pendingInviteCode]);

  useEffect(() => {
    const onOpenWatchRoom = () => setWatchRoomOpen(true);
    window.addEventListener('velox:open-watch-room', onOpenWatchRoom);
    return () => window.removeEventListener('velox:open-watch-room', onOpenWatchRoom);
  }, []);

  // Host broadcasts play/pause/speed/position changes to connected guests
  useEffect(() => {
    if (!watchRoom.inRoom || !watchRoom.isHost || watchRoom.status !== 'connected') return;
    if (isApplyingRemoteSyncRef.current) return;
    watchRoom.broadcastPlayback(isPlaying, currentTime, speed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, speed, watchRoom.inRoom, watchRoom.isHost, watchRoom.status]);

  // Host broadcasts active video changes when loading a new public URL
  useEffect(() => {
    if (!watchRoom.inRoom || !watchRoom.isHost || watchRoom.status !== 'connected') {
      watchRoomSeekBroadcastRef.current = null;
      return;
    }
    watchRoomSeekBroadcastRef.current = (posSec: number) => {
      watchRoom.broadcastPlayback(isPlayingRef.current, posSec, speed);
    };
    return () => {
      watchRoomSeekBroadcastRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchRoom.inRoom, watchRoom.isHost, watchRoom.status, speed]);

  useEffect(() => {
    if (!watchRoom.inRoom || !watchRoom.isHost || watchRoom.status !== 'connected') return;
    if (isApplyingRemoteSyncRef.current) return;
    if (!watchRoomCurrentUrl || watchRoomCurrentUrl === lastRoomMediaBroadcastRef.current) return;
    lastRoomMediaBroadcastRef.current = watchRoomCurrentUrl;
    watchRoom.broadcastMedia(
      {
        url: watchRoomCurrentUrl,
        sourceType,
        title: videoDetails?.title || sourceLabel,
        videoId: embedVideoId || undefined,
        thumbnailUrl: videoDetails?.thumbnailUrl || undefined,
      },
      { isPlaying, positionSec: currentTime }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchRoomCurrentUrl, watchRoom.inRoom, watchRoom.isHost, watchRoom.status]);

  const handlePlayRecommendation = (item: RecommendedVideoItem) => {
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    if (item.source === 'queue') {
      const q = queue.find((x) => x.url === item.url);
      if (q) {
        handlePlayQueueItem(q);
        return;
      }
    }
    setCustomUrlInput(item.url);
    void loadVideoUrl(item.url, { titleOverride: item.title });
  };

  // Autoplay preview countdown loop when video ends with Auto-Next enabled
  useEffect(() => {
    if (!hasEnded || !autoNext || autoplayCancelled || autoplayCountdown === null) return;
    if (!nextPlayableRecommendation) {
      setAutoplayCountdown(null);
      return;
    }
    if (autoplayCountdown <= 0) {
      setAutoplayCountdown(null);
      handlePlayRecommendation(nextPlayableRecommendation);
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoplayCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [hasEnded, autoNext, autoplayCancelled, autoplayCountdown, nextPlayableRecommendation?.id]);

  // Compute when the outro / end-screen begins for "Show Up Next before videos end"
  const outroTriggerSec = (() => {
    if (!duration || duration < 15) return Number.POSITIVE_INFINITY;
    const candidates: number[] = [];
    const sponsorOutro = sponsorSegments.find((s) => s.category === 'outro');
    if (sponsorOutro && sponsorOutro.segment[0] > 5) candidates.push(sponsorOutro.segment[0]);
    const esMinMs = (videoDetails?.endScreenElements || [])
      .map((el) => el.startMs)
      .filter((ms) => ms > 5000);
    if (esMinMs.length > 0) candidates.push(Math.min(...esMinMs) / 1000);
    const outroChapter = chapters.find(
      (c) =>
        c.startSec > duration * 0.5 &&
        /\b(outro|ending|end\s*screen|credits|wrap\s*up|closing)\b/i.test(c.title)
    );
    if (outroChapter) candidates.push(outroChapter.startSec);
    candidates.push(Math.max(duration * 0.85, duration - 20));
    return Math.min(...candidates);
  })();

  const shouldShowUpNextOutro =
    Boolean(appSettings.showUpNextBeforeEnd) &&
    !hasEnded &&
    duration >= 15 &&
    currentTime >= outroTriggerSec &&
    currentTime < duration &&
    Boolean(nextPlayableRecommendation) &&
    upNextDismissedFor !== activeVideoKey;

  const handleReplayVideo = useCallback(() => {
    clipReplayEndRef.current = null;
    replayGuardUntilRef.current = performance.now() + 900;
    hasEndedRef.current = false;
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setCurrentTime(0);

    if (sourceType === 'youtube' || sourceType === 'vimeo') {
      issueEmbedSeek(0);
      setIsPlaying(true);
      return;
    }
    const media = getActiveMedia();
    if (!media) return;
    try {
      media.currentTime = 0;
    } catch {
      // Ignore seek errors on unready media
    }
    ensureDSPConnected(media);
    media.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  }, [sourceType, issueEmbedSeek]);

  const handleReplayClip = useCallback(() => {
    if (!activeClipRange || activeClipRange.end <= activeClipRange.start) return;
    const startSec = Math.max(0, activeClipRange.start);
    const endSec = duration > 0 ? Math.min(duration, activeClipRange.end) : activeClipRange.end;
    clipReplayEndRef.current = endSec > startSec ? endSec : null;
    replayGuardUntilRef.current = performance.now() + 900;
    hasEndedRef.current = false;
    setHasEnded(false);
    setAutoplayCountdown(null);
    setAutoplayCancelled(false);
    setForceEndScreenPreview(false);
    setCurrentTime(startSec);

    if (sourceType === 'youtube' || sourceType === 'vimeo') {
      issueEmbedSeek(startSec);
      setIsPlaying(true);
      return;
    }
    const media = getActiveMedia();
    if (!media) return;
    try {
      media.currentTime = startSec;
    } catch {
      // Ignore seek errors on unready media
    }
    ensureDSPConnected(media);
    media.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  }, [activeClipRange, duration, sourceType, issueEmbedSeek]);

  const handleMediaEnded = () => {
    if (performance.now() < replayGuardUntilRef.current) return;
    if (clipReplayEndRef.current !== null) {
      clipReplayEndRef.current = null;
    }
    if (isScrubbingRef.current) {
      setIsPlaying(false);
      return;
    }
    if (hasEndedRef.current) return;
    if (loopEnabled && loopEnd > loopStart) {
      const media = getActiveMedia();
      if (media) {
        replayGuardUntilRef.current = performance.now() + 600;
        hasEndedRef.current = false;
        setHasEnded(false);
        media.currentTime = loopStart;
        media.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      } else if (sourceType === 'youtube' || sourceType === 'vimeo') {
        handleSeek(loopStart);
        replayGuardUntilRef.current = performance.now() + 600;
        setIsPlaying(true);
      }
      return;
    }
    if (appSettings.repeatVideoEnabled) {
      replayGuardUntilRef.current = performance.now() + 600;
      hasEndedRef.current = false;
      setHasEnded(false);
      setAutoplayCountdown(null);
      if (sourceType === 'youtube' || sourceType === 'vimeo') {
        issueEmbedSeek(0);
        setIsPlaying(true);
      } else {
        const media = getActiveMedia();
        if (media) {
          media.currentTime = 0;
          media.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
        }
      }
      return;
    }
    setIsPlaying(false);

    if (sleepTimerMode === 'end-of-video') {
      setSleepTimerMode('off');
      setSleepTimerRemainingSec(null);
      hasEndedRef.current = true;
      setHasEnded(true);
      setAutoplayCountdown(null);
      addBreadcrumb('timer', 'Sleep timer paused at end of video');
      notifyToast({
        kind: 'info',
        title: 'Sleep timer finished',
        description: 'Stopped at the end of the current video.',
        durationMs: 4500,
      });
      return;
    }

    // Mark active watch history entry as finished so next load starts at 0:00
    if (recordAppHistory && !privateMode && activeHistoryId && sourceType !== 'sample') {
      const endDur = duration > 0 ? duration : currentTime;
      onUpdateAppHistory((prev) => {
        const existing = prev.find((item) => item.id === activeHistoryId);
        if (!existing) return prev;
        return upsertWatchHistoryEntry(prev, {
          id: existing.id,
          sourceKind: existing.sourceKind,
          title: existing.title,
          url: existing.url,
          videoId: existing.videoId,
          hostname: existing.hostname,
          thumbnailUrl: existing.thumbnailUrl,
          watchedAt: Date.now(),
          lastPositionSec: endDur,
          durationSec: endDur > 0 ? endDur : existing.durationSec,
          playbackSpeed: speed,
          incrementWatchCount: false,
          completed: true,
        });
      });
    }

    // If playing inside the dedicated Offline Playback Queue, advance inside offlineQueue first
    if (activeOfflineId && offlineAutoAdvance && offlineQueue.length > 0) {
      const offIdx = offlineQueue.indexOf(activeOfflineId);
      if (offIdx !== -1 && offIdx + 1 < offlineQueue.length) {
        const nextRec = offlineRecords.find((r) => r.id === offlineQueue[offIdx + 1]);
        if (nextRec) {
          void handlePlayOfflineVideo(nextRec, nextRec.lastPositionSec >= 3);
          return;
        }
      }
    }

    hasEndedRef.current = true;
    setHasEnded(true);
    setForceEndScreenPreview(false);
    finalizeSessionHealthReport(false);
    if (autoNext && nextPlayableRecommendation) {
      setAutoplayCancelled(false);
      setAutoplayCountdown(Math.max(3, Math.min(20, appSettings.autoplayCountdownSec || 8)));
    } else {
      setAutoplayCountdown(null);
    }
  };
  handleMediaEndedRef.current = handleMediaEnded;

  const maxLoopDuration = Math.max(0.5, duration);
  const handleLoopStartChange = (nextStart: number) => {
    setActiveLoopChapterId(null);
    const clamped = Math.max(0, Math.min(nextStart, Math.max(0, loopEnd - 0.5)));
    setLoopStart(Math.round(clamped * 10) / 10);
  };
  const handleLoopEndChange = (nextEnd: number) => {
    setActiveLoopChapterId(null);
    const clamped = Math.min(maxLoopDuration, Math.max(loopStart + 0.5, nextEnd));
    setLoopEnd(Math.round(clamped * 10) / 10);
  };
  const toggleSectionLoop = () => {
    setLoopEnabled((prev) => {
      const next = !prev;
      if (!next) {
        setActiveLoopChapterId(null);
      } else {
        const safeEnd = loopEnd <= loopStart ? maxLoopDuration : Math.min(loopEnd, maxLoopDuration);
        setLoopEnd(safeEnd);
        if (currentTime < loopStart || currentTime >= safeEnd) {
          handleSeek(loopStart);
        }
      }
      return next;
    });
  };

  const handleToggleLoopChapter = (chapter: VideoChapter) => {
    if (activeLoopChapterId === chapter.id && loopEnabled) {
      setLoopEnabled(false);
      setActiveLoopChapterId(null);
      return;
    }

    const chStart = Math.max(0, chapter.startSec);
    const chEnd = Math.max(chStart + 0.5, chapter.endSec);
    setLoopStart(chStart);
    setLoopEnd(chEnd);
    setLoopEnabled(true);
    setActiveLoopChapterId(chapter.id);
    if (currentTime < chStart || currentTime >= chEnd) {
      handleSeek(chStart);
    }
  };

  const handleAddCustomChapters = (nextChapters: VideoChapter[]) => {
    setChapters(normalizeChapterBounds(nextChapters, duration, 'custom', false));
    setChaptersAutoGenerated(false);
    setActiveLoopChapterId(null);
  };

  const handleAddCurrentTimeChapter = (title: string) => {
    const markerTime = Math.max(0, Math.round(currentTime * 10) / 10);
    setChapters((prev) => {
      const next: VideoChapter[] = [
        ...prev,
        {
          id: `ch-custom-${Date.now()}`,
          title,
          startSec: markerTime,
          endSec: duration > markerTime ? duration : markerTime + 10,
          source: 'custom',
          isAutoGenerated: false,
        },
      ];
      return normalizeChapterBounds(next, duration, 'custom', false);
    });
    setChaptersAutoGenerated(false);
  };

  const activeQueueIndex = activeQueueId
    ? queue.findIndex((q) => q.id === activeQueueId)
    : -1;
  const canStepPrev = queue.length > 0 && activeQueueIndex > 0;
  const canStepNext =
    (queue.length > 0 && (activeQueueIndex === -1 || activeQueueIndex < queue.length - 1)) ||
    upNextVideos.length > 0;
  const canAddCurrentLink =
    Boolean(activeOriginalUrl) && !queue.some((q) => q.url === activeOriginalUrl);

  const togglePictureInPicture = async () => {
    setPipNotice('');
    if (isPipActive || document.pictureInPictureElement) {
      await exitActivePiP();
      setIsPipActive(false);
      return;
    }

    if (
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed'
    ) {
      setPipNotice(
        'Embedded players isolate PiP control inside their frame. For Auto-PiP on YouTube/Vimeo/Twitch, use the Cross-Browser HUD directly on the site, or load a direct video file or stream.'
      );
      return;
    }

    if (sourceType === 'sample' && audioRef.current?.paused) {
      ensureDSPConnected(audioRef.current);
      try {
        await audioRef.current.play();
        setIsPlaying(true);
      } catch {
        // Continue to stream setup
      }
    }

    const target = await getPipTargetVideo();
    if (!target) {
      setPipNotice('Picture-in-Picture is not supported by this browser.');
      return;
    }

    try {
      const ok = await requestVideoPiP(target);
      if (!ok) {
        setPipNotice('Picture-in-Picture is not supported in this browser.');
      }
    } catch {
      setPipNotice(
        'Start playing the video first, or check that your browser allows Picture-in-Picture for this stream.'
      );
    }
  };

  const testFloatingHUD = () => {
    try {
      mountVeloxPreviewHud({
        maxSpeed: 20,
        defaultSpeed: speed,
        preservePitch: pitchMode !== 'raw-rate',
        antiResetGuard: true,
        vocalCompressor: pitchMode === 'vocal-boost',
        autoPictureInPicture,
        sponsorBlockEnabled: adBlockConfig.sponsorBlockEnabled,
        blockVideoAds: adBlockConfig.blockVideoAds,
        hudPosition: 'bottom-right',
      });
      setHudNotice('Floating HUD active in bottom-right corner. Tap presets inside it to test.');
      setTimeout(() => setHudNotice(''), 4500);
    } catch {
      setHudNotice('Could not open preview HUD.');
    }
  };

  const handleToggleSponsorCategory = (cat: SponsorCategory) => {
    setAdBlockConfig((prev) => {
      const exists = prev.sponsorCategories.includes(cat);
      const nextCats = exists
        ? prev.sponsorCategories.filter((c) => c !== cat)
        : [...prev.sponsorCategories, cat];
      return { ...prev, sponsorCategories: nextCats };
    });
  };

  const handleSponsorSkipEvent = (seg: SponsorSegment) => {
    const saved = Math.max(0, seg.segment[1] - seg.segment[0]);
    setAdBlockStats((prev) => ({
      ...prev,
      segmentsSkipped: prev.segmentsSkipped + 1,
      timeSavedSec: prev.timeSavedSec + saved,
    }));
    setLastSkippedNotice(seg);
    setTimeout(() => {
      setLastSkippedNotice((cur) => (cur?.UUID === seg.UUID ? null : cur));
    }, 6500);
  };

  const handleUndoSponsorSkip = (seg: SponsorSegment) => {
    setIgnoredSponsorUuids((prev) => (prev.includes(seg.UUID) ? prev : [...prev, seg.UUID]));
    setLastSkippedNotice(null);
    handleSeek(Math.max(0, seg.segment[0] + 0.1));
  };

  const adjustSpeed = (delta: number) => {
    const sourceIsEmbed =
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed';
    const maxAllowed = appSettings.fastForwardModeEnabled
      ? 20
      : sourceIsEmbed
        ? 2
        : browserMaxRate;
    setSpeed((prev) => {
      const base = Math.min(prev, maxAllowed);
      const next = Math.round((base + delta) * 100) / 100;
      return Math.max(0.25, Math.min(maxAllowed, next));
    });
  };

  const handleRateYouTubeVideo = async (nextRating: YouTubeRatingValue) => {
    if (!activeYouTubeVideoId || !ytAccessToken) return;
    const prev = ytEngagement;
    setYtRatingSubmitting(true);
    setYtEngagementError('');

    if (prev) {
      let nextLikes = prev.likes;
      let nextDislikes = prev.dislikes;
      if (prev.userRating === 'like') nextLikes = Math.max(0, nextLikes - 1);
      if (prev.userRating === 'dislike') nextDislikes = Math.max(0, nextDislikes - 1);
      if (nextRating === 'like') nextLikes += 1;
      if (nextRating === 'dislike') nextDislikes += 1;
      setYtEngagement({
        ...prev,
        likes: nextLikes,
        dislikes: nextDislikes,
        userRating: nextRating,
      });
    }

    try {
      await rateYouTubeVideo(ytAccessToken, activeYouTubeVideoId, nextRating);
    } catch (err) {
      if (prev) setYtEngagement(prev);
      if (err instanceof YouTubeAuthExpiredError) {
        handleYouTubeSessionExpired(err.message);
      } else {
        setYtEngagementError(
          err instanceof Error ? err.message : 'Unable to submit rating to YouTube.'
        );
      }
    } finally {
      setYtRatingSubmitting(false);
    }
  };

  const scrubberPreviewRafRef = useRef<number | null>(null);
  const scrubberPendingCoordsRef = useRef<{ clientX: number; rect: DOMRect } | null>(null);

  const cancelPendingScrubberPreview = () => {
    if (scrubberPreviewRafRef.current !== null) {
      window.cancelAnimationFrame(scrubberPreviewRafRef.current);
      scrubberPreviewRafRef.current = null;
    }
    scrubberPendingCoordsRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (scrubberPreviewRafRef.current !== null) {
        window.cancelAnimationFrame(scrubberPreviewRafRef.current);
        scrubberPreviewRafRef.current = null;
      }
    };
  }, []);

  const updateScrubberPreviewAtClientX = (clientX: number, rect: DOMRect) => {
    if (!rect.width) return;
    scrubberPendingCoordsRef.current = { clientX, rect };
    if (scrubberPreviewRafRef.current !== null) return;
    scrubberPreviewRafRef.current = window.requestAnimationFrame(() => {
      scrubberPreviewRafRef.current = null;
      const pending = scrubberPendingCoordsRef.current;
      scrubberPendingCoordsRef.current = null;
      if (!pending || !pending.rect.width) return;
      const pct = Math.max(
        0,
        Math.min(100, ((pending.clientX - pending.rect.left) / pending.rect.width) * 100)
      );
      const time =
        isLiveStreamRef.current && dvrRange.isSeekable && dvrRange.end > dvrRange.start
          ? dvrRange.start + (pct / 100) * (dvrRange.end - dvrRange.start)
          : (pct / 100) * Math.max(1, Number.isFinite(duration) ? duration : 1);
      setScrubberPreview((prev) => {
        if (prev && Math.abs(prev.pct - pct) < 0.08 && Math.abs(prev.time - time) < 0.05) {
          return prev;
        }
        return { time, pct };
      });
    });
  };

  const handleTakeScreenshot = async () => {
    setScreenshotError('');
    setScreenshotNeedsTabCapture(false);
    setScreenshotCopied(false);

    if (
      sourceType === 'youtube' ||
      sourceType === 'vimeo' ||
      sourceType === 'twitch' ||
      sourceType === 'tiktok' ||
      sourceType === 'telegram' ||
      sourceType === 'embed'
    ) {
      setScreenshotError(
        'Embedded players isolate frames from direct export. Capture the current tab frame in full quality below.'
      );
      setScreenshotNeedsTabCapture(true);
      return;
    }

    const targetEl = sourceType === 'sample' ? canvasRef.current : videoRef.current;
    if (!targetEl) {
      setScreenshotError('Load or start a video before taking a screenshot.');
      return;
    }

    try {
      const shot = captureElementFramePng(targetEl, sourceLabel, currentTime);
      setCapturedShot(shot);
    } catch (err) {
      if (err instanceof ScreenshotCorsError) {
        setScreenshotError(err.message);
        setScreenshotNeedsTabCapture(true);
      } else {
        setScreenshotError(err instanceof Error ? err.message : 'Failed to capture video frame.');
      }
    }
  };

  const handleCaptureTabFrame = async () => {
    setScreenshotError('');
    setIsCapturingTabFrame(true);
    setScreenshotCopied(false);
    try {
      const shot = await captureDisplayFramePng(sourceLabel, currentTime);
      setCapturedShot(shot);
      setScreenshotNeedsTabCapture(false);
    } catch (err) {
      setScreenshotError(
        err instanceof Error
          ? err.message
          : 'Tab capture was cancelled or denied by browser permissions.'
      );
    } finally {
      setIsCapturingTabFrame(false);
    }
  };

  const handleDownloadScreenshot = () => {
    if (!capturedShot) return;
    const link = document.createElement('a');
    link.href = capturedShot.dataUrl;
    link.download = formatScreenshotFilename(capturedShot.sourceTitle, capturedShot.timeSec);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopyScreenshot = async () => {
    if (!capturedShot) return;
    try {
      if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        const res = await fetch(capturedShot.dataUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setScreenshotCopied(true);
        setTimeout(() => setScreenshotCopied(false), 2500);
      } else {
        setScreenshotError('Clipboard image copy is unavailable in this browser. Use Save PNG instead.');
      }
    } catch {
      setScreenshotError('Could not copy image to clipboard. Use Save PNG to download.');
    }
  };

  const isEmbedSource =
    sourceType === 'youtube' ||
    sourceType === 'vimeo' ||
    sourceType === 'twitch' ||
    sourceType === 'tiktok' ||
    sourceType === 'telegram' ||
    sourceType === 'embed';
  const childSourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch' =
    sourceType === 'tiktok' || sourceType === 'telegram' || sourceType === 'embed'
      ? 'url'
      : sourceType;
  const castSourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' =
    sourceType === 'twitch' ||
    sourceType === 'tiktok' ||
    sourceType === 'telegram' ||
    sourceType === 'embed'
      ? 'url'
      : sourceType;
  const nativeMaxRate = isEmbedSource ? 2 : browserMaxRate;
  const fastForwardEnabled = Boolean(appSettings.fastForwardModeEnabled);
  const effectiveSpeedLimit = fastForwardEnabled ? 20 : nativeMaxRate;
  const effectivePlaybackSpeed = Math.min(speed, effectiveSpeedLimit);
  const frameBridgeActive = fastForwardEnabled && speed > nativeMaxRate;
  const isLiveStream =
    sourceType === 'twitch' ||
    Boolean(videoDetails?.isLive) ||
    liveChatDetectedLive ||
    (sourceType === 'hls' && duration === Number.POSITIVE_INFINITY);
  isLiveStreamRef.current = isLiveStream;

  // Keep DVR state cleanly reset or synced for embeds
  useEffect(() => {
    if (!isLiveStream) {
      setDvrRange(DEFAULT_DVR_RANGE);
      return;
    }
    if (sourceType === 'youtube') {
      setDvrRange(getEmbedLiveDvrRange(currentTime, duration, true));
    } else if (sourceType === 'hls' && videoRef.current) {
      setDvrRange(getMediaDvrRange(videoRef.current, currentTime, true));
    } else if (sourceType === 'twitch') {
      setDvrRange({
        isLive: true,
        isSeekable: false,
        start: 0,
        end: 0,
        windowSec: 0,
        behindLiveSec: 0,
        atLiveEdge: true,
      });
    }
  }, [isLiveStream, sourceType, currentTime, duration]);

  // Auto-open live chat when a livestream is detected on YouTube or Twitch
  useEffect(() => {
    if (videoDetails?.isLive && (sourceType === 'youtube' || sourceType === 'twitch')) {
      setShowLiveChat(true);
      setLiveChatDetectedLive(true);
      if (videoDetails.viewCountText) {
        setLiveViewerText(videoDetails.viewCountText);
      }
    }
  }, [videoDetails?.isLive, videoDetails?.viewCountText, sourceType]);

  // Reset live detection flags when switching sources
  useEffect(() => {
    if (sourceType === 'sample' || sourceType === 'file') {
      setLiveChatDetectedLive(false);
      setLiveChatHasData(false);
      setLiveViewerText('');
      setShowLiveChat(false);
    } else if (sourceType === 'twitch') {
      setLiveChatDetectedLive(true);
      setLiveChatHasData(true);
      setShowLiveChat(true);
    } else {
      setLiveChatDetectedLive(false);
      setLiveChatHasData(false);
      setLiveViewerText('');
    }
  }, [sourceType, embedVideoId, activeOriginalUrl]);

  // Cleanup any pending scrub rAF on unmount
  useEffect(() => {
    return () => {
      if (scrubRafRef.current !== null) {
        cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = null;
      }
    };
  }, []);

  // Cross-platform fullscreen lifecycle sync (Chromium, Safari, iOS WebKit, Firefox)
  useEffect(() => {
    return addFullscreenChangeListener((active) => {
      setIsFullscreen(active);
    }, videoRef.current);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (isPlayerLocked) {
      pulseLockedNotice();
      return;
    }
    if (fullscreenBusyRef.current) return;
    const currentlyFullscreen = Boolean(getFullscreenElement(videoRef.current));
    if (currentlyFullscreen && isPlaying && !exitFullscreenArmed) {
      setExitFullscreenArmed(true);
      revealControlsRef.current?.();
      if (exitGuardTimerRef.current !== null) window.clearTimeout(exitGuardTimerRef.current);
      exitGuardTimerRef.current = window.setTimeout(() => {
        setExitFullscreenArmed(false);
      }, 3000);
      return;
    }
    if (exitGuardTimerRef.current !== null) {
      window.clearTimeout(exitGuardTimerRef.current);
      exitGuardTimerRef.current = null;
    }
    setExitFullscreenArmed(false);
    fullscreenBusyRef.current = true;
    try {
      if (currentlyFullscreen) {
        await exitAnyFullscreen(videoRef.current);
      } else {
        await requestElementFullscreen(playerContainerRef.current, videoRef.current);
      }
    } finally {
      window.setTimeout(() => {
        fullscreenBusyRef.current = false;
      }, 280);
    }
  }, [isPlayerLocked, pulseLockedNotice, isPlaying, exitFullscreenArmed]);

  // Auto-hide controls after inactivity while playing
  const clearControlsHideTimer = useCallback(() => {
    if (controlsHideTimerRef.current !== null) {
      window.clearTimeout(controlsHideTimerRef.current);
      controlsHideTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearControlsHideTimer();
    const delaySec = appSettings.controlsAutoHideSec;
    if (!isPlaying || isSettingsMenuOpen || hudInteracting || isPanningVideo || delaySec === 0) {
      return;
    }
    controlsHideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, delaySec * 1000);
  }, [
    appSettings.controlsAutoHideSec,
    isPlaying,
    isSettingsMenuOpen,
    hudInteracting,
    isPanningVideo,
    clearControlsHideTimer,
  ]);

  const revealControlsRef = useRef<(() => void) | null>(null);
  revealControlsRef.current = revealControls;

  useEffect(() => {
    if (!isPlaying || isSettingsMenuOpen || hudInteracting || isPanningVideo || appSettings.controlsAutoHideSec === 0) {
      setControlsVisible(true);
      clearControlsHideTimer();
      return;
    }
    clearControlsHideTimer();
    controlsHideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, appSettings.controlsAutoHideSec * 1000);
    return clearControlsHideTimer;
  }, [
    isPlaying,
    isSettingsMenuOpen,
    hudInteracting,
    isPanningVideo,
    appSettings.controlsAutoHideSec,
    clearControlsHideTimer,
  ]);

  // Clear temporary drawing, stencil & image overlays automatically whenever exiting fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      setDrawMode(false);
      setFullscreenToolsMenuOpen(false);
      setFullscreenToolsTab(null);
      setOverlayImage((prev) => {
        if (prev?.url && prev.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(prev.url);
          } catch {
            // Ignore
          }
        }
        return null;
      });
      setDrawStencil((prev) => {
        if (prev?.url && prev.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(prev.url);
          } catch {
            // Ignore
          }
        }
        return null;
      });
    }
  }, [isFullscreen]);

  const handleInsertDrawStencilFile = (file: File | null | undefined) => {
    if (!file) return;
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    if (!allowedTypes.has(file.type)) {
      setUrlError('Only PNG, JPEG, WebP, or GIF images can be used as a draw stencil.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUrlError('Draw stencil image must be 10 MB or smaller.');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setDrawStencil((prev) => {
      if (prev?.url && prev.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // Ignore
        }
      }
      return { url: nextUrl, opacity: 0.45, fileName: file.name };
    });
  };

  const handleApplyDrawStencilUrl = (url: string, fileName: string) => {
    setDrawStencil((prev) => {
      if (prev?.url && prev.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // Ignore
        }
      }
      return { url, opacity: 0.45, fileName };
    });
  };

  const handleApplyOverlayUrl = (url: string, fileName: string, isGif: boolean) => {
    setOverlayImage((prev) => {
      if (prev?.url && prev.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // Ignore
        }
      }
      return {
        url,
        xPct: isGif ? 32 : 35,
        yPct: isGif ? 22 : 24,
        widthPct: isGif ? 32 : 28,
        opacity: 0.95,
        isGif,
        fileName,
      };
    });
    setDrawMode(false);
  };

  const handleInsertOverlayImage = (file: File | null, expectGif = false) => {
    if (!file) return;
    if (expectGif) {
      if (file.type !== 'image/gif' && !file.name.toLowerCase().endsWith('.gif')) {
        setUrlError('Select a valid animated or static .gif file.');
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        setUrlError('Overlay GIF must be 12 MB or smaller.');
        return;
      }
      void file
        .slice(0, 6)
        .arrayBuffer()
        .then((buf) => {
          const bytes = new Uint8Array(buf);
          const header = String.fromCharCode(...bytes);
          if (header !== 'GIF87a' && header !== 'GIF89a') {
            setUrlError('File does not contain a valid GIF87a/GIF89a header.');
            return;
          }
          const nextUrl = URL.createObjectURL(file);
          setOverlayImage((prev) => {
            if (prev?.url && prev.url.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(prev.url);
              } catch {
                // Ignore
              }
            }
            return {
              url: nextUrl,
              xPct: 32,
              yPct: 22,
              widthPct: 32,
              opacity: 0.95,
              isGif: true,
              fileName: file.name,
            };
          });
          setDrawMode(false);
        })
        .catch(() => {
          setUrlError('Could not read the selected GIF file.');
        });
      return;
    }

    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    if (!allowedTypes.has(file.type)) {
      setUrlError('Only PNG, JPEG, WebP, or GIF images can be overlaid.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUrlError('Overlay image must be 10 MB or smaller.');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setOverlayImage((prev) => {
      if (prev?.url && prev.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // Ignore
        }
      }
      return {
        url: nextUrl,
        xPct: 35,
        yPct: 24,
        widthPct: 28,
        opacity: 0.95,
        isGif: file.type === 'image/gif',
        fileName: file.name,
      };
    });
    setDrawMode(false);
  };

  const stepFrame = (direction: -1 | 1) => {
    if (sourceType === 'twitch') return;
    if (isLiveStream && !dvrRange.isSeekable) return;
    const fps = appSettings.frameStepFps || 30;
    const delta = (1 / fps) * direction;
    const media = getActiveMedia();
    if (media && !media.paused) {
      media.pause();
      setIsPlaying(false);
    } else if (isPlaying && (sourceType === 'youtube' || sourceType === 'vimeo')) {
      setIsPlaying(false);
    }
    const baseTime = media ? media.currentTime : currentTime;
    const target = clampSeekTarget(baseTime + delta, dvrRange, duration);
    handleSeek(target, { fast: false });
    revealControls();
  };

  const handleGoLive = () => {
    if (sourceType === 'hls' && videoRef.current) {
      const seekable = videoRef.current.seekable;
      if (seekable && seekable.length > 0) {
        const edge = seekable.end(seekable.length - 1);
        handleSeek(Math.max(0, edge - 1.25));
        if (videoRef.current.paused) {
          videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
        }
        return;
      }
    }
    if (sourceType === 'youtube' && duration > 0 && Number.isFinite(duration)) {
      handleSeek(Math.max(0, duration - 1.25));
      setIsPlaying(true);
      return;
    }
    if (duration > 0 && Number.isFinite(duration)) {
      handleSeek(Math.max(0, duration - 1.25));
    }
  };

  useEffect(() => {
    return () => {
      if (skipIndicatorTimerRef.current !== null) {
        window.clearTimeout(skipIndicatorTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (skipIndicatorTimerRef.current !== null) {
      window.clearTimeout(skipIndicatorTimerRef.current);
      skipIndicatorTimerRef.current = null;
    }
    if (gestureFeedbackTimerRef.current !== null) {
      window.clearTimeout(gestureFeedbackTimerRef.current);
      gestureFeedbackTimerRef.current = null;
    }
    skipTargetRef.current = null;
    setSkipIndicator(null);
    setGestureFeedback(null);
  }, [activeVideoKey]);

  const triggerSkipWithIndicator = (direction: 'forward' | 'back') => {
    if (sourceType === 'twitch') return;
    if (isLiveStream && !dvrRange.isSeekable) return;
    const step = appSettings.skipStepSeconds;
    const minPos = isLiveStream && dvrRange.isSeekable ? dvrRange.start : 0;
    const now = performance.now();
    const baseTime =
      skipTargetRef.current && now - skipTargetRef.current.ts < 900
        ? skipTargetRef.current.target
        : currentTime;
    const target =
      direction === 'back'
        ? Math.max(minPos, baseTime - step)
        : clampSeekTarget(baseTime + step, dvrRange, duration);
    skipTargetRef.current = { target, ts: now };
    handleSeek(target);
    revealControls();

    const signedStep = direction === 'forward' ? step : -step;
    setSkipIndicator((prev) => ({
      direction,
      deltaSec:
        prev && prev.direction === direction
          ? prev.deltaSec + signedStep
          : signedStep,
      nonce: Date.now(),
    }));
    if (skipIndicatorTimerRef.current !== null) {
      window.clearTimeout(skipIndicatorTimerRef.current);
    }
    skipIndicatorTimerRef.current = window.setTimeout(() => {
      setSkipIndicator(null);
      skipTargetRef.current = null;
      skipIndicatorTimerRef.current = null;
    }, 1100);
  };

  const shortcutHandlersRef = useRef<Record<ShortcutActionId, () => void>>({
    playPause: () => {},
    speedUp: () => {},
    speedDown: () => {},
    resetSpeed: () => {},
    seekBack: () => {},
    seekForward: () => {},
    muteToggle: () => {},
    pipToggle: () => {},
    loopToggle: () => {},
    screenshot: () => {},
    nextVideo: () => {},
    prevVideo: () => {},
  });

  shortcutHandlersRef.current = {
    playPause: () => {
      void togglePlay();
    },
    speedUp: () => adjustSpeed(0.25),
    speedDown: () => adjustSpeed(-0.25),
    resetSpeed: () => setSpeed(defaultUserSpeed || 1),
    seekBack: () => {
      triggerSkipWithIndicator('back');
    },
    seekForward: () => {
      triggerSkipWithIndicator('forward');
    },
    muteToggle: () => toggleMute(),
    pipToggle: () => {
      void togglePictureInPicture();
    },
    loopToggle: () => toggleSectionLoop(),
    screenshot: () => {
      void handleTakeScreenshot();
    },
    nextVideo: () => stepQueue(1),
    prevVideo: () => stepQueue(-1),
  };

  useEffect(() => {
    if (!isActiveTab) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const isProgressSlider =
        e.target instanceof HTMLInputElement &&
        e.target.classList.contains('studio-progress-slider');
      if (isEditableEventTarget(e.target) && !isProgressSlider) return;
      if (isPlayerLocked) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Escape') {
          const isArrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
          const isF = e.key.toLowerCase() === 'f';
          const isStep = e.key === ',' || e.key === '.';
          const matched = matchShortcutAction(e, appSettings.keyboardShortcuts);
          if (isArrow || isF || isStep || matched) {
            e.preventDefault();
            pulseLockedNotice();
          }
        }
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        (isFullscreen || appSettings.keyboardShortcutsEnabled)
      ) {
        e.preventDefault();
        revealControls();
        shortcutHandlersRef.current[
          e.key === 'ArrowLeft' ? 'seekBack' : 'seekForward'
        ]();
        return;
      }
      if (isEditableEventTarget(e.target)) return;
      if (!appSettings.keyboardShortcutsEnabled) return;
      const action = matchShortcutAction(e, appSettings.keyboardShortcuts);
      if (action) {
        e.preventDefault();
        revealControls();
        shortcutHandlersRef.current[action]?.();
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f'
      ) {
        e.preventDefault();
        revealControls();
        void toggleFullscreen();
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 't'
      ) {
        e.preventDefault();
        revealControls();
        setShowTranscriptDrawer((prev) => !prev);
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'w'
      ) {
        e.preventDefault();
        revealControls();
        setPlayerPanelsOpen((prev) => {
          const next = { ...prev, wavelength: !prev.wavelength };
          safeSetStorageItem('velox_speedlab_player_panels_v2', JSON.stringify(next));
          return next;
        });
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === ',' || e.key === '.')) {
        e.preventDefault();
        stepFrame(e.key === ',' ? -1 : 1);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isActiveTab,
    isFullscreen,
    isPlayerLocked,
    pulseLockedNotice,
    appSettings.keyboardShortcutsEnabled,
    appSettings.keyboardShortcuts,
    revealControls,
    toggleFullscreen,
  ]);

  const visibleChapters = appSettings.allowAutoGeneratedChapters
    ? chapters
    : chapters.filter((ch) => !ch.isAutoGenerated && ch.source !== 'youtube-auto');
  const hasHiddenAutoChapters =
    !appSettings.allowAutoGeneratedChapters &&
    chapters.some((ch) => ch.isAutoGenerated || ch.source === 'youtube-auto');
  const visibleChaptersAutoGenerated =
    chaptersAutoGenerated &&
    visibleChapters.some((ch) => ch.isAutoGenerated || ch.source === 'youtube-auto');

  const effectiveControlsVisible =
    controlsVisible ||
    hasEnded ||
    !isPlaying ||
    isSettingsMenuOpen ||
    hudInteracting ||
    isScrubbing ||
    audioClipSheetOpen ||
    fullscreenToolsMenuOpen ||
    fullscreenShareMenuOpen ||
    fullscreenToolsTab !== null ||
    chaptersDrawerOpen ||
    skipIndicator !== null ||
    drawMode ||
    appSettings.controlsAutoHideSec === 0;
  const videoClarityCss = buildVideoClarityFilter(
    appSettings.videoClarityPreset,
    appSettings.videoBrightness,
    appSettings.videoContrast,
    appSettings.videoSaturation,
    appSettings.videoGamma
  );
  const videoAspectClipPath = buildAspectCropClipPath(appSettings.videoAspectCrop);
  const gammaExponent = 1 / Math.max(0.5, Math.min(2.2, appSettings.videoGamma || 1));
  const scrubberCanSeek =
    sourceType !== 'twitch' && (!isLiveStream || dvrRange.isSeekable);
  const scrubberMin =
    isLiveStream && dvrRange.isSeekable ? dvrRange.start : 0;
  const scrubberMax =
    isLiveStream && dvrRange.isSeekable
      ? Math.max(dvrRange.start + 1, dvrRange.end)
      : Math.max(1, Number.isFinite(duration) ? duration : 1);
  const scrubberSpan = Math.max(1, scrubberMax - scrubberMin);
  const displayTimelinePos = isScrubbing && scrubPreviewTime !== null
    ? scrubPreviewTime
    : hasEnded && !isLiveStream && duration > 0
      ? scrubberMax
      : currentTime;
  const scrubberFillPct =
    isLiveStream && !dvrRange.isSeekable
      ? 100
      : Math.max(0, Math.min(100, ((displayTimelinePos - scrubberMin) / scrubberSpan) * 100));

  return (
    <div className="space-y-4">
      {tvModeActive && (
        <div className="rounded-xl bg-[#0D111C] border border-[#00F0FF]/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Tv className="w-5 h-5 text-[#00F0FF]" />
            <div>
              <p className="text-sm font-bold text-[#E6F1FF]">
                TV Big-Screen Companion Mode Active
              </p>
              <p className="text-xs text-[#8A9BB8]">
                High-visibility D-pad friendly controls · {sourceLabel} · {speed.toFixed(2)}x
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                runGuardedAction(
                  hasEnded ? 'tv-replay' : 'tv-play-toggle',
                  () => {
                    if (hasEnded) handleReplayVideo();
                    else void togglePlay();
                  },
                  220
                )
              }
              className="min-h-[44px] px-4 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF]"
            >
              {hasEnded ? 'Replay' : isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => adjustSpeed(-0.25)}
              className="min-h-[44px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-bold text-[#E6F1FF]"
            >
              -0.25x
            </button>
            <button
              type="button"
              onClick={() => adjustSpeed(0.25)}
              className="min-h-[44px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-bold text-[#E6F1FF]"
            >
              +0.25x
            </button>
            <button
              type="button"
              onClick={() => setTvModeActive(false)}
              className="min-h-[44px] px-3 rounded-lg bg-[#FF2A6D] text-xs font-bold text-white"
            >
              Exit TV Mode
            </button>
          </div>
        </div>
      )}

      <div className={`grid grid-cols-1 ${tvModeActive ? 'gap-6' : 'lg:grid-cols-12 gap-6'} items-start`}>
      {/* Left / Primary Column: Paste Link Bar + Interactive Player + Queue Spot */}
      <div className={`${tvModeActive ? 'w-full' : 'lg:col-span-7'} space-y-6`}>
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF] tracking-wide">
              Ultra-Speed Playback Lab
            </h1>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              <span className="truncate max-w-[220px] inline-block align-bottom">{sourceLabel}</span>
              <span aria-hidden="true"> · </span>
              <span>
                {frameBridgeActive
                  ? `Fast-Forward Skip-Ahead (${effectivePlaybackSpeed.toFixed(1)}x · Audio cut above ${nativeMaxRate}x)`
                  : speed > nativeMaxRate
                    ? `Native Engine (Capped at ${nativeMaxRate}x)`
                    : 'Native Engine'}
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                {dspActive
                  ? 'DSP Clarity Active'
                  : pitchMode === 'raw-rate'
                    ? 'Raw Pitch'
                    : 'Pitch Locked'}
              </span>
              <span aria-hidden="true"> · </span>
              <span className={isPipActive ? 'text-[#00F0FF]' : undefined}>
                {isPipActive
                  ? 'PiP Active'
                  : autoPictureInPicture
                    ? 'Auto-PiP On'
                    : 'Auto-PiP Off'}
              </span>
              <span aria-hidden="true"> · </span>
              <span className={autoNext ? 'text-[#00F0FF]' : undefined}>
                {autoNext ? 'Auto-Next On' : 'Auto-Next Off'}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShareModalTab(totalPendingShareCount > 0 ? 'receive' : 'share');
                setShareModalOpen(true);
              }}
              aria-label={
                totalPendingShareCount > 0
                  ? `Review ${totalPendingShareCount} incoming shared links`
                  : 'Send or receive shared links'
              }
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium active:scale-[0.98] transition whitespace-nowrap shrink-0 ${
                totalPendingShareCount > 0
                  ? 'bg-[#081A22] border-[#00F0FF]/60 text-[#00F0FF] hover:border-[#00F0FF]'
                  : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
              }`}
            >
              <Inbox className="w-4 h-4 text-[#00F0FF]" />
              <span className="hidden sm:inline">
                {totalPendingShareCount > 0 ? 'Incoming' : 'Send / Receive'}
              </span>
              {totalPendingShareCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[#00F0FF] px-1 text-[10px] font-bold font-mono-tabular text-[#07080D]">
                  {totalPendingShareCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Velox Settings"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.98] transition whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4 text-[#00F0FF]" />
              <span className="hidden sm:inline">Settings</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.98] transition whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-4 h-4 text-[#00F0FF]" />
              Open File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>
        </div>

        {/* Continue Watching Handoff Banner from another signed-in device */}
        {incomingHandoff && (
          <div
            role="region"
            aria-label="Continue watching from another device"
            className="mb-3 rounded-lg bg-[#091824]/90 border border-[#00FF88]/45 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="min-w-0 flex-1 flex items-start sm:items-center gap-2.5">
              <div className="mt-0.5 sm:mt-0 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#00FF88]/30 bg-[#00FF88]/10">
                {incomingHandoff.fromPlatform === 'mobile' ? (
                  <Smartphone className="w-4 h-4 text-[#00FF88]" />
                ) : incomingHandoff.fromPlatform === 'tablet' ? (
                  <Tablet className="w-4 h-4 text-[#00FF88]" />
                ) : (
                  <Monitor className="w-4 h-4 text-[#00FF88]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#E6F1FF] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-[#00FF88]">
                    Continue from {incomingHandoff.fromDeviceLabel}
                  </span>
                  <span className="truncate">{incomingHandoff.title}</span>
                </p>
                <p className="text-[11px] text-slate-400 font-mono-tabular mt-0.5">
                  Resume at {formatTime(incomingHandoff.positionSec)} ·{' '}
                  {incomingHandoff.playbackSpeed.toFixed(2).replace(/\.00$/, '')}x
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResumeFromHandoff}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#00FF88]/60 bg-[#00FF88]/15 px-3 py-1.5 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88]/25 transition"
              >
                <Play className="w-3.5 h-3.5" />
                Resume Now
              </button>
              <button
                type="button"
                onClick={() => onDismissHandoff?.(incomingHandoff.sentAtMs)}
                className="inline-flex items-center rounded-md border border-[#293858] bg-[#151B2B] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white transition"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Incoming Pending Link / File Request Banner */}
        {totalPendingShareCount > 0 && (() => {
          const topCloud = pendingCloudShares[0];
          const topLocal = !topCloud ? pendingLocalShares[0] : null;
          const title = topCloud ? topCloud.title : topLocal?.title || 'Shared Link';
          const sender = topCloud
            ? `From ${topCloud.senderName}`
            : topLocal?.shareCode
              ? `Code ${topLocal.shareCode}`
              : topLocal?.fileName
                ? `File: ${topLocal.fileName}`
                : 'Shared Link';
          const previewUrl = topCloud ? topCloud.url : topLocal?.sourceUrl;
          const noteText = topCloud ? topCloud.note : topLocal?.note;
          const busyId = topCloud ? topCloud.id : topLocal?.id || '';
          return (
            <div
              role="region"
              aria-label="Incoming shared link awaiting acceptance"
              className="mb-3 rounded-lg bg-[#081A22]/85 border border-[#00F0FF]/45 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#E6F1FF] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 text-[#00F0FF]">
                    <Inbox className="w-3.5 h-3.5 shrink-0" />
                    Incoming link
                  </span>
                  <span className="truncate">{title}</span>
                  <span className="text-[11px] font-normal text-[#8A9BB8]">· {sender}</span>
                </p>
                {previewUrl && (
                  <p className="text-[11px] text-[#8A9BB8] truncate mt-0.5">{previewUrl}</p>
                )}
                {noteText && (
                  <p className="text-[11px] text-[#C7D4EA] italic truncate mt-0.5">
                    &ldquo;{noteText}&rdquo;
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busyBannerShareId === busyId}
                  onClick={async () => {
                    if (topCloud) {
                      setBusyBannerShareId(topCloud.id);
                      try {
                        await handleAcceptCloudShare(topCloud, 'play');
                      } finally {
                        setBusyBannerShareId(null);
                      }
                    } else if (topLocal) {
                      handleAcceptLocalPending(topLocal, 'play');
                    }
                  }}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-3 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF] disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  Accept &amp; Play
                </button>
                {(topCloud || topLocal?.sourceUrl) && (
                  <button
                    type="button"
                    disabled={busyBannerShareId === busyId}
                    onClick={async () => {
                      if (topCloud) {
                        setBusyBannerShareId(topCloud.id);
                        try {
                          await handleAcceptCloudShare(topCloud, 'queue');
                        } finally {
                          setBusyBannerShareId(null);
                        }
                      } else if (topLocal) {
                        handleAcceptLocalPending(topLocal, 'queue');
                      }
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 disabled:opacity-50"
                  >
                    <ListPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
                    Queue
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyBannerShareId === busyId}
                  onClick={async () => {
                    if (topCloud) {
                      setBusyBannerShareId(topCloud.id);
                      try {
                        await handleDeclineCloudShare(topCloud);
                      } finally {
                        setBusyBannerShareId(null);
                      }
                    } else if (topLocal) {
                      handleDeclineLocalPending(topLocal.id);
                    }
                  }}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#FF6B9A] hover:border-[#FF2A6D]/50 disabled:opacity-50"
                >
                  Decline
                </button>
                {totalPendingShareCount > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShareModalTab('receive');
                      setShareModalOpen(true);
                    }}
                    className="min-h-[34px] rounded-md px-2 text-[11px] font-semibold text-[#00F0FF] hover:underline"
                  >
                    View all ({totalPendingShareCount})
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Copy & Paste Video Link Bar */}
        <form onSubmit={handleLoadUrlSubmit} className="mb-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 flex items-center">
              <Link2 className="w-4 h-4 text-[#00F0FF]/70 absolute left-3.5 pointer-events-none" />
              <input
                type="text"
                inputMode="url"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="Paste YouTube, X, TikTok, Telegram, Twitch, Vimeo, or .mp4 link..."
                aria-label="Paste video or livestream link"
                className="w-full min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] pl-10 pr-10 text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              {customUrlInput && (
                <button
                  type="button"
                  onClick={() => setCustomUrlInput('')}
                  aria-label="Clear link input"
                  className="absolute right-1 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#8A9BB8] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOneTapPaste}
                disabled={isResolvingLink}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.98] transition whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <ClipboardPaste className="w-4 h-4 text-[#00F0FF]" />
                Paste
              </button>

              <button
                type="button"
                disabled={isResolvingLink || isCheckingCompat || !customUrlInput.trim()}
                onClick={() => {
                  const trimmed = customUrlInput.trim();
                  if (!trimmed) return;
                  const local =
                    linkCompat && linkCompat.status !== 'idle'
                      ? linkCompat
                      : evaluateLinkCompatibilityLocal(trimmed, {
                          strictHttpsOnly: Boolean(appSettings.strictHttpsOnly),
                        });
                  if (local.status === 'incompatible') {
                    setLinkCompat(local);
                    setUrlError(
                      local.recommendation
                        ? `${local.message} ${local.recommendation}`
                        : local.message
                    );
                    return;
                  }
                  void loadVideoUrl(trimmed, { privateOverride: true });
                }}
                data-tip="Open Private"
                title="Open in Private / Incognito Mode (no watch history or embed cookies)"
                aria-label="Open link in private mode"
                className="vx-tip min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#A78BFA]/60 hover:text-[#DDD6FE] active:scale-[0.98] transition whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <EyeOff className="w-4 h-4 text-[#A78BFA]" />
                <span className="hidden md:inline">Private</span>
              </button>
              <button
                type="submit"
                disabled={
                  isResolvingLink ||
                  !customUrlInput.trim() ||
                  linkCompat?.status === 'incompatible'
                }
                className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] active:scale-[0.98] transition whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isResolvingLink ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading...
                  </>
                ) : linkCompat?.status === 'warning' ? (
                  'Try Anyway'
                ) : (
                  'Play Link'
                )}
              </button>
            </div>
          </div>
          {linkCompat && linkCompat.status !== 'idle' && (
            <div
              role="status"
              aria-live="polite"
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-snug ${
                linkCompat.status === 'incompatible'
                  ? 'bg-[#2A1019]/70 border-[#FF2A6D]/45 text-[#FFD6E2]'
                  : linkCompat.status === 'warning'
                    ? 'bg-[#261D0C]/75 border-[#F59E0B]/45 text-[#FDE68A]'
                    : linkCompat.status === 'compatible'
                      ? 'bg-[#081A22]/80 border-[#00F0FF]/35 text-[#CCF9FF]'
                      : 'bg-[#0D111C] border-[#23304C] text-[#C7D4EA]'
              }`}
            >
              {isCheckingCompat ? (
                <Loader2 className="w-3.5 h-3.5 mt-0.5 shrink-0 animate-spin text-[#00F0FF]" />
              ) : linkCompat.status === 'incompatible' ? (
                <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#FF6B9A]" />
              ) : linkCompat.status === 'warning' ? (
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#FBBF24]" />
              ) : linkCompat.status === 'compatible' ? (
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#00F0FF]" />
              ) : (
                <Link2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#8A9BB8]" />
              )}
              <div className="min-w-0 flex-1">
                <span className="font-semibold">
                  {isCheckingCompat ? 'Checking compatibility…' : linkCompat.label}
                </span>
                {linkCompat.message && (
                  <span className="text-[#C7D4EA]/90"> — {linkCompat.message}</span>
                )}
                {linkCompat.recommendation && (
                  <p className="mt-0.5 text-[10px] opacity-85">{linkCompat.recommendation}</p>
                )}
              </div>
            </div>
          )}
          {isResolvingLink && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Resolving video link"
              className="h-1 w-full rounded-full vx-skeleton-track"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={buildDuckDuckGoVideoSearchUrl(
                  isLikelySearchQuery(customUrlInput) ? customUrlInput : 'video'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8A9BB8] hover:text-[#00F0FF] transition"
              >
                <Search className="w-3.5 h-3.5 text-[#00F0FF]" />
                Find videos on DuckDuckGo Search
              </a>
              <button
                type="button"
                aria-expanded={showSupportedSites}
                onClick={() => setShowSupportedSites((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A9BB8] hover:text-[#00F0FF] transition"
              >
                <Link2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                Supported sites
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    showSupportedSites ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {recentLinks.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className="text-[11px] text-[#8A9BB8] whitespace-nowrap shrink-0">
                  Recent:
                </span>
                {recentLinks.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => {
                      setCustomUrlInput(item.url);
                      loadVideoUrl(item.url);
                    }}
                    className="min-h-[36px] px-2.5 py-1 rounded-md bg-[#070910] border border-[#23304C] text-[11px] text-[#C7D4EA] hover:text-[#00F0FF] hover:border-[#00F0FF]/50 truncate max-w-[180px] shrink-0 transition"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {showSupportedSites && (
            <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 text-[11px] text-[#C7D4EA] leading-relaxed">
              <p className="font-semibold text-[#E6F1FF] mb-1">
                Paste a link from any of these sites (plus most web pages with embedded video):
              </p>
              <p className="text-[#8A9BB8]">
                YouTube · Vimeo · Twitch (live, clips &amp; VODs) · X / Twitter · TikTok · Telegram · Reddit · Bluesky · Instagram · Threads · Facebook · Dailymotion · Streamable · Internet Archive · Rumble · BitChute · Odysee · Bilibili · Kick · Loom · Imgur · Google Drive · Direct .mp4 / .webm / .m3u8 links
              </p>
            </div>
          )}
          {appSettings.linkPreviewsEnabled && (
            <LinkPreviewCard
              preview={urlPreview}
              isLoading={isLoadingUrlPreview}
              animatedThumbnails={effectiveAnimatedThumbnails}
              hiddenAiChannels={appSettings.hiddenAiChannels}
              onPlayNow={(url, title) => {
                setUrlPreview(null);
                setPreviewDismissedFor(customUrlInput.trim());
                void loadVideoUrl(url, { titleOverride: title });
              }}
              onAddToQueue={handleAddPreviewToQueue}
              onHideChannel={handleHideChannel}
              onDismiss={() => {
                setUrlPreview(null);
                setPreviewDismissedFor(customUrlInput.trim());
              }}
            />
          )}
        </form>

        {privateMode && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#19132B] border border-[#A78BFA]/45 px-3 py-2 text-xs"
          >
            <span className="inline-flex items-center gap-2 text-[#EDE9FE]">
              <EyeOff className="w-4 h-4 text-[#A78BFA] shrink-0" />
              <span>
                <strong>Private Mode Active</strong> — No app history, recent links, resume points, or embed cookies recorded.
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  switchToSample();
                  setCustomUrlInput('');
                  setPrivateMode(false);
                }}
                className="min-h-[30px] rounded-md bg-[#2A2044] border border-[#A78BFA]/40 px-2.5 text-[11px] font-semibold text-[#EDE9FE] hover:border-[#A78BFA]"
              >
                Clear Session
              </button>
              <button
                type="button"
                onClick={() => setPrivateMode(false)}
                className="min-h-[30px] rounded-md bg-[#0F0B1A] border border-[#3B2E5E] px-2.5 text-[11px] font-semibold text-[#C4B5FD] hover:text-white"
              >
                Exit Private
              </button>
            </div>
          </div>
        )}

        {/* Player Viewport + Optional Docked Live Chat / Transcript Drawer */}
        <div
          className={`flex flex-col ${
            showLiveChat || showTranscriptDrawer ? 'lg:flex-row gap-3 items-stretch' : ''
          }`}
        >
        <div
          className={`relative flex-1 min-w-0 w-full aspect-video ${
            appSettings.ambilightEnabled ? 'overflow-visible' : 'overflow-hidden'
          }`}
        >
        <AmbilightBackdrop
          enabled={appSettings.ambilightEnabled && !isFullscreen}
          cinematicEnabled={appSettings.cinematicWashEnabled && !isFullscreen}
          videoRef={videoRef}
          isEmbedSource={isEmbedSource}
          blurPx={appSettings.ambilightBlurPx}
          brightness={appSettings.ambilightBrightness}
          saturation={appSettings.ambilightSaturation}
          throttled={isTabThrottled}
        />
        <div
          id="velox-player"
          tabIndex={-1}
          ref={playerContainerRef}
          onMouseMove={revealControls}
          onMouseEnter={revealControls}
          onTouchStart={revealControls}
          onFocusCapture={revealControls}
          onMouseLeave={() => {
            if (
              isPlaying &&
              !isSettingsMenuOpen &&
              !hudInteracting &&
              appSettings.controlsAutoHideSec > 0
            ) {
              setControlsVisible(false);
            }
          }}
          className={`vx-player-frame vx-vt-player relative z-[1] w-full h-full rounded-lg overflow-hidden bg-[#070910] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/70 ${
            privateMode ? 'border-[#A78BFA]/55' : 'border-[#00F0FF]/25'
          } ${
            videoTransform.zoom > 1 && !isEmbedSource
              ? isPanningVideo
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : isPlaying && !effectiveControlsVisible && !isEmbedSource
                ? 'cursor-none'
                : ''
          }`}
          onClick={(e) => {
            if (
              isEmbedSource ||
              (e.target as HTMLElement)?.closest('button, a, input, [role="dialog"], [role="menu"]')
            ) {
              return;
            }
            if (!effectiveControlsVisible) {
              revealControls();
              return;
            }
            revealControls();
            void togglePlay();
          }}
          onPointerDown={(e) => {
            revealControls();
            if ((e.target as HTMLElement)?.closest('button, a, input, select, [role="dialog"], [role="menu"]')) {
              return;
            }
            if (e.pointerType === 'touch' && !isEmbedSource && videoTransform.zoom <= 1) {
              const rect = e.currentTarget.getBoundingClientRect();
              touchGestureRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                startVolume: volumeBoost,
                rectWidth: Math.max(1, rect.width),
                rectHeight: Math.max(1, rect.height),
                mode: 'pending',
                moved: false,
              };
            }
            if (videoTransform.zoom <= 1 || isEmbedSource) return;
            panDragRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: videoTransform.panX,
              originY: videoTransform.panY,
            };
            setIsPanningVideo(true);
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            const tg = touchGestureRef.current;
            if (tg && tg.pointerId === e.pointerId && e.pointerType === 'touch') {
              const dx = e.clientX - tg.startX;
              const dy = e.clientY - tg.startY;
              if (Math.hypot(dx, dy) > 10) tg.moved = true;
              const startedOnRightHalf =
                tg.startX - e.currentTarget.getBoundingClientRect().left >= tg.rectWidth * 0.5;
              if (tg.mode === 'pending' && tg.moved) {
                if (Math.abs(dy) > Math.abs(dx) * 1.25 && startedOnRightHalf) {
                  tg.mode = 'volume';
                } else {
                  tg.mode = 'cancelled';
                }
              }
              if (tg.mode === 'volume') {
                e.preventDefault();
                const pctDelta = (-dy / Math.max(120, tg.rectHeight * 0.7)) * 100;
                const nextVol = Math.round(Math.max(0, Math.min(100, tg.startVolume + pctDelta)));
                setVolumeBoost(nextVol);
                if (nextVol > 0 && isMuted) setIsMuted(false);
                showGestureLabel(`Vol ${nextVol}%`, 900);
              }
            }
            const drag = panDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            setVideoTransform((prev) => ({
              ...prev,
              panX: Math.max(-400, Math.min(400, drag.originX + dx)),
              panY: Math.max(-240, Math.min(240, drag.originY + dy)),
            }));
          }}
          onPointerUp={(e) => {
            const tg = touchGestureRef.current;
            if (tg && tg.pointerId === e.pointerId && e.pointerType === 'touch') {
              if (!tg.moved && tg.mode === 'pending' && scrubberCanSeek) {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
                const side: 'left' | 'right' | null =
                  relX <= 0.34 ? 'left' : relX >= 0.66 ? 'right' : null;
                if (side) {
                  const now = Date.now();
                  const prev = lastTapRef.current;
                  if (prev && prev.side === side && now - prev.ts <= 340) {
                    const step = appSettings.skipStepSeconds;
                    triggerSkipWithIndicator(side === 'left' ? 'back' : 'forward');
                    showGestureLabel(
                      side === 'left' ? `-${step}s` : `+${step}s`,
                      900
                    );
                    lastTapRef.current = { ts: now, side };
                  } else {
                    lastTapRef.current = { ts: now, side };
                  }
                }
              }
              touchGestureRef.current = null;
            }
            panDragRef.current = null;
            setIsPanningVideo(false);
          }}
          onPointerCancel={() => {
            touchGestureRef.current = null;
            panDragRef.current = null;
            setIsPanningVideo(false);
          }}
        >
          {/* Hidden SVG filter definition for real-time hardware-accelerated gamma correction */}
          <svg aria-hidden="true" width="0" height="0" className="absolute pointer-events-none">
            <defs>
              <filter id="velox-gamma-filter" colorInterpolationFilters="sRGB">
                <feComponentTransfer>
                  <feFuncR type="gamma" amplitude="1" exponent={gammaExponent} offset="0" />
                  <feFuncG type="gamma" amplitude="1" exponent={gammaExponent} offset="0" />
                  <feFuncB type="gamma" amplitude="1" exponent={gammaExponent} offset="0" />
                </feComponentTransfer>
              </filter>
            </defs>
          </svg>

          {/* Blurred, darkened poster behind the player during load, buffering, or error */}
          {showBlurredPoster && resolvedPosterUrl && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden transition-opacity duration-300"
            >
              <img
                src={resolvedPosterUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover scale-110 blur-2xl brightness-[0.38] saturate-125"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/55" />
            </div>
          )}

          <div
            className={`w-full h-full origin-center vx-video-clarity relative z-[1] ${isPanningVideo ? '' : 'transition-[transform,filter,clip-path] duration-150 ease-out'}`}
            style={{
              transform: buildVideoTransformCss(videoTransform),
              filter: customShaderEnabled && !isEmbedSource
                ? undefined
                : videoClarityCss === 'none'
                  ? undefined
                  : videoClarityCss,
              clipPath: videoAspectClipPath,
            }}
          >
          <canvas
            ref={canvasRef}
            width={640}
            height={360}
            className={`w-full h-full object-cover ${sourceType === 'sample' ? 'block' : 'hidden'}`}
          />

          <video
            ref={samplePipVideoRef}
            muted
            playsInline
            aria-hidden="true"
            className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
          />

          <audio
            ref={audioRef}
            src={sampleUrl || undefined}
            loop={appSettings.repeatVideoEnabled}
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration || 24);
              syncBufferedFromMedia(e.currentTarget);
            }}
            onLoadedData={(e) => syncBufferedFromMedia(e.currentTarget)}
            onCanPlay={(e) => syncBufferedFromMedia(e.currentTarget)}
            onProgress={(e) => syncBufferedFromMedia(e.currentTarget)}
            onTimeUpdate={(e) => {
              syncBufferedFromMedia(e.currentTarget);
              const clipEnd = clipReplayEndRef.current;
              if (clipEnd !== null && !e.currentTarget.paused && e.currentTarget.currentTime >= clipEnd) {
                clipReplayEndRef.current = null;
                e.currentTarget.pause();
                e.currentTarget.currentTime = clipEnd;
                setCurrentTime(clipEnd);
                setIsPlaying(false);
              }
            }}
            onPlay={(e) => {
              ensureDSPConnected(e.currentTarget);
              if (hasEndedRef.current) {
                hasEndedRef.current = false;
                setHasEnded(false);
                setAutoplayCountdown(null);
              }
              setIsPlaying(true);
            }}
            onPause={() => {
              setIsBuffering(false);
              setIsPlaying(false);
            }}
            onEnded={handleMediaEnded}
          />

          <video
            ref={videoRef}
            playsInline
            preload={effectiveBufferingSpec.preloadAttr}
            {...({ 'x-webkit-airplay': 'allow' } as Record<string, string>)}
            className={`w-full h-full object-contain bg-transparent ${
              sourceType === 'file' || sourceType === 'url' || sourceType === 'hls'
                ? isTabThrottled && appSettings.backgroundTabMode === 'drop-video'
                  ? 'block opacity-0'
                  : 'block'
                : 'hidden'
            }`}
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              setDuration(vid.duration || 0);
              syncBufferedFromMedia(vid);
              if (pendingResumeSecRef.current !== null && pendingResumeSecRef.current > 0) {
                const safePos =
                  vid.duration && Number.isFinite(vid.duration)
                    ? Math.min(pendingResumeSecRef.current, Math.max(0, vid.duration - 0.5))
                    : pendingResumeSecRef.current;
                vid.currentTime = safePos;
                setCurrentTime(safePos);
                pendingResumeSecRef.current = null;
              }
              if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                setNativeDimensions({ width: vid.videoWidth, height: vid.videoHeight });
                if (sourceType !== 'hls') {
                  setActiveQualityLabel(formatHeightLabel(vid.videoHeight));
                }
              }
              try {
                const tracks = vid.textTracks;
                for (let i = 0; i < tracks.length; i++) {
                  const track = tracks[i];
                  if (track.kind === 'chapters' && track.cues && track.cues.length > 0) {
                    const extracted: VideoChapter[] = [];
                    for (let j = 0; j < track.cues.length; j++) {
                      const cue = track.cues[j] as VTTCue;
                      extracted.push({
                        id: `ch-vtt-${j}`,
                        title: (cue.text || `Chapter ${j + 1}`).trim(),
                        startSec: cue.startTime,
                        endSec: cue.endTime,
                        source: 'track',
                        isAutoGenerated: false,
                      });
                    }
                    if (extracted.length > 0) {
                      setChapters(normalizeChapterBounds(extracted, vid.duration || 0, 'track', false));
                      setChaptersAutoGenerated(false);
                    }
                    break;
                  }
                }
              } catch {
                // Ignore inaccessible text tracks
              }
            }}
            onLoadStart={() => {
              const mode =
                recoveryStatus?.step === 'hls-relay' || (activeMediaUrl || '').includes('/api/hls-relay')
                  ? 'relay'
                  : proxyAudioEnabled
                    ? 'proxy'
                    : 'direct';
              const target = activeOriginalUrl || activeMediaUrl || '';
              if (target && sourceType !== 'sample' && sourceType !== 'file') {
                reportStreamEvent({ host: target, mode, event: 'start' });
              }
            }}
            onLoadedData={(e) => {
              setHasFirstFrame(true);
              markUpdateFirstPlaybackHealthy();
              const mode =
                recoveryStatus?.step === 'hls-relay' || (activeMediaUrl || '').includes('/api/hls-relay')
                  ? 'relay'
                  : proxyAudioEnabled
                    ? 'proxy'
                    : 'direct';
              const target = activeOriginalUrl || activeMediaUrl || '';
              if (target && sourceType !== 'sample' && sourceType !== 'file') {
                reportStreamEvent({ host: target, mode, event: 'first_frame' });
              }
              recordVideoFirstFramePerf('studio', Math.min(30_000, Math.round(Math.max(1, e.currentTarget.currentTime * 1000 || 250))));
              syncBufferedFromMedia(e.currentTarget);
              captureActiveVideoHistoryThumbnail(e.currentTarget);
            }}
            onCanPlay={(e) => {
              setIsBuffering(false);
              syncBufferedFromMedia(e.currentTarget);
              if (pendingAutoPlayRef.current) {
                pendingAutoPlayRef.current = false;
                e.currentTarget.play().then(() => setIsPlaying(true)).catch(() => {});
              }
            }}
            onWaiting={() => {
              setIsBuffering(true);
              const target = activeOriginalUrl || activeMediaUrl || '';
              if (target && sourceType !== 'sample' && sourceType !== 'file') {
                const mode =
                  recoveryStatus?.step === 'hls-relay' || (activeMediaUrl || '').includes('/api/hls-relay')
                    ? 'relay'
                    : proxyAudioEnabled
                      ? 'proxy'
                      : 'direct';
                reportStreamEvent({ host: target, mode, event: 'stall' });
              }
            }}
            onStalled={() => {
              setIsBuffering(true);
              const target = activeOriginalUrl || activeMediaUrl || '';
              if (target && sourceType !== 'sample' && sourceType !== 'file') {
                const mode =
                  recoveryStatus?.step === 'hls-relay' || (activeMediaUrl || '').includes('/api/hls-relay')
                    ? 'relay'
                    : proxyAudioEnabled
                      ? 'proxy'
                      : 'direct';
                reportStreamEvent({ host: target, mode, event: 'stall' });
              }
            }}
            onPlaying={() => {
              setHasFirstFrame(true);
              setIsBuffering(false);
              markUpdateFirstPlaybackHealthy();
            }}
            onProgress={(e) => syncBufferedFromMedia(e.currentTarget)}
            onSeeked={(e) => {
              setIsBuffering(false);
              syncBufferedFromMedia(e.currentTarget);
              captureActiveVideoHistoryThumbnail(e.currentTarget);
            }}
            onResize={(e) => {
              const vid = e.currentTarget;
              if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                setNativeDimensions({ width: vid.videoWidth, height: vid.videoHeight });
                if (sourceType !== 'hls') {
                  setActiveQualityLabel(formatHeightLabel(vid.videoHeight));
                }
              }
            }}
            onTimeUpdate={(e) => {
              syncBufferedFromMedia(e.currentTarget);
              if (isScrubbingRef.current) return;
              const cur = e.currentTarget.currentTime;
              const clipEnd = clipReplayEndRef.current;
              if (clipEnd !== null && !e.currentTarget.paused && cur >= clipEnd) {
                clipReplayEndRef.current = null;
                e.currentTarget.pause();
                e.currentTarget.currentTime = clipEnd;
                setCurrentTime(clipEnd);
                setIsPlaying(false);
                return;
              }
              const loop = loopConfigRef.current;
              if (loop.enabled && loop.end > loop.start && !e.currentTarget.paused && cur >= loop.end) {
                e.currentTarget.currentTime = loop.start;
                setCurrentTime(loop.start);
                return;
              }
              const now = performance.now();
              if (now - lastTimeEmitRef.current >= 80) {
                lastTimeEmitRef.current = now;
                setCurrentTime(cur);
              }
            }}
            onPlay={(e) => {
              ensureDSPConnected(e.currentTarget);
              if (hasEndedRef.current) {
                hasEndedRef.current = false;
                setHasEnded(false);
                setAutoplayCountdown(null);
              }
              setIsBuffering(false);
              setIsPlaying(true);
            }}
            onPause={() => {
              setIsBuffering(false);
              setIsPlaying(false);
            }}
            onEnded={handleMediaEnded}
            onError={() => {
              setIsBuffering(false);
              const failTarget = activeOriginalUrl || activeMediaUrl || '';
              if (failTarget && sourceType !== 'sample' && sourceType !== 'file') {
                const mode =
                  recoveryStatus?.step === 'hls-relay' || (activeMediaUrl || '').includes('/api/hls-relay')
                    ? 'relay'
                    : proxyAudioEnabled
                      ? 'proxy'
                      : 'direct';
                reportStreamEvent({ host: failTarget, mode, event: 'fatal_error' });
              }
              if (sourceType === 'url' && activeMediaUrl) {
                if (authUser && !proxyAudioEnabled && proxyAutoTriedForRef.current !== activeMediaUrl) {
                  proxyAutoTriedForRef.current = activeMediaUrl;
                  pendingAutoPlayRef.current = true;
                  setUrlError('');
                  setProxyAudioEnabled(true);
                  return;
                }
                if (tryActivateFallbackEmbed()) {
                  return;
                }
                setUrlError(
                  'Unable to decode that link directly. Try retrying, or open the link in your browser with the Velox Floating HUD.'
                );
                return;
              }
              if (sourceType === 'hls' && activeMediaUrl) {
                if (tryActivateFallbackEmbed()) {
                  return;
                }
                setUrlError(
                  'Unable to play this HLS stream directly due to remote restrictions or unsupported codecs.'
                );
                return;
              }
              if (sourceType === 'file') {
                setUrlError(
                  'This local video file could not be decoded by your browser. Try converting it to MP4 (H.264/AAC) or WebM.'
                );
              }
            }}
          />

          {(sourceType === 'youtube' ||
            sourceType === 'vimeo' ||
            sourceType === 'twitch' ||
            sourceType === 'tiktok' ||
            sourceType === 'telegram' ||
            sourceType === 'embed') &&
            embedVideoId && (
              <EmbedPlayer
                kind={sourceType}
                videoId={embedVideoId}
                embedUrl={embedUrl}
                providerLabel={embedProvider}
                speed={speed}
                quality={effectiveVideoQuality}
                isPlaying={isPlaying}
                muted={isMuted || audioClip.isReplacingVideoAudio}
                isLive={isLiveStream}
                seekToRequest={seekToRequest}
                seekRequestSeq={seekRequestSeq}
                onPlayStateChange={(playing) => {
                  setIsPlaying(playing);
                  if (playing) {
                    setHasFirstFrame(true);
                    setIsBuffering(false);
                    if (hasEndedRef.current) {
                      hasEndedRef.current = false;
                      setHasEnded(false);
                      setAutoplayCountdown(null);
                    }
                  }
                }}
                onBufferingChange={setIsBuffering}
                onTimeUpdate={(cur, dur) => {
                  const clipEnd = clipReplayEndRef.current;
                  if (clipEnd !== null && cur >= clipEnd) {
                    clipReplayEndRef.current = null;
                    setIsPlaying(false);
                    setCurrentTime(clipEnd);
                    issueEmbedSeek(clipEnd);
                    if (dur > 0) setDuration(dur);
                    return;
                  }
                  if (!isScrubbingRef.current) {
                    setCurrentTime(cur);
                  }
                  if (dur > 0) setDuration(dur);
                }}
                onBufferUpdate={updateBufferedRangesIfChanged}
                onQualityInfo={(active, avail) => {
                  setActiveQualityLabel(active);
                  setAvailableQualityLabels(avail);
                }}
                onError={(msg) => setUrlError(msg)}
                onEmbedError={(info) => setYtEmbedError(info)}
                onEnded={handleMediaEnded}
                registerWatchHistory={(registerWatchHistory || Boolean(ytAccessToken)) && !privateMode}
                loopRange={{ enabled: loopEnabled, start: loopStart, end: loopEnd }}
                sponsorSegments={adBlockConfig.sponsorBlockEnabled ? sponsorSegments : []}
                autoSkipSponsors={
                  adBlockConfig.sponsorBlockEnabled && adBlockConfig.autoSkipSponsors
                }
                ignoredSegmentUuids={ignoredSponsorUuids}
                onSponsorSkip={handleSponsorSkipEvent}
                initialSeekSec={embedInitialSeekSec}
                onInitialSeekApplied={() => setEmbedInitialSeekSec(undefined)}
                fastForwardEnabled={fastForwardEnabled}
              />
            )}

            {/* Real-time WebGL Custom Fragment Shader Overlay */}
            <ShaderCanvasOverlay
              active={customShaderEnabled && !isEmbedSource}
              fragmentSource={customShaderSource}
              sourceEl={sourceType === 'sample' ? canvasRef.current : videoRef.current}
              brightness={appSettings.videoBrightness}
              contrast={appSettings.videoContrast}
              saturation={appSettings.videoSaturation}
              gamma={appSettings.videoGamma}
              onError={setCustomShaderError}
            />
          </div>

          {/* Temporary Fullscreen Drawing & Image Overlay */}
          <FullscreenAnnotationOverlay
            isFullscreen={isFullscreen}
            drawMode={drawMode}
            onCloseDrawMode={() => setDrawMode(false)}
            drawStencil={drawStencil}
            onChangeDrawStencil={setDrawStencil}
            onRemoveDrawStencil={() => {
              setDrawStencil((prev) => {
                if (prev?.url && prev.url.startsWith('blob:')) {
                  try {
                    URL.revokeObjectURL(prev.url);
                  } catch {
                    // Ignore
                  }
                }
                return null;
              });
            }}
            overlayImage={overlayImage}
            onChangeOverlayImage={setOverlayImage}
            onRemoveOverlayImage={() => {
              setOverlayImage((prev) => {
                if (prev?.url && prev.url.startsWith('blob:')) {
                  try {
                    URL.revokeObjectURL(prev.url);
                  } catch {
                    // Ignore
                  }
                }
                return null;
              });
            }}
            onTriggerInsertImage={() => setFullscreenToolsTab('image')}
            onTriggerInsertGif={() => setFullscreenToolsTab('gif')}
            controlsVisible={effectiveControlsVisible}
          />
          <input
            ref={overlayImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              e.target.value = '';
              handleInsertOverlayImage(file, false);
            }}
          />
          <input
            ref={overlayGifInputRef}
            type="file"
            accept="image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              e.target.value = '';
              handleInsertOverlayImage(file, true);
            }}
          />

          {/* Real-Time Stats for Nerds Telemetry HUD */}
          {showStatsOverlay && (
            <Suspense fallback={null}>
              <StatsForNerdsOverlay
                open={showStatsOverlay}
                onClose={() => setShowStatsOverlay(false)}
            sourceType={childSourceType}
            activeMediaUrl={activeMediaUrl}
            videoRef={videoRef}
            audioRef={audioRef}
            hlsRef={hlsRef}
            activeQualityLabel={activeQualityLabel}
            playbackSpeed={speed}
            isLive={isLiveStream}
            dvrRange={dvrRange}
            monoAudio={appSettings.monoAudioEnabled}
            loudnessNormalized={appSettings.loudnessNormalizeEnabled}
            currentTime={currentTime}
            duration={duration}
            bufferedAheadSec={(() => {
              for (const r of bufferedRanges) {
                if (currentTime >= r.start - 0.5 && currentTime <= r.end + 0.5) {
                  return Math.max(0, r.end - currentTime);
                }
              }
              return 0;
            })()}
            lowLatencyLabel={
              sourceType === 'hls' || isLiveStream
                ? appSettings.lowLatencyLiveEnabled
                  ? `ON (target ${appSettings.lowLatencyTargetSec.toFixed(1)}s)`
                  : 'Standard HLS'
                : undefined
            }
            threadPlanLabel={(() => {
              const p = computeThreadPoolPlan({
                enabled: appSettings.dynamicThreadScalingEnabled,
                userMaxCap: appSettings.maxWorkerThreadsCap,
                width: nativeDimensions?.width || 0,
                height: nativeDimensions?.height || 0,
                bitrateBps: 0,
                battery: batterySnapshot,
                tabHidden: isTabThrottled,
              });
              return `${p.recommendedThreads}/${p.hardwareCores} (${p.profileLabel})`;
            })()}
            bgThrottled={isTabThrottled}
          />
            </Suspense>
          )}

          {/* Crisp centered buffering indicator with subtle shimmer when waiting on network/decoder */}
          {isBuffering && !hasEnded && !appSettings.audioOnlyMode && (
            <div
              aria-live="polite"
              aria-label="Buffering video"
              className="pointer-events-none absolute inset-0 z-25 flex items-center justify-center bg-black/30 vx-buffer-sheen"
            >
              <div className="w-11 h-11 rounded-full bg-black/70 border border-white/15 flex items-center justify-center shadow-lg">
                <Loader2 className="w-5 h-5 text-[#00F0FF] animate-spin" />
              </div>
              <div className="absolute inset-x-4 bottom-2.5 h-1 rounded-full vx-skeleton-track" />
            </div>
          )}

          {/* Centered speed change flash readout (non-blocking) */}
          {appSettings.speedFlashEnabled && speedFlash && (
            <div
              key={speedFlash.nonce}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[28] flex items-center justify-center"
            >
              <div className="vx-speed-flash rounded-2xl bg-black/70 border border-white/15 px-6 py-3 shadow-2xl backdrop-blur-sm">
                <span className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
                  {speedFlash.speed % 1 === 0
                    ? `${speedFlash.speed.toFixed(1)}×`
                    : `${Number(speedFlash.speed.toFixed(2))}×`}
                </span>
              </div>
            </div>
          )}

          {/* Honest YouTube Age-Restricted / Embed-Blocked Recovery Card */}
          {sourceType === 'youtube' && ytEmbedError && embedVideoId && (
            <YouTubeRecoveryOverlay
              errorInfo={ytEmbedError}
              youtubeUrl={`https://www.youtube.com/watch?v=${encodeURIComponent(embedVideoId)}`}
              usingNoCookieOrPrivate={(!registerWatchHistory && !ytAccessToken) || privateMode}
              youtubeSignedIn={Boolean(ytAccessToken) && !ytNeedsAuth}
              onSwitchToStandardEmbed={() => {
                setPrivateMode(false);
                setRegisterWatchHistory(true);
                setYtEmbedError(null);
                setUrlError('');
              }}
              onConnectYouTube={() => void handleYouTubeSignIn()}
              onUploadLocalFile={() => {
                setYtEmbedError(null);
                fileInputRef.current?.click();
              }}
              onOpenBridge={() => {
                void exitAnyFullscreen(videoRef.current).finally(() => onOpenBridge());
              }}
              onDismiss={() => setYtEmbedError(null)}
            />
          )}

          {/* Player Lock Protection Shield (intercepts accidental clicks/taps/scrubs while locked) */}
          {isPlayerLocked && (
            <div
              role="region"
              aria-label="Player controls locked"
              onClick={(e) => {
                e.stopPropagation();
                pulseLockedNotice();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-0 z-[55] bg-black/15 flex items-start justify-center pt-16 cursor-not-allowed select-none"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleUnlockTap();
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startUnlockHold();
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  cancelUnlockHold();
                }}
                onPointerLeave={cancelUnlockHold}
                onPointerCancel={cancelUnlockHold}
                aria-label="Unlock player controls (double-tap or hold)"
                className={`z-[56] min-h-[42px] px-4 inline-flex items-center gap-2 rounded-full bg-black/80 border backdrop-blur-md text-xs font-bold text-white shadow-xl transition cursor-pointer ${
                  lockPulse
                    ? 'border-[#00F0FF] scale-105 text-[#00F0FF]'
                    : 'border-white/25 hover:border-[#00F0FF]/70'
                }`}
              >
                <Unlock className="w-4 h-4 text-[#00F0FF]" />
                <span>Locked · Double-tap or hold to unlock</span>
              </button>
            </div>
          )}

          {/* Slim edge reveal zone so controls can always be summoned over iframes */}
          {!effectiveControlsVisible && (
            <button
              type="button"
              onMouseEnter={revealControls}
              onClick={(e) => {
                e.stopPropagation();
                revealControls();
              }}
              aria-label="Show player controls"
              className="absolute inset-x-0 bottom-0 h-10 z-20 cursor-pointer bg-transparent focus:outline-none"
            />
          )}

          {/* Top Auto-Hiding HUD Scrim (Title, Live/Private label + Fullscreen Quick Action Bar) */}
          <div
            aria-hidden={!effectiveControlsVisible && !isFullscreen}
            className={`vx-hud-top-scrim absolute inset-x-0 top-0 px-3 pt-2.5 pb-6 z-40 flex items-center justify-between gap-2 transition-all duration-200 ${
              effectiveControlsVisible || isFullscreen
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 -translate-y-2 pointer-events-none'
            }`}
          >
            <div
              className={`min-w-0 flex items-center gap-2 text-white/95 drop-shadow transition-[padding] duration-200 ${
                isFullscreen ? 'pl-4 sm:pl-6 md:pl-7' : ''
              }`}
            >
              <ReactiveVideoTitle
                title={videoDetails?.title || sourceLabel}
                href={originalVideoUrl}
                variant={isFullscreen ? 'hud-fullscreen' : 'hud'}
              />
              {isLiveStream && (
                <span className="font-mono-tabular text-[11px] font-bold text-[#FF4D7D] shrink-0">
                  · LIVE{liveViewerText ? ` (${liveViewerText})` : ''}
                </span>
              )}
              {privateMode && (
                <span className="font-mono-tabular text-[10px] font-bold text-[#C4B5FD] shrink-0">
                  · PRIVATE
                </span>
              )}
              {loopEnabled && !isFullscreen && (
                <span className="text-[10px] font-mono-tabular font-bold text-[#FF6B9A] shrink-0 drop-shadow">
                  · A–B {formatTime(loopStart)}–{formatTime(loopEnd)}
                </span>
              )}
            </div>

            {isFullscreen ? (
              <div
                className="flex items-center gap-1 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div ref={fullscreenToolsMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setFullscreenShareMenuOpen(false);
                      setSyncTargetsExpanded(false);
                      setFullscreenToolsMenuOpen((prev) => !prev);
                      setFullscreenToolsTab(null);
                    }}
                    aria-haspopup="menu"
                    aria-expanded={fullscreenToolsMenuOpen}
                    aria-controls="vx-fullscreen-tools-menu"
                    aria-label="Overlays and audio tools"
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold border transition whitespace-nowrap ${
                      fullscreenToolsMenuOpen
                        ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Tools</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        fullscreenToolsMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {fullscreenToolsMenuOpen && (
                    <div
                      id="vx-fullscreen-tools-menu"
                      role="menu"
                      aria-label="Fullscreen overlays and audio"
                      className="absolute right-0 top-[calc(100%+8px)] z-[60] w-[228px] rounded-xl bg-[#0D111C]/96 backdrop-blur-md border border-[#293858] shadow-[0_18px_40px_rgba(0,0,0,0.75)] p-1.5 space-y-0.5 text-[#E6F1FF]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenToolsMenuOpen(false);
                          setAudioClipSheetOpen(false);
                          setChaptersDrawerOpen(false);
                          setFullscreenToolsTab('draw');
                        }}
                        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <PenTool className="w-4 h-4 text-[#00F0FF]" />
                          Draw &amp; Stencil
                        </span>
                        {drawMode && (
                          <span className="font-mono-tabular text-[10px] text-[#00F0FF]">ON</span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenToolsMenuOpen(false);
                          setAudioClipSheetOpen(false);
                          setChaptersDrawerOpen(false);
                          setFullscreenToolsTab('image');
                        }}
                        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <ImagePlus className="w-4 h-4 text-[#00F0FF]" />
                          Add Image
                        </span>
                        {overlayImage && !overlayImage.isGif && (
                          <span className="font-mono-tabular text-[10px] text-[#00F0FF]">ON</span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenToolsMenuOpen(false);
                          setAudioClipSheetOpen(false);
                          setChaptersDrawerOpen(false);
                          setFullscreenToolsTab('gif');
                        }}
                        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Film className="w-4 h-4 text-[#00F0FF]" />
                          Add GIF
                        </span>
                        {overlayImage?.isGif && (
                          <span className="font-mono-tabular text-[10px] text-[#00F0FF]">ON</span>
                        )}
                      </button>

                      <div className="my-1 border-t border-[#1E2A42]" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenToolsMenuOpen(false);
                          setAudioClipSheetOpen(false);
                          setChaptersDrawerOpen(false);
                          setFullscreenToolsTab('audio');
                        }}
                        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <AudioWaveform className="w-4 h-4 text-[#00F0FF]" />
                          Add Audio
                        </span>
                        {(appSettings.audioOnlyMode || audioClip.hasClip) && (
                          <span className="font-mono-tabular text-[10px] text-[#00F0FF]">ON</span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowStatsOverlay((prev) => !prev)}
                  aria-pressed={showStatsOverlay}
                  data-tip="Stats"
                  title="Toggle Stats for Nerds telemetry overlay"
                  aria-label="Toggle Stats for Nerds"
                  className={`vx-tip vx-tip-below min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border transition ${
                    showStatsOverlay
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                  }`}
                >
                  <Activity className="w-4 h-4" />
                </button>
                {(sourceType === 'url' || sourceType === 'file' || sourceType === 'sample') && (
                  <button
                    type="button"
                    disabled={isDownloadingOffline}
                    onClick={() => void handleSaveActiveOffline()}
                    data-tip="Save Offline"
                    title="Save Video for Offline Playback"
                    aria-label="Save video offline"
                    className="vx-tip vx-tip-below min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-black/55 border border-white/20 text-white hover:border-[#00F0FF]/70 transition disabled:opacity-45"
                  >
                    <HardDriveDownload className="w-4 h-4" />
                  </button>
                )}
                <div ref={fullscreenShareMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenToolsMenuOpen(false);
                      setDeviceHandoffError('');
                      setFullscreenShareMenuOpen((prev) => {
                        if (prev) setSyncTargetsExpanded(false);
                        return !prev;
                      });
                    }}
                    aria-haspopup="menu"
                    aria-expanded={fullscreenShareMenuOpen}
                    aria-controls="vx-fullscreen-share-menu"
                    title="Share, cast, or sync this video"
                    aria-label="Share, Cast & Sync"
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold border transition whitespace-nowrap ${
                      deviceHandoffNotice
                        ? 'bg-[#00FF88]/20 border-[#00FF88]/70 text-[#00FF88]'
                        : fullscreenShareMenuOpen || tvModeActive
                          ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                          : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                    }`}
                  >
                    {deviceHandoffNotice ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden sm:inline">{deviceHandoffNotice || 'Share'}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        fullscreenShareMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {fullscreenShareMenuOpen && (
                    <div
                      id="vx-fullscreen-share-menu"
                      role="menu"
                      aria-label="Share, cast, and sync actions"
                      onClick={(e) => e.stopPropagation()}
                      className="vx-panel-reveal absolute right-0 top-[calc(100%+8px)] z-50 w-[min(264px,calc(100vw-2rem))] rounded-xl border border-[var(--vx-border-strong)] bg-[var(--vx-surface)]/96 backdrop-blur-md p-1.5 space-y-0.5 shadow-[0_18px_40px_rgba(0,0,0,0.65)] text-[var(--vx-text-primary)]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenShareMenuOpen(false);
                          setSyncTargetsExpanded(false);
                          setShareModalTab(totalPendingShareCount > 0 ? 'receive' : 'share');
                          void exitAnyFullscreen(videoRef.current).finally(() =>
                            setShareModalOpen(true)
                          );
                        }}
                        className="w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Share2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Share Video</span>
                        </span>
                        {totalPendingShareCount > 0 ? (
                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[#00F0FF] px-1 font-mono-tabular text-[10px] font-bold text-[#07080D] shrink-0">
                            {totalPendingShareCount}
                          </span>
                        ) : (
                          shareInbox.length > 0 && (
                            <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                              {shareInbox.length}
                            </span>
                          )
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setFullscreenShareMenuOpen(false);
                          setSyncTargetsExpanded(false);
                          void exitAnyFullscreen(videoRef.current).finally(() =>
                            setCastModalOpen(true)
                          );
                        }}
                        className={`w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          tvModeActive
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Cast className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Cast to TV</span>
                        </span>
                        {tvModeActive && (
                          <span className="font-mono-tabular text-[10px] text-[#00F0FF] shrink-0">
                            ON
                          </span>
                        )}
                      </button>

                      <div className="my-1 border-t border-[#1E2A42]" />

                      <button
                        type="button"
                        role="menuitem"
                        aria-expanded={syncTargetsExpanded}
                        onClick={() => {
                          setDeviceHandoffError('');
                          setSyncTargetsExpanded((prev) => !prev);
                        }}
                        className={`w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          syncTargetsExpanded ? 'bg-[#151B2B] text-[#00F0FF]' : 'hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          {deviceHandoffNotice ? (
                            <Check className="w-4 h-4 text-[#00FF88] shrink-0" />
                          ) : (
                            <Smartphone className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          )}
                          <span className="truncate">
                            {deviceHandoffNotice || 'Sync to Device'}
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 opacity-80 shrink-0 transition-transform ${
                            syncTargetsExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {syncTargetsExpanded && renderSyncTargetsContent(true)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPrivateMode((prev) => {
                      const next = !prev;
                      if (next) onSetActiveHistoryId(null);
                      return next;
                    });
                  }}
                  aria-pressed={privateMode}
                  data-tip={privateMode ? 'Exit Private' : 'Private Mode'}
                  title={privateMode ? 'Exit Private Mode' : 'Private / Incognito Mode'}
                  aria-label="Toggle private mode"
                  className={`vx-tip vx-tip-below min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border transition ${
                    privateMode
                      ? 'bg-[#A78BFA]/35 border-[#A78BFA] text-[#EDE9FE]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#A78BFA]/70'
                  }`}
                >
                  <EyeOff className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={lockPlayerControls}
                  data-tip="Lock Controls"
                  title="Lock player and fullscreen controls against accidental taps"
                  aria-label="Lock player controls"
                  className="vx-tip vx-tip-below min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-black/55 border border-white/20 text-white hover:border-[#00F0FF]/70 transition"
                >
                  <Lock className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void exitAnyFullscreen(videoRef.current).finally(() => {
                      setClipperOpen(true);
                      window.setTimeout(() => {
                        clipperSectionRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        });
                      }, 120);
                    });
                  }}
                  data-tip="Clip"
                  title="Open Video Clipper"
                  aria-label="Clip video"
                  className="vx-tip vx-tip-below vx-tip-end min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-black/55 border border-white/20 text-white hover:border-[#00F0FF]/70 transition"
                >
                  <Scissors className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                className="flex items-center gap-2 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {loopEnabled && (
                  <span className="text-[10px] font-mono-tabular font-bold text-[#FF6B9A] shrink-0 drop-shadow">
                    A–B {formatTime(loopStart)}–{formatTime(loopEnd)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      ambilightEnabled: !prev.ambilightEnabled,
                    }))
                  }
                  aria-pressed={appSettings.ambilightEnabled}
                  data-tip="Ambilight"
                  title="Toggle Ambilight dynamic glow"
                  aria-label="Toggle Ambilight mode"
                  className={`vx-tip vx-tip-below min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition ${
                    appSettings.ambilightEnabled
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowMiniPlayer((prev) => !prev)}
                  aria-pressed={showMiniPlayer}
                  data-tip="Mini-Player"
                  title="Toggle customizable floating Mini-Player"
                  aria-label="Toggle floating Mini-Player"
                  className={`vx-tip vx-tip-below min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition ${
                    showMiniPlayer
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                  }`}
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudioClipSheetOpen((prev) => {
                      const next = !prev;
                      if (next) setChaptersDrawerOpen(false);
                      return next;
                    });
                  }}
                  aria-expanded={audioClipSheetOpen}
                  aria-pressed={appSettings.audioOnlyMode || audioClip.hasClip}
                  data-tip={audioClip.hasClip ? 'Audio Clip' : 'Add Audio'}
                  title="Audio-Only mode & upload local audio clip"
                  aria-label="Audio-only mode and audio clip"
                  className={`vx-tip vx-tip-below min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition ${
                    audioClipSheetOpen || appSettings.audioOnlyMode || audioClip.hasClip
                      ? 'bg-[#00F0FF]/25 border-[#00F0FF] text-[#00F0FF]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                  }`}
                >
                  <AudioWaveform className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={lockPlayerControls}
                  data-tip="Lock Controls"
                  title="Lock player controls against accidental taps"
                  aria-label="Lock player controls"
                  className="vx-tip vx-tip-below min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-black/55 border border-white/20 text-white hover:border-[#00F0FF]/70 transition"
                >
                  <Lock className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowStatsOverlay((prev) => !prev)}
                  aria-pressed={showStatsOverlay}
                  data-tip="Stats"
                  title="Toggle Stats for Nerds telemetry overlay"
                  aria-label="Toggle Stats for Nerds"
                  className={`vx-tip vx-tip-below vx-tip-end min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition ${
                    showStatsOverlay
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                      : 'bg-black/55 border-white/20 text-white hover:border-[#00F0FF]/70'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                </button>
            </div>
          )}
          </div>

          {/* Audio-Only Listening Deck Overlay (reactive CyberCore visualizer with clip support) */}
          {appSettings.audioOnlyMode && (
            <CyberAudioVisualizerDeck
              title={videoDetails?.title || sourceLabel}
              channelName={videoDetails?.channelName || ''}
              thumbnailUrl={videoDetails?.thumbnailUrl}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={duration}
              speed={speed}
              monoAudio={appSettings.monoAudioEnabled}
              loudnessNormalized={appSettings.loudnessNormalizeEnabled}
              hasCustomClip={audioClip.hasClip}
              customClipName={audioClip.clip.fileName}
              customClipMode={audioClip.clip.mode}
              analyserRef={audioClip.analyserRef}
              onTogglePlay={() => void togglePlay()}
              onOpenAudioSheet={() => {
                setChaptersDrawerOpen(false);
                setAudioClipSheetOpen(true);
              }}
              onSwitchToVideo={() =>
                onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: false }))
              }
            />
          )}

          {/* Fullscreen-compatible Audio-Only & Local/Link Audio Clip Control Sheet */}
          <AudioClipSheet
            open={audioClipSheetOpen}
            audioOnlyMode={appSettings.audioOnlyMode}
            clip={audioClip.clip}
            onClose={() => setAudioClipSheetOpen(false)}
            onToggleAudioOnly={(enabled) =>
              onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: enabled }))
            }
            onUploadFile={(file) => audioClip.loadAudioFile(file)}
            onLoadUrl={(rawUrl) => audioClip.loadAudioUrl(rawUrl)}
            onChangeMode={audioClip.setClipMode}
            onChangeVolume={audioClip.setClipVolume}
            onChangeOffset={audioClip.setClipOffset}
            onToggleLoop={audioClip.setClipLoop}
            onClearClip={audioClip.clearAudioClip}
            onDismissError={audioClip.dismissClipError}
          />

          {/* Fullscreen Tabbed Upload/Link Overlay & Draw Stencil Sheet */}
          <FullscreenToolsSheet
            open={isFullscreen && fullscreenToolsTab !== null}
            activeTab={fullscreenToolsTab || 'draw'}
            onSelectTab={(tab) => setFullscreenToolsTab(tab)}
            onClose={() => setFullscreenToolsTab(null)}
            drawMode={drawMode}
            onToggleDrawMode={() => setDrawMode((prev) => !prev)}
            drawStencil={drawStencil}
            onUploadStencilFile={handleInsertDrawStencilFile}
            onApplyStencilUrl={handleApplyDrawStencilUrl}
            onChangeStencilOpacity={(opacity) =>
              setDrawStencil((prev) => (prev ? { ...prev, opacity } : null))
            }
            onRemoveStencil={() => {
              setDrawStencil((prev) => {
                if (prev?.url && prev.url.startsWith('blob:')) {
                  try {
                    URL.revokeObjectURL(prev.url);
                  } catch {
                    // Ignore
                  }
                }
                return null;
              });
            }}
            overlayImage={overlayImage}
            onTriggerUploadImage={() => overlayImageInputRef.current?.click()}
            onTriggerUploadGif={() => overlayGifInputRef.current?.click()}
            onApplyOverlayUrl={handleApplyOverlayUrl}
            onRemoveOverlayImage={() => {
              setOverlayImage((prev) => {
                if (prev?.url && prev.url.startsWith('blob:')) {
                  try {
                    URL.revokeObjectURL(prev.url);
                  } catch {
                    // Ignore
                  }
                }
                return null;
              });
            }}
            audioOnlyMode={appSettings.audioOnlyMode}
            clip={audioClip.clip}
            onToggleAudioOnly={(enabled) =>
              onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: enabled }))
            }
            onUploadAudioFile={(file) => audioClip.loadAudioFile(file)}
            onLoadAudioUrl={(rawUrl) => audioClip.loadAudioUrl(rawUrl)}
            onChangeAudioMode={audioClip.setClipMode}
            onChangeAudioVolume={audioClip.setClipVolume}
            onChangeAudioOffset={audioClip.setClipOffset}
            onToggleAudioLoop={audioClip.setClipLoop}
            onClearAudioClip={audioClip.clearAudioClip}
            onDismissAudioError={audioClip.dismissClipError}
          />

          {/* Right-Edge Slide-Over Video Chapters Drawer (windowed & fullscreen) */}
          <ChaptersDrawer
            open={chaptersDrawerOpen}
            chapters={visibleChapters}
            isLoading={chaptersLoading}
            hasHiddenAutoChapters={hasHiddenAutoChapters}
            allowAutoGenerated={appSettings.allowAutoGeneratedChapters}
            currentTime={currentTime}
            isFullscreen={isFullscreen}
            onClose={() => setChaptersDrawerOpen(false)}
            onSelectChapter={(startSec) => handleSeek(startSec)}
            onEnableAutoGenerated={() =>
              onUpdateAppSettings((prev) => ({
                ...prev,
                allowAutoGeneratedChapters: true,
              }))
            }
          />

          {/* YouTube End-Screen Annotations Overlay */}
          {sourceType === 'youtube' &&
            !appSettings.audioOnlyMode &&
            !hasEnded &&
            appSettings.showYouTubeEndScreens &&
            (videoDetails?.endScreenElements?.length || 0) > 0 && (
              <EndScreenAnnotationsOverlay
                elements={videoDetails?.endScreenElements || []}
                currentTimeMs={currentTime * 1000}
                forcePreview={forceEndScreenPreview}
                onDismiss={() => setForceEndScreenPreview(false)}
                onPlayVideoId={(vidId, vidTitle) => {
                  const url = `https://www.youtube.com/watch?v=${vidId}`;
                  setCustomUrlInput(url);
                  void loadVideoUrl(url, { titleOverride: vidTitle });
                }}
              />
            )}

          {/* Up Next Card shown as soon as outro or end screen begins */}
          {shouldShowUpNextOutro && nextPlayableRecommendation && (
            <UpNextOutroCard
              item={nextPlayableRecommendation}
              onPlayNow={handlePlayRecommendation}
              onDismiss={() => setUpNextDismissedFor(activeVideoKey)}
            />
          )}

          {/* Autoplay Preview & Countdown Overlay */}
          {hasEnded &&
            autoNext &&
            !autoplayCancelled &&
            nextPlayableRecommendation &&
            autoplayCountdown !== null && (
              <AutoplayCountdownOverlay
                nextItem={nextPlayableRecommendation}
                secondsLeft={autoplayCountdown}
                totalSeconds={Math.max(3, Math.min(20, appSettings.autoplayCountdownSec || 8))}
                posterUrl={videoDetails?.thumbnailUrl}
                onPlayNow={() => handlePlayRecommendation(nextPlayableRecommendation)}
                onCancel={() => {
                  setAutoplayCancelled(true);
                  setAutoplayCountdown(null);
                }}
              />
            )}

          {/* Finished Video Darkened Poster + Up to 6 Recommendations */}
          {hasEnded && (!autoNext || autoplayCancelled || !nextPlayableRecommendation) && (
            <EndedRecommendationsOverlay
              posterUrl={videoDetails?.thumbnailUrl}
              title={videoDetails?.title || sourceLabel}
              recommendations={recommendedItems}
              showRecommendations={
                appSettings.showEndScreenRecommendations &&
                !appSettings.hideEndScreenRecommendations
              }
              isFullscreen={isFullscreen}
              clipRange={activeClipRange}
              onReplay={handleReplayVideo}
              onReplayClip={handleReplayClip}
              onSelectRecommendation={handlePlayRecommendation}
            />
          )}

          {/* Synced AI / Caption Subtitle Overlay */}
          {!appSettings.audioOnlyMode && !hasEnded && (
            <SubtitleOverlay
              cue={activeTranscriptCue}
              translatedText={activeTranslatedCueText}
              displayMode={transcript.prefs.subtitleDisplayMode}
              prefs={transcript.prefs}
              controlsVisible={effectiveControlsVisible}
              isFullscreen={isFullscreen}
            />
          )}

          {/* Centered Touch Gesture Feedback Badge (double-tap seek / right-side volume) */}
          {gestureFeedback && (
            <div
              key={gestureFeedback.nonce}
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40 rounded-xl border border-white/20 bg-black/80 px-4 py-2 backdrop-blur-md shadow-xl transition-opacity duration-150"
            >
              <span className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#00F0FF] tracking-wide whitespace-nowrap">
                {gestureFeedback.label}
              </span>
            </div>
          )}

          {/* Clickable Non-Default Active Playback Status Chips */}
          {(() => {
            const activeChips: Array<{
              key: string;
              label: string;
              ariaLabel: string;
              onClick: () => void;
            }> = [];
            if (Math.abs(speed - 1) >= 0.01) {
              activeChips.push({
                key: 'speed',
                label: `${Number(speed.toFixed(2))}×`,
                ariaLabel: `Playback speed ${speed.toFixed(2)}x. Click to adjust.`,
                onClick: () => {
                  setPlayerPanelsOpen((prev) => ({ ...prev, speed: true }));
                  revealControls();
                },
              });
            }
            if (videoQuality !== 'auto') {
              activeChips.push({
                key: 'quality',
                label: activeQualityLabel || `${videoQuality}p`,
                ariaLabel: `Video quality ${activeQualityLabel || `${videoQuality}p`}. Click to adjust.`,
                onClick: () => openPlayerMenuToPage('quality'),
              });
            }
            const subsActive =
              subtitlesEnabled || (transcript.cues.length > 0 && transcript.overlayEnabled);
            if (subsActive) {
              const langCode = (transcript.languageLabel || 'CC').slice(0, 10);
              activeChips.push({
                key: 'cc',
                label: `CC ${langCode}`,
                ariaLabel: `Subtitles active (${langCode}). Click to open transcript and subtitle controls.`,
                onClick: () => {
                  setShowTranscriptDrawer(true);
                  revealControls();
                },
              });
            }
            const filterModified =
              appSettings.videoClarityPreset !== 'standard' ||
              appSettings.videoBrightness !== 100 ||
              appSettings.videoContrast !== 100 ||
              appSettings.videoSaturation !== 100 ||
              Math.abs(appSettings.videoGamma - 1) >= 0.02 ||
              appSettings.videoAspectCrop !== 'none' ||
              customShaderEnabled;
            if (filterModified) {
              const filterLabel = customShaderEnabled
                ? 'Shader'
                : appSettings.videoClarityPreset !== 'standard'
                  ? appSettings.videoClarityPreset[0].toUpperCase() +
                    appSettings.videoClarityPreset.slice(1)
                  : appSettings.videoAspectCrop !== 'none'
                    ? appSettings.videoAspectCrop
                    : 'Filter';
              activeChips.push({
                key: 'filter',
                label: filterLabel,
                ariaLabel: `Picture filter ${filterLabel} active. Click to adjust.`,
                onClick: () => openPlayerMenuToPage('clarity'),
              });
            }
            if (activeChips.length === 0) return null;
            return (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className={`absolute left-2.5 top-2.5 z-30 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-5rem)] transition-opacity duration-200 ${
                  effectiveControlsVisible ? 'opacity-100' : 'opacity-80'
                }`}
              >
                {activeChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.onClick}
                    aria-label={chip.ariaLabel}
                    className="min-h-[28px] px-2.5 rounded-md border border-[#00F0FF]/45 bg-black/70 backdrop-blur-sm font-mono tabular-nums text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF] hover:text-[#00F0FF] transition whitespace-nowrap shrink-0"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Bottom In-Video Overlay Control Bar (stays persistently visible when video ends) */}
          <div
            onMouseEnter={() => {
              setHudInteracting(true);
              revealControls();
            }}
            onMouseLeave={() => setHudInteracting(false)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            aria-hidden={!effectiveControlsVisible}
            className={`vx-hud-bottom-scrim absolute inset-x-0 bottom-0 px-2.5 sm:px-3.5 pt-8 pb-2 z-30 transition-all duration-200 ${
              effectiveControlsVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-3 pointer-events-none'
            }`}
          >
              {/* Scrubber Bar elevated cleanly above button hover tooltips */}
              {scrubberCanSeek && (
                <div
                  className="relative z-10 mb-5"
                  onPointerMove={(e) =>
                    updateScrubberPreviewAtClientX(e.clientX, e.currentTarget.getBoundingClientRect())
                  }
                  onPointerLeave={() => {
                    cancelPendingScrubberPreview();
                    if (!isScrubbing) setScrubberPreview(null);
                  }}
                  onTouchMove={(e) => {
                    const touch = e.touches[0];
                    if (touch) {
                      updateScrubberPreviewAtClientX(
                        touch.clientX,
                        e.currentTarget.getBoundingClientRect()
                      );
                    }
                  }}
                  onTouchEnd={() => {
                    cancelPendingScrubberPreview();
                    if (!isScrubbing) setScrubberPreview(null);
                  }}
                >
                  {appSettings.scrubberPreviewsEnabled && !isLiveStream && (
                    <ScrubberPreview
                      preview={scrubberPreview}
                      sourceType={castSourceType}
                      activeMediaUrl={activeMediaUrl}
                      embedVideoId={embedVideoId}
                      duration={duration}
                      activeQualityLabel={activeQualityLabel}
                      sponsorSegments={adBlockConfig.sponsorBlockEnabled ? sponsorSegments : []}
                      chapters={visibleChapters}
                      sampleCanvasRef={canvasRef}
                      mainVideoRef={videoRef}
                      isPlaying={isPlaying}
                      fallbackPosterUrl={urlPreview?.thumbnailUrl || ''}
                    />
                  )}

                  {/* Floating accumulating skip delta badge anchored above the playback thumb square */}
                  {skipIndicator && (
                    <div
                      key={skipIndicator.nonce}
                      role="status"
                      aria-live="polite"
                      style={{ left: `${Math.max(4, Math.min(96, scrubberFillPct))}%` }}
                      className={`pointer-events-none absolute -top-9 -translate-x-1/2 z-30 flex flex-col items-center select-none ${
                        skipIndicator.direction === 'forward'
                          ? 'text-[#00F0FF]'
                          : 'text-[#FF6B9A]'
                      }`}
                    >
                      <span
                        className={`px-2 py-0.5 bg-[#07080D]/95 border rounded-[2px_6px_2px_6px] font-mono-tabular text-xs font-extrabold tracking-wide whitespace-nowrap shadow-[0_6px_18px_rgba(0,0,0,0.72)] ${
                          skipIndicator.direction === 'forward'
                            ? 'border-[#00F0FF] vx-glow-cyan'
                            : 'border-[#FF2A6D] vx-glow-magenta'
                        }`}
                      >
                        {skipIndicator.deltaSec > 0
                          ? `+${skipIndicator.deltaSec}`
                          : `${skipIndicator.deltaSec}`}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 -mt-1 rotate-45 bg-[#07080D]/95 border-r border-b ${
                          skipIndicator.direction === 'forward'
                            ? 'border-[#00F0FF]'
                            : 'border-[#FF2A6D]'
                        }`}
                      />
                    </div>
                  )}

                  {/* Compact DVR hover time label when scrubbing a livestream */}
                  {isLiveStream && dvrRange.isSeekable && scrubberPreview && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-7 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/85 border border-white/15 font-mono-tabular text-[10px] font-semibold text-white whitespace-nowrap z-20"
                      style={{ left: `${Math.max(6, Math.min(94, scrubberPreview.pct))}%` }}
                    >
                      {dvrRange.end - scrubberPreview.time <= 6
                        ? 'LIVE'
                        : formatBehindLive(dvrRange.end - scrubberPreview.time)}
                    </div>
                  )}

                  {/* Layered Base Track + Pre-loaded Buffer Bar + Theme-Colored Progress Fill */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 inset-x-0 h-1.5 rounded-full overflow-hidden velox-progress-track z-[1]"
                  >
                    {bufferedRanges.map((range, idx) => {
                      const leftPct = Math.max(
                        0,
                        Math.min(100, ((range.start - scrubberMin) / scrubberSpan) * 100)
                      );
                      const widthPct = Math.max(
                        0,
                        Math.min(100 - leftPct, ((range.end - range.start) / scrubberSpan) * 100)
                      );
                      if (widthPct <= 0) return null;
                      return (
                        <div
                          key={`buf-${idx}-${range.start.toFixed(1)}`}
                          className="absolute inset-y-0 velox-progress-buffer transition-[width,left] duration-150 ease-out"
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        />
                      );
                    })}
                    <div
                      className="absolute inset-y-0 left-0 velox-progress-fill"
                      style={{ width: `${scrubberFillPct}%` }}
                    />
                  </div>

                  {!isLiveStream &&
                    visibleChapters.length > 1 &&
                    duration > 0 &&
                    visibleChapters.slice(1).map((ch) => {
                      const pct = Math.max(0, Math.min(100, (ch.startSec / duration) * 100));
                      return (
                        <div
                          key={`tick-${ch.id}`}
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-0.5 h-2.5 bg-[#E6F1FF]/80 z-[5]"
                          style={{ left: `${pct}%` }}
                        />
                      );
                    })}

                  {!isLiveStream &&
                    adBlockConfig.sponsorBlockEnabled &&
                    sponsorSegments.length > 0 &&
                    duration > 0 &&
                    sponsorSegments.map((seg) => {
                      const leftPct = Math.max(0, Math.min(100, (seg.segment[0] / duration) * 100));
                      const widthPct = Math.max(
                        0.6,
                        Math.min(100 - leftPct, ((seg.segment[1] - seg.segment[0]) / duration) * 100)
                      );
                      const meta = getSponsorCategoryMeta(seg.category);
                      return (
                        <div
                          key={seg.UUID}
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-1.5 rounded-sm opacity-85 z-[3]"
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      );
                    })}

                  {!isLiveStream && loopEnabled && maxLoopDuration > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-[#FF2A6D]/55 border border-[#FF2A6D] z-[4]"
                      style={{
                        left: `${Math.max(0, Math.min(100, (loopStart / maxLoopDuration) * 100))}%`,
                        width: `${Math.max(1, Math.min(100 - (loopStart / maxLoopDuration) * 100, ((loopEnd - loopStart) / maxLoopDuration) * 100))}%`,
                      }}
                    />
                  )}

                  {/* Vertical Cursor Line on Progress Bar Hover */}
                  {scrubberPreview && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2px] h-4 rounded-full velox-progress-cursor-line z-[6]"
                      style={{ left: `${scrubberPreview.pct}%` }}
                    />
                  )}

                  <input
                    type="range"
                    min={scrubberMin}
                    max={scrubberMax}
                    step={0.1}
                    value={Math.max(scrubberMin, Math.min(scrubberMax, displayTimelinePos))}
                    onPointerDown={() => setIsScrubbing(true)}
                    onPointerUp={(e) => commitScrub(parseFloat((e.target as HTMLInputElement).value))}
                    onPointerCancel={() => commitScrub()}
                    onTouchStart={() => setIsScrubbing(true)}
                    onTouchEnd={() => commitScrub()}
                    onChange={(e) => {
                      const nextVal = parseFloat(e.target.value);
                      if (!Number.isFinite(nextVal)) return;
                      if (isScrubbing) {
                        scheduleScrubSeek(nextVal);
                      } else {
                        handleSeek(nextVal);
                      }
                    }}
                    aria-label={isLiveStream ? 'Livestream DVR position' : 'Playback position'}
                    className="studio-progress-slider relative z-10"
                  />
                </div>
              )}

              {/* Compact Symbol Control Row Inside Video (z-20 so all button tooltips appear in front of the bar) */}
              <div className="relative z-20 flex items-center justify-between gap-1.5">
                {/* Left cluster: Play, Frame -/+, Skip -/+, Mute, Prev/Next, Timestamp / LIVE */}
                <div className="flex items-center gap-1 min-w-0">
                  {sourceType !== 'twitch' && (
                    <button
                      type="button"
                      onClick={() =>
                        runGuardedAction(
                          hasEnded ? 'replay' : 'play-toggle',
                          () => {
                            if (hasEnded) {
                              handleReplayVideo();
                            } else {
                              void togglePlay();
                            }
                          },
                          220
                        )
                      }
                      data-tip={hasEnded ? 'Replay' : isPlaying ? 'Pause' : 'Play'}
                      data-vx-kbd={formatShortcutDisplay(appSettings.keyboardShortcuts.playPause)}
                      title={
                        hasEnded
                          ? `Replay from start (${formatShortcutDisplay(appSettings.keyboardShortcuts.playPause)})`
                          : isPlaying
                            ? `Pause (${formatShortcutDisplay(appSettings.keyboardShortcuts.playPause)})`
                            : `Play (${formatShortcutDisplay(appSettings.keyboardShortcuts.playPause)})`
                      }
                      aria-label={
                        hasEnded
                          ? 'Replay video from start'
                          : isPlaying
                            ? 'Pause playback'
                            : 'Start playback'
                      }
                      className="vx-tip vx-tip-start min-h-[38px] min-w-[38px] px-2 flex items-center justify-center gap-1 rounded-lg bg-[#00F0FF] text-[#07080D] hover:opacity-90 active:scale-95 transition shrink-0"
                    >
                      {hasEnded ? (
                        <RotateCcw className="w-4 h-4" />
                      ) : isPlaying ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4" />
                      )}
                      <kbd className="hidden lg:inline-flex text-[9px] px-1 py-0 bg-none bg-black/15 border border-black/25 text-[#07080D] shadow-none">
                        {formatShortcutDisplay(appSettings.keyboardShortcuts.playPause)}
                      </kbd>
                    </button>
                  )}

                  {scrubberCanSeek && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          runGuardedAction('skip-back', () => triggerSkipWithIndicator('back'), 180)
                        }
                        disabled={
                          isLiveStream &&
                          dvrRange.isSeekable &&
                          currentTime <= dvrRange.start + 0.5
                        }
                        data-tip={
                          isLiveStream
                            ? `Rewind ${appSettings.skipStepSeconds}s`
                            : `Back ${appSettings.skipStepSeconds}s`
                        }
                        title={`Skip backward ${appSettings.skipStepSeconds} seconds`}
                        aria-label={`Skip backward ${appSettings.skipStepSeconds} seconds`}
                        className="vx-tip min-h-[38px] px-1.5 inline-flex items-center justify-center gap-0.5 rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 disabled:opacity-35 disabled:cursor-not-allowed transition font-mono-tabular text-[11px] font-bold shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
                        <span className="hidden xs:inline sm:inline">-{appSettings.skipStepSeconds}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runGuardedAction(
                            'skip-forward',
                            () => triggerSkipWithIndicator('forward'),
                            180
                          )
                        }
                        disabled={isLiveStream && dvrRange.atLiveEdge}
                        data-tip={
                          isLiveStream && dvrRange.atLiveEdge
                            ? 'At Live Edge'
                            : `Forward ${appSettings.skipStepSeconds}s`
                        }
                        title={`Skip forward ${appSettings.skipStepSeconds} seconds`}
                        aria-label={`Skip forward ${appSettings.skipStepSeconds} seconds`}
                        className="vx-tip min-h-[38px] px-1.5 inline-flex items-center justify-center gap-0.5 rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 disabled:opacity-35 disabled:cursor-not-allowed transition font-mono-tabular text-[11px] font-bold shrink-0"
                      >
                        <span className="hidden xs:inline sm:inline">+{appSettings.skipStepSeconds}</span>
                        <RotateCw className="w-3.5 h-3.5 text-[#00F0FF]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepFrame(-1)}
                        data-tip="Prev Frame (,)"
                        title={`Previous frame (-1/${appSettings.frameStepFps}s) · Key: ,`}
                        aria-label="Step back one frame"
                        className="vx-tip hidden sm:inline-flex min-h-[38px] px-1.5 items-center justify-center rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 transition shrink-0"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 text-[#00F0FF]" />
                        <span className="font-mono-tabular text-[10px] font-bold">1F</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => stepFrame(1)}
                        data-tip="Next Frame (.)"
                        title={`Next frame (+1/${appSettings.frameStepFps}s) · Key: .`}
                        aria-label="Step forward one frame"
                        className="vx-tip hidden sm:inline-flex min-h-[38px] px-1.5 items-center justify-center rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 transition shrink-0"
                      >
                        <span className="font-mono-tabular text-[10px] font-bold">1F</span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#00F0FF]" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => runGuardedAction('mute-toggle', toggleMute, 200)}
                    data-tip={isMuted ? 'Unmute' : 'Mute'}
                    data-vx-kbd={formatShortcutDisplay(appSettings.keyboardShortcuts.muteToggle)}
                    title={`${isMuted ? 'Unmute' : 'Mute'} (${formatShortcutDisplay(appSettings.keyboardShortcuts.muteToggle)})`}
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    className="vx-tip min-h-[38px] min-w-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 transition shrink-0"
                  >
                    {isMuted ? (
                      <VolumeX className="w-4 h-4 text-[#FF6B9A]" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-[#00F0FF]" />
                    )}
                    <kbd className="hidden lg:inline-flex text-[9px] px-1 py-0 bg-none bg-white/10 border border-white/20 text-white/85 shadow-none">
                      {formatShortcutDisplay(appSettings.keyboardShortcuts.muteToggle)}
                    </kbd>
                  </button>

                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => stepQueue(-1)}
                      disabled={!canStepPrev}
                      data-tip="Previous"
                      aria-label="Previous video"
                      className="vx-tip hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 disabled:opacity-35 transition shrink-0"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                  )}

                  {(queue.length > 0 || upNextVideos.length > 0) && (
                    <button
                      type="button"
                      onClick={() => stepQueue(1)}
                      disabled={!canStepNext}
                      data-tip="Next"
                      aria-label="Next video"
                      className="vx-tip hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 disabled:opacity-35 transition shrink-0"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  )}

                  {isLiveStream ? (
                    <button
                      type="button"
                      onClick={handleGoLive}
                      disabled={sourceType === 'twitch' || (dvrRange.atLiveEdge && !dvrRange.isSeekable)}
                      title={
                        dvrRange.isSeekable && !dvrRange.atLiveEdge
                          ? 'Click to jump back to the live edge'
                          : 'Live broadcast'
                      }
                      className={`ml-1 inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-bold transition shrink-0 whitespace-nowrap ${
                        dvrRange.isSeekable && !dvrRange.atLiveEdge
                          ? 'text-[#00F0FF] hover:text-white cursor-pointer'
                          : 'text-[#FF4D7D] disabled:opacity-95'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          dvrRange.isSeekable && !dvrRange.atLiveEdge
                            ? 'bg-[#8A9BB8]'
                            : 'bg-[#FF4D7D]'
                        }`}
                      />
                      {dvrRange.isSeekable && !dvrRange.atLiveEdge
                        ? `DVR ${formatBehindLive(dvrRange.behindLiveSec)} · Go Live`
                        : 'LIVE'}
                    </button>
                  ) : (
                    <span className="ml-1 font-mono-tabular text-[11px] text-white/90 whitespace-nowrap shrink-0">
                      {formatClockSec(displayTimelinePos)}
                      <span className="text-white/50"> / {formatClockSec(duration)}</span>
                    </span>
                  )}
                </div>

                {/* Right cluster: Chapters, Loop, Screenshot, PiP, Chat, Unified Settings, Fullscreen */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      runGuardedAction(
                        'chapters-toggle',
                        () => {
                          setChaptersDrawerOpen((prev) => {
                            const next = !prev;
                            if (next) setAudioClipSheetOpen(false);
                            return next;
                          });
                        },
                        220
                      )
                    }
                    aria-expanded={chaptersDrawerOpen}
                    aria-label={chaptersDrawerOpen ? 'Close chapters' : 'Open chapters'}
                    data-tip="Chapters"
                    title="Open video chapters"
                    className={`vx-tip min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border transition ${
                      chaptersDrawerOpen
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-black/45 border-white/15 text-white hover:border-[#00F0FF]/60'
                    }`}
                  >
                    <ListTree className="w-4 h-4" />
                  </button>

                  {sourceType !== 'twitch' && (
                    <button
                      type="button"
                      onClick={() => runGuardedAction('loop-toggle', toggleSectionLoop, 220)}
                      aria-pressed={loopEnabled}
                      data-tip={loopEnabled ? 'Loop On' : 'Loop'}
                      title={loopEnabled ? 'Disable A–B Loop' : 'Enable A–B Loop'}
                      aria-label="Toggle loop"
                      className={`vx-tip hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border transition ${
                        loopEnabled
                          ? 'bg-[#FF2A6D] border-[#FF2A6D] text-white'
                          : 'bg-black/45 border-white/15 text-white hover:border-[#00F0FF]/60'
                      }`}
                    >
                      <Repeat className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      runGuardedAction('screenshot', () => void handleTakeScreenshot(), 400)
                    }
                    data-tip="Screenshot"
                    title="Capture Video Screenshot"
                    aria-label="Screenshot frame"
                    className="vx-tip hidden md:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-black/45 border border-white/15 text-white hover:border-[#00F0FF]/60 transition"
                  >
                    <Camera className="w-4 h-4 text-[#00F0FF]" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      runGuardedAction('pip-toggle', () => void togglePictureInPicture(), 300)
                    }
                    aria-pressed={isPipActive}
                    data-tip="PiP"
                    title={isPipActive ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
                    aria-label="Toggle Picture-in-Picture"
                    className={`vx-tip hidden md:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border transition ${
                      isPipActive
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-black/45 border-white/15 text-white hover:border-[#00F0FF]/60'
                    }`}
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>

                  {(isLiveStream ||
                    sourceType === 'youtube' ||
                    liveChatHasData) && (
                    <button
                      type="button"
                      onClick={() => setShowLiveChat((prev) => !prev)}
                      aria-pressed={showLiveChat}
                      data-tip={showLiveChat ? 'Hide Chat' : 'Live Chat'}
                      title={showLiveChat ? 'Hide Live Chat' : 'Open Extracted Live Chat'}
                      aria-label="Toggle live chat"
                      className={`vx-tip min-h-[38px] px-2 inline-flex items-center justify-center gap-1 rounded-lg border transition ${
                        showLiveChat
                          ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                          : 'bg-black/45 border-white/15 text-white hover:border-[#00F0FF]/60'
                      }`}
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span className="hidden sm:inline text-[11px] font-bold">Chat</span>
                    </button>
                  )}

                  <PlayerSettingsMenu
                    open={isSettingsMenuOpen}
                    onOpenChange={setIsSettingsMenuOpen}
                    appSettings={appSettings}
                    onUpdateAppSettings={onUpdateAppSettings}
                    videoQuality={videoQuality}
                    onChangeVideoQuality={setVideoQuality}
                    activeQualityLabel={activeQualityLabel}
                    availableQualityLabels={availableQualityLabels}
                    nativeDimensions={nativeDimensions}
                    loopEnabled={loopEnabled}
                    loopStart={loopStart}
                    loopEnd={loopEnd}
                    duration={maxLoopDuration}
                    currentTime={currentTime}
                    onToggleLoop={toggleSectionLoop}
                    onLoopStartChange={handleLoopStartChange}
                    onLoopEndChange={handleLoopEndChange}
                    onLoopFullVideo={() => {
                      setLoopStart(0);
                      setLoopEnd(maxLoopDuration);
                      setLoopEnabled(true);
                    }}
                    videoTransform={videoTransform}
                    onChangeTransform={setVideoTransform}
                    onResetTransform={() => setVideoTransform(DEFAULT_VIDEO_TRANSFORM)}
                    autoPictureInPicture={autoPictureInPicture}
                    onToggleAutoPictureInPicture={onToggleAutoPictureInPicture}
                    autoNext={autoNext}
                    onToggleAutoNext={onToggleAutoNext}
                    privateMode={privateMode}
                    onTogglePrivateMode={() => {
                      setPrivateMode((prev) => {
                        const next = !prev;
                        if (next) onSetActiveHistoryId(null);
                        return next;
                      });
                    }}
                    registerWatchHistory={registerWatchHistory}
                    onToggleRegisterWatchHistory={() => setRegisterWatchHistory((prev) => !prev)}
                    adBlockConfig={adBlockConfig}
                    onUpdateAdBlockConfig={setAdBlockConfig}
                    sponsorSegmentCount={sponsorSegments.length}
                    onOpenSponsorPanel={() => setShowAdShieldPanel(true)}
                    onOpenAppSettings={onOpenSettings}
                    formatClock={formatTime}
                    customShaderSource={customShaderSource}
                    customShaderEnabled={customShaderEnabled}
                    customShaderError={customShaderError}
                    onChangeCustomShader={(src, enable = true) => {
                      setCustomShaderSource(src);
                      setCustomShaderError('');
                      setCustomShaderEnabled(enable);
                    }}
                    onToggleCustomShader={(enabled) => {
                      setCustomShaderError('');
                      setCustomShaderEnabled(enabled);
                    }}
                    isEmbedSource={isEmbedSource}
                    isFullscreen={isFullscreen}
                    transcriptOpen={showTranscriptDrawer}
                    transcriptLineCount={transcript.cues.length}
                    onToggleTranscript={() => setShowTranscriptDrawer((prev) => !prev)}
                    sleepTimerMode={sleepTimerMode}
                    sleepTimerRemainingSec={sleepTimerRemainingSec}
                    sleepTimerFadeEnabled={sleepTimerFadeEnabled}
                    onSetSleepTimerMinutes={setSleepTimerMinutes}
                    onSetSleepTimerEndOfVideo={setSleepTimerEndOfVideo}
                    onCancelSleepTimer={cancelSleepTimer}
                    onToggleSleepTimerFade={() => setSleepTimerFadeEnabled((prev) => !prev)}
                    requestedPage={settingsMenuPageRequest}
                  />

                  <button
                    type="button"
                    onClick={() => runGuardedAction('fullscreen-toggle', () => void toggleFullscreen(), 220)}
                    data-tip={
                      exitFullscreenArmed
                        ? 'Click again to exit'
                        : isFullscreen
                          ? 'Exit Fullscreen'
                          : 'Fullscreen'
                    }
                    title={
                      exitFullscreenArmed
                        ? 'Click again to confirm exiting fullscreen'
                        : isFullscreen
                          ? 'Exit Fullscreen (F)'
                          : 'Fullscreen (F)'
                    }
                    aria-label={
                      exitFullscreenArmed
                        ? 'Click again to exit fullscreen'
                        : isFullscreen
                          ? 'Exit fullscreen'
                          : 'Enter fullscreen'
                    }
                    className={`vx-tip vx-tip-end min-h-[38px] flex items-center justify-center gap-1 rounded-lg border transition ${
                      exitFullscreenArmed
                        ? 'px-2.5 bg-[#FF2A6D] border-[#FF2A6D] text-white'
                        : 'min-w-[38px] px-1.5 bg-black/45 border-white/15 text-white hover:border-[#00F0FF]/60'
                    }`}
                  >
                    {exitFullscreenArmed ? (
                      <>
                        <Minimize className="w-4 h-4 shrink-0" />
                        <span className="text-[11px] font-bold whitespace-nowrap">Exit?</span>
                      </>
                    ) : isFullscreen ? (
                      <Minimize className="w-4 h-4 text-[#00F0FF]" />
                    ) : (
                      <Maximize className="w-4 h-4" />
                    )}
                    {!exitFullscreenArmed && (
                      <kbd className="hidden lg:inline-flex text-[9px] px-1 py-0 bg-none bg-white/10 border border-white/20 text-white/85 shadow-none">F</kbd>
                    )}
                  </button>
                </div>
              </div>
          </div>
        </div>
        </div>

        {/* Docked AI Transcript & Subtitles Drawer */}
        {showTranscriptDrawer && (
          <Suspense fallback={null}>
            <TranscriptDrawer
              title={videoDetails?.title || sourceLabel}
              sourceType={childSourceType}
              status={transcript.status}
              cues={transcript.cues}
              activeCueIndex={activeTranscriptCueIndex}
              sourceKind={transcript.sourceKind}
              languageCode={transcript.languageCode}
              languageLabel={transcript.languageLabel}
              isAutoGenerated={transcript.isAutoGenerated}
              availableTracks={transcript.availableTracks}
              savedFromCache={transcript.savedFromCache}
              message={transcript.message}
              error={transcript.error}
              progress={transcript.progress}
              canAutoFetchYouTube={transcript.canAutoFetchYouTube}
              canTranscribeAi={transcript.canTranscribeAi}
              prefs={transcript.prefs}
              onUpdatePrefs={transcript.updatePrefs}
              onApplyPreset={transcript.applyPreset}
              onResetPrefs={transcript.resetPrefs}
              onToggleOverlay={transcript.toggleOverlayEnabled}
              onSeek={handleSeek}
              onFetchYouTube={(lang) => void transcript.fetchYouTubeCaptions(lang)}
              onStartAi={() => void transcript.startAiTranscription()}
              onCancel={transcript.stopTranscription}
              onClear={() => void transcript.clearTranscript()}
              onClose={() => setShowTranscriptDrawer(false)}
              activeTranslation={transcript.activeTranslation}
              activeTranslationLang={transcript.activeTranslationLang}
              cachedTranslationLangs={transcript.cachedTranslationLangs}
              translationStatus={transcript.translationStatus}
              translationProgress={transcript.translationProgress}
              translationError={transcript.translationError}
              onTranslate={(lang, opts) => void transcript.translateTranscript(lang, opts)}
              onCancelTranslation={transcript.cancelTranslation}
              onClearTranslation={transcript.clearTranslation}
            />
          </Suspense>
        )}

        {/* Docked Livestream Chat Panel */}
        {showLiveChat && (
          <Suspense fallback={null}>
            <LiveChatPanel
              sourceType={childSourceType}
              videoId={embedVideoId}
              sourceUrl={activeOriginalUrl || activeMediaUrl}
              onLiveDetected={(info) => {
                setLiveChatDetectedLive(info.isLive);
                setLiveChatHasData(info.hasChat);
                if (info.viewerCountText) setLiveViewerText(info.viewerCountText);
              }}
              onClose={() => setShowLiveChat(false)}
            />
          </Suspense>
        )}
        </div>

        {/* Resume Playback Inline Notice */}
        {resumedNotice && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#00F0FF]/35 px-3 py-2 text-xs">
            <span className="text-[#E6F1FF]">
              Resumed from{' '}
              <span className="font-mono-tabular font-bold text-[#00F0FF]">
                {formatClockSec(resumedNotice.sec)}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  handleSeek(0);
                  setResumedNotice(null);
                }}
                className="min-h-[30px] rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
              >
                Start from Beginning
              </button>
              <button
                type="button"
                onClick={() => setResumedNotice(null)}
                aria-label="Dismiss resume notice"
                className="min-h-[30px] min-w-[30px] flex items-center justify-center text-[#8A9BB8] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Stream Recovery Ladder Notice */}
        {recoveryStatus && recoveryStatus.step !== 'idle' && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-2.5 flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs border ${
              recoveryStatus.step === 'failed'
                ? 'bg-[#FF2A6D]/10 border-[#FF2A6D]/40 text-[#FFD0DF]'
                : recoveryStatus.step === 'hls-relay'
                  ? 'bg-[#00F0FF]/10 border-[#00F0FF]/40 text-[#D8FBFF]'
                  : 'bg-[#FFC857]/10 border-[#FFC857]/40 text-[#FFE8B6]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {recoveryStatus.step !== 'failed' && (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              )}
              <span className="truncate">{recoveryStatus.detail}</span>
            </div>
            {recoveryStatus.step === 'failed' && (
              <button
                type="button"
                onClick={() => setRecoveryStatus(null)}
                aria-label="Dismiss recovery notice"
                className="p-1 text-[#FFD0DF] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Compact Post-Session Playback Health Report */}
        {latestHealthReport && (
          <PlaybackHealthCard
            report={latestHealthReport}
            onApplyPreset={(presetId) =>
              onUpdateAppSettings((prev) => ({
                ...prev,
                bufferingPreset: presetId,
              }))
            }
            onDismiss={() => setLatestHealthReport(null)}
          />
        )}

        {/* Streamlined Utility Action Rail Below Video */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1" role="group" aria-label="Playback listening mode">
            <button
              type="button"
              onClick={() => onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: false }))}
              aria-pressed={!appSettings.audioOnlyMode}
              data-tip="Video Mode"
              title="Video Mode"
              className={`vx-tip min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold border transition whitespace-nowrap ${
                !appSettings.audioOnlyMode
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Video
            </button>
            <button
              type="button"
              onClick={() => onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: true }))}
              aria-pressed={appSettings.audioOnlyMode}
              data-tip="Audio-Only Mode"
              title="Audio-Only Listening Mode"
              className={`vx-tip min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold border transition whitespace-nowrap ${
                appSettings.audioOnlyMode
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              Audio
            </button>
          </div>

          {!isFullscreen && (() => {
            const canSaveOffline =
              sourceType === 'url' || sourceType === 'file' || sourceType === 'sample';
            const canShowLiveChat =
              sourceType === 'youtube' || sourceType === 'twitch' || isLiveStream;
            const endScreenCount =
              sourceType === 'youtube' ? videoDetails?.endScreenElements?.length || 0 : 0;
            const hasCustomTransform = !isDefaultVideoTransform(videoTransform);

            return (
              <div
                ref={toolbarMenuRef}
                className="relative ml-auto flex flex-wrap items-center justify-end gap-1.5"
                role="toolbar"
                aria-label="Player tools"
              >
                {/* Combined Library Dropdown (Queue & Bookmark Groups + Offline Library & Queue) */}
                <div className="sm:relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenToolbarMenu((prev) => (prev === 'library' ? null : 'library'))
                    }
                    aria-haspopup="menu"
                    aria-expanded={openToolbarMenu === 'library'}
                    aria-controls="vx-toolbar-menu-library"
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap ${
                      openToolbarMenu === 'library'
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>Library</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        openToolbarMenu === 'library' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openToolbarMenu === 'library' && (
                    <div
                      id="vx-toolbar-menu-library"
                      role="menu"
                      aria-label="Queue and offline library"
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(284px,calc(100vw-2rem))] rounded-xl bg-[#0D111C] border border-[#293858] shadow-[0_18px_40px_rgba(0,0,0,0.55)] p-1.5 space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={libraryPanelsOpen.queue}
                        onClick={() => {
                          toggleLibraryPanel('queue');
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          libraryPanelsOpen.queue
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <ListMusic className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Queue &amp; Bookmark Groups</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                          {queue.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={libraryPanelsOpen.offline}
                        onClick={() => {
                          toggleLibraryPanel('offline');
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          libraryPanelsOpen.offline
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <HardDriveDownload className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Offline Library &amp; Queue</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                          {offlineRecords.length}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Dedicated Video Clipper Dropdown Button */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenToolbarMenu(null);
                    setClipperOpen((prev) => !prev);
                  }}
                  aria-expanded={clipperOpen}
                  aria-controls="velox-video-clipper"
                  className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap ${
                    clipperOpen
                      ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                      : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>Clipper</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                      clipperOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {/* Active Watch Room indicator when joined */}
                {watchRoom.inRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenToolbarMenu(null);
                      setWatchRoomOpen((prev) => !prev);
                    }}
                    aria-expanded={watchRoomOpen}
                    aria-controls="vx-toolbar-panel-watchroom"
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                      watchRoomOpen
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#0D1A28] border-[#00F0FF]/50 text-[#00F0FF] hover:border-[#00F0FF]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span className="font-mono-tabular">{watchRoom.room?.code}</span>
                    <span className="font-mono-tabular text-[11px] opacity-80">
                      ({watchRoom.room?.participants.length ?? 0})
                    </span>
                  </button>
                )}

                {/* Section 1: Playback, Audio, Chapters & Transcript Controls */}
                <div className="sm:relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenToolbarMenu((prev) => (prev === 'controls' ? null : 'controls'))
                    }
                    aria-haspopup="menu"
                    aria-expanded={openToolbarMenu === 'controls'}
                    aria-controls="vx-toolbar-menu-controls"
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap ${
                      openToolbarMenu === 'controls'
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>Controls</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        openToolbarMenu === 'controls' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openToolbarMenu === 'controls' && (
                    <div
                      id="vx-toolbar-menu-controls"
                      role="menu"
                      aria-label="Playback and media controls"
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(272px,calc(100vw-2rem))] rounded-xl bg-[#0D111C] border border-[#293858] shadow-[0_18px_40px_rgba(0,0,0,0.55)] p-1.5 space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={playerPanelsOpen.speed}
                        onClick={() => {
                          togglePlayerPanel('speed');
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          playerPanelsOpen.speed
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Gauge className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Playback Velocity</span>
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-bold shrink-0 ${
                            speed > 12 ? 'text-[#FF2A6D]' : 'text-[#00F0FF]'
                          }`}
                        >
                          {speed.toFixed(2)}x
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={playerPanelsOpen.audio}
                        onClick={() => {
                          togglePlayerPanel('audio');
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          playerPanelsOpen.audio
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Volume2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Volume &amp; Pitch</span>
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-bold shrink-0 ${
                            isEmbedSource
                              ? 'text-[#8A9BB8]'
                              : volumeBoost > 250
                                ? 'text-[#FF2A6D]'
                                : volumeBoost > 100
                                  ? 'text-[#00F0FF]'
                                  : 'text-[#C7D4EA]'
                          }`}
                        >
                          {isEmbedSource ? 'Embed' : `${volumeBoost}%`}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={playerPanelsOpen.wavelength}
                        onClick={() => {
                          togglePlayerPanel('wavelength');
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          playerPanelsOpen.wavelength
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <AudioWaveform className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Video Wavelength</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {playerPanelsOpen.wavelength ? (
                            <span className="font-mono-tabular text-[11px] font-bold text-[#00F0FF]">
                              Open
                            </span>
                          ) : (
                            <kbd className="hidden sm:inline-flex text-[10px]">W</kbd>
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={watchRoomOpen}
                        onClick={() => {
                          setWatchRoomOpen((prev) => !prev);
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          watchRoomOpen || watchRoom.inRoom
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Users className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Shared Watch Room</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] font-bold shrink-0 text-[#8A9BB8]">
                          {watchRoom.inRoom ? watchRoom.room?.code : 'Live'}
                        </span>
                      </button>

                      {appSettings.showChaptersPanel && (
                        <button
                          type="button"
                          role="menuitem"
                          aria-pressed={playerPanelsOpen.chapters}
                          onClick={() => {
                            togglePlayerPanel('chapters');
                            setOpenToolbarMenu(null);
                          }}
                          className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                            playerPanelsOpen.chapters
                              ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                              : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <ListTree className="w-4 h-4 text-[#00F0FF] shrink-0" />
                            <span className="truncate">Video Chapters</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                            {chaptersLoading ? '…' : visibleChapters.length}
                          </span>
                        </button>
                      )}

                      <div className="my-1 border-t border-[#1E2A42]" />

                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={showTranscriptDrawer}
                        onClick={() => {
                          setShowTranscriptDrawer((prev) => !prev);
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          showTranscriptDrawer
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Captions className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">AI Transcript</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {showTranscriptDrawer ? (
                            <span className="font-mono-tabular text-[11px] text-[#00F0FF]">Open</span>
                          ) : (
                            <kbd className="hidden sm:inline-flex text-[10px]">T</kbd>
                          )}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Section 2: Clip, Share, Cast, Sync & Offline Save */}
                <div className="sm:relative">
                  <button
                    type="button"
                    onClick={() => {
                      setDeviceHandoffError('');
                      setOpenToolbarMenu((prev) => {
                        if (prev === 'share') setSyncTargetsExpanded(false);
                        return prev === 'share' ? null : 'share';
                      });
                    }}
                    aria-haspopup="menu"
                    aria-expanded={openToolbarMenu === 'share'}
                    aria-controls="vx-toolbar-menu-share"
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap ${
                      deviceHandoffNotice
                        ? 'bg-[#00FF88]/15 border-[#00FF88]/60 text-[#00FF88]'
                        : openToolbarMenu === 'share'
                          ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                          : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    {deviceHandoffNotice ? (
                      <Check className="w-3.5 h-3.5 text-[#00FF88] shrink-0" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                    )}
                    <span className="hidden sm:inline">{deviceHandoffNotice || 'Share & Save'}</span>
                    <span className="sm:hidden">{deviceHandoffNotice || 'Share'}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        openToolbarMenu === 'share' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openToolbarMenu === 'share' && (
                    <div
                      id="vx-toolbar-menu-share"
                      role="menu"
                      aria-label="Share, cast, sync, and save actions"
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(268px,calc(100vw-2rem))] rounded-xl bg-[#0D111C] border border-[#293858] shadow-[0_18px_40px_rgba(0,0,0,0.55)] p-1.5 space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenToolbarMenu(null);
                          setSyncTargetsExpanded(false);
                          setShareModalTab(totalPendingShareCount > 0 ? 'receive' : 'share');
                          setShareModalOpen(true);
                        }}
                        className="w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#E6F1FF] hover:bg-[#151B2B] transition"
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Share2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Send / Receive Links</span>
                        </span>
                        {totalPendingShareCount > 0 ? (
                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[#00F0FF] px-1 font-mono-tabular text-[10px] font-bold text-[#07080D] shrink-0">
                            {totalPendingShareCount}
                          </span>
                        ) : (
                          shareInbox.length > 0 && (
                            <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                              {shareInbox.length}
                            </span>
                          )
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenToolbarMenu(null);
                          setSyncTargetsExpanded(false);
                          setCastModalOpen(true);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          tvModeActive
                            ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <Cast className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          <span className="truncate">Cast to TV</span>
                        </span>
                        {tvModeActive && (
                          <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                            ON
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        aria-expanded={syncTargetsExpanded}
                        onClick={() => {
                          setDeviceHandoffError('');
                          setSyncTargetsExpanded((prev) => !prev);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          syncTargetsExpanded
                            ? 'bg-[#151B2B] text-[#00F0FF]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          {deviceHandoffNotice ? (
                            <Check className="w-4 h-4 text-[#00FF88] shrink-0" />
                          ) : (
                            <Smartphone className="w-4 h-4 text-[#00F0FF] shrink-0" />
                          )}
                          <span className="truncate">
                            {deviceHandoffNotice || 'Sync to Device'}
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 opacity-80 shrink-0 transition-transform ${
                            syncTargetsExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {syncTargetsExpanded && renderSyncTargetsContent(false)}

                      {canSaveOffline && (
                        <>
                          <div className="my-1 border-t border-[#1E2A42]" />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isDownloadingOffline}
                            onClick={() => {
                              setOpenToolbarMenu(null);
                              setSyncTargetsExpanded(false);
                              void handleSaveActiveOffline();
                            }}
                            className="w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#E6F1FF] hover:bg-[#151B2B] transition disabled:opacity-50"
                          >
                            <span className="inline-flex items-center gap-2.5 min-w-0">
                              <HardDriveDownload className="w-4 h-4 text-[#00F0FF] shrink-0" />
                              <span className="truncate">Save Offline</span>
                            </span>
                            {isDownloadingOffline && (
                              <span className="font-mono-tabular text-[11px] text-[#8A9BB8] shrink-0">
                                Saving…
                              </span>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Section 3: Privacy, Overlays & View Options */}
                <div className="sm:relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenToolbarMenu((prev) => (prev === 'view' ? null : 'view'))
                    }
                    aria-haspopup="menu"
                    aria-expanded={openToolbarMenu === 'view'}
                    aria-controls="vx-toolbar-menu-view"
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 text-xs font-semibold border transition whitespace-nowrap ${
                      openToolbarMenu === 'view'
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#A78BFA]/60'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 text-[#A78BFA]" />
                    <span>View</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 opacity-80 transition-transform ${
                        openToolbarMenu === 'view' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openToolbarMenu === 'view' && (
                    <div
                      id="vx-toolbar-menu-view"
                      role="menu"
                      aria-label="View and privacy options"
                      className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(256px,calc(100vw-2rem))] rounded-xl bg-[#0D111C] border border-[#293858] shadow-[0_18px_40px_rgba(0,0,0,0.55)] p-1.5 space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        aria-pressed={privateMode}
                        onClick={() => {
                          setPrivateMode((prev) => {
                            const next = !prev;
                            if (next) onSetActiveHistoryId(null);
                            return next;
                          });
                          setOpenToolbarMenu(null);
                        }}
                        className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                          privateMode
                            ? 'bg-[#A78BFA]/20 text-[#EDE9FE]'
                            : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <EyeOff className="w-4 h-4 text-[#A78BFA] shrink-0" />
                          <span className="truncate">Private Mode</span>
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-bold shrink-0 ${
                            privateMode ? 'text-[#EDE9FE]' : 'text-[#8A9BB8]'
                          }`}
                        >
                          {privateMode ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {canShowLiveChat && (
                        <button
                          type="button"
                          role="menuitem"
                          aria-pressed={showLiveChat}
                          onClick={() => {
                            setShowLiveChat((prev) => !prev);
                            setOpenToolbarMenu(null);
                          }}
                          className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                            showLiveChat
                              ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                              : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <MessageSquare className="w-4 h-4 text-[#00F0FF] shrink-0" />
                            <span className="truncate">Live Chat</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] font-bold shrink-0">
                            {showLiveChat ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      )}

                      {endScreenCount > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          aria-pressed={forceEndScreenPreview}
                          onClick={() => {
                            setForceEndScreenPreview((prev) => !prev);
                            setOpenToolbarMenu(null);
                          }}
                          className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                            forceEndScreenPreview
                              ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                              : 'text-[#E6F1FF] hover:bg-[#151B2B]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Monitor className="w-4 h-4 text-[#00F0FF] shrink-0" />
                            <span className="truncate">
                              {forceEndScreenPreview ? 'Hide End Screen' : 'Preview End Screen'}
                            </span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[#00F0FF] shrink-0">
                            {endScreenCount}
                          </span>
                        </button>
                      )}

                      {(hasCustomTransform || sourceType !== 'sample') && (
                        <div className="my-1 border-t border-[#1E2A42]" />
                      )}

                      {hasCustomTransform && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setVideoTransform(DEFAULT_VIDEO_TRANSFORM);
                            setOpenToolbarMenu(null);
                          }}
                          className="w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#00F0FF] bg-[#00F0FF]/10 hover:bg-[#00F0FF]/15 transition"
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <RotateCcw className="w-4 h-4 text-[#00F0FF] shrink-0" />
                            <span className="truncate">Reset Zoom/Rotate</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] font-bold shrink-0">
                            {videoTransform.zoom.toFixed(1)}x
                          </span>
                        </button>
                      )}

                      {sourceType !== 'sample' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenToolbarMenu(null);
                            switchToSample();
                          }}
                          className="w-full min-h-[42px] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#C7D4EA] hover:bg-[#151B2B] hover:text-white transition"
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Film className="w-4 h-4 text-[#8A9BB8] shrink-0" />
                            <span className="truncate">Reference Clip</span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Inline Expandable Toolbar Panels (Library, Clipper, Speed, Audio + Pitch, Chapters) */}
        {(libraryPanelsOpen.queue ||
          libraryPanelsOpen.offline ||
          clipperOpen ||
          watchRoomOpen ||
          playerPanelsOpen.speed ||
          playerPanelsOpen.audio ||
          playerPanelsOpen.wavelength ||
          (appSettings.showChaptersPanel && playerPanelsOpen.chapters)) && (
          <div className="mt-3 space-y-3">
            {libraryPanelsOpen.queue && (
              <LinkQueueSpot
                queue={queue}
                activeQueueId={activeQueueId}
                autoAdvance={autoNext}
                collections={collections}
                canAddCurrentLink={canAddCurrentLink}
                animatedThumbnails={effectiveAnimatedThumbnails}
                dataSaverEnabled={appSettings.dataSaverEnabled}
                linkPreviewsEnabled={appSettings.linkPreviewsEnabled}
                hideAiContent={appSettings.hideAiContent}
                aiHideThreshold={appSettings.aiHideThreshold}
                hiddenAiChannels={appSettings.hiddenAiChannels}
                onAddCurrentLinkToQueue={handleAddCurrentLinkToQueue}
                onInsertLinks={handleInsertLinks}
                onPlayQueueItem={handlePlayQueueItem}
                onPlayQueueItemNext={handlePlayQueueItemNext}
                onMoveQueueItem={handleMoveQueueItem}
                onReorderQueueItem={handleReorderQueueItem}
                onRemoveQueueItem={handleRemoveQueueItem}
                onClearQueue={handleClearQueue}
                onToggleAutoAdvance={onToggleAutoNext}
                onToggleHideAiContent={() =>
                  onUpdateAppSettings((prev) => ({
                    ...prev,
                    hideAiContent: !prev.hideAiContent,
                  }))
                }
                onHideChannel={handleHideChannel}
                onUpdateQueueItemMeta={handleUpdateQueueItemMeta}
                onSaveCollection={handleSaveCollection}
                onLoadCollection={handleLoadCollection}
                onDeleteCollection={handleDeleteCollection}
                onClose={() => toggleLibraryPanel('queue')}
              />
            )}
            {libraryPanelsOpen.offline && (
              <Suspense fallback={null}>
                <OfflineLibraryPanel
                  records={offlineRecords}
                  offlineQueue={offlineQueue}
                  activeOfflineId={activeOfflineId}
                  autoAdvanceOffline={offlineAutoAdvance}
                  animatedThumbnails={effectiveAnimatedThumbnails}
                  canSaveActiveSource={
                    sourceType === 'url' || sourceType === 'file' || sourceType === 'sample'
                  }
                  isActiveEmbed={isEmbedSource}
                  isDownloading={isDownloadingOffline}
                  downloadProgressPct={downloadProgressPct}
                  downloadReceivedMb={downloadReceivedMb}
                  downloadError={downloadError}
                  onSaveActiveOffline={() => void handleSaveActiveOffline()}
                  onDownloadActiveToDevice={() => void handleDownloadActiveToDevice()}
                  onImportLocalToOffline={(file) => void handleImportLocalToOffline(file)}
                  onPlayOfflineVideo={(rec, resume) => void handlePlayOfflineVideo(rec, resume)}
                  onPlayOfflineNext={handlePlayOfflineNext}
                  onPlayOfflineQueue={handlePlayOfflineQueue}
                  onAddToOfflineQueue={(id) =>
                    onSetOfflineQueue((prev) => (prev.includes(id) ? prev : [...prev, id]))
                  }
                  onMoveOfflineQueueItem={handleMoveOfflineQueueItem}
                  onRemoveFromOfflineQueue={handleRemoveFromOfflineQueue}
                  onToggleAutoAdvanceOffline={() => setOfflineAutoAdvance((prev) => !prev)}
                  onDeleteOfflineVideo={(id) => void handleDeleteOfflineVideo(id)}
                  onResumeDownloadJob={handleResumeDownloadJob}
                  onClose={() => toggleLibraryPanel('offline')}
                />
              </Suspense>
            )}
            {clipperOpen && (
              <div ref={clipperSectionRef}>
                <Suspense fallback={null}>
                  <VideoClipperPanel
                  sourceType={childSourceType}
                  sourceLabel={sourceLabel}
                  activeMediaUrl={activeMediaUrl}
                  activeOriginalUrl={activeOriginalUrl}
                  currentTime={currentTime}
                  duration={duration}
                  playbackSpeed={speed}
                  loopEnabled={loopEnabled}
                  loopStart={loopStart}
                  loopEnd={loopEnd}
                  videoElement={videoRef.current}
                  canvasElement={canvasRef.current}
                  activeTransform={videoTransform}
                  monoAudioEnabled={appSettings.monoAudioEnabled}
                  loudnessNormalizeEnabled={appSettings.loudnessNormalizeEnabled}
                  clips={savedClips}
                  onRefreshClips={refreshSavedClips}
                  onSeek={handleSeek}
                  onClipRangeChange={setActiveClipRange}
                  onStartPreviewPlayback={(startSec) => {
                    handleSeek(startSec);
                    if (sourceType === 'youtube' || sourceType === 'vimeo') {
                      setIsPlaying(true);
                    } else {
                      const media = getActiveMedia();
                      if (media) {
                        ensureDSPConnected(media);
                        media.play().then(() => setIsPlaying(true)).catch(() => {});
                      }
                    }
                  }}
                  onSaveClipToOfflineVault={async (clip, blob) => {
                    const rec: OfflineVideoRecord = {
                      id: `off-clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      title: clip.title,
                      sourceUrl: clip.sourceUrl,
                      sourceKind: 'file',
                      mimeType: clip.mimeType,
                      sizeBytes: blob.size,
                      durationSec: clip.durationSec,
                      thumbnailUrl: clip.thumbnailDataUrl,
                      savedAt: Date.now(),
                      lastPositionSec: 0,
                    };
                    await saveOfflineVideoBlob(rec, blob);
                    await onRefreshOfflineRecords();
                    onSetOfflineQueue((prev) => (prev.includes(rec.id) ? prev : [...prev, rec.id]));
                  }}
                  onClose={() => setClipperOpen(false)}
                />
                </Suspense>
              </div>
            )}
            {playerPanelsOpen.speed && (
              <section
                id="vx-toolbar-panel-speed"
                aria-label="Playback Velocity"
                className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Gauge className="w-4 h-4 text-[#00F0FF] shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF] truncate">
                        Playback Velocity
                      </h3>
                      <p className="text-[11px] text-[#8A9BB8] truncate">
                        {fastForwardEnabled
                          ? `0.25x–20.00x · Skip-Ahead active above ${nativeMaxRate}x (audio cut)`
                          : `0.25x–${nativeMaxRate.toFixed(2)}x native playback (${isEmbedSource ? 'Embed limit' : 'Browser limit'})`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`font-display font-mono-tabular text-2xl font-bold ${
                        frameBridgeActive || effectivePlaybackSpeed > 12 ? 'vx-glow-magenta' : 'vx-glow-cyan'
                      }`}
                    >
                      {effectivePlaybackSpeed.toFixed(2)}x
                    </span>
                    <button
                      type="button"
                      onClick={() => togglePlayerPanel('speed')}
                      aria-label="Close Playback Velocity"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => adjustSpeed(-0.25)}
                    aria-label="Decrease speed by 0.25x"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.97] transition"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    type="range"
                    min={0.25}
                    max={effectiveSpeedLimit}
                    step={0.25}
                    value={effectivePlaybackSpeed}
                    onChange={(e) => setSpeed(parseFloat(e.target.value))}
                    aria-label="Playback speed multiplier"
                    className="studio-slider flex-1"
                  />

                  <button
                    type="button"
                    onClick={() => adjustSpeed(0.25)}
                    aria-label="Increase speed by 0.25x"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.97] transition"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Opt-in Fast-Forward (Skip-Ahead) Mode toggle */}
                <div className="mt-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#E6F1FF]">
                      Fast-Forward (Skip-Ahead) Mode
                    </p>
                    <p className="text-[11px] text-[#8A9BB8]">
                      {fastForwardEnabled
                        ? `Enabled · Above ${nativeMaxRate}x skips forward on a timer and cuts audio.`
                        : `Off by default · Normal playback stops at ${nativeMaxRate}x so audio stays intact.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fastForwardEnabled}
                    aria-label="Toggle Fast-Forward Skip-Ahead mode"
                    onClick={() => {
                      const next = !fastForwardEnabled;
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        fastForwardModeEnabled: next,
                      }));
                      if (!next && speed > nativeMaxRate) {
                        setSpeed(nativeMaxRate);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                      fastForwardEnabled
                        ? 'bg-[#FF2A6D] border-[#FF2A6D]'
                        : 'bg-[#151B2B] border-[#293858]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full transition-transform ${
                        fastForwardEnabled
                          ? 'translate-x-[22px] bg-white'
                          : 'translate-x-1 bg-[#8A9BB8]'
                      }`}
                    />
                  </button>
                </div>

                {presets.length === 0 ? (
                  <div className="mt-4">
                    <EmptyStateCard
                      compact
                      visual="presets"
                      title="No speed presets saved yet"
                      description="Save your active speed above or load a starter preset pack in one click."
                      actions={[
                        ...(onRestoreDefaultPresets
                          ? [
                              {
                                label: 'Restore Defaults',
                                onClick: onRestoreDefaultPresets,
                                variant: 'primary' as const,
                              },
                            ]
                          : []),
                        ...(onApplyPresetBundle
                          ? [
                              {
                                label: 'Study Set (1x–3x)',
                                onClick: () =>
                                  onApplyPresetBundle([
                                    { id: 'ps-1', label: '1.0x', speed: 1 },
                                    { id: 'ps-125', label: '1.25x', speed: 1.25 },
                                    { id: 'ps-15', label: '1.5x', speed: 1.5 },
                                    { id: 'ps-2', label: '2.0x', speed: 2 },
                                    { id: 'ps-25', label: '2.5x', speed: 2.5 },
                                    { id: 'ps-3', label: '3.0x', speed: 3 },
                                  ]),
                              },
                            ]
                          : []),
                        {
                          label: `Save ${speed.toFixed(1)}x`,
                          onClick: () => onSavePreset(speed),
                        },
                      ]}
                    />
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-4 sm:grid-cols-6 gap-2">
                    {presets.map((preset) => {
                      const aboveLimit = preset.speed > effectiveSpeedLimit;
                      const active = Math.abs(effectivePlaybackSpeed - preset.speed) < 0.05;
                      const highSpeed = preset.speed > nativeMaxRate;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={aboveLimit}
                          onClick={() => setSpeed(Math.min(preset.speed, effectiveSpeedLimit))}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            onDeletePreset(preset.id);
                          }}
                          title={
                            aboveLimit
                              ? `Enable Fast-Forward (Skip-Ahead) mode to use ${preset.label}`
                              : 'Right-click to remove preset'
                          }
                          className={`rounded-lg min-h-[42px] font-display font-mono-tabular text-xs font-bold transition-colors active:scale-[0.97] whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                            active
                              ? highSpeed
                                ? 'bg-[#FF2A6D] text-white border border-[#FF2A6D]'
                                : 'bg-[#00F0FF]/15 text-[#00F0FF] border border-[#00F0FF]/60'
                              : 'bg-[#121726] text-[#E6F1FF] border border-[#2A3A5C] hover:border-[#00F0FF]/55 hover:text-[#00F0FF]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSavePreset(speed)}
                    className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[40px] px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    + Save {speed.toFixed(2)}x
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeed(resolvedDefaultSpeed)}
                    className="rounded-lg border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 min-h-[40px] px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    Reset {resolvedDefaultSpeed.toFixed(2)}x
                  </button>
                </div>
              </section>
            )}

            {playerPanelsOpen.audio && (
              <section
                id="vx-toolbar-panel-audio"
                aria-label="Volume Booster and Smooth Pitch Correction"
                className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <Volume2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF] truncate">
                        Volume Booster &amp; Smooth Pitch Correction
                      </h3>
                      <p className="text-[11px] text-[#8A9BB8] truncate">
                        {isEmbedSource
                          ? 'Embed uses player bar volume; pitch & clarity controls available for files & streams'
                          : dspActive
                            ? 'Web Audio 400% gain + brickwall anti-clipping limiter active'
                            : '0%–100% direct volume; 101%–400% gain boost unlocks on local/CORS streams'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePlayerPanel('audio')}
                    aria-label="Close Audio and Pitch panel"
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Volume Booster Column */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E6F1FF]">
                        <Volume2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Volume Booster
                      </span>
                      <span
                        className={`font-mono-tabular text-lg font-bold ${
                          isEmbedSource
                            ? 'text-[#8A9BB8]'
                            : volumeBoost > 250
                              ? 'text-[#FF2A6D]'
                              : volumeBoost > 100
                                ? 'text-[#00F0FF]'
                                : 'text-[#E6F1FF]'
                        }`}
                      >
                        {isEmbedSource ? 'Embed' : `${volumeBoost}%`}
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={400}
                      step={10}
                      value={volumeBoost}
                      disabled={isEmbedSource}
                      onChange={(e) => setVolumeBoost(parseInt(e.target.value, 10))}
                      aria-label="Volume booster percentage"
                      className="studio-slider disabled:opacity-40"
                    />

                    <div className="grid grid-cols-5 gap-1.5">
                      {[100, 150, 200, 300, 400].map((level) => {
                        const selected = volumeBoost === level;
                        const isHigh = level >= 300;
                        return (
                          <button
                            key={level}
                            type="button"
                            disabled={isEmbedSource}
                            onClick={() => setVolumeBoost(level)}
                            className={`min-h-[38px] rounded-md font-mono-tabular text-xs font-bold transition whitespace-nowrap disabled:opacity-40 ${
                              selected
                                ? isHigh
                                  ? 'bg-[#FF2A6D] text-white'
                                  : 'bg-[#00F0FF] text-[#07080D]'
                                : 'bg-[#151B2B] text-[#E6F1FF] border border-[#293858] hover:border-[#00F0FF]/50'
                            }`}
                          >
                            {level}%
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isEmbedSource}
                        onClick={() =>
                          onUpdateAppSettings((prev) => ({
                            ...prev,
                            monoAudioEnabled: !prev.monoAudioEnabled,
                          }))
                        }
                        aria-pressed={appSettings.monoAudioEnabled}
                        className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold border transition disabled:opacity-40 ${
                          appSettings.monoAudioEnabled
                            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                            : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        }`}
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Mono: {appSettings.monoAudioEnabled ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        disabled={isEmbedSource}
                        onClick={() =>
                          onUpdateAppSettings((prev) => ({
                            ...prev,
                            loudnessNormalizeEnabled: !prev.loudnessNormalizeEnabled,
                          }))
                        }
                        aria-pressed={appSettings.loudnessNormalizeEnabled}
                        className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold border transition disabled:opacity-40 ${
                          appSettings.loudnessNormalizeEnabled
                            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                            : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        }`}
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        Normalize: {appSettings.loudnessNormalizeEnabled ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    {sourceType === 'url' && !dspActive && (
                      <div className="rounded-lg bg-[#070910] border border-[#23304C] p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#8A9BB8]">
                          {proxyAudioEnabled
                            ? 'Proxy stream enabled — reloading unlocks Mono, Normalize, and 400% boost.'
                            : 'External stream blocks direct audio processing. Route through Velox proxy?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!proxyAudioEnabled && !authUser) {
                              setUrlError(
                                'Sign in to your Velox account to use server stream proxying and audio processing.'
                              );
                              return;
                            }
                            setProxyAudioEnabled((prev) => !prev);
                          }}
                          className="min-h-[34px] rounded-md bg-[#151B2B] border border-[#00F0FF]/50 px-2.5 font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/10 whitespace-nowrap"
                        >
                          {proxyAudioEnabled ? 'Use Direct Stream' : 'Enable Audio Processing'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Smooth Pitch Correction Column */}
                  <div className="space-y-3 md:border-l md:border-[#1E2A44] md:pl-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E6F1FF]">
                        <AudioWaveform className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Smooth Pitch Correction
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          pitchMode === 'raw-rate' ? 'text-[#8A9BB8]' : 'text-[#00F0FF]'
                        }`}
                      >
                        {pitchMode === 'raw-rate'
                          ? 'Off'
                          : pitchMode === 'vocal-boost'
                            ? `Vocal · ${clarityBoost}%`
                            : 'Natural'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
                      <button
                        type="button"
                        onClick={() => setPitchMode('vocal-boost')}
                        className={`min-h-[40px] rounded-md text-xs font-medium px-2 transition whitespace-nowrap ${
                          pitchMode === 'vocal-boost'
                            ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                            : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                        }`}
                      >
                        Vocal Clarity
                      </button>
                      <button
                        type="button"
                        onClick={() => setPitchMode('natural')}
                        className={`min-h-[40px] rounded-md text-xs font-medium px-2 transition whitespace-nowrap ${
                          pitchMode === 'natural'
                            ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                            : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                        }`}
                      >
                        Natural Lock
                      </button>
                      <button
                        type="button"
                        onClick={() => setPitchMode('raw-rate')}
                        className={`min-h-[40px] rounded-md text-xs font-medium px-2 transition whitespace-nowrap ${
                          pitchMode === 'raw-rate'
                            ? 'bg-[#151B2B] text-[#FF2A6D] border border-[#FF2A6D]/35'
                            : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                        }`}
                      >
                        Raw Speed
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-[#8A9BB8]">
                        <span className="inline-flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#00F0FF]" />
                          Speech Formant &amp; Limiter Boost
                        </span>
                        <span className="font-mono-tabular text-[#E6F1FF]">{clarityBoost}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={clarityBoost}
                        disabled={pitchMode === 'raw-rate'}
                        onChange={(e) => setClarityBoost(parseInt(e.target.value, 10))}
                        aria-label="Speech formant clarity boost"
                        className="studio-slider disabled:opacity-40"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={testFloatingHUD}
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Preview HUD
                      </button>
                      <button
                        type="button"
                        onClick={onOpenBridge}
                        className="flex-1 min-h-[40px] inline-flex items-center justify-center rounded-lg bg-[#FF2A6D] px-3 text-xs font-semibold text-white hover:bg-[#ff4781] transition-colors whitespace-nowrap shrink-0"
                      >
                        Use in Other Apps
                      </button>
                    </div>

                    {hudNotice && <p className="text-xs text-[#C7D4EA]">{hudNotice}</p>}
                  </div>
                </div>
              </section>
            )}

            {watchRoomOpen && (
              <Suspense fallback={null}>
                <WatchRoomPanel
                  room={watchRoom.room}
                  status={watchRoom.status}
                  isHost={watchRoom.isHost}
                  nickname={watchRoom.nickname}
                  onNicknameChange={watchRoom.setNickname}
                  error={watchRoom.error}
                  pendingInviteCode={watchRoom.pendingInviteCode}
                  currentMediaTitle={videoDetails?.title || sourceLabel}
                  canHostCurrentMedia={canHostCurrentMedia}
                  onStartRoom={(hostName) => {
                    lastRoomMediaBroadcastRef.current = watchRoomCurrentUrl;
                    return watchRoom.createRoom(
                      {
                        url: watchRoomCurrentUrl,
                        sourceType,
                        title: videoDetails?.title || sourceLabel,
                        videoId: embedVideoId || undefined,
                        thumbnailUrl: videoDetails?.thumbnailUrl || undefined,
                      },
                      hostName,
                      { isPlaying, positionSec: currentTime, speed }
                    );
                  }}
                  onLookupRoom={watchRoom.lookupRoom}
                  onJoinRoom={watchRoom.joinRoom}
                  onLeaveRoom={watchRoom.leaveRoom}
                  onCloseRoom={watchRoom.closeRoom}
                  onResync={() => {
                    const target = watchRoom.getProjectedPositionSec();
                    handleSeek(target, { fast: true });
                    if (watchRoom.room) {
                      setSpeed(Math.min(20, Math.max(0.25, watchRoom.room.playback.speed || 1)));
                      setIsPlaying(watchRoom.room.playback.isPlaying);
                    }
                  }}
                  onSuggestVideo={watchRoom.suggestVideo}
                  onApproveSuggestion={watchRoom.approveSuggestion}
                  onSkipSuggestion={watchRoom.skipSuggestion}
                  onPlayQueueItem={watchRoom.playQueueItem}
                  onRemoveQueueItem={watchRoom.removeQueueItem}
                  onDismissInvite={watchRoom.dismissPendingInvite}
                  onClosePanel={() => setWatchRoomOpen(false)}
                />
              </Suspense>
            )}

            {playerPanelsOpen.wavelength && (
              <Suspense fallback={null}>
                <WavelengthAnalyzerPanel
                  sourceLabel={videoDetails?.title || sourceLabel}
                  sourceType={sourceType}
                  mediaUrl={
                    activeMediaUrl ||
                    (sourceType === 'sample'
                      ? audioRef.current?.currentSrc || audioRef.current?.src || ''
                      : '')
                  }
                  isEmbedSource={isEmbedSource}
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  dspRef={dspRef}
                  clipAnalyserRef={audioClip.analyserRef}
                  hasCustomClip={audioClip.hasClip}
                  customClipName={audioClip.clip.fileName}
                  onSeek={handleSeek}
                  onEnsureDSP={() => {
                    const media = getActiveMedia();
                    if (media) ensureDSPConnected(media);
                  }}
                  onClose={() => togglePlayerPanel('wavelength')}
                />
              </Suspense>
            )}

            {appSettings.showChaptersPanel && playerPanelsOpen.chapters && (
              <section
                id="vx-toolbar-panel-chapters"
                aria-label="Video Chapters"
                className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <ListTree className="w-4 h-4 text-[#00F0FF] shrink-0" />
                    <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF] truncate">
                      Video Chapters
                      {visibleChapters.length > 0 && (
                        <span className="ml-1.5 font-mono-tabular text-xs font-medium text-[#8A9BB8]">
                          ({visibleChapters.length})
                        </span>
                      )}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePlayerPanel('chapters')}
                    aria-label="Close Video Chapters"
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <VideoChaptersPanel
                  embedded
                  chapters={visibleChapters}
                  isLoading={chaptersLoading}
                  isAutoGenerated={visibleChaptersAutoGenerated}
                  currentTime={currentTime}
                  duration={duration}
                  panelHeight={appSettings.chaptersPanelHeight}
                  activeLoopChapterId={activeLoopChapterId}
                  onChangePanelHeight={(height) =>
                    onUpdateAppSettings((prev) => ({ ...prev, chaptersPanelHeight: height }))
                  }
                  onSeek={handleSeek}
                  onToggleLoopChapter={handleToggleLoopChapter}
                  onAddCustomChapters={handleAddCustomChapters}
                  onAddCurrentTimeChapter={handleAddCurrentTimeChapter}
                />
              </section>
            )}
          </div>
        )}

        <FloatingMiniPlayer
          open={showMiniPlayer}
          onClose={() => setShowMiniPlayer(false)}
          onExpand={() => {
            setShowMiniPlayer(false);
            playerContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          title={videoDetails?.title || sourceLabel}
          isPlaying={isPlaying}
          isMuted={isMuted}
          speed={speed}
          currentTime={currentTime}
          duration={duration}
          controls={appSettings.pipControlIds}
          defaultCorner={appSettings.pipCornerSnap}
          onTogglePlay={() => void togglePlay()}
          onSeekDelta={(delta) => handleSeek(Math.max(0, currentTime + delta))}
          onPrevTrack={() => stepQueue(-1)}
          onNextTrack={() => stepQueue(1)}
          onToggleMute={toggleMute}
          onToggleSubtitles={() => {
            const vid = videoRef.current;
            const next = !(subtitlesEnabled || transcript.overlayEnabled);
            setSubtitlesEnabled(next);
            transcript.setOverlayEnabledValue(next);
            if (vid?.textTracks) {
              for (let i = 0; i < vid.textTracks.length; i++) {
                const tr = vid.textTracks[i];
                if (tr.kind === 'subtitles' || tr.kind === 'captions') {
                  tr.mode = next ? 'showing' : 'hidden';
                }
              }
            }
          }}
          onCycleSpeed={() => {
            const stops = [1, 1.5, 2, 3, 4];
            const idx = stops.findIndex((s) => s > speed + 0.05);
            setSpeed(idx === -1 ? stops[0] : stops[idx]);
          }}
          subtitlesActive={subtitlesEnabled || (transcript.cues.length > 0 && transcript.overlayEnabled)}
        />

        {sourceType === 'youtube' && embedVideoId && (
          <YouTubeRatingBar
            engagement={ytEngagement}
            isLoading={ytEngagementLoading}
            isSubmitting={ytRatingSubmitting}
            isSignedIn={Boolean(ytAccessToken) && !ytNeedsAuth}
            isSigningIn={ytIsSigningIn}
            error={ytEngagementError}
            onRate={handleRateYouTubeVideo}
            onSignIn={handleYouTubeSignIn}
            onRefresh={() => setYtEngagementRefreshNonce((n) => n + 1)}
          />
        )}

        <CollapsibleSection
          id="vx-speedlab-details"
          title="Video Details"
          icon={<FileText className="w-4 h-4" />}
          summary={
            visibleChapters.length > 0
              ? `${visibleChapters.length} chapters`
              : videoDetails?.channelName || undefined
          }
          defaultOpen={false}
          storageKey="velox_speedlab_details_open_v1"
          compact
          className="mt-3"
          contentClassName="p-0"
        >
          <VideoDetailsPanel
            details={videoDetails}
            isLoading={videoDetailsLoading}
            error={videoDetailsError}
            engagement={sourceType === 'youtube' ? ytEngagement : null}
            fallbackTitle={sourceLabel}
            originalUrl={originalVideoUrl}
            duration={duration}
            chapters={visibleChapters}
            onSeek={handleSeek}
          />
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-speedlab-notes"
          title="Timestamp Notes"
          icon={<StickyNote className="w-4 h-4" />}
          summary="Saved locally per video"
          defaultOpen={false}
          storageKey="velox_speedlab_notes_open_v1"
          compact
          className="mt-3"
          contentClassName="p-0"
        >
          <TimestampNotesPanel
            videoKey={activeVideoKey}
            videoTitle={videoDetails?.title || sourceLabel}
            currentTime={currentTime}
            duration={duration}
            onSeek={handleSeek}
          />
        </CollapsibleSection>

        {urlError && (
          <div className="mt-3">
            <ActionableErrorBanner
              compact
              kind={urlError.toLowerCase().includes('connection') ? 'network' : 'media'}
              error={urlError}
              onDismiss={() => setUrlError('')}
              actions={[
                ...(pendingFallbackEmbedRef.current
                  ? [
                      {
                        label: 'Use Embed Player',
                        onClick: () => {
                          setUrlError('');
                          tryActivateFallbackEmbed();
                        },
                        variant: 'primary' as const,
                      },
                    ]
                  : []),
                ...(activeOriginalUrl
                  ? [
                      {
                        label: 'Retry Link',
                        onClick: () => {
                          setUrlError('');
                          void loadVideoUrl(activeOriginalUrl);
                        },
                        variant: pendingFallbackEmbedRef.current
                          ? undefined
                          : ('primary' as const),
                      },
                    ]
                  : []),
                {
                  label: 'Play Reference Clip',
                  onClick: () => {
                    setUrlError('');
                    switchToSample();
                  },
                },
                {
                  label: 'Open Bridge',
                  onClick: onOpenBridge,
                },
              ]}
            />
          </div>
        )}

        <div className="mt-3">
          {(screenshotError || capturedShot) && (
            <div className="mt-3 rounded-lg bg-[#070910] border border-[#23304C] p-3.5 space-y-3">
              {screenshotError && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#C7D4EA]">{screenshotError}</span>
                  <div className="flex items-center gap-2">
                    {screenshotNeedsTabCapture && (
                      <button
                        type="button"
                        disabled={isCapturingTabFrame}
                        onClick={handleCaptureTabFrame}
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#00F0FF] px-3 py-1.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap disabled:opacity-60"
                      >
                        <Monitor className="w-3.5 h-3.5" />
                        {isCapturingTabFrame ? 'Capturing...' : 'Capture Tab Frame'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotError('');
                        setScreenshotNeedsTabCapture(false);
                      }}
                      className="min-h-[36px] px-2 text-[#8A9BB8] hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {capturedShot && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#E6F1FF]">
                        Captured Video Frame (PNG)
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#8A9BB8]">
                        {capturedShot.width}×{capturedShot.height} · {formatTime(capturedShot.timeSec)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadScreenshot}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-md bg-[#00F0FF] px-3 py-1.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Save PNG
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyScreenshot}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                      >
                        {screenshotCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
                            Copy Image
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCapturedShot(null)}
                        aria-label="Close screenshot preview"
                        className="min-h-[38px] px-2.5 rounded-md bg-[#151B2B] border border-[#293858] text-xs text-[#8A9BB8] hover:text-white"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                  <div className="rounded-md overflow-hidden border border-[#23304C] bg-black max-h-60 flex items-center justify-center">
                    <img
                      src={capturedShot.dataUrl}
                      alt={`Screenshot of ${capturedShot.sourceTitle}`}
                      className="max-h-60 w-auto object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {lastSkippedNotice && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#00F0FF]/40 px-3.5 py-2.5 text-xs text-[#E6F1FF]">
              <span>
                Skipped{' '}
                <strong className="text-[#00F0FF]">
                  {getSponsorCategoryMeta(lastSkippedNotice.category).label}
                </strong>{' '}
                <span className="font-mono-tabular text-[#8A9BB8]">
                  ({formatTime(lastSkippedNotice.segment[0])} → {formatTime(lastSkippedNotice.segment[1])})
                </span>
              </span>
              <button
                type="button"
                onClick={() => handleUndoSponsorSkip(lastSkippedNotice)}
                className="min-h-[36px] px-3 rounded bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
              >
                Undo Skip
              </button>
            </div>
          )}

          {(pipNotice || isPipActive) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 text-xs text-[#C7D4EA]">
              <span>
                {pipNotice ||
                  'Picture-in-Picture is active. Keep watching even while switching tabs or apps.'}
              </span>
              <div className="flex items-center gap-2">
                {pipNotice && isEmbedSource && (
                  <button
                    type="button"
                    onClick={onOpenBridge}
                    className="min-h-[36px] px-2.5 rounded bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                  >
                    Open Bridge HUD
                  </button>
                )}
                {pipNotice && (
                  <button
                    type="button"
                    onClick={() => setPipNotice('')}
                    aria-label="Dismiss Picture-in-Picture notice"
                    className="min-h-[36px] px-2 text-[#8A9BB8] hover:text-white"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}

          {showAdShieldPanel && (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setShowAdShieldPanel(false)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8A9BB8] hover:text-[#E6F1FF]"
                >
                  <X className="w-3.5 h-3.5" />
                  Hide SponsorBlock Panel
                </button>
              </div>
              <Suspense fallback={null}>
                <SponsorBlockPanel
                  config={adBlockConfig}
                  stats={adBlockStats}
                  isYouTubeSource={sourceType === 'youtube'}
                  segments={sponsorSegments}
                  isLoadingSegments={isLoadingSponsorSegments}
                  segmentsError={sponsorSegmentsError}
                  registerWatchHistory={registerWatchHistory}
                  onToggleRegisterWatchHistory={() => setRegisterWatchHistory((prev) => !prev)}
                  onUpdateConfig={setAdBlockConfig}
                  onToggleCategory={handleToggleSponsorCategory}
                  onJumpToTime={handleSeek}
                  onResetStats={() =>
                    setAdBlockStats({
                      segmentsSkipped: 0,
                      timeSavedSec: 0,
                      trackersStripped: 0,
                      adsBlocked: 0,
                    })
                  }
                  onOpenBridge={onOpenBridge}
                />
              </Suspense>
            </div>
          )}
        </div>
        </section>
      </div>

      {/* Right / Up Next & Sync Feed Rack */}
      <section className={`${tvModeActive ? 'w-full' : 'lg:col-span-5'} space-y-4`}>
        <CollapsibleSection
          id="vx-speedlab-upnext"
          title="Up Next Feed"
          icon={<Sparkles className="w-4 h-4" />}
          summary={upNextVideos.length > 0 ? `${upNextVideos.length} videos` : 'Recommendations'}
          defaultOpen={true}
          storageKey="velox_speedlab_upnext_open_v1"
          compact
          contentClassName="p-0"
        >
          <UpNextFeedPanel
            isCheckingAuth={ytCheckingAuth}
            needsAuth={ytNeedsAuth}
            isSigningIn={ytIsSigningIn}
            authError={upNextError}
            channelTitle={ytChannel?.title}
            videos={upNextVideos}
            isLoading={upNextLoading}
            feedFilter={upNextFilter}
            autoPlayUpNext={autoNext}
            animatedThumbnails={effectiveAnimatedThumbnails}
            hideAiContent={appSettings.hideAiContent}
            aiHideThreshold={appSettings.aiHideThreshold}
            hiddenAiChannels={appSettings.hiddenAiChannels}
            activeVideoId={activeYouTubeVideoId}
            onSignIn={handleYouTubeSignIn}
            onRefresh={() => setUpNextRefreshNonce((n) => n + 1)}
            onChangeFilter={setUpNextFilter}
            onToggleAutoPlay={onToggleAutoNext}
            onPlayVideo={handlePlayUpNextVideo}
            onAddToQueue={handleAddUpNextToQueue}
            onQueueAll={handleQueueAllUpNext}
            onHideChannel={handleHideChannel}
          />
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-speedlab-ytsync"
          title="YouTube Sync & Playlists"
          icon={<Youtube className="w-4 h-4" />}
          summary={
            ytChannel?.title
              ? `${ytChannel.title} · ${ytPlaylists.length} playlists`
              : 'Account & imports'
          }
          defaultOpen={false}
          storageKey="velox_speedlab_ytsync_open_v1"
          compact
          contentClassName="p-0"
        >
          <Suspense fallback={null}>
            <YouTubeSyncPanel
              activeYouTubeId={activeYouTubeVideoId}
              activeYouTubeTitle={sourceLabel}
              registerWatchHistory={registerWatchHistory}
              onToggleRegisterWatchHistory={() => setRegisterWatchHistory((prev) => !prev)}
              onImportPlaylistToQueue={(items, mode, title) => {
                if (items.length === 0) return;
                if (mode === 'replace') {
                  setQueue(items);
                  handlePlayQueueItem(items[0]);
                } else {
                  handleInsertLinks(items, sourceType === 'sample');
                }
                handleSaveCollection(`YouTube · ${title}`, items);
              }}
              isCheckingAuth={ytCheckingAuth}
              needsAuth={ytNeedsAuth}
              accessToken={ytAccessToken}
              isSigningIn={ytIsSigningIn}
              channel={ytChannel}
              playlists={ytPlaylists}
              isLoadingAccount={ytLoadingAccount}
              parentAuthError={ytAuthError}
              onSignIn={handleYouTubeSignIn}
              onSignOut={handleYouTubeSignOut}
              onRefreshAccount={() => ytAccessToken && void loadYouTubeAccount(ytAccessToken)}
              onSessionExpired={handleYouTubeSessionExpired}
              onPlaylistCreated={handlePlaylistCreated}
            />
          </Suspense>
        </CollapsibleSection>
      </section>
      </div>

      {castModalOpen && (
        <Suspense fallback={null}>
          <CastToTvModal
            isOpen={castModalOpen}
            onClose={() => setCastModalOpen(false)}
            sourceType={castSourceType}
            sourceLabel={sourceLabel}
            embedVideoId={embedVideoId}
            activeMediaUrl={activeMediaUrl}
            activeOriginalUrl={activeOriginalUrl}
            currentTime={currentTime}
            speed={speed}
            videoElement={videoRef.current}
            tvModeActive={tvModeActive}
            onToggleTvMode={() => setTvModeActive((prev) => !prev)}
          />
        </Suspense>
      )}

      {shareModalOpen && (
        <Suspense fallback={null}>
          <ShareVideoModal
            isOpen={shareModalOpen}
            initialTab={shareModalTab}
            onClose={() => setShareModalOpen(false)}
            sourceType={castSourceType}
            sourceLabel={videoDetails?.title || sourceLabel}
            embedVideoId={embedVideoId}
            activeMediaUrl={activeMediaUrl}
            activeOriginalUrl={activeOriginalUrl}
            currentTime={currentTime}
            duration={duration}
            speed={speed}
            audioOnlyMode={appSettings.audioOnlyMode}
            monoAudioEnabled={appSettings.monoAudioEnabled}
            loudnessNormalizeEnabled={appSettings.loudnessNormalizeEnabled}
            details={videoDetails}
            inbox={shareInbox}
            onSaveToInbox={(bundle) =>
              setShareInbox((prev) => [bundle, ...prev.filter((i) => i.id !== bundle.id)].slice(0, 40))
            }
            onAddPendingLocal={(bundle) =>
              setShareInbox((prev) =>
                [
                  { ...bundle, approvalStatus: 'pending' as const },
                  ...prev.filter((i) => i.id !== bundle.id),
                ].slice(0, 40)
              )
            }
            onAcceptLocalPending={handleAcceptLocalPending}
            onDeclineLocalPending={handleDeclineLocalPending}
            onDeleteFromInbox={(id) => setShareInbox((prev) => prev.filter((i) => i.id !== id))}
            onPlayBundle={(bundle) => {
              void handlePlaySharedBundle(bundle);
            }}
            authUser={authUser}
            senderDisplayName={senderDisplayName}
            onSignIn={onSignIn}
            cloudIncomingShares={cloudIncomingShares}
            cloudSentShares={cloudSentShares}
            onAcceptCloudShare={handleAcceptCloudShare}
            onDeclineCloudShare={handleDeclineCloudShare}
            onDeleteCloudShare={handleDeleteCloudShare}
            onOpenWatchRoom={() => setWatchRoomOpen(true)}
            watchRoomCode={watchRoom.room?.code}
          />
        </Suspense>
      )}
    </div>
  );
};
