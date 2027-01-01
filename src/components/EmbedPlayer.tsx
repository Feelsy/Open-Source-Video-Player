import React, { useEffect, useRef } from 'react';
import { SponsorSegment, VideoQualityTier, YouTubeEmbedErrorInfo } from '../types';
import { reportStreamEvent } from '../utils/telemetryClient';
import { markUpdateFirstPlaybackHealthy } from '../utils/updateHealthGuard';
import {
  fromYouTubeQuality,
  toVimeoQuality,
  toYouTubeQuality,
} from '../utils/videoQuality';
import {
  safeJsonParse,
  stripDangerousKeys,
  VimeoPostMessageSchema,
} from '../utils/runtimeValidation';

const ALLOWED_CLIENT_EMBED_ORIGINS = new Set<string>([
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

interface EmbedPlayerProps {
  kind: 'youtube' | 'vimeo' | 'twitch' | 'tiktok' | 'telegram' | 'embed';
  videoId: string;
  embedUrl?: string;
  providerLabel?: string;
  speed: number;
  quality: VideoQualityTier;
  isPlaying: boolean;
  muted?: boolean;
  seekToRequest: number | null;
  seekRequestSeq?: number;
  onPlayStateChange: (playing: boolean) => void;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onBufferUpdate?: (ranges: Array<{ start: number; end: number }>) => void;
  onQualityInfo?: (activeLabel: string, availableLabels: string[]) => void;
  onError: (message: string) => void;
  onEmbedError?: (info: YouTubeEmbedErrorInfo) => void;
  onEnded?: () => void;
  onBufferingChange?: (buffering: boolean) => void;
  isLive?: boolean;
  registerWatchHistory?: boolean;
  loopRange?: { enabled: boolean; start: number; end: number };
  sponsorSegments?: SponsorSegment[];
  autoSkipSponsors?: boolean;
  ignoredSegmentUuids?: string[];
  onSponsorSkip?: (segment: SponsorSegment) => void;
  initialSeekSec?: number;
  onInitialSeekApplied?: () => void;
  fastForwardEnabled?: boolean;
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction?: () => number;
  getPlayerState: () => number;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  getPlaybackQuality?: () => string;
  getAvailableQualityLevels?: () => string[];
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          host?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onPlaybackQualityChange?: (e: { data: string; target: YTPlayerInstance }) => void;
            onError?: (e: { data?: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

export function loadYouTubeApi(): Promise<void> {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      ytApiPromise = null;
      reject(new Error('Timed out loading YouTube Player API.'));
    }, 12_000);

    window.onYouTubeIframeAPIReady = () => {
      if (prevCallback) prevCallback();
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        script.remove();
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube Player API.'));
      };
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

export const EmbedPlayer: React.FC<EmbedPlayerProps> = ({
  kind,
  videoId,
  embedUrl,
  providerLabel,
  speed,
  quality,
  isPlaying,
  muted = false,
  seekToRequest,
  seekRequestSeq = 0,
  onPlayStateChange,
  onTimeUpdate,
  onBufferUpdate,
  onQualityInfo,
  onError,
  onEmbedError,
  onEnded,
  onBufferingChange,
  isLive = false,
  registerWatchHistory = true,
  loopRange,
  sponsorSegments = [],
  autoSkipSponsors = false,
  ignoredSegmentUuids = [],
  onSponsorSkip,
  initialSeekSec,
  onInitialSeekApplied,
  fastForwardEnabled = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const vimeoIframeRef = useRef<HTMLIFrameElement | null>(null);
  const vimeoTimeRef = useRef<{ currentTime: number; duration: number; playing: boolean }>({
    currentTime: 0,
    duration: 0,
    playing: false,
  });
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const fastForwardEnabledRef = useRef(Boolean(fastForwardEnabled));
  fastForwardEnabledRef.current = Boolean(fastForwardEnabled);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onBufferUpdateRef = useRef(onBufferUpdate);
  onBufferUpdateRef.current = onBufferUpdate;
  const onQualityInfoRef = useRef(onQualityInfo);
  onQualityInfoRef.current = onQualityInfo;
  const loopRangeRef = useRef(loopRange);
  loopRangeRef.current = loopRange;
  const sponsorSegmentsRef = useRef(sponsorSegments);
  sponsorSegmentsRef.current = sponsorSegments;
  const autoSkipSponsorsRef = useRef(autoSkipSponsors);
  autoSkipSponsorsRef.current = autoSkipSponsors;
  const ignoredSegmentUuidsRef = useRef(ignoredSegmentUuids);
  ignoredSegmentUuidsRef.current = ignoredSegmentUuids;
  const onSponsorSkipRef = useRef(onSponsorSkip);
  onSponsorSkipRef.current = onSponsorSkip;
  const lastSkippedRef = useRef<{ uuid: string; at: number } | null>(null);
  const sponsorMutedRef = useRef<boolean>(false);
  const initialSeekSecRef = useRef<number | undefined>(initialSeekSec);
  initialSeekSecRef.current = initialSeekSec;
  const onInitialSeekAppliedRef = useRef(onInitialSeekApplied);
  onInitialSeekAppliedRef.current = onInitialSeekApplied;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const isLiveRef = useRef(isLive);
  isLiveRef.current = isLive;
  const onBufferingChangeRef = useRef(onBufferingChange);
  onBufferingChangeRef.current = onBufferingChange;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onPlayStateChangeRef = useRef(onPlayStateChange);
  onPlayStateChangeRef.current = onPlayStateChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onEmbedErrorRef = useRef(onEmbedError);
  onEmbedErrorRef.current = onEmbedError;
  const lastReportedTimeRef = useRef<{ cur: number; dur: number }>({ cur: -1, dur: -1 });
  const ytReadyRef = useRef<boolean>(false);
  const vimeoReadyRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const pendingYtSeekRef = useRef<number | null>(null);
  const pendingVimeoSeekRef = useRef<number | null>(null);

  // Reset per-video tracking refs whenever the active source, video ID, or history mode changes
  useEffect(() => {
    lastReportedTimeRef.current = { cur: -1, dur: -1 };
    lastSkippedRef.current = null;
    sponsorMutedRef.current = false;
    ytReadyRef.current = false;
    vimeoReadyRef.current = false;
    pendingYtSeekRef.current = null;
    pendingVimeoSeekRef.current = null;
    vimeoTimeRef.current = { currentTime: 0, duration: 0, playing: false };
  }, [kind, videoId, registerWatchHistory]);

  // Mount YouTube player
  useEffect(() => {
    if (kind !== 'youtube') return;
    let cancelled = false;
    let pollId = 0;
    let lastYtState = -1;

    loadYouTubeApi()
      .then(() => {
        if (cancelled || !containerRef.current || !window.YT) return;
        containerRef.current.replaceChildren();
        const mountDiv = document.createElement('div');
        mountDiv.style.width = '100%';
        mountDiv.style.height = '100%';
        containerRef.current.appendChild(mountDiv);

        ytPlayerRef.current = new window.YT.Player(mountDiv, {
          videoId,
          host: registerWatchHistory
            ? 'https://www.youtube.com'
            : 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              const iframe = containerRef.current?.querySelector('iframe');
              if (iframe) {
                iframe.setAttribute(
                  'referrerpolicy',
                  registerWatchHistory ? 'strict-origin-when-cross-origin' : 'no-referrer'
                );
                iframe.setAttribute(
                  'allow',
                  'autoplay; fullscreen; picture-in-picture; encrypted-media; web-share'
                );
                iframe.setAttribute('loading', 'eager');
              }
              const nativeRate = Math.min(2, Math.max(0.25, speedRef.current));
              let initialReportedTime = 0;
              try {
                e.target.setPlaybackRate(nativeRate);
                const avail = e.target.getAvailableQualityLevels?.() || [];
                const targetYt = toYouTubeQuality(qualityRef.current, avail);
                if (targetYt && targetYt !== 'default') {
                  e.target.setPlaybackQuality?.(targetYt);
                }
                const currentQ = e.target.getPlaybackQuality?.();
                onQualityInfoRef.current?.(
                  fromYouTubeQuality(currentQ),
                  avail.map((l) => fromYouTubeQuality(l)).filter((l) => l !== 'Auto')
                );
                if (initialSeekSecRef.current && initialSeekSecRef.current > 0) {
                  initialReportedTime = initialSeekSecRef.current;
                  e.target.seekTo(initialSeekSecRef.current, true);
                  initialSeekSecRef.current = undefined;
                  pendingYtSeekRef.current = null;
                  onInitialSeekAppliedRef.current?.();
                } else if (pendingYtSeekRef.current !== null) {
                  initialReportedTime = Math.max(0, pendingYtSeekRef.current);
                  e.target.seekTo(initialReportedTime, true);
                  pendingYtSeekRef.current = null;
                }
                if (mutedRef.current) {
                  e.target.mute?.();
                } else {
                  e.target.unMute?.();
                }
                ytReadyRef.current = true;
                if (isPlayingRef.current) {
                  e.target.playVideo();
                }
              } catch {
                ytReadyRef.current = true;
              }
              onTimeUpdateRef.current(initialReportedTime, e.target.getDuration() || 0);
            },
            onPlaybackQualityChange: (e) => {
              if (cancelled) return;
              try {
                const avail = e.target.getAvailableQualityLevels?.() || [];
                onQualityInfoRef.current?.(
                  fromYouTubeQuality(e.data),
                  avail.map((l) => fromYouTubeQuality(l)).filter((l) => l !== 'Auto')
                );
              } catch {
                // Ignore
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              // YouTube state 3 = BUFFERING
              onBufferingChangeRef.current?.(e.data === 3);
              if (e.data === 3) {
                reportStreamEvent({ host: 'youtube.com', mode: 'embed', event: 'stall' });
              }
              const playing = e.data === 1;
              if (playing && lastYtState !== 1) {
                reportStreamEvent({ host: 'youtube.com', mode: 'embed', event: 'first_frame' });
                markUpdateFirstPlaybackHealthy();
              }
              lastYtState = e.data;
              if (e.data === 0 && loopRangeRef.current?.enabled) {
                try {
                  e.target.seekTo(loopRangeRef.current.start, true);
                  e.target.playVideo();
                } catch {
                  // Ignore
                }
                return;
              }
              onPlayStateChangeRef.current(playing);
              if (e.data === 0) {
                onEndedRef.current?.();
              }
            },
            onError: (e) => {
              onBufferingChangeRef.current?.(false);
              const code = typeof e?.data === 'number' ? e.data : 0;
              let info: YouTubeEmbedErrorInfo;
              if (code === 101 || code === 150 || code === 153) {
                info = {
                  code,
                  reason: 'age-or-embed-restricted',
                  message:
                    'YouTube blocked embedded playback for this video (it may be age-restricted, owner-restricted from embedding, or blocked by your browser’s third-party cookie settings).',
                };
              } else if (code === 100) {
                info = {
                  code,
                  reason: 'not-found',
                  message: 'This YouTube video was removed or marked private.',
                };
              } else if (code === 2) {
                info = {
                  code,
                  reason: 'invalid-id',
                  message: 'Invalid YouTube video ID. Check the pasted link and try again.',
                };
              } else if (code === 5) {
                info = {
                  code,
                  reason: 'html5-error',
                  message: 'The embedded YouTube HTML5 player could not play this stream.',
                };
              } else {
                info = {
                  code,
                  reason: 'unknown',
                  message:
                    'This YouTube video restricts embedded playback. Open it on YouTube directly or use the Velox Floating HUD from the Bridge tab.',
                };
              }
              reportStreamEvent({ host: 'youtube.com', mode: 'embed', event: 'fatal_error' });
              onEmbedErrorRef.current?.(info);
              onErrorRef.current(info.message);
            },
          },
        });

        let lastStep = performance.now();
        pollId = window.setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            lastStep = performance.now();
            return;
          }
          const player = ytPlayerRef.current;
          if (!player || typeof player.getCurrentTime !== 'function') return;
          const now = performance.now();
          const dt = (now - lastStep) / 1000;
          lastStep = now;

          const cur = player.getCurrentTime() || 0;
          const dur = player.getDuration() || 0;
          const prev = lastReportedTimeRef.current;
          if (Math.abs(cur - prev.cur) >= 0.08 || Math.abs(dur - prev.dur) >= 0.5) {
            prev.cur = cur;
            prev.dur = dur;
            onTimeUpdateRef.current(cur, dur);
          }
          const loadedFraction =
            typeof player.getVideoLoadedFraction === 'function'
              ? player.getVideoLoadedFraction()
              : 0;
          if (dur > 0 && Number.isFinite(loadedFraction) && loadedFraction > 0) {
            const clampedEnd = Math.min(dur, Math.max(0, loadedFraction * dur));
            onBufferUpdateRef.current?.(clampedEnd > 0 ? [{ start: 0, end: clampedEnd }] : []);
          } else {
            onBufferUpdateRef.current?.([]);
          }

          const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
          if (state === 0 && lastYtState !== 0) {
            lastYtState = 0;
            onBufferingChangeRef.current?.(false);
            if (loopRangeRef.current?.enabled) {
              try {
                player.seekTo(loopRangeRef.current.start, true);
                player.playVideo();
              } catch {
                // Ignore
              }
              return;
            }
            onPlayStateChangeRef.current(false);
            onEndedRef.current?.();
            return;
          }
          if (state !== -1 && state !== 0) {
            lastYtState = state;
          }
          const loop = loopRangeRef.current;
          if (state === 1 && loop?.enabled && loop.end > loop.start) {
            if (cur >= loop.end || cur < loop.start - 0.6) {
              player.seekTo(loop.start, true);
              return;
            }
          }

          // SponsorBlock automatic skip & mute enforcement
          const segs = sponsorSegmentsRef.current;
          if (state === 1 && autoSkipSponsorsRef.current && segs.length > 0) {
            const ignored = ignoredSegmentUuidsRef.current;
            const skipHit = segs.find(
              (seg) =>
                seg.actionType === 'skip' &&
                !ignored.includes(seg.UUID) &&
                cur >= seg.segment[0] &&
                cur < seg.segment[1] - 0.35
            );
            if (skipHit) {
              const recentlySkippedSame =
                lastSkippedRef.current &&
                lastSkippedRef.current.uuid === skipHit.UUID &&
                now - lastSkippedRef.current.at < 1500;
              if (!recentlySkippedSame) {
                lastSkippedRef.current = { uuid: skipHit.UUID, at: now };
                const destination =
                  loop?.enabled && loop.end > loop.start
                    ? skipHit.segment[1] >= loop.end
                      ? loop.start
                      : skipHit.segment[1]
                    : dur > 0
                      ? Math.min(dur - 0.25, skipHit.segment[1])
                      : skipHit.segment[1];
                player.seekTo(destination, true);
                onSponsorSkipRef.current?.(skipHit);
                return;
              }
            }

            const muteHit = segs.find(
              (seg) =>
                seg.actionType === 'mute' &&
                !ignored.includes(seg.UUID) &&
                cur >= seg.segment[0] &&
                cur < seg.segment[1] - 0.25
            );
            if (muteHit && !sponsorMutedRef.current) {
              if (!player.isMuted?.()) {
                player.mute?.();
                sponsorMutedRef.current = true;
              }
            } else if (!muteHit && sponsorMutedRef.current) {
              if (!mutedRef.current) {
                player.unMute?.();
              }
              sponsorMutedRef.current = false;
            }
          } else if (sponsorMutedRef.current) {
            if (!mutedRef.current) {
              player.unMute?.();
            }
            sponsorMutedRef.current = false;
          }

          // Opt-in Fast-Forward (Skip-Ahead) preview above YouTube's 2x native ceiling
          if (
            fastForwardEnabledRef.current &&
            state === 1 &&
            speedRef.current > 2 &&
            dur > 0 &&
            dt > 0 &&
            dt < 0.8
          ) {
            const extra = speedRef.current - 2;
            const rawTarget = cur + extra * dt;
            if (loop?.enabled && loop.end > loop.start && rawTarget >= loop.end) {
              player.seekTo(loop.start, true);
            } else if (rawTarget >= dur - 0.15) {
              player.seekTo(dur, true);
              player.pauseVideo();
              onEndedRef.current?.();
            } else {
              const target = Math.min(dur - 0.15, rawTarget);
              if (target > cur + 0.15) {
                player.seekTo(target, true);
              }
            }
          }
        }, 250);
      })
      .catch(() => {
        if (!cancelled) {
          onErrorRef.current('Could not initialize YouTube player.');
        }
      });

    return () => {
      cancelled = true;
      if (pollId) clearInterval(pollId);
      onBufferingChangeRef.current?.(false);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore cleanup errors
        }
        ytPlayerRef.current = null;
      }
    };
  }, [kind, videoId, registerWatchHistory]);

  // Sync speed changes to YouTube / Vimeo
  useEffect(() => {
    if (kind === 'youtube' && ytPlayerRef.current) {
      const nativeRate = Math.min(2, Math.max(0.25, speed));
      try {
        ytPlayerRef.current.setPlaybackRate(nativeRate);
      } catch {
        // Ignore
      }
    } else if (kind === 'vimeo' && vimeoIframeRef.current?.contentWindow) {
      const nativeRate = Math.min(2, Math.max(0.5, speed));
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ method: 'setPlaybackRate', value: nativeRate }),
        'https://player.vimeo.com'
      );
    }
  }, [kind, speed]);

  // Sync visual quality selection (144p -> 4K) to YouTube / Vimeo
  useEffect(() => {
    if (kind === 'youtube' && ytPlayerRef.current) {
      try {
        const avail = ytPlayerRef.current.getAvailableQualityLevels?.() || [];
        const targetYt = toYouTubeQuality(quality, avail);
        ytPlayerRef.current.setPlaybackQuality?.(targetYt);
        const active = ytPlayerRef.current.getPlaybackQuality?.();
        onQualityInfoRef.current?.(
          fromYouTubeQuality(active || targetYt),
          avail.map((l) => fromYouTubeQuality(l)).filter((l) => l !== 'Auto')
        );
      } catch {
        // Ignore if not ready
      }
    } else if (kind === 'vimeo' && vimeoIframeRef.current?.contentWindow) {
      const targetVimeo = toVimeoQuality(quality);
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ method: 'setQuality', value: targetVimeo }),
        'https://player.vimeo.com'
      );
      onQualityInfoRef.current?.(
        quality === 'auto' ? 'Auto' : targetVimeo.toUpperCase(),
        ['240p', '360p', '540p', '720p', '1080p', '2K', '4K']
      );
    }
  }, [kind, quality]);

  // Sync manual scrubber / replay seek requests BEFORE play state sync so YouTube/Vimeo
  // always jumps to the target timestamp (e.g. 0 or clipStart) prior to resuming playback.
  useEffect(() => {
    if (seekToRequest === null) return;
    if (kind === 'youtube') {
      if (!ytReadyRef.current || !ytPlayerRef.current) {
        pendingYtSeekRef.current = Math.max(0, seekToRequest);
        return;
      }
      try {
        const dur = ytPlayerRef.current.getDuration() || 0;
        let target = Math.max(0, seekToRequest);
        if (dur > 0 && Number.isFinite(dur)) {
          target = Math.min(isLiveRef.current ? Math.max(0, dur - 0.75) : dur, target);
        }
        ytPlayerRef.current.seekTo(target, true);
      } catch {
        // Ignore
      }
    } else if (kind === 'vimeo') {
      if (!vimeoReadyRef.current || !vimeoIframeRef.current?.contentWindow) {
        pendingVimeoSeekRef.current = Math.max(0, seekToRequest);
        return;
      }
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ method: 'setCurrentTime', value: Math.max(0, seekToRequest) }),
        'https://player.vimeo.com'
      );
    }
  }, [kind, seekToRequest, seekRequestSeq]);

  // Sync Play/Pause requests from Velox transport buttons
  useEffect(() => {
    if (kind === 'youtube' && ytReadyRef.current && ytPlayerRef.current) {
      try {
        const state = ytPlayerRef.current.getPlayerState();
        if (isPlaying && state !== 1) ytPlayerRef.current.playVideo();
        if (!isPlaying && state === 1) ytPlayerRef.current.pauseVideo();
      } catch {
        // Ignore if not ready
      }
    } else if (kind === 'vimeo' && vimeoReadyRef.current && vimeoIframeRef.current?.contentWindow) {
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ method: isPlaying ? 'play' : 'pause' }),
        'https://player.vimeo.com'
      );
    }
  }, [kind, isPlaying]);

  // Sync Mute/Unmute requests from Velox transport buttons
  useEffect(() => {
    if (kind === 'youtube' && ytPlayerRef.current) {
      try {
        if (muted) {
          ytPlayerRef.current.mute?.();
        } else if (!sponsorMutedRef.current) {
          ytPlayerRef.current.unMute?.();
        }
      } catch {
        // Ignore if not ready
      }
    } else if (kind === 'vimeo' && vimeoIframeRef.current?.contentWindow) {
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({ method: 'setVolume', value: muted ? 0 : 1 }),
        'https://player.vimeo.com'
      );
    }
  }, [kind, muted]);

  // Vimeo postMessage listener + >2x bridge
  useEffect(() => {
    if (kind !== 'vimeo') return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://player.vimeo.com') return;
      try {
        const parsedRaw =
          typeof event.data === 'string'
            ? safeJsonParse(event.data, VimeoPostMessageSchema, 16_384)
            : VimeoPostMessageSchema.safeParse(stripDangerousKeys(event.data)).success
              ? (stripDangerousKeys(event.data) as {
                  event?: 'ready' | 'play' | 'pause' | 'finish' | 'playProgress' | 'progress';
                  data?: { seconds?: number; duration?: number; percent?: number };
                })
              : null;
        if (!parsedRaw || !parsedRaw.event) return;
        const data = parsedRaw;
        if (data.event === 'ready') {
          const win = vimeoIframeRef.current?.contentWindow;
          if (!win) return;
          ['play', 'pause', 'playProgress', 'progress', 'finish'].forEach((ev) => {
            win.postMessage(
              JSON.stringify({ method: 'addEventListener', value: ev }),
              'https://player.vimeo.com'
            );
          });
          win.postMessage(
            JSON.stringify({ method: 'setPlaybackRate', value: Math.min(2, Math.max(0.5, speedRef.current)) }),
            'https://player.vimeo.com'
          );
          if (qualityRef.current !== 'auto') {
            win.postMessage(
              JSON.stringify({ method: 'setQuality', value: toVimeoQuality(qualityRef.current) }),
              'https://player.vimeo.com'
            );
          }
          onQualityInfoRef.current?.(
            qualityRef.current === 'auto' ? 'Auto' : toVimeoQuality(qualityRef.current).toUpperCase(),
            ['240p', '360p', '540p', '720p', '1080p', '2K', '4K']
          );
          vimeoReadyRef.current = true;
          win.postMessage(
            JSON.stringify({ method: 'setVolume', value: mutedRef.current ? 0 : 1 }),
            'https://player.vimeo.com'
          );
          if (initialSeekSecRef.current && initialSeekSecRef.current > 0) {
            win.postMessage(
              JSON.stringify({ method: 'setCurrentTime', value: initialSeekSecRef.current }),
              'https://player.vimeo.com'
            );
            initialSeekSecRef.current = undefined;
            pendingVimeoSeekRef.current = null;
            onInitialSeekAppliedRef.current?.();
          } else if (pendingVimeoSeekRef.current !== null) {
            win.postMessage(
              JSON.stringify({ method: 'setCurrentTime', value: Math.max(0, pendingVimeoSeekRef.current) }),
              'https://player.vimeo.com'
            );
            pendingVimeoSeekRef.current = null;
          }
          if (isPlayingRef.current) {
            win.postMessage(JSON.stringify({ method: 'play' }), 'https://player.vimeo.com');
          }
        } else if (data.event === 'play') {
          vimeoTimeRef.current.playing = true;
          onPlayStateChangeRef.current(true);
        } else if (data.event === 'pause') {
          vimeoTimeRef.current.playing = false;
          onPlayStateChangeRef.current(false);
        } else if (data.event === 'finish') {
          if (loopRangeRef.current?.enabled) {
            const win = vimeoIframeRef.current?.contentWindow;
            win?.postMessage(
              JSON.stringify({ method: 'setCurrentTime', value: loopRangeRef.current.start }),
              'https://player.vimeo.com'
            );
            win?.postMessage(JSON.stringify({ method: 'play' }), 'https://player.vimeo.com');
            return;
          }
          vimeoTimeRef.current.playing = false;
          onPlayStateChangeRef.current(false);
          onEndedRef.current?.();
        } else if (data.event === 'playProgress' && data.data) {
          vimeoTimeRef.current.currentTime = data.data.seconds || 0;
          vimeoTimeRef.current.duration = data.data.duration || 0;
          onTimeUpdateRef.current(vimeoTimeRef.current.currentTime, vimeoTimeRef.current.duration);
          const loop = loopRangeRef.current;
          if (
            vimeoTimeRef.current.playing &&
            loop?.enabled &&
            loop.end > loop.start &&
            (vimeoTimeRef.current.currentTime >= loop.end ||
              vimeoTimeRef.current.currentTime < loop.start - 0.6)
          ) {
            vimeoIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ method: 'setCurrentTime', value: loop.start }),
              'https://player.vimeo.com'
            );
          }
        } else if (data.event === 'progress' && data.data) {
          const dur = data.data.duration || vimeoTimeRef.current.duration || 0;
          if (dur > 0) {
            vimeoTimeRef.current.duration = dur;
          }
          const pct = typeof data.data.percent === 'number' ? data.data.percent : 0;
          const endSec =
            dur > 0 && Number.isFinite(pct) && pct > 0
              ? Math.min(dur, Math.max(0, pct * dur))
              : data.data.seconds && Number.isFinite(data.data.seconds)
                ? data.data.seconds
                : 0;
          onBufferUpdateRef.current?.(endSec > 0 ? [{ start: 0, end: endSec }] : []);
        }
      } catch {
        // Ignore malformed messages
      }
    };

    window.addEventListener('message', handleMessage);
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        lastTick = performance.now();
        return;
      }
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;
      if (
        fastForwardEnabledRef.current &&
        vimeoTimeRef.current.playing &&
        speedRef.current > 2 &&
        vimeoTimeRef.current.duration > 0 &&
        dt > 0 &&
        dt < 0.8
      ) {
        const extra = speedRef.current - 2;
        const rawNext = vimeoTimeRef.current.currentTime + extra * dt;
        const loop = loopRangeRef.current;
        const isLoopWrap = Boolean(loop?.enabled && loop.end > loop.start && rawNext >= loop.end);
        if (!isLoopWrap && rawNext >= vimeoTimeRef.current.duration - 0.15) {
          vimeoTimeRef.current.playing = false;
          vimeoIframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ method: 'pause' }),
            'https://player.vimeo.com'
          );
          onEndedRef.current?.();
        } else {
          const next = isLoopWrap
            ? loop!.start
            : Math.min(vimeoTimeRef.current.duration - 0.15, rawNext);
          if (isLoopWrap || next > vimeoTimeRef.current.currentTime + 0.05) {
            vimeoIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ method: 'setCurrentTime', value: next }),
              'https://player.vimeo.com'
            );
          }
        }
      }
    }, 250);

    return () => {
      window.removeEventListener('message', handleMessage);
      clearInterval(timer);
    };
  }, [kind, videoId]);

  if (kind === 'youtube') {
    return <div ref={containerRef} className="w-full h-full bg-black" />;
  }

  if (kind === 'twitch') {
    const parentHost =
      typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'localhost';
    const twitchSrc = `https://player.twitch.tv/?channel=${encodeURIComponent(
      videoId
    )}&parent=${encodeURIComponent(parentHost)}&muted=${muted ? 'true' : 'false'}&autoplay=true`;
    return (
      <iframe
        key={`twitch-${videoId}`}
        src={twitchSrc}
        title={`Twitch livestream player: ${videoId}`}
        referrerPolicy={registerWatchHistory ? 'strict-origin-when-cross-origin' : 'no-referrer'}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media; web-share"
        loading="eager"
        allowFullScreen
        className="w-full h-full border-0 bg-black"
      />
    );
  }

  if (kind === 'tiktok') {
    const safeTikTokId = /^\d{6,25}$/.test(videoId) ? videoId : '';
    if (!safeTikTokId) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-black text-xs text-[#8A9BB8] px-4 text-center">
          Invalid TikTok video ID.
        </div>
      );
    }
    const tiktokSrc = `https://www.tiktok.com/player/v1/${encodeURIComponent(
      safeTikTokId
    )}?autoplay=1&music_info=1&description=1&rel=0`;
    return (
      <iframe
        key={`tiktok-${safeTikTokId}`}
        src={tiktokSrc}
        title={`TikTok video player: ${safeTikTokId}`}
        referrerPolicy="no-referrer"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media; web-share"
        loading="eager"
        allowFullScreen
        className="w-full h-full border-0 bg-black"
      />
    );
  }

  if (kind === 'telegram') {
    const safePostPath = /^[A-Za-z][A-Za-z0-9_]{2,63}\/\d{1,12}(?:\/\d{1,12})?$/.test(videoId)
      ? videoId
      : '';
    if (!safePostPath) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-black text-xs text-[#8A9BB8] px-4 text-center">
          Invalid Telegram post link.
        </div>
      );
    }
    const telegramSrc = `https://t.me/${safePostPath}?embed=1&dark=1`;
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#070910] overflow-y-auto p-3">
        <iframe
          key={`telegram-${safePostPath}`}
          src={telegramSrc}
          title={`Telegram post player: ${safePostPath}`}
          referrerPolicy="no-referrer"
          allow="autoplay; fullscreen; picture-in-picture"
          loading="eager"
          allowFullScreen
          className="w-full max-w-[540px] h-full min-h-[360px] rounded-xl border border-[#23304C] bg-[#0D111C]"
        />
      </div>
    );
  }

  if (kind === 'embed') {
    let safeSrc = '';
    try {
      const candidate = embedUrl || videoId;
      const parsed = new URL(candidate);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        ALLOWED_CLIENT_EMBED_ORIGINS.has(parsed.origin)
      ) {
        if (
          (parsed.origin === 'https://player.twitch.tv' ||
            parsed.origin === 'https://clips.twitch.tv') &&
          !parsed.searchParams.has('parent')
        ) {
          const parentHost =
            typeof window !== 'undefined' && window.location.hostname
              ? window.location.hostname
              : 'localhost';
          parsed.searchParams.set('parent', parentHost);
        }
        safeSrc = parsed.toString();
      }
    } catch {
      safeSrc = '';
    }
    if (!safeSrc) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-black text-xs text-[#8A9BB8] px-4 text-center">
          This embedded player origin is not supported.
        </div>
      );
    }
    return (
      <iframe
        key={safeSrc}
        src={safeSrc}
        title={providerLabel ? `${providerLabel} video player` : 'Embedded video player'}
        referrerPolicy="no-referrer"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media; web-share"
        loading="eager"
        allowFullScreen
        className="w-full h-full border-0 bg-black"
      />
    );
  }

  return (
    <iframe
      key={`vimeo-${videoId}`}
      ref={vimeoIframeRef}
      src={`https://player.vimeo.com/video/${encodeURIComponent(videoId)}?api=1&playsinline=1&title=0&byline=0&portrait=0&dnt=1`}
      title="Vimeo video player"
      referrerPolicy={registerWatchHistory ? 'strict-origin-when-cross-origin' : 'no-referrer'}
      allow="autoplay; fullscreen; picture-in-picture; encrypted-media; web-share"
      loading="eager"
      allowFullScreen
      className="w-full h-full border-0 bg-black"
    />
  );
};
