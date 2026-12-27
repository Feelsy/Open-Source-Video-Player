import React, { useRef, useState } from 'react';
import {
  AudioWaveform,
  Headphones,
  Link2,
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

interface AudioClipSheetProps {
  open: boolean;
  audioOnlyMode: boolean;
  clip: LocalAudioClipState;
  onClose: () => void;
  onToggleAudioOnly: (enabled: boolean) => void;
  onUploadFile: (file: File | null | undefined) => void;
  onLoadUrl?: (rawUrl: string) => { ok: boolean; error?: string };
  onChangeMode: (mode: AudioClipMixMode) => void;
  onChangeVolume: (vol: number) => void;
  onChangeOffset: (offsetSec: number) => void;
  onToggleLoop: (loop: boolean) => void;
  onClearClip: () => void;
  onDismissError: () => void;
}

export const AudioClipSheet: React.FC<AudioClipSheetProps> = ({
  open,
  audioOnlyMode,
  clip,
  onClose,
  onToggleAudioOnly,
  onUploadFile,
  onLoadUrl,
  onChangeMode,
  onChangeVolume,
  onChangeOffset,
  onToggleLoop,
  onClearClip,
  onDismissError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [linkDraft, setLinkDraft] = useState('');

  if (!open) return null;

  const hasClip = Boolean(clip.objectUrl);

  return (
    <div
      role="dialog"
      aria-label="Audio-Only and Audio Clip controls"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="vx-chamfer-sm absolute top-14 right-3 z-40 w-[300px] sm:w-[340px] max-w-[calc(100%-24px)] max-h-[calc(100%-80px)] overflow-y-auto bg-[#0A0E17]/96 border border-[#00F0FF]/45 p-4 shadow-[0_18px_48px_rgba(0,0,0,0.72)] backdrop-blur-md space-y-4 text-[#E6F1FF]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AudioWaveform className="w-4 h-4 text-[#00F0FF] shrink-0" />
          <h3 className="font-display text-xs font-bold uppercase tracking-wider truncate">
            Audio & Clip Mode
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close audio panel"
          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md text-[#8A9BB8] hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switch: Video vs Audio-Only */}
      <div className="space-y-1.5">
        <p className="text-[11px] text-[#8A9BB8]">Playback Display</p>
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#07080D] border border-[#22304C] rounded-lg">
          <button
            type="button"
            onClick={() => onToggleAudioOnly(false)}
            aria-pressed={!audioOnlyMode}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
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
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
              audioOnlyMode
                ? 'bg-[#00F0FF] text-[#07080D] border border-[#00F0FF]'
                : 'border border-transparent text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            Audio Only
          </button>
        </div>
      </div>

      {/* Local Audio Clip Upload */}
      <div className="space-y-2.5 pt-2 border-t border-[#202C45]">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-[#8A9BB8]">Custom Audio Clip (local only)</p>
          {hasClip && (
            <button
              type="button"
              onClick={onClearClip}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#FF6B9A] hover:underline whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              Remove
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm,.opus"
          className="hidden"
          onChange={(e) => {
            onUploadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="vx-chamfer-sm w-full min-h-[42px] inline-flex items-center justify-center gap-2 bg-[#121726] border border-dashed border-[#00F0FF]/55 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/12 transition"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span className="truncate">
            {hasClip ? 'Swap Audio Clip' : 'Upload Audio Clip'}
          </span>
        </button>

        {onLoadUrl && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = onLoadUrl(linkDraft);
              if (res.ok) setLinkDraft('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="url"
              value={linkDraft}
              onChange={(e) => setLinkDraft(e.target.value)}
              placeholder="Or paste direct audio link..."
              aria-label="Direct audio clip link"
              className="flex-1 min-w-0 min-h-[36px] rounded-md bg-[#07080D] border border-[#23304C] px-2.5 text-[11px] text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            <button
              type="submit"
              className="min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/55 transition shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              Load
            </button>
          </form>
        )}

        {clip.error && (
          <div
            role="alert"
            className="rounded-md bg-[#24121D] border border-[#FF2A6D]/55 px-2.5 py-2 flex items-start justify-between gap-2 text-[11px] text-[#FF9BB8]"
          >
            <span>{clip.error}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss clip error"
              className="shrink-0 text-[#FF6B9A] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hasClip && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[#E6F1FF] truncate">{clip.fileName}</span>
              <span className="font-mono-tabular text-[#8A9BB8] shrink-0">
                {clip.durationSec > 0 ? formatClockSec(clip.durationSec) : 'Loading...'}
              </span>
            </div>

            {/* Replace vs Layer toggle */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeMode('replace')}
                aria-pressed={clip.mode === 'replace'}
                className={`min-h-[34px] rounded-md text-[11px] font-semibold border transition whitespace-nowrap ${
                  clip.mode === 'replace'
                    ? 'bg-[#FF2A6D]/18 border-[#FF2A6D]/70 text-[#FF6B9A]'
                    : 'bg-[#0D121D] border-[#22304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Replace Audio
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('layer')}
                aria-pressed={clip.mode === 'layer'}
                className={`min-h-[34px] rounded-md text-[11px] font-semibold border transition whitespace-nowrap ${
                  clip.mode === 'layer'
                    ? 'bg-[#00F0FF]/18 border-[#00F0FF]/70 text-[#00F0FF]'
                    : 'bg-[#0D121D] border-[#22304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Layer With Video
              </button>
            </div>

            {/* Volume */}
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
                onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                aria-label="Audio clip volume"
                className="w-full accent-[#00F0FF]"
              />
            </label>

            {/* Sync Offset */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#8A9BB8]">Sync Offset</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular text-[#E6F1FF]">
                    {clip.offsetSec >= 0 ? `+${clip.offsetSec.toFixed(1)}s` : `${clip.offsetSec.toFixed(1)}s`}
                  </span>
                  {Math.abs(clip.offsetSec) > 0.05 && (
                    <button
                      type="button"
                      onClick={() => onChangeOffset(0)}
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
                onChange={(e) => onChangeOffset(parseFloat(e.target.value))}
                aria-label="Audio clip sync offset"
                className="w-full accent-[#00F0FF]"
              />
            </label>

            {/* Loop clip */}
            <button
              type="button"
              onClick={() => onToggleLoop(!clip.loop)}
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
    </div>
  );
};
