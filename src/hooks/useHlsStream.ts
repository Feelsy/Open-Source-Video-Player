import { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import {
  AdBlockConfig,
  BufferingPresetId,
  VideoQualityTier,
} from '../types';
import { getHlsBufferSettings } from '../utils/bufferingPresets';
import { createAdFilteringHlsLoader } from '../utils/adBlocker';
import {
  findClosestHlsLevelIndex,
  formatHeightLabel,
  VIDEO_QUALITY_OPTIONS,
} from '../utils/videoQuality';
import { DEFAULT_DVR_RANGE, DvrRangeState } from '../utils/platformCompat';
import {
  BatterySnapshot,
  computeThreadPoolPlan,
} from '../utils/threadPoolScaler';

export interface UseHlsStreamParams {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  hlsRef: React.MutableRefObject<Hls | null>;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  activeMediaUrl: string;
  proxyAudioEnabled: boolean;
  bufferingPreset: BufferingPresetId;
  dataSaverEnabled: boolean;
  lowLatencyLiveEnabled: boolean;
  lowLatencyTargetSec: number;
  dynamicThreadScalingEnabled: boolean;
  maxWorkerThreadsCap: number;
  nativeDimensions: { width: number; height: number } | null;
  batterySnapshot: BatterySnapshot;
  isTabThrottled: boolean;
  adBlockConfig: AdBlockConfig;
  effectiveVideoQuality: VideoQualityTier;
  videoQualityRef: React.MutableRefObject<VideoQualityTier>;
  syncBufferedFromMedia: (media: HTMLMediaElement) => void;
  setActiveQualityLabel: React.Dispatch<React.SetStateAction<string>>;
  setAvailableQualityLabels: React.Dispatch<React.SetStateAction<string[]>>;
  setNativeDimensions: React.Dispatch<
    React.SetStateAction<{ width: number; height: number } | null>
  >;
  setIsBuffering: React.Dispatch<React.SetStateAction<boolean>>;
  setBufferedRanges: React.Dispatch<
    React.SetStateAction<Array<{ start: number; end: number }>>
  >;
  setDvrRange: React.Dispatch<React.SetStateAction<DvrRangeState>>;
  setUrlError: React.Dispatch<React.SetStateAction<string>>;
  onAdsBlocked: (count: number) => void;
  onFatalError?: () => boolean;
}

export function useHlsStream(params: UseHlsStreamParams): void {
  const {
    videoRef,
    hlsRef,
    sourceType,
    activeMediaUrl,
    proxyAudioEnabled,
    bufferingPreset,
    dataSaverEnabled,
    lowLatencyLiveEnabled,
    lowLatencyTargetSec,
    dynamicThreadScalingEnabled,
    maxWorkerThreadsCap,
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
    onAdsBlocked,
    onFatalError,
  } = params;

  const hlsRecoveryCountRef = useRef<{ network: number; media: number }>({
    network: 0,
    media: 0,
  });
  const onAdsBlockedRef = useRef(onAdsBlocked);
  onAdsBlockedRef.current = onAdsBlocked;
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;

  // Keep latest config refs without tearing down active HLS sessions
  const liveCfgRef = useRef({
    bufferingPreset,
    dataSaverEnabled,
    lowLatencyLiveEnabled,
    lowLatencyTargetSec,
    dynamicThreadScalingEnabled,
    maxWorkerThreadsCap,
    nativeDimensions,
    batterySnapshot,
    isTabThrottled,
    adBlockConfig,
  });
  liveCfgRef.current = {
    bufferingPreset,
    dataSaverEnabled,
    lowLatencyLiveEnabled,
    lowLatencyTargetSec,
    dynamicThreadScalingEnabled,
    maxWorkerThreadsCap,
    nativeDimensions,
    batterySnapshot,
    isTabThrottled,
    adBlockConfig,
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setActiveQualityLabel('');
    setAvailableQualityLabels([]);
    setNativeDimensions(null);
    setIsBuffering(false);
    setUrlError('');
    hlsRecoveryCountRef.current = { network: 0, media: 0 };

    if (sourceType === 'hls' && activeMediaUrl) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeMediaUrl;
        return;
      }
      if (!Hls.isSupported()) {
        setUrlError('HLS playback is not supported in this browser.');
        return;
      }

      const cfg = liveCfgRef.current;
      const useAdFilter = cfg.adBlockConfig.blockVideoAds && cfg.adBlockConfig.filterHlsAds;
      const hlsBuffer = getHlsBufferSettings(cfg.bufferingPreset, cfg.dataSaverEnabled);
      const llEnabled = cfg.lowLatencyLiveEnabled;
      const llTarget = Math.max(1, Math.min(3, cfg.lowLatencyTargetSec || 2));
      const activePlan = computeThreadPoolPlan({
        enabled: cfg.dynamicThreadScalingEnabled,
        userMaxCap: cfg.maxWorkerThreadsCap,
        width: cfg.nativeDimensions?.width || 0,
        height: cfg.nativeDimensions?.height || 0,
        bitrateBps: 0,
        battery: cfg.batterySnapshot,
        tabHidden: cfg.isTabThrottled,
      });

      const hls = new Hls({
        enableWorker: activePlan.enableWorkerPool,
        capLevelToPlayerSize: true,
        progressive: llEnabled,
        lowLatencyMode: llEnabled,
        // Cap back-buffer so long or high-speed sessions stay light on memory
        backBufferLength: llEnabled ? 12 : cfg.dataSaverEnabled ? 20 : 45,
        liveSyncDuration: llEnabled ? llTarget : undefined,
        liveMaxLatencyDuration: llEnabled ? llTarget + 2.5 : undefined,
        liveSyncDurationCount: llEnabled ? 2 : 3,
        liveMaxLatencyDurationCount: llEnabled ? 5 : 10,
        maxLiveSyncPlaybackRate: llEnabled ? 1.15 : 1.0,
        // Faster ABR startup and resilient exponential retry backoff
        abrEwmaDefaultEstimate: cfg.dataSaverEnabled ? 400_000 : 1_800_000,
        nudgeMaxRetry: 5,
        fragLoadingMaxRetry: 5,
        fragLoadingRetryDelay: 350,
        fragLoadingMaxRetryTimeout: 6000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 450,
        levelLoadingMaxRetry: 4,
        fragLoadingTimeOut: llEnabled ? 9000 : 15000,
        manifestLoadingTimeOut: llEnabled ? 8000 : 12000,
        maxBufferLength: hlsBuffer.maxBufferLength,
        maxMaxBufferLength: hlsBuffer.maxMaxBufferLength,
        maxBufferSize: hlsBuffer.maxBufferSize,
        startFragPrefetch: hlsBuffer.startFragPrefetch,
        startLevel: hlsBuffer.startLevel,
        ...(useAdFilter
          ? {
              loader: createAdFilteringHlsLoader((count) => {
                onAdsBlockedRef.current(count);
              }),
            }
          : {}),
      });

      let retryTimer: number | null = null;
      hls.loadSource(activeMediaUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        hlsRecoveryCountRef.current = { network: 0, media: 0 };
        setUrlError('');
        const uniqueHeights = Array.from(
          new Set(
            data.levels
              .map((lvl) => lvl.height || 0)
              .filter((h) => h > 0)
              .sort((a, b) => a - b)
          )
        );
        setAvailableQualityLabels(uniqueHeights.map((h) => formatHeightLabel(h)));

        const desired = VIDEO_QUALITY_OPTIONS.find((o) => o.id === videoQualityRef.current);
        if (desired && desired.height !== null) {
          const idx = findClosestHlsLevelIndex(data.levels, desired.height);
          if (idx !== -1) {
            hls.currentLevel = idx;
            const matchedH = data.levels[idx]?.height;
            if (matchedH) setActiveQualityLabel(formatHeightLabel(matchedH));
          }
        } else {
          hls.currentLevel = -1;
        }
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_ev, data) => {
        const h = hls.levels?.[data.level]?.height;
        if (h) setActiveQualityLabel(formatHeightLabel(h));
      });

      hls.on(Hls.Events.BUFFER_APPENDED, () => {
        syncBufferedFromMedia(video);
      });

      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        syncBufferedFromMedia(video);
        setIsBuffering(false);
      });

      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (!data.fatal) return;
        if (
          data.type === Hls.ErrorTypes.NETWORK_ERROR &&
          hlsRecoveryCountRef.current.network < 4
        ) {
          hlsRecoveryCountRef.current.network += 1;
          setIsBuffering(true);
          const delayMs = 200 * Math.pow(2, hlsRecoveryCountRef.current.network - 1);
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (hlsRef.current === hls) hls.startLoad();
          }, Math.min(delayMs, 2400));
          return;
        }
        if (
          data.type === Hls.ErrorTypes.MEDIA_ERROR &&
          hlsRecoveryCountRef.current.media < 3
        ) {
          hlsRecoveryCountRef.current.media += 1;
          setIsBuffering(true);
          if (hlsRecoveryCountRef.current.media === 2) {
            hls.swapAudioCodec();
          }
          hls.recoverMediaError();
          return;
        }
        setIsBuffering(false);
        if (onFatalErrorRef.current?.()) {
          return;
        }
        setUrlError('Unable to stream that HLS playlist directly due to remote restrictions.');
      });

      hlsRef.current = hls;

      return () => {
        if (retryTimer !== null) window.clearTimeout(retryTimer);
        if (hlsRef.current === hls) {
          hls.destroy();
          hlsRef.current = null;
        }
      };
    }

    if ((sourceType === 'url' || sourceType === 'file') && activeMediaUrl) {
      video.src =
        sourceType === 'url' && proxyAudioEnabled
          ? `/api/proxy-stream?url=${encodeURIComponent(activeMediaUrl)}`
          : activeMediaUrl;
      return;
    }

    video.removeAttribute('src');
    video.load();
    setBufferedRanges([]);
    setDvrRange(DEFAULT_DVR_RANGE);
  }, [
    sourceType,
    activeMediaUrl,
    proxyAudioEnabled,
    syncBufferedFromMedia,
    videoRef,
    hlsRef,
    videoQualityRef,
    setActiveQualityLabel,
    setAvailableQualityLabels,
    setNativeDimensions,
    setIsBuffering,
    setBufferedRanges,
    setDvrRange,
    setUrlError,
  ]);

  // Dynamically apply quality tier, buffering depth, and low-latency mode without recreating HLS
  useEffect(() => {
    const hls = hlsRef.current;
    if (sourceType !== 'hls' || !hls) return;

    const hlsBuffer = getHlsBufferSettings(bufferingPreset, dataSaverEnabled);
    hls.config.maxBufferLength = hlsBuffer.maxBufferLength;
    hls.config.maxMaxBufferLength = hlsBuffer.maxMaxBufferLength;
    hls.config.maxBufferSize = hlsBuffer.maxBufferSize;
    hls.config.startFragPrefetch = hlsBuffer.startFragPrefetch;
    hls.config.backBufferLength = lowLatencyLiveEnabled
      ? 12
      : dataSaverEnabled
        ? 20
        : 45;
    hls.config.lowLatencyMode = lowLatencyLiveEnabled;
    if (lowLatencyLiveEnabled) {
      const target = Math.max(1, Math.min(3, lowLatencyTargetSec || 2));
      hls.config.liveSyncDuration = target;
      hls.config.liveMaxLatencyDuration = target + 2.5;
      hls.config.maxLiveSyncPlaybackRate = 1.15;
    }

    if (!hls.levels || hls.levels.length === 0) return;
    const opt = VIDEO_QUALITY_OPTIONS.find((o) => o.id === effectiveVideoQuality);
    if (!opt || opt.height === null) {
      hls.currentLevel = -1;
      return;
    }
    const idx = findClosestHlsLevelIndex(hls.levels, opt.height);
    if (idx !== -1) {
      hls.currentLevel = idx;
      const h = hls.levels[idx]?.height;
      if (h) setActiveQualityLabel(formatHeightLabel(h));
    }
  }, [
    sourceType,
    hlsRef,
    effectiveVideoQuality,
    bufferingPreset,
    dataSaverEnabled,
    lowLatencyLiveEnabled,
    lowLatencyTargetSec,
    setActiveQualityLabel,
  ]);
}
