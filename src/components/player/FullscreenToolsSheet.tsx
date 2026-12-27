import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Film,
  Headphones,
  ImagePlus,
  Link2,
  Loader2,
  PenTool,
  Repeat,
  RotateCcw,
  Trash2,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { AudioClipMixMode, LocalAudioClipState } from '../../hooks/useAudioClipSync';
import { formatClockSec } from '../../utils/appWatchHistory';
import { probeImageUrl, validateExternalMediaUrl } from '../../utils/overlayUrl';
import type { DrawStencilImage, TempOverlayImage } from '../FullscreenAnnotationOverlay';

export type FullscreenToolTab = 'draw' | 'image' | 'gif' | 'audio';

interface FullscreenToolsSheetProps {
  open: boolean;
  activeTab: FullscreenToolTab;
  onSelectTab: (tab: FullscreenToolTab) => void;
  onClose: () => void;
  // Draw + Stencil
  drawMode: boolean;
  onToggleDrawMode: () => void;
  drawStencil: DrawStencilImage | null;
  onUploadStencilFile: (file: File | null | undefined) => void;
  onApplyStencilUrl: (url: string, fileName: string) => void;
  onChangeStencilOpacity: (opacity: number) => void;
  onRemoveStencil: () => void;
  // Foreground Image / GIF overlays
  overlayImage: TempOverlayImage | null;
  onTriggerUploadImage: () => void;
  onTriggerUploadGif: () => void;
  onApplyOverlayUrl: (url: string, fileName: string, isGif: boolean) => void;
  onRemoveOverlayImage: () => void;
  // Audio-Only & Audio Clip
  audioOnlyMode: boolean;
  clip: LocalAudioClipState;
  onToggleAudioOnly: (enabled: boolean) => void;
  onUploadAudioFile: (file: File | null | undefined) => void;
  onLoadAudioUrl: (rawUrl: string) => { ok: boolean; error?: string };
  onChangeAudioMode: (mode: AudioClipMixMode) => void;
  onChangeAudioVolume: (vol: number) => void;
  onChangeAudioOffset: (offsetSec: number) => void;
  onToggleAudioLoop: (loop: boolean) => void;
  onClearAudioClip: () => void;
  onDismissAudioError: () => void;
}

const TOOL_TABS: Array<{ id: FullscreenToolTab; label: string; icon: React.ReactNode }> = [
  { id: 'draw', label: 'Draw', icon: <PenTool className="w-3.5 h-3.5" /> },
  { id: 'image', label: 'Image', icon: <ImagePlus className="w-3.5 h-3.5" /> },
  { id: 'gif', label: 'GIF', icon: <Film className="w-3.5 h-3.5" /> },
  { id: 'audio', label: 'Audio', icon: <AudioWaveform className="w-3.5 h-3.5" /> },
];

export const FullscreenToolsSheet: React.FC<FullscreenToolsSheetProps> = ({
  open,
  activeTab,
  onSelectTab,
  onClose,
  drawMode,
  onToggleDrawMode,
  drawStencil,
  onUploadStencilFile,
  onApplyStencilUrl,
  onChangeStencilOpacity,
  onRemoveStencil,
  overlayImage,
  onTriggerUploadImage,
  onTriggerUploadGif,
  onApplyOverlayUrl,
  onRemoveOverlayImage,
  audioOnlyMode,
  clip,
  onToggleAudioOnly,
  onUploadAudioFile,
  onLoadAudioUrl,
  onChangeAudioMode,
  onChangeAudioVolume,
  onChangeAudioOffset,
  onToggleAudioLoop,
  onClearAudioClip,
  onDismissAudioError,
}) => {
  const [sourceMode, setSourceMode] = useState<'upload' | 'link'>('upload');
  const [stencilUrl, setStencilUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [gifUrl, setGifUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkNotice, setLinkNotice] = useState('');
  const stencilInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLinkError('');
    setLinkNotice('');
  }, [activeTab, sourceMode]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  if (!open) return null;

  const handleLoadImageLikeLink = async (
    raw: string,
    target: 'stencil' | 'image' | 'gif'
  ) => {
    setLinkError('');
    setLinkNotice('');
    const checked = validateExternalMediaUrl(raw);
    if (!checked.ok) {
      setLinkError(checked.error);
      return;
    }

    setLinkLoading(true);
    const loaded = await probeImageUrl(checked.url);
    setLinkLoading(false);

    if (!loaded) {
      setLinkError(
        'Could not load that image link. Make sure it points directly to an image file and allows hotlinking.'
      );
      return;
    }

    if (target === 'stencil') {
      onApplyStencilUrl(checked.url, checked.fileName);
      setLinkNotice('Loaded draw stencil background.');
    } else if (target === 'gif') {
      onApplyOverlayUrl(checked.url, checked.fileName, true);
      setLinkNotice('Loaded GIF overlay from link.');
    } else {
      onApplyOverlayUrl(checked.url, checked.fileName, false);
      setLinkNotice('Loaded image overlay from link.');
    }
  };

  const handleLoadAudioLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError('');
    setLinkNotice('');
    const res = onLoadAudioUrl(audioUrl);
    if (!res.ok) {
      setLinkError(res.error || 'Enter a valid direct audio link.');
      return;
    }
    setLinkNotice('Loaded audio clip from link.');
  };

  const hasAudioClip = Boolean(clip.objectUrl);

  return (
    <div
      role="dialog"
      aria-label="Fullscreen overlay and audio tools"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute top-14 right-3 z-[48] w-[312px] sm:w-[356px] max-w-[calc(100%-24px)] max-h-[calc(100%-88px)] overflow-y-auto rounded-xl bg-[#0A0E17]/96 border border-[#293858] shadow-[0_18px_48px_rgba(0,0,0,0.75)] backdrop-blur-md p-4 space-y-3.5 text-[#E6F1FF]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-[#E6F1FF] truncate">
          Overlays &amp; Audio
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close overlays and audio panel"
          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tool Tabs */}
      <div
        role="tablist"
        aria-label="Overlay tool type"
        className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#07080D] border border-[#22304C]"
      >
        {TOOL_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSelectTab(tab.id)}
              className={`min-h-[36px] inline-flex flex-col sm:flex-row items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-semibold transition whitespace-nowrap ${
                isSelected
                  ? 'bg-[#00F0FF]/18 text-[#00F0FF] border border-[#00F0FF]/60'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF] border border-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Upload File vs Paste Link Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D111C] border border-[#1E2A42]">
        <button
          type="button"
          onClick={() => setSourceMode('upload')}
          aria-pressed={sourceMode === 'upload'}
          className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
            sourceMode === 'upload'
              ? 'bg-[#151B2B] text-[#E6F1FF] border border-[#293858]'
              : 'text-[#8A9BB8] hover:text-[#E6F1FF] border border-transparent'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          Upload File
        </button>
        <button
          type="button"
          onClick={() => setSourceMode('link')}
          aria-pressed={sourceMode === 'link'}
          className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
            sourceMode === 'link'
              ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/45'
              : 'text-[#8A9BB8] hover:text-[#E6F1FF] border border-transparent'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          Paste Link
        </button>
      </div>

      {/* Inline Feedback */}
      {linkError && (
        <div
          role="alert"
          className="rounded-lg bg-[#24121D] border border-[#FF2A6D]/55 px-3 py-2 text-[11px] text-[#FF9BB8] flex items-start justify-between gap-2"
        >
          <span>{linkError}</span>
          <button
            type="button"
            onClick={() => setLinkError('')}
            aria-label="Dismiss error"
            className="shrink-0 text-[#FF6B9A] hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {linkNotice && !linkError && (
        <p className="text-[11px] text-[#00F0FF] font-medium">{linkNotice}</p>
      )}

      {/* TAB: DRAW + STENCIL */}
      {activeTab === 'draw' && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              onToggleDrawMode();
              if (!drawMode) onClose();
            }}
            aria-pressed={drawMode}
            className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition ${
              drawMode
                ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                : 'bg-[#151B2B] border-[#00F0FF]/55 text-[#00F0FF] hover:bg-[#00F0FF]/12'
            }`}
          >
            <PenTool className="w-4 h-4" />
            {drawMode ? 'Stop Drawing' : 'Start Freehand Drawing'}
          </button>

          <div className="pt-2 border-t border-[#1E2A42] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#C7D4EA]">
                Draw Stencil Background
              </span>
              {drawStencil && (
                <button
                  type="button"
                  onClick={onRemoveStencil}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FF6B9A] hover:underline"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>

            {sourceMode === 'upload' ? (
              <>
                <input
                  ref={stencilInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    onUploadStencilFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => stencilInputRef.current?.click()}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#121726] border border-dashed border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 hover:text-[#00F0FF] transition"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {drawStencil ? 'Replace Stencil Image' : 'Upload Stencil Image'}
                  </span>
                </button>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLoadImageLikeLink(stencilUrl, 'stencil');
                }}
                className="space-y-2"
              >
                <input
                  type="url"
                  value={stencilUrl}
                  onChange={(e) => setStencilUrl(e.target.value)}
                  placeholder="https://example.com/diagram.png"
                  aria-label="Draw stencil image URL"
                  className="w-full min-h-[40px] rounded-lg bg-[#07080D] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="submit"
                  disabled={linkLoading}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition disabled:opacity-50"
                >
                  {linkLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  Load Stencil Link
                </button>
              </form>
            )}

            {drawStencil && (
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8A9BB8]">Stencil Opacity</span>
                  <span className="font-mono-tabular text-[#E6F1FF]">
                    {Math.round(drawStencil.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={Math.round(drawStencil.opacity * 100)}
                  onChange={(e) => onChangeStencilOpacity(parseInt(e.target.value, 10) / 100)}
                  aria-label="Draw stencil opacity"
                  className="w-full accent-[#00F0FF]"
                />
              </label>
            )}

            <p className="text-[11px] text-[#8A9BB8] leading-snug">
              Stencil sits behind your strokes so you can trace cleanly. Clears on fullscreen exit.
            </p>
          </div>
        </div>
      )}

      {/* TAB: IMAGE */}
      {activeTab === 'image' && (
        <div className="space-y-3">
          {sourceMode === 'upload' ? (
            <button
              type="button"
              onClick={onTriggerUploadImage}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#121726] border border-dashed border-[#00F0FF]/55 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/12 transition"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Upload PNG, JPEG, or WebP</span>
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLoadImageLikeLink(imageUrl, 'image');
              }}
              className="space-y-2"
            >
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://example.com/image.png"
                aria-label="Overlay image URL"
                className="w-full min-h-[40px] rounded-lg bg-[#07080D] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                disabled={linkLoading}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition disabled:opacity-50"
              >
                {linkLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                Load Image Link
              </button>
            </form>
          )}

          {overlayImage && !overlayImage.isGif && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E2A42] text-xs">
              <span className="truncate text-[#C7D4EA]">
                Active: {overlayImage.fileName || 'Overlay image'}
              </span>
              <button
                type="button"
                onClick={onRemoveOverlayImage}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FF6B9A] hover:underline shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                Remove
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB: GIF */}
      {activeTab === 'gif' && (
        <div className="space-y-3">
          {sourceMode === 'upload' ? (
            <button
              type="button"
              onClick={onTriggerUploadGif}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#121726] border border-dashed border-[#00F0FF]/55 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/12 transition"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Upload Animated GIF</span>
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLoadImageLikeLink(gifUrl, 'gif');
              }}
              className="space-y-2"
            >
              <input
                type="url"
                value={gifUrl}
                onChange={(e) => setGifUrl(e.target.value)}
                placeholder="https://example.com/reaction.gif"
                aria-label="Overlay GIF URL"
                className="w-full min-h-[40px] rounded-lg bg-[#07080D] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                disabled={linkLoading}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition disabled:opacity-50"
              >
                {linkLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                Load GIF Link
              </button>
            </form>
          )}

          {overlayImage?.isGif && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E2A42] text-xs">
              <span className="truncate text-[#C7D4EA]">
                Active: {overlayImage.fileName || 'GIF overlay'}
              </span>
              <button
                type="button"
                onClick={onRemoveOverlayImage}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FF6B9A] hover:underline shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                Remove
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB: AUDIO */}
      {activeTab === 'audio' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#07080D] border border-[#22304C] rounded-lg">
            <button
              type="button"
              onClick={() => onToggleAudioOnly(false)}
              aria-pressed={!audioOnlyMode}
              className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
                !audioOnlyMode
                  ? 'bg-[#00F0FF]/18 border border-[#00F0FF]/65 text-[#00F0FF]'
                  : 'border border-transparent text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Show Video
            </button>
            <button
              type="button"
              onClick={() => onToggleAudioOnly(true)}
              aria-pressed={audioOnlyMode}
              className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
                audioOnlyMode
                  ? 'bg-[#00F0FF] text-[#07080D] border border-[#00F0FF]'
                  : 'border border-transparent text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              Audio Only
            </button>
          </div>

          {sourceMode === 'upload' ? (
            <>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm,.opus"
                className="hidden"
                onChange={(e) => {
                  onUploadAudioFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#121726] border border-dashed border-[#00F0FF]/55 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/12 transition"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>{hasAudioClip ? 'Swap Audio File' : 'Upload Audio File'}</span>
              </button>
            </>
          ) : (
            <form onSubmit={handleLoadAudioLinkSubmit} className="space-y-2">
              <input
                type="url"
                value={audioUrl}
                onChange={(e) => setAudioUrl(e.target.value)}
                placeholder="https://example.com/track.mp3"
                aria-label="Audio clip URL"
                className="w-full min-h-[40px] rounded-lg bg-[#07080D] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition"
              >
                <Link2 className="w-3.5 h-3.5" />
                Load Audio Link
              </button>
            </form>
          )}

          {clip.error && (
            <div
              role="alert"
              className="rounded-lg bg-[#24121D] border border-[#FF2A6D]/55 px-3 py-2 flex items-start justify-between gap-2 text-[11px] text-[#FF9BB8]"
            >
              <span>{clip.error}</span>
              <button
                type="button"
                onClick={onDismissAudioError}
                aria-label="Dismiss clip error"
                className="shrink-0 text-[#FF6B9A] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {hasAudioClip && (
            <div className="space-y-2.5 pt-2 border-t border-[#1E2A42]">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[#E6F1FF] truncate">{clip.fileName}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-tabular text-[#8A9BB8]">
                    {clip.durationSec > 0 ? formatClockSec(clip.durationSec) : 'Loading...'}
                  </span>
                  <button
                    type="button"
                    onClick={onClearAudioClip}
                    className="text-[#FF6B9A] hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeAudioMode('replace')}
                  aria-pressed={clip.mode === 'replace'}
                  className={`min-h-[34px] rounded-md text-[11px] font-semibold border transition ${
                    clip.mode === 'replace'
                      ? 'bg-[#FF2A6D]/18 border-[#FF2A6D]/70 text-[#FF6B9A]'
                      : 'bg-[#0D121D] border-[#22304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  Replace Audio
                </button>
                <button
                  type="button"
                  onClick={() => onChangeAudioMode('layer')}
                  aria-pressed={clip.mode === 'layer'}
                  className={`min-h-[34px] rounded-md text-[11px] font-semibold border transition ${
                    clip.mode === 'layer'
                      ? 'bg-[#00F0FF]/18 border-[#00F0FF]/70 text-[#00F0FF]'
                      : 'bg-[#0D121D] border-[#22304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  Layer With Video
                </button>
              </div>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 text-[#8A9BB8]">
                    <Volume2 className="w-3 h-3 text-[#00F0FF]" />
                    Clip Volume
                  </span>
                  <span className="font-mono-tabular text-[#E6F1FF]">
                    {Math.round(clip.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={clip.volume}
                  onChange={(e) => onChangeAudioVolume(parseFloat(e.target.value))}
                  aria-label="Audio clip volume"
                  className="w-full accent-[#00F0FF]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8A9BB8]">Sync Offset</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-tabular text-[#E6F1FF]">
                      {clip.offsetSec >= 0 ? `+${clip.offsetSec.toFixed(1)}s` : `${clip.offsetSec.toFixed(1)}s`}
                    </span>
                    {Math.abs(clip.offsetSec) > 0.05 && (
                      <button
                        type="button"
                        onClick={() => onChangeAudioOffset(0)}
                        aria-label="Reset sync offset"
                        className="text-[#00F0FF] hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={-5}
                  max={5}
                  step={0.1}
                  value={clip.offsetSec}
                  onChange={(e) => onChangeAudioOffset(parseFloat(e.target.value))}
                  aria-label="Audio clip sync offset"
                  className="w-full accent-[#00F0FF]"
                />
              </label>

              <button
                type="button"
                onClick={() => onToggleAudioLoop(!clip.loop)}
                aria-pressed={clip.loop}
                className={`w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md border text-[11px] font-semibold transition ${
                  clip.loop
                    ? 'bg-[#00FF88]/12 border-[#00FF88]/60 text-[#00FF88]'
                    : 'bg-[#0D121D] border-[#22304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                {clip.loop ? 'Looping Clip Enabled' : 'Loop Audio Clip'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
