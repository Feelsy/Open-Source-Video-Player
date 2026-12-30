import { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import {
  AdBlockConfig,
  BufferingPresetId,
  RecoveryLadderStep,
  VideoQualityTier,
} from '../types';
import { createAdFilteringHlsLoader } from '../utils/adBlocker';
import { computeAutoBufferPlan } from '../utils/autoBufferController';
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
import { requestHlsRelayUrl, requestProxiedStreamUrl } from '../utils/mediaAuthClient';
import {
  getInitialAbrEstimateBps,
  getSiteQualityRecord,
  recordSiteQualityObservation,
} from '../utils/siteQualityMemory';

export interface UseHlsStreamParams {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  hlsRef: React.MutableRefObject<Hls | null>;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  activeMediaUrl: string;
  proxyAudioEnabled: boolean;
  bufferingPreset: BufferingPresetId;
  autoBufferControlEnabled?: boolean;
  playbackSpeed?: number;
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
  onRecoveryStep?: (step: RecoveryLadderStep, detail: string) => void;
  onQualitySwitch?: (label: string) => void;
  onBandwidthSample?: (bps: number) => void;
}

export function useHlsStream(params: UseHlsStreamParams): void {
  const {
    videoRef,
    hlsRef,
    sourceType,
    activeMediaUrl,
    proxyAudioEnabled,
    bufferingPreset,
    autoBufferControlEnabled = true,
    playbackSpeed = 1,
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
    onRecoveryStep,
    onQualitySwitch,
    onBandwidthSample,
  } = params;

  const ladderRef = useRef<{
    segmentRetries: number;
    stepDownDone: boolean;
    relayAttempted: boolean;
    mediaRetries: number;
    stallCount: number;
    lastBitrateBps: number;
  }>({
    segmentRetries: 0,
    stepDownDone: false,
    relayAttempted: false,
    mediaRetries: 0,
    stallCount: 0,
    lastBitrateBps: 0,
  });

  const onAdsBlockedRef = useRef(onAdsBlocked);
  onAdsBlockedRef.current = onAdsBlocked;
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;
  const onRecoveryStepRef = useRef(onRecoveryStep);
  onRecoveryStepRef.current = onRecoveryStep;
  const onQualitySwitchRef = useRef(onQualitySwitch);
  onQualitySwitchRef.current = onQualitySwitch;
  const onBandwidthSampleRef = useRef(onBandwidthSample);
  onBandwidthSampleRef.current = onBandwidthSample;

  // Keep latest config refs without tearing down active HLS sessions
  const liveCfgRef = useRef({
    bufferingPreset,
    autoBufferControlEnabled,
    playbackSpeed,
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
    autoBufferControlEnabled,
    playbackSpeed,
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
    ladderRef.current = {
      segmentRetries: 0,
      stepDownDone: false,
      relayAttempted: false,
      mediaRetries: 0,
      stallCount: 0,
      lastBitrateBps: 0,
    };

    if (sourceType === 'hls' && activeMediaUrl) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeMediaUrl;
        return;
      }
      if (!Hls.isSupported()) {
        setUrlError('HLS playback is not supported in this browser.');
        return;
      }

      let disposed = false;
      let retryTimer: number | null = null;
      const originalSourceUrl = activeMediaUrl;

      const mountHlsInstance = (targetSourceUrl: string, viaRelay: boolean) => {
        if (disposed) return;
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }

        const cfg = liveCfgRef.current;
        const useAdFilter =
          !viaRelay && cfg.adBlockConfig.blockVideoAds && cfg.adBlockConfig.filterHlsAds;

        const initialEstimate = getInitialAbrEstimateBps({
          url: originalSourceUrl,
          dataSaverEnabled: cfg.dataSaverEnabled,
        });
        ladderRef.current.lastBitrateBps = initialEstimate;

        const bufferPlan = computeAutoBufferPlan({
          enabled: cfg.autoBufferControlEnabled,
          presetId: cfg.bufferingPreset,
          dataSaverEnabled: cfg.dataSaverEnabled,
          measuredBitrateBps: initialEstimate,
          recentStallCount: ladderRef.current.stallCount,
          playbackSpeed: cfg.playbackSpeed,
        });

        const llEnabled = cfg.lowLatencyLiveEnabled;
        const llTarget = Math.max(1, Math.min(3, cfg.lowLatencyTargetSec || 2));
        const activePlan = computeThreadPoolPlan({
          enabled: cfg.dynamicThreadScalingEnabled,
          userMaxCap: cfg.maxWorkerThreadsCap,
          width: cfg.nativeDimensions?.width || 0,
          height: cfg.nativeDimensions?.height || 0,
          bitrateBps: initialEstimate,
          battery: cfg.batterySnapshot,
          tabHidden: cfg.isTabThrottled,
        });

        const hls = new Hls({
          enableWorker: activePlan.enableWorkerPool,
          capLevelToPlayerSize: true,
          progressive: llEnabled,
          lowLatencyMode: llEnabled,
          backBufferLength: llEnabled ? 12 : cfg.dataSaverEnabled ? 20 : 45,
          liveSyncDuration: llEnabled ? llTarget : undefined,
          liveMaxLatencyDuration: llEnabled ? llTarget + 2.5 : undefined,
          liveSyncDurationCount: llEnabled ? 2 : 3,
          liveMaxLatencyDurationCount: llEnabled ? 5 : 10,
          maxLiveSyncPlaybackRate: llEnabled ? 1.15 : 1.0,
          // Learned per-site bandwidth estimate instead of a fixed 1.8 Mbit/s guess
          abrEwmaDefaultEstimate: initialEstimate,
          nudgeMaxRetry: 4,
          fragLoadingMaxRetry: 3,
          fragLoadingRetryDelay: 350,
          fragLoadingMaxRetryTimeout: 5000,
          manifestLoadingMaxRetry: 2,
          manifestLoadingRetryDelay: 400,
          levelLoadingMaxRetry: 2,
          fragLoadingTimeOut: llEnabled ? 9000 : 14000,
          manifestLoadingTimeOut: llEnabled ? 8000 : 11000,
          maxBufferLength: bufferPlan.maxBufferLength,
          maxMaxBufferLength: bufferPlan.maxMaxBufferLength,
          maxBufferSize: bufferPlan.maxBufferSize,
          startFragPrefetch: bufferPlan.startFragPrefetch,
          startLevel: bufferPlan.startLevel,
          ...(useAdFilter
            ? {
                loader: createAdFilteringHlsLoader((count) => {
                  onAdsBlockedRef.current(count);
                }),
              }
            : {}),
        });

        const applyDynamicBufferPlan = (measuredBps: number) => {
          const live = liveCfgRef.current;
          const nextPlan = computeAutoBufferPlan({
            enabled: live.autoBufferControlEnabled,
            presetId: live.bufferingPreset,
            dataSaverEnabled: live.dataSaverEnabled,
            measuredBitrateBps: measuredBps,
            recentStallCount: ladderRef.current.stallCount,
            playbackSpeed: live.playbackSpeed,
          });
          hls.config.maxBufferLength = nextPlan.maxBufferLength;
          hls.config.maxMaxBufferLength = nextPlan.maxMaxBufferLength;
          hls.config.maxBufferSize = nextPlan.maxBufferSize;
          hls.config.startFragPrefetch = nextPlan.startFragPrefetch;
        };

        hls.loadSource(targetSourceUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
          setUrlError('');
          if (viaRelay) {
            onRecoveryStepRef.current?.(
              'hls-relay',
              'Connected via Velox HLS relay fallback.'
            );
          } else {
            onRecoveryStepRef.current?.('idle', '');
          }
          const uniqueHeights = Array.from(
            new Set(
              data.levels
                .map((lvl) => lvl.height || 0)
                .filter((h) => h > 0)
                .sort((a, b) => a - b)
            )
          );
          setAvailableQualityLabels(uniqueHeights.map((h) => formatHeightLabel(h)));

          const explicitTier = videoQualityRef.current;
          const remembered = getSiteQualityRecord(originalSourceUrl);
          const preferredTier: VideoQualityTier =
            explicitTier !== 'auto'
              ? explicitTier
              : !liveCfgRef.current.dataSaverEnabled && remembered?.lastGoodQualityId
                ? remembered.lastGoodQualityId
                : 'auto';

          const desired = VIDEO_QUALITY_OPTIONS.find((o) => o.id === preferredTier);
          if (desired && desired.height !== null) {
            const idx = findClosestHlsLevelIndex(data.levels, desired.height);
            if (idx !== -1) {
              if (explicitTier !== 'auto') {
                hls.currentLevel = idx;
              } else {
                // Start from remembered height while keeping ABR enabled
                hls.startLevel = idx;
                hls.currentLevel = -1;
              }
              const matchedH = data.levels[idx]?.height;
              if (matchedH) setActiveQualityLabel(formatHeightLabel(matchedH));
            }
          } else {
            hls.currentLevel = -1;
          }
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_ev, data) => {
          const h = hls.levels?.[data.level]?.height;
          if (h) {
            const label = formatHeightLabel(h);
            setActiveQualityLabel(label);
            onQualitySwitchRef.current?.(label);
            recordSiteQualityObservation({
              url: originalSourceUrl,
              height: h,
              bitrateBps: hls.bandwidthEstimate || ladderRef.current.lastBitrateBps,
            });
          }
        });

        hls.on(Hls.Events.BUFFER_APPENDED, () => {
          syncBufferedFromMedia(video);
        });

        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          syncBufferedFromMedia(video);
          setIsBuffering(false);
          const est = Number(hls.bandwidthEstimate || 0);
          if (Number.isFinite(est) && est >= 50_000) {
            ladderRef.current.lastBitrateBps = est;
            onBandwidthSampleRef.current?.(est);
            applyDynamicBufferPlan(est);
            const activeH = hls.levels?.[hls.currentLevel]?.height || 0;
            recordSiteQualityObservation({
              url: originalSourceUrl,
              height: activeH || undefined,
              bitrateBps: est,
            });
          }
        });

        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (disposed || !data.fatal) return;

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && ladderRef.current.mediaRetries < 3) {
            ladderRef.current.mediaRetries += 1;
            ladderRef.current.stallCount += 1;
            setIsBuffering(true);
            onRecoveryStepRef.current?.(
              'retry-segment',
              'Recovering media decoder buffer...'
            );
            if (ladderRef.current.mediaRetries === 2) {
              hls.swapAudioCodec();
            }
            hls.recoverMediaError();
            return;
          }

          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            ladderRef.current.stallCount += 1;
            applyDynamicBufferPlan(ladderRef.current.lastBitrateBps);

            // Recovery Ladder Step 1: Reload segment with short backoff
            if (ladderRef.current.segmentRetries < 2) {
              ladderRef.current.segmentRetries += 1;
              setIsBuffering(true);
              onRecoveryStepRef.current?.(
                'retry-segment',
                `Retrying stalled segment (${ladderRef.current.segmentRetries}/2)...`
              );
              const delayMs = 250 * Math.pow(2, ladderRef.current.segmentRetries - 1);
              if (retryTimer !== null) window.clearTimeout(retryTimer);
              retryTimer = window.setTimeout(() => {
                retryTimer = null;
                if (hlsRef.current === hls) hls.startLoad();
              }, delayMs);
              return;
            }

            // Recovery Ladder Step 2: Drop one quality level & retry
            if (
              !ladderRef.current.stepDownDone &&
              hls.levels &&
              hls.levels.length > 1
            ) {
              ladderRef.current.stepDownDone = true;
              const currentIdx = hls.currentLevel >= 0 ? hls.currentLevel : hls.loadLevel;
              const nextIdx = currentIdx > 0 ? currentIdx - 1 : 0;
              hls.currentLevel = nextIdx;
              const nextH = hls.levels[nextIdx]?.height;
              setIsBuffering(true);
              onRecoveryStepRef.current?.(
                'step-down-quality',
                nextH
                  ? `Stepped down to ${formatHeightLabel(nextH)} for stability.`
                  : 'Stepped down one quality level for stability.'
              );
              hls.startLoad();
              return;
            }

            // Recovery Ladder Step 3: Signed-in Velox HLS relay fallback
            if (!viaRelay && !ladderRef.current.relayAttempted) {
              ladderRef.current.relayAttempted = true;
              setIsBuffering(true);
              onRecoveryStepRef.current?.(
                'hls-relay',
                'Switching to Velox HLS relay fallback...'
              );
              void requestHlsRelayUrl(originalSourceUrl)
                .then((relayPlaylistUrl) => {
                  if (disposed) return;
                  mountHlsInstance(relayPlaylistUrl, true);
                })
                .catch((err) => {
                  if (disposed) return;
                  setIsBuffering(false);
                  onRecoveryStepRef.current?.(
                    'failed',
                    err instanceof Error ? err.message : 'HLS relay unavailable.'
                  );
                  if (onFatalErrorRef.current?.()) return;
                  setUrlError(
                    err instanceof Error && /sign in/i.test(err.message)
                      ? 'Direct HLS access is blocked by this host. Sign in to retry through the Velox HLS relay.'
                      : err instanceof Error && err.message
                        ? err.message
                        : 'Unable to stream that HLS playlist directly or through the relay.'
                  );
                });
              return;
            }
          }

          setIsBuffering(false);
          onRecoveryStepRef.current?.('failed', 'Stream could not recover.');
          if (onFatalErrorRef.current?.()) {
            return;
          }
          setUrlError(
            viaRelay
              ? 'Stream failed even through the Velox HLS relay.'
              : 'Unable to stream that HLS playlist directly due to remote restrictions.'
          );
        });

        hlsRef.current = hls;
      };

      mountHlsInstance(originalSourceUrl, false);

      return () => {
        disposed = true;
        if (retryTimer !== null) window.clearTimeout(retryTimer);
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
      };
    }

    if ((sourceType === 'url' || sourceType === 'file') && activeMediaUrl) {
      if (sourceType === 'url' && proxyAudioEnabled) {
        let cancelled = false;
        void requestProxiedStreamUrl(activeMediaUrl)
          .then((ticketedUrl) => {
            if (cancelled) return;
            video.src = ticketedUrl;
          })
          .catch((err) => {
            if (cancelled) return;
            video.removeAttribute('src');
            video.load();
            setUrlError(
              err instanceof Error && err.message
                ? err.message
                : 'Sign in to your Velox account to enable server stream proxying.'
            );
          });
        return () => {
          cancelled = true;
        };
      }
      video.src = activeMediaUrl;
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

  // Dynamically apply quality tier, auto buffer plan, and low-latency mode without recreating HLS
  useEffect(() => {
    const hls = hlsRef.current;
    if (sourceType !== 'hls' || !hls) return;

    const bufferPlan = computeAutoBufferPlan({
      enabled: autoBufferControlEnabled,
      presetId: bufferingPreset,
      dataSaverEnabled,
      measuredBitrateBps: hls.bandwidthEstimate || ladderRef.current.lastBitrateBps,
      recentStallCount: ladderRef.current.stallCount,
      playbackSpeed,
    });
    hls.config.maxBufferLength = bufferPlan.maxBufferLength;
    hls.config.maxMaxBufferLength = bufferPlan.maxMaxBufferLength;
    hls.config.maxBufferSize = bufferPlan.maxBufferSize;
    hls.config.startFragPrefetch = bufferPlan.startFragPrefetch;
    hls.config.backBufferLength = lowLatencyLiveEnabled
      ? 12
      : dataSaverEnabled
        ? 20
        : 45;
    hls.config.progressive = lowLatencyLiveEnabled;
    hls.config.lowLatencyMode = lowLatencyLiveEnabled;
    if (lowLatencyLiveEnabled) {
      const target = Math.max(1, Math.min(3, lowLatencyTargetSec || 2));
      hls.config.liveSyncDuration = target;
      hls.config.liveMaxLatencyDuration = target + 2.5;
      hls.config.liveSyncDurationCount = 2;
      hls.config.liveMaxLatencyDurationCount = 5;
      hls.config.maxLiveSyncPlaybackRate = 1.15;
    } else {
      hls.config.liveSyncDuration = undefined;
      hls.config.liveMaxLatencyDuration = undefined;
      hls.config.liveSyncDurationCount = 3;
      hls.config.liveMaxLatencyDurationCount = 10;
      hls.config.maxLiveSyncPlaybackRate = 1.0;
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
    autoBufferControlEnabled,
    playbackSpeed,
    dataSaverEnabled,
    lowLatencyLiveEnabled,
    lowLatencyTargetSec,
    setActiveQualityLabel,
  ]);
}
