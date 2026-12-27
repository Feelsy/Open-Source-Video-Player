import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  HardDriveDownload,
  Info,
  Loader2,
  Play,
  Scissors,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { SavedVideoClip } from '../types';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';
import {
  ClipQualityPreset,
  deleteSavedClip,
  downloadClipFile,
  fetchMediaCapabilities,
  formatClipClock,
  getSavedClipBlob,
  LiveClipRecorderController,
  MediaBackendCapabilities,
  probeMediaViaBackend,
  ProbedMediaInfo,
  renderRangeClipFromVideoUrl,
  saveVideoClip,
  shareClipFileOrDownload,
  startLiveClipRecording,
  transcodeClipViaBackend,
} from '../utils/videoClipper';
import {
  isDefaultVideoTransform,
  VideoTransformState,
} from './VideoTransformPanel';

interface VideoClipperPanelProps {
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  sourceLabel: string;
  activeMediaUrl: string;
  activeOriginalUrl: string;
  currentTime: number;
  duration: number;
  playbackSpeed: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  videoElement: HTMLVideoElement | null;
  canvasElement: HTMLCanvasElement | null;
  activeTransform?: VideoTransformState;
  monoAudioEnabled?: boolean;
  loudnessNormalizeEnabled?: boolean;
  clips: SavedVideoClip[];
  onRefreshClips: () => Promise<void>;
  onSeek: (sec: number) => void;
  onStartPreviewPlayback: (startSec: number) => void;
  onSaveClipToOfflineVault?: (clip: SavedVideoClip, blob: Blob) => Promise<void>;
  onClipRangeChange?: (range: { start: number; end: number; isClipping: boolean }) => void;
  onClose?: () => void;
}

function formatSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

export const VideoClipperPanel: React.FC<VideoClipperPanelProps> = ({
  sourceType,
  sourceLabel,
  activeMediaUrl,
  activeOriginalUrl,
  currentTime,
  duration,
  playbackSpeed,
  loopEnabled,
  loopStart,
  loopEnd,
  videoElement,
  canvasElement,
  activeTransform,
  monoAudioEnabled = false,
  loudnessNormalizeEnabled = false,
  clips,
  onRefreshClips,
  onSeek,
  onStartPreviewPlayback,
  onSaveClipToOfflineVault,
  onClipRangeChange,
  onClose,
}) => {
  const maxDur = Math.max(1, duration || 24);
  const [clipStart, setClipStart] = useState<number>(0);
  const [clipEnd, setClipEnd] = useState<number>(Math.min(15, maxDur));
  const [clipTitle, setClipTitle] = useState<string>('');
  const [clipSpeed, setClipSpeed] = useState<number>(1);
  const [qualityPreset, setQualityPreset] = useState<ClipQualityPreset>('balanced');
  const [exportFormat, setExportFormat] = useState<'mp4' | 'webm'>('mp4');
  const [capabilities, setCapabilities] = useState<MediaBackendCapabilities | null>(null);
  const [useServerEncode, setUseServerEncode] = useState<boolean>(true);
  const [bakeTransform, setBakeTransform] = useState<boolean>(true);
  const [isEncodingServer, setIsEncodingServer] = useState<boolean>(false);
  const [isProbing, setIsProbing] = useState<boolean>(false);
  const [probedInfo, setProbedInfo] = useState<ProbedMediaInfo | null>(null);

  const [isRenderingRange, setIsRenderingRange] = useState<boolean>(false);
  const [renderProgressPct, setRenderProgressPct] = useState<number>(0);
  const renderAbortRef = useRef<AbortController | null>(null);

  const [isLiveRecording, setIsLiveRecording] = useState<boolean>(false);
  const [liveElapsedSec, setLiveElapsedSec] = useState<number>(0);
  const liveControllerRef = useRef<LiveClipRecorderController | null>(null);
  const liveStartMediaSecRef = useRef<number>(0);

  const [clipError, setClipError] = useState<string>('');
  const [clipNotice, setClipNotice] = useState<string>('');

  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const [previewClipUrl, setPreviewClipUrl] = useState<string>('');
  const [savedToOfflineId, setSavedToOfflineId] = useState<string | null>(null);

  const hasActiveTransform = Boolean(activeTransform && !isDefaultVideoTransform(activeTransform));

  useEffect(() => {
    let alive = true;
    void fetchMediaCapabilities().then((caps) => {
      if (!alive || !caps) return;
      setCapabilities(caps);
      if (!caps.ffmpegAvailable) {
        setUseServerEncode(false);
      } else if (caps.encoders.h264) {
        setExportFormat('mp4');
      } else if (caps.encoders.vp9) {
        setExportFormat('webm');
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setProbedInfo(null);
  }, [activeOriginalUrl, activeMediaUrl]);

  // Clamp bounds when active media duration changes
  useEffect(() => {
    setClipStart((prevStart) => {
      const clampedStart = Math.max(0, Math.min(prevStart, Math.max(0, maxDur - 0.5)));
      setClipEnd((prevEnd) => {
        const baseline = prevEnd <= clampedStart ? Math.min(maxDur, clampedStart + 15) : prevEnd;
        return Math.min(maxDur, Math.max(clampedStart + 0.5, baseline));
      });
      return clampedStart;
    });
  }, [maxDur]);

  // Report active clipper range to parent player so the ended-screen action can replay the clip
  useEffect(() => {
    if (!onClipRangeChange) return;
    const isClipping =
      isRenderingRange ||
      isLiveRecording ||
      previewClipId !== null ||
      clipTitle.trim().length > 0 ||
      clipStart > 0.1 ||
      (maxDur > 1 && clipEnd < Math.min(15, maxDur) - 0.1) ||
      (maxDur > 15 && Math.abs(clipEnd - 15) > 0.25);
    onClipRangeChange({
      start: clipStart,
      end: clipEnd,
      isClipping,
    });
  }, [
    onClipRangeChange,
    clipStart,
    clipEnd,
    maxDur,
    isRenderingRange,
    isLiveRecording,
    previewClipId,
    clipTitle,
  ]);

  // Live recording timer
  useEffect(() => {
    if (!isLiveRecording) {
      setLiveElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setLiveElapsedSec((Date.now() - started) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isLiveRecording]);

  // Revoke preview URL & abort render on unmount
  useEffect(() => {
    return () => {
      renderAbortRef.current?.abort();
      liveControllerRef.current?.cancel();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewClipUrl) {
        URL.revokeObjectURL(previewClipUrl);
      }
    };
  }, [previewClipUrl]);

  const showTempNotice = (msg: string) => {
    setClipNotice(msg);
    window.setTimeout(() => {
      setClipNotice((cur) => (cur === msg ? '' : cur));
    }, 4500);
  };

  const supportsRangeRender =
    (sourceType === 'url' || sourceType === 'file') && Boolean(activeMediaUrl);

  const handleStartChange = (next: number) => {
    const clamped = Math.max(0, Math.min(next, Math.max(0, clipEnd - 0.5)));
    setClipStart(Math.round(clamped * 10) / 10);
  };

  const handleEndChange = (next: number) => {
    const clamped = Math.min(maxDur, Math.max(clipStart + 0.5, next));
    setClipEnd(Math.round(clamped * 10) / 10);
  };

  const handleUseLast15s = () => {
    const end = Math.max(1, Math.min(maxDur, currentTime > 0.5 ? currentTime : Math.min(15, maxDur)));
    const start = Math.max(0, end - 15);
    setClipStart(Math.round(start * 10) / 10);
    setClipEnd(Math.round(end * 10) / 10);
  };

  const handleCopyLoopBounds = () => {
    const safeStart = Math.max(0, Math.min(loopStart, Math.max(0, maxDur - 0.5)));
    const safeEnd = Math.min(maxDur, Math.max(safeStart + 0.5, loopEnd));
    setClipStart(Math.round(safeStart * 10) / 10);
    setClipEnd(Math.round(safeEnd * 10) / 10);
  };

  const buildTitle = (start: number, end: number) => {
    const custom = clipTitle.trim();
    if (custom) return custom;
    const base = sourceLabel || 'Velox Video';
    return `${base} Clip (${formatClipClock(start)}–${formatClipClock(end)})`;
  };

  const handleCreateRangeClip = async () => {
    if (!supportsRangeRender) {
      setClipError(
        'Exact range rendering works on direct .mp4/.webm streams and local files. Use Record Live Clip below for embeds or adaptive streams.'
      );
      return;
    }

    setClipError('');
    setClipNotice('');
    setIsRenderingRange(true);
    setRenderProgressPct(2);

    const abortController = new AbortController();
    renderAbortRef.current = abortController;

    const serverReady = Boolean(useServerEncode && capabilities?.ffmpegAvailable);
    const transformToBake =
      bakeTransform && hasActiveTransform && activeTransform
        ? {
            zoom: activeTransform.zoom,
            rotateDeg: activeTransform.rotateDeg,
            flipH: activeTransform.flipH,
            flipV: activeTransform.flipV,
          }
        : undefined;

    try {
      const result = await renderRangeClipFromVideoUrl({
        mediaUrl: activeMediaUrl,
        startSec: clipStart,
        endSec: clipEnd,
        speed: serverReady ? 1 : clipSpeed,
        quality: qualityPreset,
        transform: serverReady ? undefined : transformToBake,
        signal: abortController.signal,
        onProgress: (pct) => setRenderProgressPct(serverReady ? Math.round(pct * 0.72) : pct),
      });

      let finalBlob = result.blob;
      let finalMime = result.mimeType;
      let finalDuration = result.durationSec;
      let encodedLabel = '';

      if (serverReady && finalBlob.size <= (capabilities?.maxInputBytes || 120 * 1024 * 1024)) {
        setIsEncodingServer(true);
        setRenderProgressPct(80);
        try {
          const encoded = await transcodeClipViaBackend({
            blob: finalBlob,
            format: exportFormat,
            quality: qualityPreset,
            speed: clipSpeed,
            transform: transformToBake,
            monoAudio: monoAudioEnabled,
            normalizeLoudness: loudnessNormalizeEnabled,
            signal: abortController.signal,
          });
          finalBlob = encoded.blob;
          finalMime = encoded.mimeType;
          finalDuration = Math.max(0.2, result.durationSec / Math.max(0.25, Math.min(4, clipSpeed)));
          encodedLabel = ` · ${exportFormat.toUpperCase()} (${encoded.encoder})`;
          setRenderProgressPct(98);
        } catch (encErr) {
          if (encErr instanceof DOMException && encErr.name === 'AbortError') {
            throw new Error('Clip export cancelled.');
          }
          showTempNotice('Server encoder fell back to browser-rendered clip.');
        } finally {
          setIsEncodingServer(false);
        }
      }

      const record: SavedVideoClip = {
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: buildTitle(clipStart, clipEnd),
        sourceLabel: sourceLabel || 'Velox Video',
        sourceUrl: activeOriginalUrl || undefined,
        startSec: clipStart,
        endSec: clipEnd,
        durationSec: finalDuration,
        playbackSpeed: clipSpeed,
        mimeType: finalMime,
        sizeBytes: finalBlob.size,
        captureMethod: result.captureMethod,
        thumbnailDataUrl: result.thumbnailDataUrl,
        createdAt: Date.now(),
      };

      await saveVideoClip(record, finalBlob);
      await onRefreshClips();
      setClipTitle('');
      showTempNotice(
        `Saved clip "${record.title}" (${formatSizeMb(record.sizeBytes)}${encodedLabel}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create video clip.';
      if (msg !== 'Clip export cancelled.') {
        setClipError(msg);
      } else {
        showTempNotice('Clip export cancelled.');
      }
    } finally {
      setIsEncodingServer(false);
      setIsRenderingRange(false);
      setRenderProgressPct(0);
      renderAbortRef.current = null;
    }
  };

  const finalizeLiveController = async (controller: LiveClipRecorderController) => {
    const serverReady = Boolean(useServerEncode && capabilities?.ffmpegAvailable);
    const transformToBake =
      bakeTransform && hasActiveTransform && activeTransform
        ? {
            zoom: activeTransform.zoom,
            rotateDeg: activeTransform.rotateDeg,
            flipH: activeTransform.flipH,
            flipV: activeTransform.flipV,
          }
        : undefined;

    try {
      const result = await controller.stop();
      const startMark = Math.round(liveStartMediaSecRef.current * 10) / 10;
      const endMark = Math.round((startMark + result.durationSec * playbackSpeed) * 10) / 10;

      let finalBlob = result.blob;
      let finalMime = result.mimeType;
      let encodedLabel = '';

      if (serverReady && finalBlob.size <= (capabilities?.maxInputBytes || 120 * 1024 * 1024)) {
        setIsEncodingServer(true);
        try {
          const encoded = await transcodeClipViaBackend({
            blob: finalBlob,
            format: exportFormat,
            quality: qualityPreset,
            speed: 1,
            transform: transformToBake,
            monoAudio: monoAudioEnabled,
            normalizeLoudness: loudnessNormalizeEnabled,
          });
          finalBlob = encoded.blob;
          finalMime = encoded.mimeType;
          encodedLabel = ` · ${exportFormat.toUpperCase()} (${encoded.encoder})`;
        } catch {
          showTempNotice('Saved browser recording (server transcode skipped).');
        } finally {
          setIsEncodingServer(false);
        }
      }

      const record: SavedVideoClip = {
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: buildTitle(startMark, endMark),
        sourceLabel: sourceLabel || 'Velox Video',
        sourceUrl: activeOriginalUrl || undefined,
        startSec: startMark,
        endSec: endMark,
        durationSec: result.durationSec,
        playbackSpeed,
        mimeType: finalMime,
        sizeBytes: finalBlob.size,
        captureMethod: result.captureMethod,
        thumbnailDataUrl: result.thumbnailDataUrl,
        createdAt: Date.now(),
      };

      await saveVideoClip(record, finalBlob);
      await onRefreshClips();
      setClipTitle('');
      showTempNotice(
        `Saved live clip "${record.title}" (${formatSizeMb(record.sizeBytes)}${encodedLabel}).`
      );
    } catch (err) {
      setClipError(err instanceof Error ? err.message : 'Failed to save recorded video clip.');
    } finally {
      setIsEncodingServer(false);
      setIsLiveRecording(false);
      liveControllerRef.current = null;
    }
  };

  const handleInspectStream = async () => {
    const probeUrl = activeOriginalUrl || activeMediaUrl;
    if (!probeUrl || !/^https?:\/\//i.test(probeUrl)) {
      setClipError('Stream inspection works on direct HTTP/HTTPS video links.');
      return;
    }
    setClipError('');
    setIsProbing(true);
    try {
      const info = await probeMediaViaBackend(probeUrl);
      setProbedInfo(info);
    } catch (err) {
      setClipError(err instanceof Error ? err.message : 'Could not inspect stream metadata.');
    } finally {
      setIsProbing(false);
    }
  };

  const handleToggleLiveClipRecording = async () => {
    setClipError('');
    setClipNotice('');

    if (isLiveRecording && liveControllerRef.current) {
      await finalizeLiveController(liveControllerRef.current);
      return;
    }

    const preferTabCapture =
      sourceType === 'youtube' || sourceType === 'vimeo' || sourceType === 'twitch';
    const sourceEl = sourceType === 'sample' ? canvasElement : videoElement;
    liveStartMediaSecRef.current = currentTime;

    try {
      const controller = await startLiveClipRecording({
        sourceEl,
        preferTabCapture,
        onAutoStop: () => {
          if (liveControllerRef.current === controller) {
            void finalizeLiveController(controller);
          }
        },
      });
      liveControllerRef.current = controller;
      setIsLiveRecording(true);
    } catch (err) {
      setClipError(
        err instanceof Error
          ? err.message
          : 'Could not start live clip capture. Allow tab capture permissions or load a direct video.'
      );
    }
  };

  const handleTogglePreviewClip = async (clip: SavedVideoClip) => {
    setClipError('');
    if (previewClipId === clip.id) {
      setPreviewClipId(null);
      if (previewClipUrl) {
        URL.revokeObjectURL(previewClipUrl);
        setPreviewClipUrl('');
      }
      return;
    }

    const blob = await getSavedClipBlob(clip.id);
    if (!blob) {
      setClipError('Clip file data could not be found in local storage.');
      return;
    }

    if (previewClipUrl) {
      URL.revokeObjectURL(previewClipUrl);
    }
    const nextUrl = URL.createObjectURL(blob);
    setPreviewClipUrl(nextUrl);
    setPreviewClipId(clip.id);
  };

  const handleDownloadClip = async (clip: SavedVideoClip) => {
    setClipError('');
    const blob = await getSavedClipBlob(clip.id);
    if (!blob) {
      setClipError('Clip file data could not be found.');
      return;
    }
    const filename = downloadClipFile(clip, blob);
    showTempNotice(`Exported "${filename}" to your device.`);
  };

  const handleShareClip = async (clip: SavedVideoClip) => {
    setClipError('');
    const blob = await getSavedClipBlob(clip.id);
    if (!blob) {
      setClipError('Clip file data could not be found.');
      return;
    }
    const outcome = await shareClipFileOrDownload(clip, blob);
    if (outcome === 'shared') {
      showTempNotice(`Shared "${clip.title}" file.`);
    } else if (outcome === 'downloaded') {
      showTempNotice(
        `Browser share sheet unavailable for files—exported clip directly so you can share it.`
      );
    }
  };

  const handleSaveToOffline = async (clip: SavedVideoClip) => {
    if (!onSaveClipToOfflineVault) return;
    const blob = await getSavedClipBlob(clip.id);
    if (!blob) return;
    await onSaveClipToOfflineVault(clip, blob);
    setSavedToOfflineId(clip.id);
    window.setTimeout(() => {
      setSavedToOfflineId((cur) => (cur === clip.id ? null : cur));
    }, 2500);
    showTempNotice(`Added "${clip.title}" to Offline Library & Queue.`);
  };

  const handleDeleteClip = async (id: string) => {
    if (previewClipId === id) {
      setPreviewClipId(null);
      if (previewClipUrl) {
        URL.revokeObjectURL(previewClipUrl);
        setPreviewClipUrl('');
      }
    }
    await deleteSavedClip(id);
    await onRefreshClips();
  };

  const clipSpan = Math.max(0.5, clipEnd - clipStart);
  const clipSpeedChoices = [0.5, 1, 1.5, 2];

  return (
    <section
      id="velox-video-clipper"
      aria-label="Video Clipper and Shareable Clip Exports"
      className={`rounded-xl bg-[#0D111C] border p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)] space-y-4 ${
        onClose ? 'border-[#00F0FF]/40' : 'border-[#23304C]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#00F0FF]" />
            Video Clipper
          </h2>
          <p className="text-xs text-[#8A9BB8] mt-0.5 font-mono-tabular">
            {clips.length} saved {clips.length === 1 ? 'clip' : 'clips'}
            <span aria-hidden="true"> · </span>
            Export shareable video files from {sourceLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUseLast15s}
            className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
          >
            Last 15s
          </button>
          {loopEnabled && loopEnd > loopStart && (
            <button
              type="button"
              onClick={handleCopyLoopBounds}
              className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#00F0FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
            >
              Use A–B Loop
            </button>
          )}
          <button
            type="button"
            onClick={() => onStartPreviewPlayback(clipStart)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 text-[#00F0FF]" />
            Preview Trim
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Video Clipper"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Trim Range & Title Composer */}
      <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={clipTitle}
            onChange={(e) => setClipTitle(e.target.value)}
            placeholder={`Clip name (optional, defaults to "${sourceLabel} Clip")`}
            aria-label="Clip title"
            className="flex-1 min-h-[44px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D111C] border border-[#23304C] shrink-0">
            <span className="px-2 text-[11px] text-[#8A9BB8] whitespace-nowrap">Speed</span>
            {clipSpeedChoices.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setClipSpeed(spd)}
                className={`min-h-[34px] px-2.5 rounded-md font-mono-tabular text-xs font-bold transition whitespace-nowrap ${
                  Math.abs(clipSpeed - spd) < 0.01
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>

        {/* Start / End Markers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#8A9BB8]">
                Start (In):{' '}
                <strong className="font-mono-tabular text-[#00F0FF]">
                  {formatClipClock(clipStart)}
                </strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSeek(clipStart)}
                  className="min-h-[32px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[11px] text-[#C7D4EA] hover:border-[#00F0FF]/50"
                >
                  Seek
                </button>
                <button
                  type="button"
                  onClick={() => handleStartChange(currentTime)}
                  className="min-h-[32px] px-2.5 rounded bg-[#151B2B] border border-[#293858] text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                >
                  Set Current
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={maxDur}
              step={0.1}
              value={Math.min(clipStart, maxDur)}
              onChange={(e) => handleStartChange(parseFloat(e.target.value))}
              aria-label="Clip start timestamp"
              className="studio-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#8A9BB8]">
                End (Out):{' '}
                <strong className="font-mono-tabular text-[#FF2A6D]">
                  {formatClipClock(clipEnd)}
                </strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSeek(clipEnd)}
                  className="min-h-[32px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[11px] text-[#C7D4EA] hover:border-[#00F0FF]/50"
                >
                  Seek
                </button>
                <button
                  type="button"
                  onClick={() => handleEndChange(currentTime)}
                  className="min-h-[32px] px-2.5 rounded bg-[#151B2B] border border-[#293858] text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                >
                  Set Current
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={maxDur}
              step={0.1}
              value={Math.min(clipEnd, maxDur)}
              onChange={(e) => handleEndChange(parseFloat(e.target.value))}
              aria-label="Clip end timestamp"
              className="studio-slider"
            />
          </div>
        </div>

        {/* Encoding & Processing Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D111C] border border-[#23304C]">
            <span className="px-1.5 text-[11px] text-[#8A9BB8]">Quality</span>
            {(['compact', 'balanced', 'high'] as ClipQualityPreset[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQualityPreset(q)}
                className={`min-h-[30px] px-2 rounded-md text-[11px] font-semibold capitalize transition ${
                  qualityPreset === q
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D111C] border border-[#23304C]">
            <span className="px-1.5 text-[11px] text-[#8A9BB8]">Format</span>
            {(['mp4', 'webm'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setExportFormat(fmt)}
                className={`min-h-[30px] px-2 rounded-md font-mono-tabular text-[11px] font-bold uppercase transition ${
                  exportFormat === fmt
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          {capabilities?.ffmpegAvailable && (
            <button
              type="button"
              onClick={() => setUseServerEncode((prev) => !prev)}
              aria-pressed={useServerEncode}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                useServerEncode
                  ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                  : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
              title="Transcode on the server with H.264/VP9 faststart, loudness normalization, and clean speed curves"
            >
              <Sparkles className="w-3.5 h-3.5" />
              HD Encode
            </button>
          )}

          {hasActiveTransform && (
            <button
              type="button"
              onClick={() => setBakeTransform((prev) => !prev)}
              aria-pressed={bakeTransform}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                bakeTransform
                  ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                  : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              Bake Zoom/Rotate
            </button>
          )}

          {capabilities?.ffprobeAvailable &&
            (sourceType === 'url' || sourceType === 'hls') &&
            /^https?:\/\//i.test(activeOriginalUrl || activeMediaUrl) && (
              <button
                type="button"
                disabled={isProbing}
                onClick={() => void handleInspectStream()}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0D111C] border border-[#23304C] px-2.5 text-[11px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50 transition disabled:opacity-50"
              >
                {isProbing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F0FF]" />
                ) : (
                  <Info className="w-3.5 h-3.5 text-[#00F0FF]" />
                )}
                Stream Info
              </button>
            )}
        </div>

        {probedInfo && (
          <div className="rounded-lg bg-[#0D111C] border border-[#23304C] px-3 py-2 text-[11px] font-mono-tabular text-[#C7D4EA] flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[#00F0FF] font-semibold uppercase">{probedInfo.formatName}</span>
            {probedInfo.video && (
              <span>
                Video: {probedInfo.video.codec.toUpperCase()} {probedInfo.video.width}×
                {probedInfo.video.height}
                {probedInfo.video.fps ? ` @ ${probedInfo.video.fps}fps` : ''}
              </span>
            )}
            {probedInfo.audio && (
              <span>
                Audio: {probedInfo.audio.codec.toUpperCase()} {probedInfo.audio.channels}ch
                {probedInfo.audio.sampleRate
                  ? ` ${(probedInfo.audio.sampleRate / 1000).toFixed(1)}kHz`
                  : ''}
              </span>
            )}
            {probedInfo.bitRate ? (
              <span>{Math.round(probedInfo.bitRate / 1000)} kbps</span>
            ) : null}
          </div>
        )}

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <p className="text-xs font-mono-tabular text-[#8A9BB8]">
            Selection: {clipSpan.toFixed(1)}s
            <span aria-hidden="true"> · </span>
            Output: {(clipSpan / clipSpeed).toFixed(1)}s
            {(monoAudioEnabled || loudnessNormalizeEnabled) &&
              useServerEncode &&
              capabilities?.ffmpegAvailable && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[#00F0FF]">
                    {[monoAudioEnabled ? 'Mono' : '', loudnessNormalizeEnabled ? 'Loudness Norm' : '']
                      .filter(Boolean)
                      .join(' + ')}
                  </span>
                </>
              )}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {supportsRangeRender && (
              <button
                type="button"
                disabled={isRenderingRange || isLiveRecording || isEncodingServer}
                onClick={() => void handleCreateRangeClip()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] active:scale-[0.98] transition whitespace-nowrap disabled:opacity-55"
              >
                {isRenderingRange ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {isEncodingServer ? 'Encoding...' : `Rendering ${renderProgressPct}%`}
                  </>
                ) : (
                  <>
                    <Scissors className="w-4 h-4" />
                    Create Range Clip
                  </>
                )}
              </button>
            )}

            {isRenderingRange && (
              <button
                type="button"
                onClick={() => renderAbortRef.current?.abort()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-semibold text-[#FF6B9A] hover:border-[#FF2A6D]/60 transition whitespace-nowrap"
              >
                <X className="w-4 h-4" />
                Cancel
              </button>
            )}

            <button
              type="button"
              disabled={isRenderingRange || isEncodingServer}
              onClick={() => void handleToggleLiveClipRecording()}
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition whitespace-nowrap disabled:opacity-55 ${
                isLiveRecording
                  ? 'bg-[#FF2A6D] text-white shadow-[0_0_14px_rgba(255,42,109,0.35)]'
                  : supportsRangeRender
                    ? 'bg-[#151B2B] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                    : 'bg-[#00F0FF] text-[#07080D] hover:bg-[#4DF5FF]'
              }`}
            >
              {isLiveRecording ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop &amp; Save ({liveElapsedSec.toFixed(1)}s)
                </>
              ) : isEncodingServer ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Encoding...
                </>
              ) : (
                <>
                  <Video className="w-4 h-4" />
                  {sourceType === 'youtube' || sourceType === 'vimeo' || sourceType === 'twitch'
                    ? 'Record Tab Clip (Audio)'
                    : 'Record Live Clip'}
                </>
              )}
            </button>
          </div>
        </div>

        {(sourceType === 'youtube' ||
          sourceType === 'vimeo' ||
          sourceType === 'twitch' ||
          sourceType === 'hls') && (
          <p className="text-[11px] text-[#8A9BB8]">
            {sourceType === 'hls'
              ? 'Play your HLS stream and tap Record Live Clip to save clips directly from the active player.'
              : 'Embedded YouTube, Vimeo, and Twitch players isolate media bytes in iframes—use Record Tab Clip to capture video and audio cleanly from the active tab.'}
          </p>
        )}

        {(isRenderingRange || isEncodingServer) && (
          <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden">
            <div
              className="h-full bg-[#00F0FF] transition-all duration-150"
              style={{ width: `${Math.max(4, isEncodingServer ? 85 : renderProgressPct)}%` }}
            />
          </div>
        )}
      </div>

      {clipError && (
        <ActionableErrorBanner
          compact
          kind="media"
          error={clipError}
          onDismiss={() => setClipError('')}
        />
      )}
      {clipNotice && <p className="text-xs text-[#00F0FF]">{clipNotice}</p>}

      {/* Saved Clips List */}
      {clips.length === 0 ? (
        <EmptyStateCard
          compact
          visual="clips"
          title="No saved clips yet"
          description="Set Start and End markers above or record live while watching to export shareable video clips."
        />
      ) : (
        <ul className="divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910] overflow-hidden">
          {clips.map((clip) => {
            const isPreviewing = previewClipId === clip.id && Boolean(previewClipUrl);
            const justSavedOffline = savedToOfflineId === clip.id;
            return (
              <li key={clip.id} className="p-3 space-y-2.5 hover:bg-[#101626]/70 transition">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-24 sm:w-28 aspect-video rounded-md overflow-hidden bg-[#151B2B] border border-[#23304C] shrink-0 relative flex items-center justify-center">
                      {clip.thumbnailDataUrl ? (
                        <img
                          src={clip.thumbnailDataUrl}
                          alt={clip.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-5 h-5 text-[#00F0FF]/80" />
                      )}
                      <span className="absolute bottom-1 right-1 rounded bg-[#07080D]/90 border border-[#23304C] px-1 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#E6F1FF] leading-none">
                        {clip.durationSec.toFixed(1)}s
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-medium text-[#E6F1FF] truncate">
                        {clip.title}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#8A9BB8] truncate mt-0.5">
                        {formatClipClock(clip.startSec)}–{formatClipClock(clip.endSec)}
                        <span aria-hidden="true"> · </span>
                        {clip.playbackSpeed.toFixed(2)}x
                        <span aria-hidden="true"> · </span>
                        {formatSizeMb(clip.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePreviewClip(clip)}
                      className={`min-h-[38px] inline-flex items-center gap-1 rounded-md px-2.5 text-xs font-semibold border transition whitespace-nowrap ${
                        isPreviewing
                          ? 'bg-[#00F0FF]/15 border-[#00F0FF]/50 text-[#00F0FF]'
                          : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 text-[#00F0FF]" />
                      {isPreviewing ? 'Hide' : 'Preview'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleShareClip(clip)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share File
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDownloadClip(clip)}
                      aria-label={`Export ${clip.title}`}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                      Export
                    </button>

                    {onSaveClipToOfflineVault && (
                      <button
                        type="button"
                        onClick={() => void handleSaveToOffline(clip)}
                        aria-label={`Save ${clip.title} to Offline Vault`}
                        title="Save to Offline Vault"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
                      >
                        <HardDriveDownload className="w-3.5 h-3.5" />
                        {justSavedOffline && <span className="sr-only">Saved</span>}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDeleteClip(clip.id)}
                      aria-label={`Delete clip ${clip.title}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isPreviewing && (
                  <div className="rounded-lg overflow-hidden border border-[#23304C] bg-black">
                    <video
                      src={previewClipUrl}
                      controls
                      autoPlay
                      playsInline
                      className="w-full max-h-64 object-contain"
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
