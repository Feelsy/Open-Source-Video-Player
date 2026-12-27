import { useCallback, useEffect, useRef, useState } from 'react';
import { validateExternalMediaUrl } from '../utils/overlayUrl';

export type AudioClipMixMode = 'replace' | 'layer';

export interface LocalAudioClipState {
  objectUrl: string | null;
  sourceKind?: 'upload' | 'url';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  mode: AudioClipMixMode;
  volume: number; // 0..1
  offsetSec: number; // -5..5
  loop: boolean;
  error: string;
}

const MAX_AUDIO_CLIP_BYTES = 150 * 1024 * 1024; // 150 MB client-side safety limit
const ALLOWED_AUDIO_EXTENSIONS = /\.(mp3|wav|m4a|ogg|oga|aac|flac|webm|opus)$/i;

const EMPTY_CLIP: LocalAudioClipState = {
  objectUrl: null,
  fileName: '',
  mimeType: '',
  sizeBytes: 0,
  durationSec: 0,
  mode: 'replace',
  volume: 1,
  offsetSec: 0,
  loop: false,
  error: '',
};

interface UseAudioClipSyncParams {
  isPlaying: boolean;
  currentTime: number;
  speed: number;
  isMuted: boolean;
  masterVolume: number; // 0..1 or up to boost factor (clamped to 1 for HTMLAudioElement)
  preservePitch: boolean;
}

export function useAudioClipSync({
  isPlaying,
  currentTime,
  speed,
  isMuted,
  masterVolume,
  preservePitch,
}: UseAudioClipSyncParams) {
  const [clip, setClip] = useState<LocalAudioClipState>(EMPTY_CLIP);
  const clipAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const clipUrlRef = useRef<string | null>(null);

  const hasClip = Boolean(clip.objectUrl);

  const ensureClipElement = useCallback((): HTMLAudioElement => {
    if (!clipAudioRef.current) {
      const el = document.createElement('audio');
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setClip((prev) => ({ ...prev, durationSec: el.duration, error: '' }));
        }
      });
      el.addEventListener('error', () => {
        setClip((prev) => ({
          ...prev,
          error: 'Could not decode that audio file in this browser.',
        }));
      });
      clipAudioRef.current = el;
    }
    return clipAudioRef.current;
  }, []);

  const ensureAnalyser = useCallback((el: HTMLAudioElement): AnalyserNode | null => {
    if (analyserRef.current) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return analyserRef.current;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      const src = ctx.createMediaElementSource(el);
      src.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceNodeRef.current = src;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return analyser;
    } catch {
      return null;
    }
  }, []);

  const loadAudioFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      const isAudioMime = file.type.startsWith('audio/');
      const isAudioExt = ALLOWED_AUDIO_EXTENSIONS.test(file.name);
      if (!isAudioMime && !isAudioExt) {
        setClip((prev) => ({
          ...prev,
          error: 'Choose an audio file (MP3, WAV, M4A, OGG, AAC, FLAC, or WebM).',
        }));
        return;
      }
      if (file.size <= 0 || file.size > MAX_AUDIO_CLIP_BYTES) {
        setClip((prev) => ({
          ...prev,
          error: 'Audio clip must be under 150 MB for instant local playback.',
        }));
        return;
      }

      if (clipUrlRef.current && clipUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(clipUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(file);
      clipUrlRef.current = nextUrl;

      const el = ensureClipElement();
      el.crossOrigin = 'anonymous';
      el.src = nextUrl;
      el.load();
      ensureAnalyser(el);

      setClip((prev) => ({
        ...prev,
        objectUrl: nextUrl,
        sourceKind: 'upload',
        fileName: file.name,
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        durationSec: 0,
        error: '',
      }));
    },
    [ensureAnalyser, ensureClipElement]
  );

  const loadAudioUrl = useCallback(
    (rawUrl: string): { ok: boolean; error?: string } => {
      const checked = validateExternalMediaUrl(rawUrl);
      if (!checked.ok) {
        setClip((prev) => ({ ...prev, error: checked.error }));
        return { ok: false, error: checked.error };
      }

      if (clipUrlRef.current && clipUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(clipUrlRef.current);
      }
      clipUrlRef.current = null;

      const el = ensureClipElement();
      // Remove crossOrigin so remote links without CORS headers can still play audio cleanly
      el.removeAttribute('crossorigin');
      el.src = checked.url;
      el.load();

      setClip((prev) => ({
        ...prev,
        objectUrl: checked.url,
        sourceKind: 'url',
        fileName: checked.fileName,
        mimeType: 'audio/*',
        sizeBytes: 0,
        durationSec: 0,
        error: '',
      }));
      return { ok: true };
    },
    [ensureClipElement]
  );

  const clearAudioClip = useCallback(() => {
    const el = clipAudioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (clipUrlRef.current && clipUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(clipUrlRef.current);
      clipUrlRef.current = null;
    }
    setClip(EMPTY_CLIP);
  }, []);

  const setClipMode = useCallback((mode: AudioClipMixMode) => {
    setClip((prev) => ({ ...prev, mode }));
  }, []);

  const setClipVolume = useCallback((volume: number) => {
    setClip((prev) => ({ ...prev, volume: Math.max(0, Math.min(1, volume)) }));
  }, []);

  const setClipOffset = useCallback((offsetSec: number) => {
    setClip((prev) => ({ ...prev, offsetSec: Math.max(-5, Math.min(5, offsetSec)) }));
  }, []);

  const setClipLoop = useCallback((loop: boolean) => {
    setClip((prev) => ({ ...prev, loop }));
  }, []);

  const dismissClipError = useCallback(() => {
    setClip((prev) => ({ ...prev, error: '' }));
  }, []);

  // Sync volume, mute, loop, and playback rate
  useEffect(() => {
    const el = clipAudioRef.current;
    if (!el || !clip.objectUrl) return;
    el.loop = clip.loop;
    el.muted = isMuted;
    const clampedMaster = Math.max(0, Math.min(1, masterVolume));
    el.volume = Math.max(0, Math.min(1, clip.volume * clampedMaster));
    const safeRate = Math.max(0.25, Math.min(16, speed));
    if (Math.abs(el.playbackRate - safeRate) > 0.01) {
      try {
        el.playbackRate = safeRate;
      } catch {
        // Some browsers cap audio element rate below 16x
      }
    }
    const pitchedEl = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchedEl) pitchedEl.preservesPitch = preservePitch;
    if ('webkitPreservesPitch' in pitchedEl) pitchedEl.webkitPreservesPitch = preservePitch;
    if ('mozPreservesPitch' in pitchedEl) pitchedEl.mozPreservesPitch = preservePitch;
  }, [clip.objectUrl, clip.loop, clip.volume, isMuted, masterVolume, speed, preservePitch]);

  // Sync playback position & play/pause state with tight drift correction
  useEffect(() => {
    const el = clipAudioRef.current;
    if (!el || !clip.objectUrl) return;

    const rawTarget = currentTime + clip.offsetSec;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;

    let targetPos = rawTarget;
    let outOfRange = false;
    if (targetPos < 0) {
      targetPos = 0;
      outOfRange = true;
    } else if (dur > 0 && targetPos >= dur) {
      if (clip.loop) {
        targetPos = targetPos % dur;
      } else {
        targetPos = Math.max(0, dur - 0.05);
        outOfRange = true;
      }
    }

    const driftTolerance = Math.max(0.28, Math.min(2.5, speed * 0.14));
    if (!outOfRange && Math.abs(el.currentTime - targetPos) > driftTolerance) {
      try {
        el.currentTime = targetPos;
      } catch {
        // Ignore seek before metadata ready
      }
    }

    if (isPlaying && !outOfRange) {
      ensureAnalyser(el);
      if (el.paused) {
        void el.play().catch(() => {});
      }
    } else if (!el.paused) {
      el.pause();
    }
  }, [clip.objectUrl, clip.offsetSec, clip.loop, isPlaying, currentTime, speed, ensureAnalyser]);

  // Revoke object URL and close AudioContext cleanly on unmount
  useEffect(() => {
    return () => {
      if (clipAudioRef.current) {
        clipAudioRef.current.pause();
        clipAudioRef.current.removeAttribute('src');
        clipAudioRef.current.load();
        clipAudioRef.current = null;
      }
      if (clipUrlRef.current && clipUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(clipUrlRef.current);
        clipUrlRef.current = null;
      }
      sourceNodeRef.current?.disconnect();
      analyserRef.current?.disconnect();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  return {
    clip,
    hasClip,
    isReplacingVideoAudio: hasClip && clip.mode === 'replace',
    analyserRef,
    loadAudioFile,
    loadAudioUrl,
    clearAudioClip,
    setClipMode,
    setClipVolume,
    setClipOffset,
    setClipLoop,
    dismissClipError,
  };
}
