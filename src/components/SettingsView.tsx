import React, { useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  DatabaseZap,
  Eye,
  Film,
  Gauge,
  Globe,
  HardDrive,
  Headphones,
  History,
  Keyboard,
  Layers,
  Link2,
  ListTree,
  Lock,
  Palette,
  PictureInPicture2,
  PlayCircle,
  Plus,
  Radio,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import {
  AppTab,
  InjectorConfig,
  ShortcutActionId,
  SpeedPreset,
  VeloxAppSettings,
  VeloxThemeId,
} from '../types';
import { normalizeChannelKey } from '../utils/aiContentDetector';
import { DEFAULT_VELOX_SETTINGS } from '../utils/appSettings';
import {
  BUFFERING_PRESETS,
  DATA_SAVER_QUALITY_OPTIONS,
} from '../utils/bufferingPresets';
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  formatShortcutDisplay,
  normalizeKeyboardEventToCombo,
  SHORTCUT_ACTION_LIST,
} from '../utils/keyboardShortcuts';
import { VELOX_THEMES } from '../utils/themes';
import { CollapsibleSection } from './CollapsibleSection';
import { PerformanceAndPipSettingsSection } from './PerformanceAndPipSettingsSection';
import { PluginEcosystemSettingsSection } from './PluginEcosystemSettingsSection';
import {
  CustomizationBackupPayload,
  CustomizationStudioSection,
} from './CustomizationStudioSection';
import { SubtitleCustomizationSection } from './SubtitleCustomizationSection';

interface SettingsViewProps {
  settings: VeloxAppSettings;
  onUpdateSettings: (next: VeloxAppSettings) => void;
  injectorConfig: InjectorConfig;
  onUpdateInjectorConfig: (next: InjectorConfig) => void;
  autoNext: boolean;
  onToggleAutoNext: () => void;
  recordAppHistory: boolean;
  onToggleRecordAppHistory: () => void;
  themeId: VeloxThemeId;
  eyeComfortDim: boolean;
  onSelectTheme: (id: VeloxThemeId) => void;
  onToggleEyeComfort: () => void;
  offlineCount: number;
  offlineTotalBytes: number;
  onClearOfflineDownloads: () => void;
  onNavigateTab: (tab: AppTab) => void;
  accentColor: string;
  defaultSpeed: number;
  onChangeAccentColor: (hex: string) => void;
  onChangeDefaultSpeed: (speed: number) => void;
  presets: SpeedPreset[];
  onUpdatePresets: (next: SpeedPreset[]) => void;
  onRestoreDefaultPresets: () => void;
  onImportBackup: (payload: CustomizationBackupPayload) => void;
  onResetAllCustomization: () => void;
  accountSlot?: React.ReactNode;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  return `${mb.toFixed(2)} MB`;
}

const AI_THRESHOLD_OPTIONS: Array<{ value: number; label: string; detail: string }> = [
  { value: 20, label: '20% Possible+', detail: 'Strictest filter' },
  { value: 45, label: '45% Likely+', detail: 'Balanced default' },
  { value: 70, label: '70% High AI', detail: 'Only high confidence' },
];

const SettingSwitchRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, checked, onToggle, icon }) => (
  <div className="flex items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1">
    <div className="flex items-start gap-2.5 min-w-0">
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="min-w-0">
        <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">{title}</p>
        <p className="text-xs text-[#8A9BB8] leading-relaxed mt-0.5">{description}</p>
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`min-h-[44px] min-w-[74px] px-3.5 rounded-lg font-mono-tabular text-xs font-bold border transition whitespace-nowrap shrink-0 ${
        checked
          ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
          : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
      }`}
    >
      {checked ? 'ON' : 'OFF'}
    </button>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  injectorConfig,
  onUpdateInjectorConfig,
  autoNext,
  onToggleAutoNext,
  recordAppHistory,
  onToggleRecordAppHistory,
  themeId,
  eyeComfortDim,
  onSelectTheme,
  onToggleEyeComfort,
  offlineCount,
  offlineTotalBytes,
  onClearOfflineDownloads,
  onNavigateTab,
  accentColor,
  defaultSpeed,
  onChangeAccentColor,
  onChangeDefaultSpeed,
  presets,
  onUpdatePresets,
  onRestoreDefaultPresets,
  onImportBackup,
  onResetAllCustomization,
  accountSlot,
}) => {
  const [settingsSection, setSettingsSection] = useState<'all' | 'appearance' | 'subtitles' | 'playback' | 'shortcuts' | 'advanced'>('all');
  const [confirmClearOffline, setConfirmClearOffline] = useState(false);
  const [channelInput, setChannelInput] = useState('');
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [shortcutNotice, setShortcutNotice] = useState('');

  const showAppearance = settingsSection === 'all' || settingsSection === 'appearance';
  const showSubtitles = settingsSection === 'all' || settingsSection === 'subtitles';
  const showPlayback = settingsSection === 'all' || settingsSection === 'playback';
  const showShortcuts = settingsSection === 'all' || settingsSection === 'shortcuts';
  const showAdvanced = settingsSection === 'all' || settingsSection === 'advanced';

  const toggleSetting = (
    key:
      | 'animatedThumbnails'
      | 'scrubberPreviewsEnabled'
      | 'linkPreviewsEnabled'
      | 'autoLoadYouTubeChapters'
      | 'allowAutoGeneratedChapters'
      | 'showChaptersPanel'
      | 'hideAiContent'
      | 'dataSaverEnabled'
      | 'keyboardShortcutsEnabled'
      | 'strictHttpsOnly'
      | 'autoResumePlayback'
      | 'audioOnlyMode'
      | 'monoAudioEnabled'
      | 'loudnessNormalizeEnabled'
      | 'showYouTubeEndScreens'
      | 'showEndScreenRecommendations'
      | 'hideEndScreenRecommendations'
      | 'showUpNextBeforeEnd'
  ) => {
    onUpdateSettings({
      ...settings,
      [key]: !settings[key],
    });
  };

  useEffect(() => {
    if (!recordingAction) return;

    const handleCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecordingAction(null);
        setShortcutNotice('Keybinding capture cancelled.');
        return;
      }

      const combo = normalizeKeyboardEventToCombo(e);
      if (!combo) return;

      const updated = { ...settings.keyboardShortcuts };
      let replacedActionLabel = '';
      for (const action of SHORTCUT_ACTION_LIST) {
        if (
          action.id !== recordingAction &&
          updated[action.id]?.toLowerCase() === combo.toLowerCase()
        ) {
          replacedActionLabel = action.label;
          updated[action.id] = '';
        }
      }
      updated[recordingAction] = combo;

      onUpdateSettings({
        ...settings,
        keyboardShortcuts: updated,
      });

      const targetMeta = SHORTCUT_ACTION_LIST.find((a) => a.id === recordingAction);
      setShortcutNotice(
        replacedActionLabel
          ? `Bound ${formatShortcutDisplay(combo)} to ${targetMeta?.label || recordingAction} (cleared duplicate on ${replacedActionLabel}).`
          : `Bound ${formatShortcutDisplay(combo)} to ${targetMeta?.label || recordingAction}.`
      );
      setRecordingAction(null);
    };

    window.addEventListener('keydown', handleCaptureKey, true);
    return () => window.removeEventListener('keydown', handleCaptureKey, true);
  }, [recordingAction, settings, onUpdateSettings]);

  const handleAddHiddenChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = channelInput.trim();
    if (!cleaned) return;
    const norm = normalizeChannelKey(cleaned);
    if (!norm) return;
    if (settings.hiddenAiChannels.some((c) => normalizeChannelKey(c) === norm)) {
      setChannelInput('');
      return;
    }
    onUpdateSettings({
      ...settings,
      hiddenAiChannels: [cleaned, ...settings.hiddenAiChannels],
    });
    setChannelInput('');
  };

  const handleRemoveHiddenChannel = (target: string) => {
    onUpdateSettings({
      ...settings,
      hiddenAiChannels: settings.hiddenAiChannels.filter((c) => c !== target),
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Banner */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
              <Settings className="w-5 h-5 text-[#00F0FF]" />
              Velox Settings &amp; Customization
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
              Personalize themes, accent color, layout, text size, speed presets, shortcuts, playback, and backups.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('studio')}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-[#00F0FF] px-4 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0"
          >
            <Gauge className="w-4 h-4" />
            Back to Player
          </button>
        </div>
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Filter settings sections"
        >
          {(
            [
              { id: 'all', label: 'All Settings' },
              { id: 'appearance', label: 'Customize & Themes' },
              { id: 'subtitles', label: 'Subtitles & Transcript' },
              { id: 'playback', label: 'Playback & Filters' },
              { id: 'shortcuts', label: 'Shortcuts' },
              { id: 'advanced', label: 'Advanced & Security' },
            ] as const
          ).map((tab) => {
            const active = settingsSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSettingsSection(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#00F0FF]/14 border-[#00F0FF] text-[#E6F1FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {accountSlot}

      {showAppearance && (
        <CollapsibleSection
          key={`studio-${settingsSection}`}
          id="vx-settings-studio"
          title="Customization Studio"
          summary="Accent colors, presets & backups"
          icon={<Sparkles className="w-4 h-4" />}
          defaultOpen={settingsSection !== 'all'}
          storageKey={settingsSection === 'all' ? 'velox_settings_studio_open_v1' : undefined}
          contentClassName="p-0"
        >
          <CustomizationStudioSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            themeId={themeId}
            eyeComfortDim={eyeComfortDim}
            accentColor={accentColor}
            defaultSpeed={defaultSpeed}
            onChangeAccentColor={onChangeAccentColor}
            onChangeDefaultSpeed={onChangeDefaultSpeed}
            presets={presets}
            onUpdatePresets={onUpdatePresets}
            onRestoreDefaultPresets={onRestoreDefaultPresets}
            onImportBackup={onImportBackup}
            onResetAllCustomization={onResetAllCustomization}
          />
        </CollapsibleSection>
      )}

      {showSubtitles && (
        <CollapsibleSection
          key={`subtitles-${settingsSection}`}
          id="vx-settings-subtitles"
          title="Subtitles & Transcript"
          summary="Presets, font, position, timing & local cache"
          icon={<ListTree className="w-4 h-4" />}
          defaultOpen={settingsSection !== 'all'}
          storageKey={settingsSection === 'all' ? 'velox_settings_subtitles_open_v1' : undefined}
          contentClassName="p-0"
        >
          <SubtitleCustomizationSection />
        </CollapsibleSection>
      )}

      {showPlayback && (
      <CollapsibleSection
        key={`playback-${settingsSection}`}
        id="vx-settings-playback"
        title="Playback, Audio & Previews"
        summary="Thumbnails, buffering, chapters, audio & data saver"
        icon={<Sliders className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all'}
        storageKey={settingsSection === 'all' ? 'velox_settings_playback_open_v1' : undefined}
      >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* 1. Thumbnails & Previews */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-[#00F0FF]" />
            Link, Thumbnail &amp; Seek Previews
          </h2>
          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Link Previews Before Opening"
              description="Show thumbnail, title, channel, and duration cards when pasting a link or inspecting queue items."
              checked={settings.linkPreviewsEnabled}
              onToggle={() => toggleSetting('linkPreviewsEnabled')}
              icon={<Link2 className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Animated Thumbnail Previews"
              description="Preview videos by hovering over thumbnails in Queue, Watch History, YouTube Up Next, and Offline Queue."
              checked={settings.animatedThumbnails}
              onToggle={() => toggleSetting('animatedThumbnails')}
              icon={<PlayCircle className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Seek Bar Preview Tooltips"
              description="Show floating thumbnail frames, timestamps, and chapter titles while hovering or scrubbing along the timeline."
              checked={settings.scrubberPreviewsEnabled}
              onToggle={() => toggleSetting('scrubberPreviewsEnabled')}
              icon={<Film className="w-4 h-4 text-[#00F0FF]" />}
            />
          </div>
        </section>

        {/* 2. Data Saver & Buffering Presets */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
            <DatabaseZap className="w-4 h-4 text-[#00F0FF]" />
            Data Saver &amp; Buffering Presets
          </h2>

          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Data Saver Mode"
              description="Caps stream resolution, disables hover video/frame preloading, pauses background link enrichment, and uses minimal buffering."
              checked={settings.dataSaverEnabled}
              onToggle={() => toggleSetting('dataSaverEnabled')}
              icon={<Wifi className="w-4 h-4 text-[#00F0FF]" />}
            />
          </div>

          {settings.dataSaverEnabled && (
            <div className="rounded-lg bg-[#070910] border border-[#00F0FF]/35 p-3 space-y-2">
              <p className="text-xs font-semibold text-[#E6F1FF]">Data Saver Resolution Cap</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {DATA_SAVER_QUALITY_OPTIONS.map((opt) => {
                  const selected = settings.dataSaverMaxQuality === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, dataSaverMaxQuality: opt.id })
                      }
                      className={`min-h-[40px] px-2 rounded-md text-xs font-mono-tabular font-bold border transition ${
                        selected
                          ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                          : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                      }`}
                    >
                      {opt.id}p
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#E6F1FF]">Stream Buffering Preset</p>
              {settings.dataSaverEnabled && (
                <span className="text-[11px] font-mono-tabular text-[#00F0FF]">
                  Overridden by Data Saver (Low Data)
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BUFFERING_PRESETS.map((preset) => {
                const selected = settings.bufferingPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ ...settings, bufferingPreset: preset.id })
                    }
                    className={`min-h-[68px] rounded-lg p-2.5 text-left border transition flex flex-col justify-between gap-1 ${
                      selected
                        ? 'bg-[#00F0FF]/10 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#E6F1FF]">{preset.label}</span>
                      <span className="font-mono-tabular text-[10px] text-[#00F0FF]">
                        {preset.maxBufferLength}s · {preset.maxBufferSizeMb} MB
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8A9BB8] leading-snug">{preset.summary}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. AI Content & Channel Filter */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#00F0FF]" />
            AI Content &amp; Channel Filter
          </h2>

          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Hide Likely AI-Generated Content &amp; Channels"
              description="Queue & Up Next thumbnails always show an AI likelihood scale label (0–99%). Turn this on to hide videos exceeding your threshold or on your blocked channels list."
              checked={settings.hideAiContent}
              onToggle={() => toggleSetting('hideAiContent')}
              icon={<Ban className="w-4 h-4 text-[#FF2A6D]" />}
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF]">
              Auto-Hide Likelihood Threshold
            </p>
            <div className="grid grid-cols-3 gap-2">
              {AI_THRESHOLD_OPTIONS.map((opt) => {
                const selected = settings.aiHideThreshold === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ ...settings, aiHideThreshold: opt.value })
                    }
                    className={`min-h-[52px] rounded-lg px-2.5 py-2 text-left border transition ${
                      selected
                        ? 'bg-[#FF2A6D]/15 border-[#FF2A6D] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <p className="font-mono-tabular text-xs font-bold">{opt.label}</p>
                    <p className="text-[10px] text-[#8A9BB8]">{opt.detail}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#E6F1FF]">
              Hidden Channels ({settings.hiddenAiChannels.length})
            </p>
            <form onSubmit={handleAddHiddenChannel} className="flex items-center gap-2">
              <input
                type="text"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Channel name or @handle to hide..."
                aria-label="Channel name to hide"
                className="flex-1 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                className="min-h-[42px] inline-flex items-center gap-1 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Hide
              </button>
            </form>
            {settings.hiddenAiChannels.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {settings.hiddenAiChannels.map((ch) => (
                  <span
                    key={ch}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#070910] border border-[#FF2A6D]/35 pl-2.5 pr-1 py-1 text-xs text-[#E6F1FF]"
                  >
                    <span className="truncate max-w-[160px]">{ch}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveHiddenChannel(ch)}
                      aria-label={`Unhide channel ${ch}`}
                      className="min-h-[26px] min-w-[26px] flex items-center justify-center text-[#8A9BB8] hover:text-[#FF6B9A]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 4. Video Chapters */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2 mb-3">
            <ListTree className="w-4 h-4 text-[#00F0FF]" />
            Video Chapters
          </h2>
          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Show Chapters Sidebar Panel"
              description="Display the resizable chapters list with per-chapter loop toggles and Sync to video time button in Speed Lab."
              checked={settings.showChaptersPanel}
              onToggle={() => toggleSetting('showChaptersPanel')}
            />
            <SettingSwitchRow
              title="Auto-Load YouTube Chapters"
              description="Automatically detect creator chapters and description timestamps when loading a YouTube video."
              checked={settings.autoLoadYouTubeChapters}
              onToggle={() => toggleSetting('autoLoadYouTubeChapters')}
            />
            <SettingSwitchRow
              title="Allow Auto-Generated Chapters"
              description="Show machine-generated chapters when a video description does not include timestamps. Turn off to display only creator or custom chapters."
              checked={settings.allowAutoGeneratedChapters}
              onToggle={() => toggleSetting('allowAutoGeneratedChapters')}
            />
            <div className="pt-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#E6F1FF]">Chapters List Panel Height</p>
                <p className="text-xs text-[#8A9BB8] font-mono-tabular mt-0.5">
                  Currently {Math.round(settings.chaptersPanelHeight)}px (drag handle in sidebar to resize)
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    chaptersPanelHeight: DEFAULT_VELOX_SETTINGS.chaptersPanelHeight,
                  })
                }
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
              >
                Reset Height
              </button>
            </div>
          </div>
        </section>

        {/* 5. Player Settings */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
            <SkipForward className="w-4 h-4 text-[#00F0FF]" />
            Player Settings
          </h2>

          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#E6F1FF]">Skip Button Step</p>
              <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                Choose how far skip back/forward buttons and arrow shortcuts jump.
              </p>
            </div>
            <div className="flex items-center gap-1.5" role="group" aria-label="Skip step seconds">
              {([5, 10] as const).map((step) => {
                const active = settings.skipStepSeconds === step;
                return (
                  <button
                    key={step}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, skipStepSeconds: step })}
                    className={`min-h-[40px] min-w-[64px] px-3 rounded-md font-mono-tabular text-xs font-bold border transition ${
                      active
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    {step}s
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Resume Video Playback"
              description="Automatically resume videos at the exact spot you left off. Finished or unstarted videos begin at 0:00."
              checked={settings.autoResumePlayback}
              onToggle={() => toggleSetting('autoResumePlayback')}
              icon={<PlayCircle className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Audio-Only Listening Mode"
              description="Switch the player viewport to a focused listening deck while keeping video audio playing smoothly."
              checked={settings.audioOnlyMode}
              onToggle={() => toggleSetting('audioOnlyMode')}
              icon={<Headphones className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Mono Audio"
              description="Combine left and right stereo channels into mono output for local files and audio-processed streams."
              checked={settings.monoAudioEnabled}
              onToggle={() => toggleSetting('monoAudioEnabled')}
              icon={<Radio className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Loudness Normalization"
              description="Automatically balance quiet and loud passages to keep volume consistent across local and external videos."
              checked={settings.loudnessNormalizeEnabled}
              onToggle={() => toggleSetting('loudnessNormalizeEnabled')}
              icon={<Volume2 className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Show YouTube End-Screen Annotations"
              description="Display creator end-screen video and channel cards directly inside the player during the outro."
              checked={settings.showYouTubeEndScreens}
              onToggle={() => toggleSetting('showYouTubeEndScreens')}
              icon={<Layers className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Show Up Next Before Videos End"
              description="In playlists and the watch queue, show an Up Next card as soon as the outro or end screen begins."
              checked={settings.showUpNextBeforeEnd}
              onToggle={() => toggleSetting('showUpNextBeforeEnd')}
              icon={<SkipForward className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Auto-Picture-in-Picture on Leave"
              description="Automatically enter floating Picture-in-Picture mode when switching tabs or leaving the app during playback."
              checked={injectorConfig.autoPictureInPicture}
              onToggle={() =>
                onUpdateInjectorConfig({
                  ...injectorConfig,
                  autoPictureInPicture: !injectorConfig.autoPictureInPicture,
                })
              }
              icon={<PictureInPicture2 className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Auto-Next Video"
              description="Show the next video countdown on the player and automatically advance when a video finishes."
              checked={autoNext}
              onToggle={onToggleAutoNext}
            />
            <SettingSwitchRow
              title="Record Velox Watch History"
              description="Save local playback timestamps and speed history to your standalone Watch History tab."
              checked={recordAppHistory}
              onToggle={onToggleRecordAppHistory}
              icon={<History className="w-4 h-4 text-[#00F0FF]" />}
            />
          </div>

          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#E6F1FF]">Autoplay Preview Countdown</p>
              <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                How long to preview the next video before autoplay starts it.
              </p>
            </div>
            <div className="flex items-center gap-1.5" role="group" aria-label="Autoplay countdown seconds">
              {[5, 8, 10, 15].map((sec) => {
                const active = settings.autoplayCountdownSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, autoplayCountdownSec: sec })}
                    className={`min-h-[38px] min-w-[46px] px-2 rounded-md font-mono-tabular text-xs font-bold border transition ${
                      active
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                        : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5b. Focus Settings */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2 mb-3">
            <Sliders className="w-4 h-4 text-[#00F0FF]" />
            Focus Settings
          </h2>
          <div className="divide-y divide-[#23304C]">
            <SettingSwitchRow
              title="Enable End-Screen Recommendations"
              description="Allow up to six recommended videos on the darkened poster after a video ends when autoplay is off."
              checked={settings.showEndScreenRecommendations && !settings.hideEndScreenRecommendations}
              onToggle={() => {
                const currentlyShown =
                  settings.showEndScreenRecommendations && !settings.hideEndScreenRecommendations;
                onUpdateSettings({
                  ...settings,
                  showEndScreenRecommendations: !currentlyShown,
                  hideEndScreenRecommendations: currentlyShown ? settings.hideEndScreenRecommendations : false,
                });
              }}
              icon={<Sparkles className="w-4 h-4 text-[#00F0FF]" />}
            />
            <SettingSwitchRow
              title="Hide End-Screen Recommendations"
              description="Keep the player clear after videos finish by hiding the end-screen recommendation grid."
              checked={settings.hideEndScreenRecommendations}
              onToggle={() => {
                const nextHide = !settings.hideEndScreenRecommendations;
                onUpdateSettings({
                  ...settings,
                  hideEndScreenRecommendations: nextHide,
                  showEndScreenRecommendations: nextHide ? false : true,
                });
              }}
              icon={<Eye className="w-4 h-4 text-[#FF2A6D]" />}
            />
          </div>
        </section>

        {/* 6. Offline Downloads & Storage */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2 mb-3">
            <HardDrive className="w-4 h-4 text-[#00F0FF]" />
            Offline Library Storage
          </h2>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#8A9BB8]">Downloaded Videos Saved Locally</span>
              <span className="font-mono-tabular text-xs font-bold text-[#E6F1FF]">
                {offlineCount} {offlineCount === 1 ? 'video' : 'videos'} · {formatBytes(offlineTotalBytes)}
              </span>
            </div>
            <p className="text-xs text-[#8A9BB8] leading-relaxed">
              Offline videos are stored inside your browser&apos;s IndexedDB vault so they remain playable at 0.25x–20x even without internet.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('studio')}
                className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
              >
                Open Offline Queue
              </button>
              {offlineCount > 0 && !confirmClearOffline && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOffline(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#8A9BB8] hover:text-[#FF6B9A] transition whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Offline Vault
                </button>
              )}
              {confirmClearOffline && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClearOfflineDownloads();
                      setConfirmClearOffline(false);
                    }}
                    className="min-h-[40px] px-3 rounded-lg bg-[#FF2A6D] text-xs font-bold text-white hover:bg-[#ff4781] transition whitespace-nowrap"
                  >
                    Confirm Delete All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOffline(false)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs text-[#8A9BB8]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
      </CollapsibleSection>
      )}

      {/* 7. Customizable Keyboard Shortcuts */}
      {showShortcuts && (
      <CollapsibleSection
        key={`shortcuts-${settingsSection}`}
        id="vx-settings-shortcuts"
        title="Customizable Keyboard Shortcuts"
        summary={`${SHORTCUT_ACTION_LIST.length} bindings`}
        icon={<Keyboard className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all'}
        storageKey={settingsSection === 'all' ? 'velox_settings_shortcuts_open_v1' : undefined}
      >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-[#00F0FF]" />
              Customizable Keyboard Shortcuts
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Click any shortcut button, then press your preferred key or key combination (e.g. Ctrl+Right Arrow). Press Esc to cancel.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onUpdateSettings({
                  ...settings,
                  keyboardShortcuts: { ...DEFAULT_KEYBOARD_SHORTCUTS },
                });
                setRecordingAction(null);
                setShortcutNotice('Keyboard shortcuts reset to defaults.');
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
              Reset Defaults
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={settings.keyboardShortcutsEnabled}
              onClick={() => toggleSetting('keyboardShortcutsEnabled')}
              className={`min-h-[40px] min-w-[74px] px-3.5 rounded-lg font-mono-tabular text-xs font-bold border transition whitespace-nowrap ${
                settings.keyboardShortcutsEnabled
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
              }`}
            >
              {settings.keyboardShortcutsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {shortcutNotice && (
          <p className="text-xs text-[#00F0FF] font-mono-tabular">{shortcutNotice}</p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {SHORTCUT_ACTION_LIST.map((action) => {
            const currentCombo = settings.keyboardShortcuts[action.id] || '';
            const isRecording = recordingAction === action.id;
            return (
              <div
                key={action.id}
                className={`rounded-lg bg-[#070910] border p-3 flex items-center justify-between gap-2.5 ${
                  isRecording ? 'border-[#00F0FF]' : 'border-[#23304C]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#E6F1FF] truncate">{action.label}</p>
                  <p className="text-[11px] text-[#8A9BB8] truncate">{action.description}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!settings.keyboardShortcutsEnabled}
                    onClick={() => {
                      setShortcutNotice('');
                      setRecordingAction(isRecording ? null : action.id);
                    }}
                    className={`min-h-[38px] min-w-[76px] px-2.5 rounded-md font-mono-tabular text-xs font-bold border transition whitespace-nowrap disabled:opacity-40 ${
                      isRecording
                        ? 'bg-[#FF2A6D] border-[#FF2A6D] text-white'
                        : 'bg-[#151B2B] border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]'
                    }`}
                  >
                    {isRecording ? 'Press key...' : formatShortcutDisplay(currentCombo)}
                  </button>
                  {currentCombo && !isRecording && (
                    <button
                      type="button"
                      disabled={!settings.keyboardShortcutsEnabled}
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          keyboardShortcuts: {
                            ...settings.keyboardShortcuts,
                            [action.id]: '',
                          },
                        })
                      }
                      aria-label={`Clear shortcut for ${action.label}`}
                      className="min-h-[38px] min-w-[30px] flex items-center justify-center text-[#8A9BB8] hover:text-[#FF6B9A] disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      </CollapsibleSection>
      )}

      {/* 8. Appearance & Eye-Care Dark Themes */}
      {showAppearance && (
      <CollapsibleSection
        key={`themes-${settingsSection}`}
        id="vx-settings-themes"
        title="Dark Mode & Eye-Comfort Themes"
        summary={`${VELOX_THEMES.length} themes`}
        icon={<Palette className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all'}
        storageKey={settingsSection === 'all' ? 'velox_settings_themes_open_v1' : undefined}
      >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#00F0FF]" />
              Dark Mode &amp; Eye-Comfort Themes
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Choose the built-in Cyber Dark deck or low-glare eye-friendly dark interfaces.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={eyeComfortDim}
            onClick={onToggleEyeComfort}
            className={`min-h-[44px] inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold border transition whitespace-nowrap ${
              eyeComfortDim
                ? 'bg-[#00F0FF]/10 border-[#00F0FF]/50 text-[#00F0FF]'
                : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
            }`}
          >
            <Eye className="w-4 h-4" />
            Eye-Comfort Dimmer: {eyeComfortDim ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {VELOX_THEMES.map((option) => {
            const selected = option.id === themeId;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSelectTheme(option.id)}
                className={`min-h-[72px] rounded-lg p-3 text-left border transition flex flex-col justify-between gap-2 ${
                  selected
                    ? 'bg-[#00F0FF]/10 border-[#00F0FF] text-[#E6F1FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center -space-x-1" aria-hidden="true">
                    <span
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: option.swatchBg }}
                    />
                    <span
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: option.swatchSurface }}
                    />
                    <span
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: option.swatchAccent }}
                    />
                  </div>
                  {selected && <Check className="w-4 h-4 text-[#00F0FF]" />}
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#E6F1FF]">{option.name}</p>
                  <p className="text-[11px] text-[#8A9BB8] line-clamp-2 mt-0.5">
                    {option.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      </CollapsibleSection>
      )}

      {/* 9. Security & Runtime Input Protection */}
      {showAdvanced && (
      <CollapsibleSection
        key={`security-${settingsSection}`}
        id="vx-settings-security"
        title="Security & Runtime Protection"
        summary={settings.strictHttpsOnly ? 'Strict HTTPS ON' : 'Input & API guards'}
        icon={<ShieldCheck className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all'}
        storageKey={settingsSection === 'all' ? 'velox_settings_security_open_v1' : undefined}
      >
      <div className="space-y-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#E6F1FF] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#00F0FF]" />
            Security &amp; Runtime Protection
          </h2>
          <p className="text-xs text-[#8A9BB8] mt-0.5">
            Active safeguards protecting links, imported bookmarks, player messaging, API routes, and compiled app code.
          </p>
        </div>

        <div className="divide-y divide-[#23304C]">
          <SettingSwitchRow
            title="Strict HTTPS-Only External Links"
            description="Reject unencrypted http:// video links when loading or queueing streams so external connections require HTTPS."
            checked={Boolean(settings.strictHttpsOnly)}
            onToggle={() => toggleSetting('strictHttpsOnly')}
            icon={<Lock className="w-4 h-4 text-[#00F0FF]" />}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-xs font-semibold text-[#E6F1FF]">Schema &amp; Input Guard</p>
            <p className="text-[11px] text-[#8A9BB8] mt-1 leading-relaxed">
              Validates saved queues, bookmarks, URLs, and player messages against strict schemas and blocks prototype tampering.
            </p>
          </div>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-xs font-semibold text-[#E6F1FF]">API &amp; Redirect Shield</p>
            <p className="text-[11px] text-[#8A9BB8] mt-1 leading-relaxed">
              Checks public DNS targets across redirects, enforces payload caps, applies security headers, and throttles API bursts.
            </p>
          </div>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-xs font-semibold text-[#E6F1FF]">Build &amp; Source Hardening</p>
            <p className="text-[11px] text-[#8A9BB8] mt-1 leading-relaxed">
              Strips debug logs and source maps, hashes asset chunks, and obfuscates application code for production builds.
            </p>
          </div>
        </div>
      </div>
      </CollapsibleSection>
      )}

      {/* 10. Performance, Ambilight, Customizable PiP, LL-HLS & Thread Scaling */}
      {showAdvanced && (
        <CollapsibleSection
          key={`perf-${settingsSection}`}
          id="vx-settings-perf"
          title="Performance, Ambilight & PiP"
          summary="Low-latency HLS, shaders & floating player"
          icon={<Gauge className="w-4 h-4" />}
          defaultOpen={settingsSection === 'advanced'}
          storageKey={settingsSection === 'all' ? 'velox_settings_perf_open_v1' : undefined}
          contentClassName="p-0"
        >
          <PerformanceAndPipSettingsSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />
        </CollapsibleSection>
      )}

      {/* 11. Plugin & Script Ecosystems (Chromium, Chrome Web Store, Firefox AMO, Userscripts) */}
      {showAdvanced && (
        <CollapsibleSection
          key={`plugins-${settingsSection}`}
          id="vx-settings-plugins"
          title="Plugin & Script Ecosystems"
          summary="Browser extensions & userscript bridges"
          icon={<Layers className="w-4 h-4" />}
          defaultOpen={settingsSection === 'advanced'}
          storageKey={settingsSection === 'all' ? 'velox_settings_plugins_open_v1' : undefined}
          contentClassName="p-0"
        >
          <PluginEcosystemSettingsSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />
        </CollapsibleSection>
      )}

      {/* 12. Related Tools Shortcuts */}
      <CollapsibleSection
        id="vx-settings-more"
        title="More Configuration & Guides"
        summary="Bridge, Site Rules & Setup Guide"
        icon={<BookOpen className="w-4 h-4" />}
        defaultOpen={false}
        storageKey="velox_settings_more_open_v1"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab('bridge')}
            className="min-h-[48px] flex items-center gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-4 py-3 text-left hover:border-[#00F0FF]/50 transition"
          >
            <Layers className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <div>
              <p className="text-xs font-semibold text-[#E6F1FF]">Cross-Browser Bridge</p>
              <p className="text-[11px] text-[#8A9BB8]">HUD overlay &amp; per-browser launch speeds</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('sites')}
            className="min-h-[48px] flex items-center gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-4 py-3 text-left hover:border-[#00F0FF]/50 transition"
          >
            <Globe className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <div>
              <p className="text-xs font-semibold text-[#E6F1FF]">Site Rules</p>
              <p className="text-[11px] text-[#8A9BB8]">Default speeds &amp; pitch guards per domain</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('guide')}
            className="min-h-[48px] flex items-center gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-4 py-3 text-left hover:border-[#00F0FF]/50 transition"
          >
            <BookOpen className="w-4 h-4 text-[#00F0FF] shrink-0" />
            <div>
              <p className="text-xs font-semibold text-[#E6F1FF]">Setup Guide</p>
              <p className="text-[11px] text-[#8A9BB8]">iOS, Android, Brave &amp; DuckDuckGo setup</p>
            </div>
          </button>
        </div>
      </CollapsibleSection>
    </div>
  );
};
