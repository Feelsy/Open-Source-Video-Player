import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Gauge,
  Headphones,
  Maximize2,
  Moon,
  Repeat,
  RotateCcw,
  RotateCw,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Timer,
  Tv2,
  Upload,
  Video,
} from 'lucide-react';
import {
  AdBlockConfig,
  BufferingPresetId,
  VeloxAppSettings,
  VideoAspectCropId,
  VideoClarityPreset,
  VideoQualityTier,
} from '../types';
import { BUFFERING_PRESETS } from '../utils/bufferingPresets';
import { VIDEO_QUALITY_OPTIONS } from '../utils/videoQuality';
import {
  MAX_SHADER_BYTES,
  STARTER_SHADER_PRESETS,
  validateShaderSource,
} from '../utils/webglShaders';
import { isDefaultVideoTransform, VideoTransformState } from './VideoTransformPanel';

import { formatShortcutDisplay } from '../utils/keyboardShortcuts';

export type PlayerMenuPage =
  | 'root'
  | 'quality'
  | 'clarity'
  | 'audio'
  | 'loop'
  | 'transform'
  | 'automation'
  | 'privacy'
  | 'buffering'
  | 'autohide'
  | 'sleep';

type MenuPage = PlayerMenuPage;

interface PlayerSettingsMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appSettings: VeloxAppSettings;
  onUpdateAppSettings: React.Dispatch<React.SetStateAction<VeloxAppSettings>>;
  videoQuality: VideoQualityTier;
  onChangeVideoQuality: (tier: VideoQualityTier) => void;
  activeQualityLabel: string;
  availableQualityLabels: string[];
  nativeDimensions: { width: number; height: number } | null;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  duration: number;
  currentTime: number;
  onToggleLoop: () => void;
  onLoopStartChange: (sec: number) => void;
  onLoopEndChange: (sec: number) => void;
  onLoopFullVideo: () => void;
  videoTransform: VideoTransformState;
  onChangeTransform: (next: VideoTransformState) => void;
  onResetTransform: () => void;
  autoPictureInPicture: boolean;
  onToggleAutoPictureInPicture: () => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
  privateMode: boolean;
  onTogglePrivateMode: () => void;
  registerWatchHistory: boolean;
  onToggleRegisterWatchHistory: () => void;
  adBlockConfig: AdBlockConfig;
  onUpdateAdBlockConfig: React.Dispatch<React.SetStateAction<AdBlockConfig>>;
  sponsorSegmentCount: number;
  onOpenSponsorPanel: () => void;
  onOpenAppSettings: () => void;
  formatClock: (sec: number) => string;
  customShaderSource: string;
  customShaderEnabled: boolean;
  customShaderError: string;
  onChangeCustomShader: (src: string, enable?: boolean) => void;
  onToggleCustomShader: (enabled: boolean) => void;
  isEmbedSource: boolean;
  isFullscreen?: boolean;
  transcriptOpen?: boolean;
  transcriptLineCount?: number;
  onToggleTranscript?: () => void;
  sleepTimerMode?: 'off' | 'duration' | 'end-of-video';
  sleepTimerRemainingSec?: number | null;
  sleepTimerFadeEnabled?: boolean;
  onSetSleepTimerMinutes?: (minutes: number) => void;
  onSetSleepTimerEndOfVideo?: () => void;
  onCancelSleepTimer?: () => void;
  onToggleSleepTimerFade?: () => void;
  requestedPage?: { page: PlayerMenuPage; nonce: number } | null;
}

const AUTO_HIDE_OPTIONS: Array<{ value: 0 | 2 | 3 | 5; label: string; desc: string }> = [
  { value: 2, label: '2 seconds', desc: 'Hide quickly while watching' },
  { value: 3, label: '3 seconds', desc: 'Balanced default' },
  { value: 5, label: '5 seconds', desc: 'Extra time before hiding' },
  { value: 0, label: 'Always visible', desc: 'Keep player bar pinned on screen' },
];

const CLARITY_PRESETS: Array<{ id: VideoClarityPreset; label: string; desc: string }> = [
  { id: 'standard', label: 'Standard', desc: 'Original untouched picture' },
  { id: 'crisp', label: 'Crisp', desc: 'Subtle contrast & color lift' },
  { id: 'brighten', label: 'Brighten', desc: 'Clearer shadows for dark scenes' },
  { id: 'cinema', label: 'Cinema', desc: 'Deeper contrast & softer glare' },
];

const ASPECT_CROP_OPTIONS: Array<{ id: VideoAspectCropId; label: string }> = [
  { id: 'none', label: 'Original' },
  { id: '16:9', label: '16:9' },
  { id: '4:3', label: '4:3' },
  { id: '21:9', label: '21:9' },
  { id: '1:1', label: '1:1' },
  { id: '9:16', label: '9:16' },
];

export const PlayerSettingsMenu: React.FC<PlayerSettingsMenuProps> = ({
  open,
  onOpenChange,
  appSettings,
  onUpdateAppSettings,
  videoQuality,
  onChangeVideoQuality,
  activeQualityLabel,
  availableQualityLabels,
  nativeDimensions,
  loopEnabled,
  loopStart,
  loopEnd,
  duration,
  currentTime,
  onToggleLoop,
  onLoopStartChange,
  onLoopEndChange,
  onLoopFullVideo,
  videoTransform,
  onChangeTransform,
  onResetTransform,
  autoPictureInPicture,
  onToggleAutoPictureInPicture,
  autoNext,
  onToggleAutoNext,
  privateMode,
  onTogglePrivateMode,
  registerWatchHistory,
  onToggleRegisterWatchHistory,
  adBlockConfig,
  onUpdateAdBlockConfig,
  sponsorSegmentCount,
  onOpenSponsorPanel,
  onOpenAppSettings,
  formatClock,
  customShaderSource,
  customShaderEnabled,
  customShaderError,
  onChangeCustomShader,
  onToggleCustomShader,
  isEmbedSource,
  isFullscreen = false,
  transcriptOpen = false,
  transcriptLineCount = 0,
  onToggleTranscript,
  sleepTimerMode = 'off',
  sleepTimerRemainingSec = null,
  sleepTimerFadeEnabled = true,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfVideo,
  onCancelSleepTimer,
  onToggleSleepTimerFade,
  requestedPage = null,
}) => {
  const [page, setPage] = useState<MenuPage>('root');
  const [customSleepMinutes, setCustomSleepMinutes] = useState<string>('20');
  const [shaderDraft, setShaderDraft] = useState<string>(customShaderSource);
  const [shaderLocalErr, setShaderLocalErr] = useState<string>('');
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const shaderFileRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const updateViewport = () => setIsCompactViewport(window.innerWidth < 640);
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    setShaderDraft(customShaderSource);
  }, [customShaderSource]);

  useEffect(() => {
    if (open && requestedPage) {
      setPage(requestedPage.page);
    }
  }, [open, requestedPage?.nonce]);

  useEffect(() => {
    if (!open) {
      setPage('root');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      onOpenChange(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (page !== 'root') {
          setPage('root');
        } else {
          onOpenChange(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, page, onOpenChange]);

  const qualitySummary =
    activeQualityLabel ||
    VIDEO_QUALITY_OPTIONS.find((o) => o.id === videoQuality)?.shortLabel ||
    'Auto';
  const bufferSummary =
    BUFFERING_PRESETS.find((b) => b.id === appSettings.bufferingPreset)?.label || 'Balanced';
  const autoHideSummary =
    appSettings.controlsAutoHideSec === 0 ? 'Always' : `${appSettings.controlsAutoHideSec}s`;
  const transformModified = !isDefaultVideoTransform(videoTransform);
  const clarityModified =
    appSettings.videoClarityPreset !== 'standard' ||
    appSettings.videoBrightness !== 100 ||
    appSettings.videoContrast !== 100 ||
    appSettings.videoSaturation !== 100 ||
    Math.abs(appSettings.videoGamma - 1) >= 0.02 ||
    appSettings.videoAspectCrop !== 'none' ||
    customShaderEnabled;
  const claritySummary = customShaderEnabled
    ? 'Shader'
    : appSettings.videoAspectCrop !== 'none'
      ? appSettings.videoAspectCrop
      : CLARITY_PRESETS.find((c) => c.id === appSettings.videoClarityPreset)?.label || 'Standard';
  const maxDur = Math.max(1, duration);

  const ToggleRow: React.FC<{
    label: string;
    detail?: string;
    checked: boolean;
    onToggle: () => void;
    accent?: 'cyan' | 'violet' | 'pink';
  }> = ({ label, detail, checked, onToggle, accent = 'cyan' }) => (
    <button
      type="button"
      onClick={onToggle}
      role="switch"
      aria-checked={checked}
      className="w-full min-h-[42px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2.5 hover:bg-[#151B2B]/90 transition text-left"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#E6F1FF] leading-tight">{label}</p>
        {detail && <p className="text-[10px] text-[#8A9BB8] mt-0.5 leading-snug">{detail}</p>}
      </div>
      <span
        aria-hidden="true"
        className={`w-9 h-5 rounded-full p-0.5 transition shrink-0 flex items-center ${
          checked
            ? accent === 'violet'
              ? 'bg-[#A78BFA] justify-end'
              : accent === 'pink'
                ? 'bg-[#FF2A6D] justify-end'
                : 'bg-[#00F0FF] justify-end'
            : 'bg-[#1F2A40] justify-start'
        }`}
      >
        <span className="w-4 h-4 rounded-full bg-[#07080D] shadow-sm" />
      </span>
    </button>
  );

  const NavRow: React.FC<{
    icon: React.ReactNode;
    label: string;
    value: string;
    onClick: () => void;
    highlight?: boolean;
    shortcut?: string;
  }> = ({ icon, label, value, onClick, highlight = false, shortcut }) => (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 hover:bg-[#151B2B] transition text-left"
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        <span className={highlight ? 'text-[#00F0FF]' : 'text-[#8A9BB8]'}>{icon}</span>
        <span className="text-xs font-medium text-[#E6F1FF] truncate">{label}</span>
        {shortcut && (
          <kbd className="hidden sm:inline-flex text-[9px] px-1.5 py-0.5 opacity-80 shrink-0">
            {shortcut}
          </kbd>
        )}
      </span>
      <span className="inline-flex items-center gap-1 shrink-0">
        <span
          className={`text-[11px] font-mono-tabular ${
            highlight ? 'text-[#00F0FF]' : 'text-[#8A9BB8]'
          }`}
        >
          {value}
        </span>
        <ChevronRight className="w-3.5 h-3.5 text-[#5E708F]" />
      </span>
    </button>
  );

  const pageTitles: Record<Exclude<MenuPage, 'root'>, string> = {
    quality: 'Video Quality',
    clarity: 'Filters & Shaders',
    audio: 'Listening & Audio',
    loop: 'Loop & Repeat',
    transform: 'Zoom, Rotate & Mirror',
    automation: 'Playback Automation',
    privacy: 'Privacy & Ad-Shield',
    buffering: 'Buffering Preset',
    autohide: 'Controls Auto-Hide',
    sleep: 'Sleep Timer',
  };

  const sleepSummary =
    sleepTimerMode === 'end-of-video'
      ? 'End of video'
      : sleepTimerMode === 'duration' && sleepTimerRemainingSec !== null
        ? formatClock(Math.max(0, Math.ceil(sleepTimerRemainingSec)))
        : 'Off';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Player Settings"
        data-tip="Settings"
        title="Player Settings"
        className={`relative vx-tip min-h-[38px] min-w-[38px] px-2 inline-flex items-center justify-center gap-1 rounded-lg border transition ${
          open
            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
            : 'bg-black/45 border-white/15 text-[#E6F1FF] hover:bg-black/65 hover:border-[#00F0FF]/60'
        }`}
      >
        <Settings
          className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-45' : ''}`}
        />
        <span className="hidden sm:inline text-[11px] font-semibold">Settings</span>
        {sleepTimerMode !== 'off' && (
          <span
            aria-label="Sleep timer active"
            className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#00F0FF] ring-2 ring-[#07080D]"
          />
        )}
      </button>

      {open && (() => {
        const useMobilePortal = isCompactViewport && !isFullscreen && typeof document !== 'undefined';
        const menuNode = (
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Player settings menu"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className={
              useMobilePortal
                ? 'fixed left-3 right-3 bottom-16 max-h-[calc(100dvh-6rem)] flex flex-col rounded-xl bg-[#0D111C]/98 backdrop-blur-md border border-[#293858] shadow-[0_14px_40px_rgba(0,0,0,0.78)] text-[#E6F1FF] z-[75] overflow-hidden'
                : 'absolute right-0 bottom-[calc(100%+10px)] w-[290px] sm:w-[320px] max-w-[calc(100vw-24px)] max-h-[min(390px,calc(100dvh-7.5rem))] flex flex-col rounded-xl bg-[#0D111C]/98 backdrop-blur-md border border-[#293858] shadow-[0_14px_40px_rgba(0,0,0,0.68)] text-[#E6F1FF] z-[70] overflow-hidden'
            }
          >
          {/* Header */}
          {page === 'root' ? (
            <div className="px-3.5 py-2.5 border-b border-[#23304C] flex items-center justify-between gap-2">
              <span className="text-xs font-display font-bold tracking-wide text-[#E6F1FF]">
                Player Settings
              </span>
              <span className="text-[10px] font-mono-tabular text-[#8A9BB8]">
                {qualitySummary} · {appSettings.skipStepSeconds}s
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setPage('root')}
              className="w-full px-3 py-2.5 border-b border-[#23304C] flex items-center gap-1.5 text-left hover:bg-[#151B2B]/80 transition"
            >
              <ChevronLeft className="w-4 h-4 text-[#00F0FF]" />
              <span className="text-xs font-display font-bold tracking-wide text-[#E6F1FF]">
                {pageTitles[page]}
              </span>
            </button>
          )}

          {/* Body */}
          <div className="flex-1 min-h-0 max-h-[330px] overflow-y-auto p-1.5 space-y-0.5">
            {page === 'root' && (
              <>
                {/* Inline Quick Skip Step */}
                <div className="px-2.5 py-2 flex items-center justify-between gap-2 rounded-lg">
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-[#E6F1FF]">
                    <RotateCw className="w-3.5 h-3.5 text-[#8A9BB8]" />
                    Skip Step
                    <kbd className="hidden sm:inline-flex text-[9px] px-1.5 py-0.5 opacity-80">
                      {formatShortcutDisplay(appSettings.keyboardShortcuts.seekBack)}/{formatShortcutDisplay(appSettings.keyboardShortcuts.seekForward)}
                    </kbd>
                  </span>
                  <div className="inline-flex rounded-md bg-[#070910] border border-[#23304C] p-0.5">
                    {([5, 10] as const).map((sec) => {
                      const active = appSettings.skipStepSeconds === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() =>
                            onUpdateAppSettings((prev) => ({ ...prev, skipStepSeconds: sec }))
                          }
                          className={`min-h-[28px] px-2.5 rounded font-mono-tabular text-[11px] font-bold transition ${
                            active
                              ? 'bg-[#00F0FF] text-[#07080D]'
                              : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                          }`}
                        >
                          {sec}s
                        </button>
                      );
                    })}
                  </div>
                </div>

                <NavRow
                  icon={<Tv2 className="w-3.5 h-3.5" />}
                  label="Quality"
                  value={appSettings.dataSaverEnabled ? `≤${appSettings.dataSaverMaxQuality}p` : qualitySummary}
                  onClick={() => setPage('quality')}
                  highlight={videoQuality !== 'auto' || appSettings.dataSaverEnabled}
                />
                <NavRow
                  icon={<Sparkles className="w-3.5 h-3.5" />}
                  label="Filters & Shaders"
                  value={
                    appSettings.theaterModeEnabled
                      ? `${claritySummary} · Wide`
                      : claritySummary
                  }
                  onClick={() => setPage('clarity')}
                  highlight={clarityModified || appSettings.theaterModeEnabled}
                />
                <NavRow
                  icon={<Headphones className="w-3.5 h-3.5" />}
                  label="Audio & Mode"
                  value={
                    appSettings.audioOnlyMode
                      ? 'Audio Only'
                      : appSettings.monoAudioEnabled || appSettings.loudnessNormalizeEnabled
                        ? 'Enhanced'
                        : 'Video'
                  }
                  onClick={() => setPage('audio')}
                  highlight={
                    appSettings.audioOnlyMode ||
                    appSettings.monoAudioEnabled ||
                    appSettings.loudnessNormalizeEnabled
                  }
                />
                <NavRow
                  icon={<Repeat className="w-3.5 h-3.5" />}
                  label="Loop & Repeat"
                  shortcut={formatShortcutDisplay(appSettings.keyboardShortcuts.loopToggle)}
                  value={
                    loopEnabled
                      ? 'A–B On'
                      : appSettings.repeatVideoEnabled
                        ? 'Repeat'
                        : 'Off'
                  }
                  onClick={() => setPage('loop')}
                  highlight={loopEnabled || appSettings.repeatVideoEnabled}
                />
                <NavRow
                  icon={<Maximize2 className="w-3.5 h-3.5" />}
                  label="Zoom, Rotate & Mirror"
                  value={
                    transformModified
                      ? `${videoTransform.zoom.toFixed(1)}x · ${videoTransform.rotateDeg}°`
                      : 'Default'
                  }
                  onClick={() => setPage('transform')}
                  highlight={transformModified}
                />
                {onToggleTranscript && (
                  <NavRow
                    icon={<FileText className="w-3.5 h-3.5" />}
                    label="Transcript & Subtitles"
                    value={
                      transcriptOpen
                        ? 'Open'
                        : transcriptLineCount > 0
                          ? `${transcriptLineCount} lines`
                          : 'T'
                    }
                    onClick={() => {
                      onOpenChange(false);
                      onToggleTranscript();
                    }}
                    highlight={transcriptOpen || transcriptLineCount > 0}
                  />
                )}
                <NavRow
                  icon={<Timer className="w-3.5 h-3.5" />}
                  label="Controls Auto-Hide"
                  value={autoHideSummary}
                  onClick={() => setPage('autohide')}
                />
                {onSetSleepTimerMinutes && (
                  <NavRow
                    icon={<Moon className="w-3.5 h-3.5" />}
                    label="Sleep Timer"
                    value={sleepSummary}
                    onClick={() => setPage('sleep')}
                    highlight={sleepTimerMode !== 'off'}
                  />
                )}
                <NavRow
                  icon={<Gauge className="w-3.5 h-3.5" />}
                  label="Buffering"
                  value={bufferSummary}
                  onClick={() => setPage('buffering')}
                />
                <NavRow
                  icon={<Sliders className="w-3.5 h-3.5" />}
                  label="Playback Automation"
                  value={autoNext ? 'Auto-Next' : 'Manual'}
                  onClick={() => setPage('automation')}
                  highlight={autoPictureInPicture || autoNext}
                />
                <NavRow
                  icon={<ShieldCheck className="w-3.5 h-3.5" />}
                  label="Privacy & Ad-Shield"
                  value={
                    privateMode
                      ? 'Private'
                      : sponsorSegmentCount > 0
                        ? `${sponsorSegmentCount} skips`
                        : adBlockConfig.sponsorBlockEnabled
                          ? 'On'
                          : 'Off'
                  }
                  onClick={() => setPage('privacy')}
                  highlight={privateMode || adBlockConfig.sponsorBlockEnabled}
                />

                <div className="pt-1.5 mt-1 border-t border-[#23304C]">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenAppSettings();
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg flex items-center justify-between text-xs font-semibold text-[#00F0FF] hover:bg-[#151B2B] transition"
                  >
                    <span>Open All App Settings</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            {page === 'quality' && (
              <div className="p-1.5 space-y-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {VIDEO_QUALITY_OPTIONS.map((opt) => {
                    const selected = videoQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeVideoQuality(opt.id)}
                        className={`min-h-[38px] rounded-md font-mono-tabular text-xs font-bold border transition ${
                          selected
                            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                            : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <ToggleRow
                  label="Data Saver Cap"
                  detail={`Limit streams to ${appSettings.dataSaverMaxQuality}p`}
                  checked={appSettings.dataSaverEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      dataSaverEnabled: !prev.dataSaverEnabled,
                    }))
                  }
                />
                <p className="px-2 text-[10px] text-[#8A9BB8]">
                  {nativeDimensions
                    ? `Source: ${nativeDimensions.width}×${nativeDimensions.height}`
                    : availableQualityLabels.length > 0
                      ? `Available: ${availableQualityLabels.join(' · ')}`
                      : 'Applies to YouTube, Vimeo, and adaptive HLS streams.'}
                </p>
              </div>
            )}

            {page === 'clarity' && (
              <div className="p-2 space-y-3">
                <div className="grid grid-cols-2 gap-1.5">
                  {CLARITY_PRESETS.map((preset) => {
                    const selected = appSettings.videoClarityPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateAppSettings((prev) => ({
                            ...prev,
                            videoClarityPreset: preset.id,
                          }))
                        }
                        className={`min-h-[44px] px-2.5 py-1.5 rounded-lg border text-left transition ${
                          selected
                            ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                            : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        }`}
                      >
                        <p className="text-xs font-semibold leading-tight">{preset.label}</p>
                        <p className="text-[10px] text-[#8A9BB8] mt-0.5 leading-tight">
                          {preset.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Real-time Color Sliders */}
                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">Brightness</span>
                    <span className="font-mono-tabular font-bold text-[#00F0FF]">
                      {appSettings.videoBrightness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={140}
                    step={2}
                    value={appSettings.videoBrightness}
                    onChange={(e) =>
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        videoBrightness: parseInt(e.target.value, 10),
                      }))
                    }
                    aria-label="Video brightness"
                    className="studio-slider"
                  />
                </div>

                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">Contrast</span>
                    <span className="font-mono-tabular font-bold text-[#00F0FF]">
                      {appSettings.videoContrast}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={140}
                    step={2}
                    value={appSettings.videoContrast}
                    onChange={(e) =>
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        videoContrast: parseInt(e.target.value, 10),
                      }))
                    }
                    aria-label="Video contrast"
                    className="studio-slider"
                  />
                </div>

                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">Saturation</span>
                    <span className="font-mono-tabular font-bold text-[#00F0FF]">
                      {appSettings.videoSaturation}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={appSettings.videoSaturation}
                    onChange={(e) =>
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        videoSaturation: parseInt(e.target.value, 10),
                      }))
                    }
                    aria-label="Video saturation"
                    className="studio-slider"
                  />
                </div>

                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">Gamma</span>
                    <span className="font-mono-tabular font-bold text-[#00F0FF]">
                      {appSettings.videoGamma.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.2}
                    step={0.05}
                    value={appSettings.videoGamma}
                    onChange={(e) =>
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        videoGamma: parseFloat(e.target.value),
                      }))
                    }
                    aria-label="Video gamma"
                    className="studio-slider"
                  />
                </div>

                {/* Aspect-Ratio Cropping */}
                <div className="space-y-1.5 px-1">
                  <span className="text-[11px] text-[#8A9BB8]">Aspect-Ratio Crop</span>
                  <div className="grid grid-cols-3 gap-1">
                    {ASPECT_CROP_OPTIONS.map((opt) => {
                      const active = appSettings.videoAspectCrop === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateAppSettings((prev) => ({
                              ...prev,
                              videoAspectCrop: opt.id,
                            }))
                          }
                          className={`min-h-[30px] rounded font-mono-tabular text-[10px] font-bold border transition ${
                            active
                              ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                              : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom GLSL Shaders */}
                <div className="pt-2 border-t border-[#23304C] space-y-2 px-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#E6F1FF]">
                      Custom GLSL Shaders
                    </span>
                    <button
                      type="button"
                      onClick={() => shaderFileRef.current?.click()}
                      className="min-h-[26px] px-2 inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/60"
                    >
                      <Upload className="w-3 h-3" />
                      Load .frag/.glsl
                    </button>
                    <input
                      ref={shaderFileRef}
                      type="file"
                      accept=".glsl,.frag,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (file.size > MAX_SHADER_BYTES) {
                          setShaderLocalErr('Shader file must be under 32 KB.');
                          return;
                        }
                        const text = await file.text();
                        const res = validateShaderSource(text);
                        if (!res.ok) {
                          setShaderLocalErr(res.error);
                          return;
                        }
                        setShaderLocalErr('');
                        setShaderDraft(res.source);
                        onChangeCustomShader(res.source, true);
                      }}
                    />
                  </div>

                  {isEmbedSource && (
                    <p className="text-[10px] text-[#FACC15]/90 leading-snug">
                      Embedded videos restrict WebGL shaders; color & crop sliders still work in real time.
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-1">
                    {STARTER_SHADER_PRESETS.map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => {
                          setShaderLocalErr('');
                          setShaderDraft(sh.fragmentSource);
                          onChangeCustomShader(sh.fragmentSource, true);
                        }}
                        className="min-h-[30px] px-1 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] truncate"
                        title={sh.description}
                      >
                        {sh.name}
                      </button>
                    ))}
                  </div>

                  <textarea
                    value={shaderDraft}
                    onChange={(e) => setShaderDraft(e.target.value)}
                    placeholder="Paste WebGL1 GLSL fragment shader (gl_FragColor)..."
                    rows={3}
                    spellCheck={false}
                    className="w-full rounded-md bg-[#070910] border border-[#23304C] p-1.5 font-mono text-[10px] text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60 resize-y"
                  />

                  {(shaderLocalErr || customShaderError) && (
                    <p className="text-[10px] text-[#FF6B9A] leading-snug">
                      {shaderLocalErr || customShaderError}
                    </p>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const res = validateShaderSource(shaderDraft);
                        if (!res.ok) {
                          setShaderLocalErr(res.error);
                          return;
                        }
                        setShaderLocalErr('');
                        onChangeCustomShader(res.source, true);
                      }}
                      className="flex-1 min-h-[30px] rounded bg-[#00F0FF] text-[10px] font-bold text-[#07080D] hover:opacity-90"
                    >
                      Apply Shader
                    </button>
                    {customShaderEnabled && (
                      <button
                        type="button"
                        onClick={() => onToggleCustomShader(false)}
                        className="min-h-[30px] px-2.5 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#FF6B9A] hover:border-[#FF4D7D]"
                      >
                        Disable
                      </button>
                    )}
                  </div>
                </div>

                <ToggleRow
                  label="Theater Wide View"
                  detail="Expand player across wider screens"
                  checked={appSettings.theaterModeEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      theaterModeEnabled: !prev.theaterModeEnabled,
                    }))
                  }
                />

                {clarityModified && (
                  <button
                    type="button"
                    onClick={() => {
                      setShaderLocalErr('');
                      onToggleCustomShader(false);
                      onUpdateAppSettings((prev) => ({
                        ...prev,
                        videoClarityPreset: 'standard',
                        videoBrightness: 100,
                        videoContrast: 100,
                        videoSaturation: 100,
                        videoGamma: 1,
                        videoAspectCrop: 'none',
                      }));
                    }}
                    className="w-full min-h-[34px] rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                  >
                    Reset All Filters & Shaders
                  </button>
                )}
              </div>
            )}

            {page === 'audio' && (
              <div className="p-1 space-y-2">
                <div className="grid grid-cols-2 gap-1.5 px-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: false }))
                    }
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold border transition ${
                      !appSettings.audioOnlyMode
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA]'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    Video
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAppSettings((prev) => ({ ...prev, audioOnlyMode: true }))
                    }
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold border transition ${
                      appSettings.audioOnlyMode
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA]'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    Audio Only
                  </button>
                </div>
                <ToggleRow
                  label="Mono Audio"
                  detail="Combine left and right channels evenly"
                  checked={appSettings.monoAudioEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      monoAudioEnabled: !prev.monoAudioEnabled,
                    }))
                  }
                />
                <ToggleRow
                  label="Loudness Normalization"
                  detail="Even out quiet speech and loud peaks"
                  checked={appSettings.loudnessNormalizeEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      loudnessNormalizeEnabled: !prev.loudnessNormalizeEnabled,
                    }))
                  }
                />
              </div>
            )}

            {page === 'loop' && (
              <div className="p-2 space-y-3">
                <ToggleRow
                  label="Repeat Full Video"
                  detail="Keep restarting when finished (off = stop at end)"
                  checked={appSettings.repeatVideoEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      repeatVideoEnabled: !prev.repeatVideoEnabled,
                    }))
                  }
                />
                <ToggleRow
                  label="Repeat Section (A–B)"
                  detail={`Span: ${Math.max(0, loopEnd - loopStart).toFixed(1)}s`}
                  checked={loopEnabled}
                  onToggle={onToggleLoop}
                  accent="pink"
                />
                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">
                      Start (A):{' '}
                      <strong className="font-mono-tabular text-[#00F0FF]">
                        {formatClock(loopStart)}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => onLoopStartChange(currentTime)}
                      className="min-h-[26px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
                    >
                      Set Current
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxDur}
                    step={0.1}
                    value={Math.min(loopStart, maxDur)}
                    onChange={(e) => onLoopStartChange(parseFloat(e.target.value))}
                    aria-label="Loop start time"
                    className="studio-slider"
                  />
                </div>

                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">
                      End (B):{' '}
                      <strong className="font-mono-tabular text-[#FF2A6D]">
                        {formatClock(loopEnd)}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => onLoopEndChange(currentTime)}
                      className="min-h-[26px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[10px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
                    >
                      Set Current
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxDur}
                    step={0.1}
                    value={Math.min(loopEnd, maxDur)}
                    onChange={(e) => onLoopEndChange(parseFloat(e.target.value))}
                    aria-label="Loop end time"
                    className="studio-slider"
                  />
                </div>

                <button
                  type="button"
                  onClick={onLoopFullVideo}
                  className="w-full min-h-[34px] rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                >
                  Full Video ({formatClock(maxDur)})
                </button>
              </div>
            )}

            {page === 'transform' && (
              <div className="p-2 space-y-3">
                <div className="space-y-1 px-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#8A9BB8]">Zoom</span>
                    <span className="font-mono-tabular font-bold text-[#00F0FF]">
                      {Math.round(videoTransform.zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={3}
                    step={0.05}
                    value={videoTransform.zoom}
                    onChange={(e) => {
                      const z = parseFloat(e.target.value);
                      onChangeTransform({
                        ...videoTransform,
                        zoom: z,
                        panX: z <= 1 ? 0 : videoTransform.panX,
                        panY: z <= 1 ? 0 : videoTransform.panY,
                      });
                    }}
                    aria-label="Video zoom"
                    className="studio-slider"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {[1, 1.25, 1.5, 2, 2.5].map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() =>
                          onChangeTransform({
                            ...videoTransform,
                            zoom: z,
                            panX: z <= 1 ? 0 : videoTransform.panX,
                            panY: z <= 1 ? 0 : videoTransform.panY,
                          })
                        }
                        className={`min-h-[30px] rounded font-mono-tabular text-[10px] font-bold border transition ${
                          Math.abs(videoTransform.zoom - z) < 0.02
                            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                            : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA]'
                        }`}
                      >
                        {z}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 px-1">
                  <span className="text-[11px] text-[#8A9BB8]">Rotation</span>
                  <div className="grid grid-cols-6 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeTransform({
                          ...videoTransform,
                          rotateDeg: ((((videoTransform.rotateDeg - 90) % 360) + 360) %
                            360) as 0 | 90 | 180 | 270,
                        })
                      }
                      aria-label="Rotate left"
                      className="min-h-[32px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#00F0FF]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    {([0, 90, 180, 270] as const).map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => onChangeTransform({ ...videoTransform, rotateDeg: deg })}
                        className={`min-h-[32px] rounded font-mono-tabular text-[10px] font-bold border ${
                          videoTransform.rotateDeg === deg
                            ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                            : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA]'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeTransform({
                          ...videoTransform,
                          rotateDeg: ((videoTransform.rotateDeg + 90) %
                            360) as 0 | 90 | 180 | 270,
                        })
                      }
                      aria-label="Rotate right"
                      className="min-h-[32px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#00F0FF]"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 px-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeTransform({ ...videoTransform, flipH: !videoTransform.flipH })
                    }
                    className={`min-h-[34px] inline-flex items-center justify-center gap-1 rounded-md text-[11px] font-semibold border ${
                      videoTransform.flipH
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Mirror H
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeTransform({ ...videoTransform, flipV: !videoTransform.flipV })
                    }
                    className={`min-h-[34px] inline-flex items-center justify-center gap-1 rounded-md text-[11px] font-semibold border ${
                      videoTransform.flipV
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    Mirror V
                  </button>
                </div>

                {transformModified && (
                  <button
                    type="button"
                    onClick={onResetTransform}
                    className="w-full min-h-[32px] rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-semibold text-[#C7D4EA] hover:border-[#00F0FF]/50"
                  >
                    Reset Transform
                  </button>
                )}
              </div>
            )}

            {page === 'automation' && (
              <div className="space-y-0.5">
                <ToggleRow
                  label="Repeat Video on Finish"
                  detail="Restart automatically instead of stopping"
                  checked={appSettings.repeatVideoEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      repeatVideoEnabled: !prev.repeatVideoEnabled,
                    }))
                  }
                />
                <ToggleRow
                  label="Auto Picture-in-Picture"
                  detail="Float video when leaving the tab"
                  checked={autoPictureInPicture}
                  onToggle={onToggleAutoPictureInPicture}
                />
                <ToggleRow
                  label="Auto-Next Countdown"
                  detail="Play next video after ending"
                  checked={autoNext}
                  onToggle={onToggleAutoNext}
                />
                <div className="px-2.5 py-2 flex items-center justify-between gap-2 rounded-lg">
                  <span className="text-xs font-medium text-[#E6F1FF]">Frame Step Rate</span>
                  <div className="inline-flex rounded-md bg-[#070910] border border-[#23304C] p-0.5">
                    {([24, 30, 60] as const).map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() =>
                          onUpdateAppSettings((prev) => ({ ...prev, frameStepFps: fps }))
                        }
                        className={`min-h-[26px] px-2 rounded font-mono-tabular text-[10px] font-bold transition ${
                          appSettings.frameStepFps === fps
                            ? 'bg-[#00F0FF] text-[#07080D]'
                            : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                        }`}
                      >
                        {fps}fps
                      </button>
                    ))}
                  </div>
                </div>
                <ToggleRow
                  label="Auto-Resume Playback"
                  detail="Continue where you left off"
                  checked={appSettings.autoResumePlayback}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      autoResumePlayback: !prev.autoResumePlayback,
                    }))
                  }
                />
                <ToggleRow
                  label="YouTube End Screens"
                  detail="Show host end-screen annotations"
                  checked={appSettings.showYouTubeEndScreens}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      showYouTubeEndScreens: !prev.showYouTubeEndScreens,
                    }))
                  }
                />
                <ToggleRow
                  label="Up Next Outro Card"
                  detail="Preview next video before ending"
                  checked={appSettings.showUpNextBeforeEnd}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      showUpNextBeforeEnd: !prev.showUpNextBeforeEnd,
                    }))
                  }
                />
              </div>
            )}

            {page === 'privacy' && (
              <div className="space-y-0.5">
                <ToggleRow
                  label="Private / Incognito Mode"
                  detail="Skip app history, resume & embed cookies"
                  checked={privateMode}
                  onToggle={onTogglePrivateMode}
                  accent="violet"
                />
                <ToggleRow
                  label="SponsorBlock Auto-Skip"
                  detail={
                    sponsorSegmentCount > 0
                      ? `${sponsorSegmentCount} community segments loaded`
                      : 'Skip sponsor & filler segments'
                  }
                  checked={adBlockConfig.sponsorBlockEnabled}
                  onToggle={() =>
                    onUpdateAdBlockConfig((prev) => ({
                      ...prev,
                      sponsorBlockEnabled: !prev.sponsorBlockEnabled,
                    }))
                  }
                />
                <ToggleRow
                  label="Block Video Ads"
                  detail="Filter supported ad segments in HLS"
                  checked={adBlockConfig.blockVideoAds}
                  onToggle={() =>
                    onUpdateAdBlockConfig((prev) => ({
                      ...prev,
                      blockVideoAds: !prev.blockVideoAds,
                    }))
                  }
                />
                <ToggleRow
                  label="Strip Tracking Parameters"
                  detail="Clean share links automatically"
                  checked={adBlockConfig.stripTrackingParams}
                  onToggle={() =>
                    onUpdateAdBlockConfig((prev) => ({
                      ...prev,
                      stripTrackingParams: !prev.stripTrackingParams,
                    }))
                  }
                />
                <ToggleRow
                  label="YouTube Watch History"
                  detail="Use standard embed instead of nocookie"
                  checked={registerWatchHistory}
                  onToggle={onToggleRegisterWatchHistory}
                />
                <div className="pt-1.5 mt-1 border-t border-[#23304C]">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenSponsorPanel();
                    }}
                    className="w-full min-h-[36px] px-2.5 rounded-lg flex items-center justify-between text-xs font-semibold text-[#00F0FF] hover:bg-[#151B2B] transition"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <EyeOff className="w-3.5 h-3.5" />
                      Open Full SponsorBlock Panel
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {page === 'buffering' && (
              <div className="space-y-1 p-1">
                <ToggleRow
                  label="Automatic Buffer Control"
                  detail="Tunes buffer depth dynamically; preset below sets upper limit"
                  checked={appSettings.autoBufferControlEnabled}
                  onToggle={() =>
                    onUpdateAppSettings((prev) => ({
                      ...prev,
                      autoBufferControlEnabled: !prev.autoBufferControlEnabled,
                    }))
                  }
                />
                <div className="my-1 border-t border-[#23304C]" />
                {BUFFERING_PRESETS.map((preset) => {
                  const selected = appSettings.bufferingPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateAppSettings((prev) => ({
                          ...prev,
                          bufferingPreset: preset.id as BufferingPresetId,
                        }))
                      }
                      className={`w-full min-h-[44px] px-3 py-2 rounded-lg border text-left transition ${
                        selected
                          ? 'bg-[#00F0FF]/12 border-[#00F0FF]/60 text-[#00F0FF]'
                          : 'bg-[#151B2B]/60 border-transparent hover:border-[#293858] text-[#E6F1FF]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          {preset.label}
                          {appSettings.autoBufferControlEnabled && selected ? ' · Limit' : ''}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-[#8A9BB8]">
                          {appSettings.autoBufferControlEnabled
                            ? `up to ${preset.maxBufferLength}s`
                            : `${preset.maxBufferLength}s`}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#8A9BB8] mt-0.5 leading-snug">
                        {preset.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {page === 'autohide' && (
              <div className="space-y-1 p-1">
                {AUTO_HIDE_OPTIONS.map((opt) => {
                  const selected = appSettings.controlsAutoHideSec === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onUpdateAppSettings((prev) => ({
                          ...prev,
                          controlsAutoHideSec: opt.value,
                        }))
                      }
                      className={`w-full min-h-[44px] px-3 py-2 rounded-lg border text-left transition ${
                        selected
                          ? 'bg-[#00F0FF]/12 border-[#00F0FF]/60 text-[#00F0FF]'
                          : 'bg-[#151B2B]/60 border-transparent hover:border-[#293858] text-[#E6F1FF]'
                      }`}
                    >
                      <p className="text-xs font-semibold">{opt.label}</p>
                      <p className="text-[10px] text-[#8A9BB8] mt-0.5">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {page === 'sleep' && (
              <div className="space-y-2.5 p-1.5">
                {sleepTimerMode !== 'off' && (
                  <div className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/10 px-3 py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-[#00F0FF]">
                        {sleepTimerMode === 'end-of-video'
                          ? 'Stopping after current video'
                          : 'Sleep timer active'}
                      </p>
                      {sleepTimerMode === 'duration' && sleepTimerRemainingSec !== null && (
                        <p className="font-mono-tabular text-xs font-bold text-[#E6F1FF]">
                          {formatClock(Math.max(0, Math.ceil(sleepTimerRemainingSec)))} remaining
                        </p>
                      )}
                    </div>
                    {onCancelSleepTimer && (
                      <button
                        type="button"
                        onClick={onCancelSleepTimer}
                        className="min-h-[30px] px-2.5 rounded-md border border-[#293858] bg-[#151B2B] text-[11px] font-semibold text-[#E6F1FF] hover:border-[#FF6B9A] hover:text-[#FF6B9A]"
                      >
                        Off
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  {[15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onSetSleepTimerMinutes?.(mins)}
                      className="min-h-[38px] rounded-lg border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition"
                    >
                      {mins} minutes
                    </button>
                  ))}
                </div>

                {onSetSleepTimerEndOfVideo && (
                  <button
                    type="button"
                    onClick={onSetSleepTimerEndOfVideo}
                    className={`w-full min-h-[38px] rounded-lg border text-xs font-semibold transition ${
                      sleepTimerMode === 'end-of-video'
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'border-[#293858] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/60'
                    }`}
                  >
                    End of current video
                  </button>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={480}
                    value={customSleepMinutes}
                    onChange={(e) => setCustomSleepMinutes(e.target.value)}
                    aria-label="Custom sleep timer minutes"
                    className="flex-1 min-h-[36px] rounded-lg border border-[#23304C] bg-[#070910] px-2.5 text-xs font-mono-tabular text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const mins = Math.max(1, Math.min(480, Math.round(Number(customSleepMinutes) || 0)));
                      if (mins > 0) onSetSleepTimerMinutes?.(mins);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:opacity-90"
                  >
                    Set min
                  </button>
                </div>

                {onToggleSleepTimerFade && (
                  <ToggleRow
                    label="Fade volume over last 30s"
                    detail="Gently lowers volume before pausing, then restores it"
                    checked={sleepTimerFadeEnabled}
                    onToggle={onToggleSleepTimerFade}
                  />
                )}
              </div>
            )}
          </div>
          </div>
        );
        return useMobilePortal ? createPortal(menuNode, document.body) : menuNode;
      })()}
    </div>
  );
};
