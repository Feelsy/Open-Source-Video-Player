import {
  BackgroundTabThrottleMode,
  BufferingPresetId,
  ExtensionStoreKind,
  PipControlId,
  PipCornerSnap,
  TrustedExtensionEntry,
  VeloxAppSettings,
  VideoAspectCropId,
  VideoClarityPreset,
  VideoQualityTier,
} from '../types';
import { DEFAULT_KEYBOARD_SHORTCUTS } from './keyboardShortcuts';
import {
  isSafeHttpUrl,
  safeJsonParse,
  sanitizePlainText,
  VeloxSettingsSchema,
} from './runtimeValidation';

export const VELOX_SETTINGS_STORAGE_KEY = 'velox_app_settings';

const VALID_BUFFER_PRESETS = new Set<BufferingPresetId>([
  'low-data',
  'balanced',
  'smooth-20x',
  'max-preload',
]);

const VALID_SAVER_QUALITIES = new Set<VideoQualityTier>(['144', '240', '360', '480']);
const VALID_CLARITY_PRESETS = new Set<VideoClarityPreset>([
  'standard',
  'crisp',
  'brighten',
  'cinema',
]);
const VALID_ASPECT_CROPS = new Set<VideoAspectCropId>([
  'none',
  '16:9',
  '4:3',
  '21:9',
  '1:1',
  '9:16',
]);

export const ALLOWED_EXTENSION_STORE_HOSTS = new Set<string>([
  'chromewebstore.google.com',
  'chrome.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
  'addons.opera.com',
  'greasyfork.org',
  'openuserjs.org',
  'github.com',
]);

export function validateExtensionStoreUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!isSafeHttpUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_EXTENSION_STORE_HOSTS.has(host)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const VALID_EXTENSION_STORES = new Set<ExtensionStoreKind>([
  'chrome',
  'edge',
  'firefox',
  'userscript',
]);

const VALID_BG_THROTTLE_MODES = new Set<BackgroundTabThrottleMode>([
  'drop-video',
  'pause-all',
  'off',
]);

const VALID_PIP_CONTROLS = new Set<PipControlId>([
  'play-pause',
  'rewind-10',
  'forward-10',
  'prev-track',
  'next-track',
  'mute',
  'subtitles',
  'speed-cycle',
]);

const VALID_PIP_CORNERS = new Set<PipCornerSnap>([
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
]);

export const DEFAULT_PIP_CONTROLS: PipControlId[] = [
  'rewind-10',
  'play-pause',
  'forward-10',
  'next-track',
];

export const DEFAULT_VELOX_SETTINGS: VeloxAppSettings = {
  animatedThumbnails: true,
  scrubberPreviewsEnabled: true,
  linkPreviewsEnabled: true,
  autoLoadYouTubeChapters: true,
  showChaptersPanel: true,
  chaptersPanelHeight: 260,
  hideAiContent: false,
  aiHideThreshold: 45,
  hiddenAiChannels: [],
  dataSaverEnabled: false,
  dataSaverMaxQuality: '360',
  bufferingPreset: 'balanced',
  keyboardShortcutsEnabled: true,
  keyboardShortcuts: { ...DEFAULT_KEYBOARD_SHORTCUTS },
  strictHttpsOnly: false,
  skipStepSeconds: 10,
  autoResumePlayback: true,
  audioOnlyMode: false,
  monoAudioEnabled: false,
  loudnessNormalizeEnabled: false,
  showYouTubeEndScreens: true,
  showEndScreenRecommendations: true,
  hideEndScreenRecommendations: false,
  showUpNextBeforeEnd: false,
  autoplayCountdownSec: 8,
  controlsAutoHideSec: 3,
  videoClarityPreset: 'standard',
  videoBrightness: 100,
  videoContrast: 100,
  theaterModeEnabled: false,
  videoSaturation: 100,
  videoGamma: 1,
  videoAspectCrop: 'none',
  repeatVideoEnabled: false,
  frameStepFps: 30,
  pluginChromiumEnabled: true,
  pluginFirefoxAmoEnabled: true,
  pluginUserscriptBridgeEnabled: true,
  trustedExtensions: [],
  backgroundTabThrottleEnabled: true,
  backgroundTabMode: 'drop-video',
  ambilightEnabled: false,
  ambilightBlurPx: 48,
  ambilightBrightness: 110,
  ambilightSaturation: 165,
  pipControlIds: [...DEFAULT_PIP_CONTROLS],
  pipCornerSnap: 'bottom-right',
  lowLatencyLiveEnabled: true,
  lowLatencyTargetSec: 2,
  dynamicThreadScalingEnabled: true,
  maxWorkerThreadsCap: 0,
};

export function loadVeloxSettings(): VeloxAppSettings {
  try {
    const raw = localStorage.getItem(VELOX_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_VELOX_SETTINGS;
    const parsed = safeJsonParse(raw, VeloxSettingsSchema);
    if (!parsed) return DEFAULT_VELOX_SETTINGS;
    return {
      animatedThumbnails:
        typeof parsed.animatedThumbnails === 'boolean'
          ? parsed.animatedThumbnails
          : DEFAULT_VELOX_SETTINGS.animatedThumbnails,
      scrubberPreviewsEnabled:
        typeof parsed.scrubberPreviewsEnabled === 'boolean'
          ? parsed.scrubberPreviewsEnabled
          : DEFAULT_VELOX_SETTINGS.scrubberPreviewsEnabled,
      linkPreviewsEnabled:
        typeof parsed.linkPreviewsEnabled === 'boolean'
          ? parsed.linkPreviewsEnabled
          : DEFAULT_VELOX_SETTINGS.linkPreviewsEnabled,
      autoLoadYouTubeChapters:
        typeof parsed.autoLoadYouTubeChapters === 'boolean'
          ? parsed.autoLoadYouTubeChapters
          : DEFAULT_VELOX_SETTINGS.autoLoadYouTubeChapters,
      showChaptersPanel:
        typeof parsed.showChaptersPanel === 'boolean'
          ? parsed.showChaptersPanel
          : DEFAULT_VELOX_SETTINGS.showChaptersPanel,
      chaptersPanelHeight:
        typeof parsed.chaptersPanelHeight === 'number' && Number.isFinite(parsed.chaptersPanelHeight)
          ? Math.max(150, Math.min(560, parsed.chaptersPanelHeight))
          : DEFAULT_VELOX_SETTINGS.chaptersPanelHeight,
      hideAiContent:
        typeof parsed.hideAiContent === 'boolean'
          ? parsed.hideAiContent
          : DEFAULT_VELOX_SETTINGS.hideAiContent,
      aiHideThreshold:
        typeof parsed.aiHideThreshold === 'number' && Number.isFinite(parsed.aiHideThreshold)
          ? Math.max(20, Math.min(90, Math.round(parsed.aiHideThreshold)))
          : DEFAULT_VELOX_SETTINGS.aiHideThreshold,
      hiddenAiChannels: Array.isArray(parsed.hiddenAiChannels)
        ? parsed.hiddenAiChannels
            .map((c) => sanitizePlainText(c, 120))
            .filter((c) => c.length > 0)
        : DEFAULT_VELOX_SETTINGS.hiddenAiChannels,
      dataSaverEnabled:
        typeof parsed.dataSaverEnabled === 'boolean'
          ? parsed.dataSaverEnabled
          : DEFAULT_VELOX_SETTINGS.dataSaverEnabled,
      dataSaverMaxQuality:
        parsed.dataSaverMaxQuality && VALID_SAVER_QUALITIES.has(parsed.dataSaverMaxQuality)
          ? parsed.dataSaverMaxQuality
          : DEFAULT_VELOX_SETTINGS.dataSaverMaxQuality,
      bufferingPreset:
        parsed.bufferingPreset && VALID_BUFFER_PRESETS.has(parsed.bufferingPreset)
          ? parsed.bufferingPreset
          : DEFAULT_VELOX_SETTINGS.bufferingPreset,
      keyboardShortcutsEnabled:
        typeof parsed.keyboardShortcutsEnabled === 'boolean'
          ? parsed.keyboardShortcutsEnabled
          : DEFAULT_VELOX_SETTINGS.keyboardShortcutsEnabled,
      keyboardShortcuts: {
        ...DEFAULT_KEYBOARD_SHORTCUTS,
        ...(parsed.keyboardShortcuts && typeof parsed.keyboardShortcuts === 'object'
          ? parsed.keyboardShortcuts
          : {}),
      },
      strictHttpsOnly:
        typeof parsed.strictHttpsOnly === 'boolean'
          ? parsed.strictHttpsOnly
          : DEFAULT_VELOX_SETTINGS.strictHttpsOnly,
      skipStepSeconds: parsed.skipStepSeconds === 5 ? 5 : 10,
      autoResumePlayback:
        typeof parsed.autoResumePlayback === 'boolean'
          ? parsed.autoResumePlayback
          : DEFAULT_VELOX_SETTINGS.autoResumePlayback,
      audioOnlyMode:
        typeof parsed.audioOnlyMode === 'boolean'
          ? parsed.audioOnlyMode
          : DEFAULT_VELOX_SETTINGS.audioOnlyMode,
      monoAudioEnabled:
        typeof parsed.monoAudioEnabled === 'boolean'
          ? parsed.monoAudioEnabled
          : DEFAULT_VELOX_SETTINGS.monoAudioEnabled,
      loudnessNormalizeEnabled:
        typeof parsed.loudnessNormalizeEnabled === 'boolean'
          ? parsed.loudnessNormalizeEnabled
          : DEFAULT_VELOX_SETTINGS.loudnessNormalizeEnabled,
      showYouTubeEndScreens:
        typeof parsed.showYouTubeEndScreens === 'boolean'
          ? parsed.showYouTubeEndScreens
          : DEFAULT_VELOX_SETTINGS.showYouTubeEndScreens,
      showEndScreenRecommendations:
        typeof parsed.showEndScreenRecommendations === 'boolean'
          ? parsed.showEndScreenRecommendations
          : DEFAULT_VELOX_SETTINGS.showEndScreenRecommendations,
      hideEndScreenRecommendations:
        typeof parsed.hideEndScreenRecommendations === 'boolean'
          ? parsed.hideEndScreenRecommendations
          : DEFAULT_VELOX_SETTINGS.hideEndScreenRecommendations,
      showUpNextBeforeEnd:
        typeof parsed.showUpNextBeforeEnd === 'boolean'
          ? parsed.showUpNextBeforeEnd
          : DEFAULT_VELOX_SETTINGS.showUpNextBeforeEnd,
      autoplayCountdownSec:
        typeof parsed.autoplayCountdownSec === 'number' && Number.isFinite(parsed.autoplayCountdownSec)
          ? Math.max(3, Math.min(15, Math.round(parsed.autoplayCountdownSec)))
          : DEFAULT_VELOX_SETTINGS.autoplayCountdownSec,
      controlsAutoHideSec:
        parsed.controlsAutoHideSec === 0 ||
        parsed.controlsAutoHideSec === 2 ||
        parsed.controlsAutoHideSec === 3 ||
        parsed.controlsAutoHideSec === 5
          ? parsed.controlsAutoHideSec
          : DEFAULT_VELOX_SETTINGS.controlsAutoHideSec,
      videoClarityPreset:
        parsed.videoClarityPreset && VALID_CLARITY_PRESETS.has(parsed.videoClarityPreset)
          ? parsed.videoClarityPreset
          : DEFAULT_VELOX_SETTINGS.videoClarityPreset,
      videoBrightness:
        typeof parsed.videoBrightness === 'number' && Number.isFinite(parsed.videoBrightness)
          ? Math.max(70, Math.min(140, Math.round(parsed.videoBrightness)))
          : DEFAULT_VELOX_SETTINGS.videoBrightness,
      videoContrast:
        typeof parsed.videoContrast === 'number' && Number.isFinite(parsed.videoContrast)
          ? Math.max(70, Math.min(140, Math.round(parsed.videoContrast)))
          : DEFAULT_VELOX_SETTINGS.videoContrast,
      theaterModeEnabled:
        typeof parsed.theaterModeEnabled === 'boolean'
          ? parsed.theaterModeEnabled
          : DEFAULT_VELOX_SETTINGS.theaterModeEnabled,
      videoSaturation:
        typeof parsed.videoSaturation === 'number' && Number.isFinite(parsed.videoSaturation)
          ? Math.max(0, Math.min(200, Math.round(parsed.videoSaturation)))
          : DEFAULT_VELOX_SETTINGS.videoSaturation,
      videoGamma:
        typeof parsed.videoGamma === 'number' && Number.isFinite(parsed.videoGamma)
          ? Math.max(0.5, Math.min(2.2, Math.round(parsed.videoGamma * 100) / 100))
          : DEFAULT_VELOX_SETTINGS.videoGamma,
      videoAspectCrop:
        parsed.videoAspectCrop && VALID_ASPECT_CROPS.has(parsed.videoAspectCrop)
          ? parsed.videoAspectCrop
          : DEFAULT_VELOX_SETTINGS.videoAspectCrop,
      repeatVideoEnabled:
        typeof parsed.repeatVideoEnabled === 'boolean'
          ? parsed.repeatVideoEnabled
          : DEFAULT_VELOX_SETTINGS.repeatVideoEnabled,
      frameStepFps:
        parsed.frameStepFps === 24 || parsed.frameStepFps === 30 || parsed.frameStepFps === 60
          ? parsed.frameStepFps
          : DEFAULT_VELOX_SETTINGS.frameStepFps,
      pluginChromiumEnabled:
        typeof parsed.pluginChromiumEnabled === 'boolean'
          ? parsed.pluginChromiumEnabled
          : DEFAULT_VELOX_SETTINGS.pluginChromiumEnabled,
      pluginFirefoxAmoEnabled:
        typeof parsed.pluginFirefoxAmoEnabled === 'boolean'
          ? parsed.pluginFirefoxAmoEnabled
          : DEFAULT_VELOX_SETTINGS.pluginFirefoxAmoEnabled,
      pluginUserscriptBridgeEnabled:
        typeof parsed.pluginUserscriptBridgeEnabled === 'boolean'
          ? parsed.pluginUserscriptBridgeEnabled
          : DEFAULT_VELOX_SETTINGS.pluginUserscriptBridgeEnabled,
      trustedExtensions: Array.isArray(parsed.trustedExtensions)
        ? parsed.trustedExtensions
            .map((ext): TrustedExtensionEntry | null => {
              const safeUrl = validateExtensionStoreUrl(ext.url);
              const safeName = sanitizePlainText(ext.name, 120);
              const safeId = sanitizePlainText(ext.id, 120);
              if (!safeUrl || !safeName || !safeId || !VALID_EXTENSION_STORES.has(ext.store)) {
                return null;
              }
              return {
                id: safeId,
                name: safeName,
                store: ext.store,
                url: safeUrl,
                enabled: Boolean(ext.enabled),
              };
            })
            .filter((item): item is TrustedExtensionEntry => item !== null)
        : DEFAULT_VELOX_SETTINGS.trustedExtensions,
      backgroundTabThrottleEnabled:
        typeof parsed.backgroundTabThrottleEnabled === 'boolean'
          ? parsed.backgroundTabThrottleEnabled
          : DEFAULT_VELOX_SETTINGS.backgroundTabThrottleEnabled,
      backgroundTabMode:
        parsed.backgroundTabMode && VALID_BG_THROTTLE_MODES.has(parsed.backgroundTabMode)
          ? parsed.backgroundTabMode
          : DEFAULT_VELOX_SETTINGS.backgroundTabMode,
      ambilightEnabled:
        typeof parsed.ambilightEnabled === 'boolean'
          ? parsed.ambilightEnabled
          : DEFAULT_VELOX_SETTINGS.ambilightEnabled,
      ambilightBlurPx:
        typeof parsed.ambilightBlurPx === 'number' && Number.isFinite(parsed.ambilightBlurPx)
          ? Math.max(12, Math.min(96, Math.round(parsed.ambilightBlurPx)))
          : DEFAULT_VELOX_SETTINGS.ambilightBlurPx,
      ambilightBrightness:
        typeof parsed.ambilightBrightness === 'number' && Number.isFinite(parsed.ambilightBrightness)
          ? Math.max(40, Math.min(180, Math.round(parsed.ambilightBrightness)))
          : DEFAULT_VELOX_SETTINGS.ambilightBrightness,
      ambilightSaturation:
        typeof parsed.ambilightSaturation === 'number' && Number.isFinite(parsed.ambilightSaturation)
          ? Math.max(50, Math.min(250, Math.round(parsed.ambilightSaturation)))
          : DEFAULT_VELOX_SETTINGS.ambilightSaturation,
      pipControlIds: (() => {
        if (!Array.isArray(parsed.pipControlIds)) return [...DEFAULT_PIP_CONTROLS];
        const unique = Array.from(
          new Set(parsed.pipControlIds.filter((id): id is PipControlId => VALID_PIP_CONTROLS.has(id)))
        ).slice(0, 4);
        return unique.length >= 2 ? unique : [...DEFAULT_PIP_CONTROLS];
      })(),
      pipCornerSnap:
        parsed.pipCornerSnap && VALID_PIP_CORNERS.has(parsed.pipCornerSnap)
          ? parsed.pipCornerSnap
          : DEFAULT_VELOX_SETTINGS.pipCornerSnap,
      lowLatencyLiveEnabled:
        typeof parsed.lowLatencyLiveEnabled === 'boolean'
          ? parsed.lowLatencyLiveEnabled
          : DEFAULT_VELOX_SETTINGS.lowLatencyLiveEnabled,
      lowLatencyTargetSec:
        typeof parsed.lowLatencyTargetSec === 'number' && Number.isFinite(parsed.lowLatencyTargetSec)
          ? Math.max(1, Math.min(3, Math.round(parsed.lowLatencyTargetSec * 10) / 10))
          : DEFAULT_VELOX_SETTINGS.lowLatencyTargetSec,
      dynamicThreadScalingEnabled:
        typeof parsed.dynamicThreadScalingEnabled === 'boolean'
          ? parsed.dynamicThreadScalingEnabled
          : DEFAULT_VELOX_SETTINGS.dynamicThreadScalingEnabled,
      maxWorkerThreadsCap:
        typeof parsed.maxWorkerThreadsCap === 'number' && Number.isFinite(parsed.maxWorkerThreadsCap)
          ? Math.max(0, Math.min(16, Math.round(parsed.maxWorkerThreadsCap)))
          : DEFAULT_VELOX_SETTINGS.maxWorkerThreadsCap,
    };
  } catch {
    return DEFAULT_VELOX_SETTINGS;
  }
}

export function saveVeloxSettings(settings: VeloxAppSettings): void {
  try {
    localStorage.setItem(VELOX_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
