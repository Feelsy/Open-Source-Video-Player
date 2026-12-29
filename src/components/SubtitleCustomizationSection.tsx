import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Database,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  clearAllSavedTranscripts,
  getSavedTranscriptCount,
  loadTranscriptPrefs,
  resetTranscriptPrefs,
  saveTranscriptPrefs,
  SUBTITLE_COLOR_SWATCHES,
  subscribeTranscriptPrefs,
  TRANSCRIPT_STYLE_PRESETS,
  type SubtitleOverlayBackground,
  type SubtitleOverlayFont,
  type SubtitleOverlayMaxWidth,
  type SubtitleOverlayPosition,
  type SubtitleOverlaySize,
  type TranscriptTextSize,
  type TranscriptTimestampFormat,
  type TranscriptUiPrefs,
} from '../utils/transcriptVault';
import { SubtitleOverlay } from './SubtitleOverlay';
import { formatCueTimestamp } from '../utils/transcriptFormats';

const PREVIEW_CUE = {
  id: 'preview',
  startSec: 84.5,
  endSec: 89.2,
  text: 'Playback speed stays crisp while synced subtitles remain easy to read.',
};

const SwitchRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}> = ({ title, description, checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full min-h-[50px] flex items-center justify-between gap-4 py-2.5 text-left group rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40"
  >
    <div className="min-w-0">
      <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF] group-hover:text-white transition-colors">
        {title}
      </p>
      <p className="text-xs text-[#8A9BB8] leading-relaxed mt-0.5">{description}</p>
    </div>
    <span
      aria-hidden="true"
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
        checked ? 'bg-[#00F0FF] border-[#00F0FF]' : 'bg-[#070910] border-[#293858]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full transition-transform ${
          checked ? 'translate-x-[22px] bg-[#07080D]' : 'translate-x-1 bg-[#8A9BB8]'
        }`}
      />
    </span>
  </button>
);

export const SubtitleCustomizationSection: React.FC = () => {
  const [prefs, setPrefs] = useState<TranscriptUiPrefs>(() => loadTranscriptPrefs());
  const [previewControlsVisible, setPreviewControlsVisible] = useState(false);
  const [savedCount, setSavedCount] = useState<number>(0);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [notice, setNotice] = useState('');
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsub = subscribeTranscriptPrefs((next) => setPrefs(next));
    void getSavedTranscriptCount().then((c) => setSavedCount(c));
    return () => {
      unsub();
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const flashNotice = (text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice((cur) => (cur === text ? '' : cur));
    }, 2400);
  };

  const update = (patch: Partial<TranscriptUiPrefs>) => {
    setPrefs((prev) => saveTranscriptPrefs({ ...prev, ...patch }));
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = TRANSCRIPT_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setPrefs((prev) => saveTranscriptPrefs({ ...prev, ...preset.prefs }));
    flashNotice(`Applied ${preset.label} preset.`);
  };

  const handleReset = () => {
    setPrefs(resetTranscriptPrefs());
    flashNotice('Subtitle & transcript style reset to defaults.');
  };

  const handleClearCache = async () => {
    await clearAllSavedTranscripts();
    setSavedCount(0);
    setConfirmClearCache(false);
    flashNotice('Cleared all locally saved transcripts.');
  };

  const nudgeTiming = (delta: number) => {
    const next = Math.max(-5, Math.min(5, Math.round((prefs.syncTimingOffsetSec + delta) * 4) / 4));
    update({ syncTimingOffsetSec: next });
  };

  return (
    <div className="p-5 sm:p-6 space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs sm:text-sm text-[#8A9BB8] max-w-2xl leading-relaxed">
          Customize on-video caption styling, transcript readability, timing sync, and local saved
          transcripts. Changes apply immediately in Speed Lab.
        </p>

        <button
          type="button"
          onClick={handleReset}
          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50 hover:text-[#E6F1FF] transition whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Style
        </button>
      </div>

      {notice && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00F0FF]" role="status">
          <Check className="w-3.5 h-3.5 shrink-0" />
          {notice}
        </p>
      )}

      {/* Live Preview Stage */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#E6F1FF]">Live Subtitle Preview</span>
          <button
            type="button"
            onClick={() => setPreviewControlsVisible((prev) => !prev)}
            className="text-xs font-medium text-[#00F0FF] hover:underline"
          >
            {previewControlsVisible ? 'Hide mock controls bar' : 'Preview with controls visible'}
          </button>
        </div>

        <div className="relative h-48 sm:h-56 w-full overflow-hidden rounded-xl border border-[#23304C] bg-[radial-gradient(circle_at_25%_25%,#1b2d4f_0%,#0c1324_48%,#05070e_100%)]">
          {/* Subtle decorative cinema light bands */}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,rgba(0,240,255,0.08)_0%,transparent_40%,rgba(167,139,250,0.08)_100%)]" />
          <div className="pointer-events-none absolute left-4 top-3 text-[11px] font-mono-tabular text-white/45">
            {formatCueTimestamp(84.5, prefs.timestampFormat)} / 12:40
          </div>

          <SubtitleOverlay
            cue={PREVIEW_CUE}
            prefs={{ ...prefs, overlayEnabled: true }}
            controlsVisible={previewControlsVisible}
          />

          {previewControlsVisible && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 to-transparent flex flex-col justify-end px-4 pb-3 gap-2">
              <div className="h-1 w-full rounded-full bg-white/20 overflow-hidden">
                <div className="h-full w-1/3 bg-[#00F0FF]" />
              </div>
              <div className="flex items-center justify-between text-[11px] text-white/70">
                <span>Playing · 2.0x</span>
                <span className="font-mono-tabular">CC</span>
              </div>
            </div>
          )}

          {!prefs.overlayEnabled && (
            <div className="absolute right-3 top-3 rounded-md bg-black/70 border border-white/15 px-2.5 py-1 text-[11px] text-[#FDBA74]">
              Overlay currently hidden
            </div>
          )}
        </div>
      </div>

      {/* Style Presets */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-[#E6F1FF]">One-Click Style Presets</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {TRANSCRIPT_STYLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className="text-left rounded-lg bg-[#070910] border border-[#23304C] p-3 hover:border-[#00F0FF]/60 hover:bg-[#0D1528] transition"
            >
              <p className="text-xs font-bold text-[#E6F1FF]">{preset.label}</p>
              <p className="text-[11px] text-[#8A9BB8] mt-1 leading-snug">{preset.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Overlay Appearance & Transcript Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-[#1E2A44]">
        {/* Left: On-Video Subtitle Overlay */}
        <div className="space-y-4">
          <h3 className="font-display text-sm font-bold text-[#E6F1FF]">
            Video Subtitle Overlay
          </h3>

          <SwitchRow
            title="Show Subtitles on Video"
            description="Display the synced active cue directly on the player stage."
            checked={prefs.overlayEnabled}
            onToggle={() => update({ overlayEnabled: !prefs.overlayEnabled })}
          />

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Text Size</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['sm', 'md', 'lg', 'xl'] as SubtitleOverlaySize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => update({ overlaySize: sz })}
                    className={`min-h-[38px] rounded-lg text-xs font-mono-tabular font-semibold border transition ${
                      prefs.overlaySize === sz
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {sz.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Position</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'bottom', label: 'Bottom' },
                    { id: 'center', label: 'Center' },
                    { id: 'top', label: 'Top' },
                  ] as Array<{ id: SubtitleOverlayPosition; label: string }>
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => update({ overlayPosition: pos.id })}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold border transition ${
                      prefs.overlayPosition === pos.id
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Font Family</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'sans', label: 'Sans' },
                    { id: 'mono', label: 'Mono' },
                    { id: 'serif', label: 'Serif' },
                    { id: 'display', label: 'Display' },
                  ] as Array<{ id: SubtitleOverlayFont; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => update({ overlayFont: f.id })}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold border transition ${
                      prefs.overlayFont === f.id
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Line Width</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'compact', label: 'Narrow' },
                    { id: 'standard', label: 'Normal' },
                    { id: 'wide', label: 'Wide' },
                  ] as Array<{ id: SubtitleOverlayMaxWidth; label: string }>
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => update({ overlayMaxWidth: w.id })}
                    className={`min-h-[36px] rounded-lg text-[11px] font-semibold border transition ${
                      prefs.overlayMaxWidth === w.id
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Backdrop Style */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-[#C7D4EA]">Backdrop Style</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'scrim', label: 'Scrim' },
                  { id: 'solid', label: 'Solid' },
                  { id: 'outline', label: 'Outline' },
                  { id: 'accent-tint', label: 'Tint' },
                ] as Array<{ id: SubtitleOverlayBackground; label: string }>
              ).map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => update({ overlayBackground: bg.id })}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold border transition ${
                    prefs.overlayBackground === bg.id
                      ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                      : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                  }`}
                >
                  {bg.label}
                </button>
              ))}
            </div>
          </div>

          {/* Backdrop Opacity */}
          {prefs.overlayBackground !== 'outline' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="vx-sub-opacity" className="font-medium text-[#C7D4EA]">
                  Backdrop Opacity
                </label>
                <span className="font-mono-tabular text-[#00F0FF]">{prefs.overlayBgOpacity}%</span>
              </div>
              <input
                id="vx-sub-opacity"
                type="range"
                min={20}
                max={100}
                step={5}
                value={prefs.overlayBgOpacity}
                onChange={(e) => update({ overlayBgOpacity: Number(e.target.value) })}
                className="w-full accent-[#00F0FF]"
              />
            </div>
          )}

          {/* Vertical Offset */}
          {prefs.overlayPosition !== 'center' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="vx-sub-offset" className="font-medium text-[#C7D4EA]">
                  Edge Margin Offset
                </label>
                <span className="font-mono-tabular text-[#00F0FF]">
                  +{prefs.overlayVerticalOffsetPx}px
                </span>
              </div>
              <input
                id="vx-sub-offset"
                type="range"
                min={0}
                max={48}
                step={4}
                value={prefs.overlayVerticalOffsetPx}
                onChange={(e) => update({ overlayVerticalOffsetPx: Number(e.target.value) })}
                className="w-full accent-[#00F0FF]"
              />
            </div>
          )}

          {/* Text Color */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs font-medium text-[#C7D4EA]">Subtitle Color</span>
            <div className="flex items-center gap-2">
              {SUBTITLE_COLOR_SWATCHES.map((swatch) => {
                const active = prefs.overlayTextColor.toUpperCase() === swatch.hex.toUpperCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => update({ overlayTextColor: swatch.hex })}
                    title={swatch.label}
                    aria-label={`Set subtitle color to ${swatch.label}`}
                    className={`h-7 w-7 rounded-full border transition ${
                      active
                        ? 'border-[#00F0FF] ring-2 ring-[#00F0FF]/40 scale-110'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
              <input
                type="color"
                value={prefs.overlayTextColor}
                onChange={(e) => update({ overlayTextColor: e.target.value.toUpperCase() })}
                aria-label="Pick custom subtitle color"
                title="Custom color"
                className="h-7 w-8 cursor-pointer rounded border border-[#293858] bg-transparent p-0.5"
              />
            </div>
          </div>

          <SwitchRow
            title="Bold Subtitle Weight"
            description="Thicken subtitle lettering for bright scenes or fast playback."
            checked={prefs.overlayBold}
            onToggle={() => update({ overlayBold: !prefs.overlayBold })}
          />
        </div>

        {/* Right: Transcript Drawer & Behavior */}
        <div className="space-y-4">
          <h3 className="font-display text-sm font-bold text-[#E6F1FF]">
            Transcript Drawer &amp; Sync
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Drawer Text Size</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'compact', label: 'Small' },
                    { id: 'default', label: 'Normal' },
                    { id: 'large', label: 'Large' },
                  ] as Array<{ id: TranscriptTextSize; label: string }>
                ).map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => update({ transcriptTextSize: sz.id })}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold border transition ${
                      prefs.transcriptTextSize === sz.id
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#C7D4EA]">Timestamp Style</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'clock', label: '01:24' },
                    { id: 'tenths', label: '01:24.5' },
                  ] as Array<{ id: TranscriptTimestampFormat; label: string }>
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => update({ timestampFormat: fmt.id })}
                    className={`min-h-[38px] rounded-lg text-xs font-mono-tabular font-semibold border transition ${
                      prefs.timestampFormat === fmt.id
                        ? 'bg-[#00F0FF]/18 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#9BB0D1] hover:text-white'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Timing Sync Offset */}
          <div className="py-3 border-t border-b border-[#1E2A42]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#E6F1FF]">Subtitle Timing Sync Offset</p>
                <p className="text-[11px] text-[#8A9BB8]">
                  Shift cues earlier or later if captions lag behind speech.
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => nudgeTiming(-0.25)}
                  aria-label="Shift timing earlier"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md bg-[#12192A] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => update({ syncTimingOffsetSec: 0 })}
                  title="Reset offset to 0s"
                  className="min-h-[34px] min-w-[64px] rounded-md bg-[#12192A] border border-[#293858] px-2 text-xs font-mono-tabular font-bold text-[#00F0FF]"
                >
                  {prefs.syncTimingOffsetSec > 0 ? '+' : ''}
                  {prefs.syncTimingOffsetSec.toFixed(2)}s
                </button>
                <button
                  type="button"
                  onClick={() => nudgeTiming(0.25)}
                  aria-label="Shift timing later"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md bg-[#12192A] border border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/60"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="divide-y divide-[#1A243B]">
            <SwitchRow
              title="Show Timestamps in Drawer"
              description="Display clickable time markers beside each transcript line."
              checked={prefs.showTimestamps}
              onToggle={() => update({ showTimestamps: !prefs.showTimestamps })}
            />
            <SwitchRow
              title="Auto-Scroll During Playback"
              description="Keep the active spoken line centered automatically inside the drawer."
              checked={prefs.autoScrollDefault}
              onToggle={() => update({ autoScrollDefault: !prefs.autoScrollDefault })}
            />
            <SwitchRow
              title="Auto-Fetch YouTube Captions"
              description="Load captions automatically when opening the transcript drawer on YouTube videos."
              checked={prefs.autoFetchYouTube}
              onToggle={() => update({ autoFetchYouTube: !prefs.autoFetchYouTube })}
            />
            <SwitchRow
              title="Include Timestamps in Copy & TXT"
              description="Add [01:24] markers when copying transcripts or exporting plain text files."
              checked={prefs.copyIncludeTimestamps}
              onToggle={() => update({ copyIncludeTimestamps: !prefs.copyIncludeTimestamps })}
            />
          </div>

          {/* Local Storage Cache Management */}
          <div className="pt-4 border-t border-[#1E2A42] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[#00F0FF] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#E6F1FF]">
                  Saved Transcripts ({savedCount})
                </p>
                <p className="text-[11px] text-[#8A9BB8]">
                  Stored locally in this browser with no account required.
                </p>
              </div>
            </div>

            {!confirmClearCache ? (
              <button
                type="button"
                disabled={savedCount === 0}
                onClick={() => setConfirmClearCache(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#131B2E] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-45 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleClearCache()}
                  className="min-h-[36px] rounded-lg bg-rose-500/20 border border-rose-500/60 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 transition"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(false)}
                  className="min-h-[36px] rounded-lg bg-[#131B2E] border border-[#293858] px-2.5 text-xs font-medium text-[#8A9BB8] hover:text-white transition"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
