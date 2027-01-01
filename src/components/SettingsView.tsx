import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  DatabaseZap,
  Eye,
  Gauge,
  Globe,
  HardDrive,
  Keyboard,
  Layers,
  ListTree,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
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
import { sanitizePlainText } from '../utils/runtimeValidation';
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
import { StorageHealthAndRestoreSection } from './StorageHealthAndRestoreSection';
import { PerformanceAndPipSettingsSection } from './PerformanceAndPipSettingsSection';
import { PluginEcosystemSettingsSection } from './PluginEcosystemSettingsSection';
import {
  CustomizationBackupPayload,
  CustomizationStudioSection,
} from './CustomizationStudioSection';
import { VeloxLookPreset } from '../utils/lookPresets';
import { SubtitleCustomizationSection } from './SubtitleCustomizationSection';
import { PlaybackHealthHistorySection } from './PlaybackHealthHistorySection';
import { renderHighlightedText } from '../utils/highlightText';

type SettingsSectionKey =
  | 'studio'
  | 'subtitles'
  | 'playback'
  | 'shortcuts'
  | 'themes'
  | 'security'
  | 'perf'
  | 'plugins'
  | 'storage'
  | 'more';

const SETTINGS_SECTION_KEYWORDS: Record<SettingsSectionKey, string> = {
  studio:
    'customization studio accent color default speed presets look backup export import json restore reset display name appearance font compact header wash motion',
  subtitles:
    'subtitles captions transcript timing offset delay font size background preset overlay color cache local language srt vtt',
  playback:
    'playback audio previews thumbnails scrubber seek link data saver buffering preset stall auto buffer ai content hidden channels threshold chapters skip step 5s 10s resume audio-only mono loudness normalize end screens up next picture-in-picture pip auto-next watch history countdown focus offline vault storage download clear sleep timer',
  shortcuts:
    'keyboard shortcuts bindings hotkeys keycap space mute fullscreen transcript wavelength speed skip loop reset defaults',
  themes:
    'dark mode eye comfort dimmer themes cyber slate midnight daylight high contrast appearance color palette',
  security:
    'security runtime protection https strict links schema input guard api redirect shield build source hardening privacy',
  perf:
    'performance ambilight pip floating player low-latency hls shaders thread scaling worker gpu',
  plugins:
    'plugin script ecosystems browser extensions chrome web store firefox amo userscripts tampermonkey bridge',
  storage:
    'storage health check repair quota used space failed saves automatic restore points snapshot rollback backup localstorage',
  more:
    'more configuration guides cross-browser bridge site rules setup guide ios android brave duckduckgo help',
};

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
  onApplyLookPreset?: (preset: VeloxLookPreset) => void;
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

const TogglePill: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    aria-hidden="true"
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
      checked
        ? 'bg-[#00F0FF] border-[#00F0FF]'
        : 'bg-[#070910] border-[#293858]'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 rounded-full transition-transform ${
        checked ? 'translate-x-[22px] bg-[#07080D]' : 'translate-x-1 bg-[#8A9BB8]'
      }`}
    />
  </span>
);

const SettingSwitchRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  highlightQuery?: string;
}> = ({ title, description, checked, onToggle, highlightQuery = '' }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full min-h-[52px] flex items-center justify-between gap-4 py-3 text-left group rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40"
  >
    <div className="min-w-0">
      <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF] group-hover:text-white transition-colors">
        {highlightQuery ? renderHighlightedText(title, highlightQuery) : title}
      </p>
      <p className="text-xs text-[#8A9BB8] leading-relaxed mt-0.5">
        {highlightQuery ? renderHighlightedText(description, highlightQuery) : description}
      </p>
    </div>
    <TogglePill checked={checked} />
  </button>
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
  onApplyLookPreset,
  accountSlot,
}) => {
  const [settingsSection, setSettingsSection] = useState<'all' | 'appearance' | 'subtitles' | 'playback' | 'shortcuts' | 'advanced'>('all');
  const [settingsQuery, setSettingsQuery] = useState('');
  const [confirmClearOffline, setConfirmClearOffline] = useState(false);
  const [channelInput, setChannelInput] = useState('');
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [shortcutNotice, setShortcutNotice] = useState('');

  const trimmedQuery = settingsQuery.trim();
  const hasSearchQuery = trimmedQuery.length > 0;
  const queryTokens = hasSearchQuery
    ? trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean)
    : [];

  const sectionMatchesQuery = (key: SettingsSectionKey): boolean => {
    if (!hasSearchQuery) return true;
    const haystack = SETTINGS_SECTION_KEYWORDS[key];
    return queryTokens.every((token) => haystack.includes(token));
  };

  const tabAllows = {
    appearance: hasSearchQuery || settingsSection === 'all' || settingsSection === 'appearance',
    subtitles: hasSearchQuery || settingsSection === 'all' || settingsSection === 'subtitles',
    playback: hasSearchQuery || settingsSection === 'all' || settingsSection === 'playback',
    shortcuts: hasSearchQuery || settingsSection === 'all' || settingsSection === 'shortcuts',
    advanced: hasSearchQuery || settingsSection === 'all' || settingsSection === 'advanced',
  };

  const visibleSections = {
    studio: tabAllows.appearance && sectionMatchesQuery('studio'),
    subtitles: tabAllows.subtitles && sectionMatchesQuery('subtitles'),
    playback: tabAllows.playback && sectionMatchesQuery('playback'),
    shortcuts: tabAllows.shortcuts && sectionMatchesQuery('shortcuts'),
    themes: tabAllows.appearance && sectionMatchesQuery('themes'),
    security: tabAllows.advanced && sectionMatchesQuery('security'),
    perf: tabAllows.advanced && sectionMatchesQuery('perf'),
    plugins: tabAllows.advanced && sectionMatchesQuery('plugins'),
    storage: sectionMatchesQuery('storage'),
    more: sectionMatchesQuery('more'),
  };

  const showShortcuts = visibleSections.shortcuts;
  const matchedSectionCount = Object.values(visibleSections).filter(Boolean).length;
  const hl = (text: string) =>
    hasSearchQuery ? renderHighlightedText(text, trimmedQuery) : text;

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

  useEffect(() => {
    if (recordingAction && (!settings.keyboardShortcutsEnabled || !showShortcuts)) {
      setRecordingAction(null);
    }
  }, [recordingAction, settings.keyboardShortcutsEnabled, showShortcuts]);

  const handleAddHiddenChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizePlainText(channelInput, 120);
    if (!cleaned) return;
    const norm = normalizeChannelKey(cleaned);
    if (!norm) return;
    if (settings.hiddenAiChannels.some((c) => normalizeChannelKey(c) === norm)) {
      setChannelInput('');
      return;
    }
    onUpdateSettings({
      ...settings,
      hiddenAiChannels: [cleaned, ...settings.hiddenAiChannels].slice(0, 200),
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
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
              <Settings className="w-5 h-5 text-[#00F0FF] shrink-0" />
              Settings &amp; Customization
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
              Themes, accent color, shortcuts, playback behavior, and account sync.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('studio')}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
          >
            <Gauge className="w-4 h-4" />
            Back to Player
          </button>
        </div>
        <div
          className="flex items-center gap-1 overflow-x-auto border-t border-[#1E2A42] pt-3 pb-0.5"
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
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                  active
                    ? 'bg-[#00F0FF]/14 text-[#00F0FF]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF] hover:bg-[#151B2B]/60'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Live Settings search bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 text-[#8A9BB8] pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder="Search settings (e.g. speed, subtitles, backup, sleep, shortcuts)..."
              aria-label="Search settings"
              className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-9 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF] transition"
            />
            {hasSearchQuery && (
              <button
                type="button"
                onClick={() => setSettingsQuery('')}
                aria-label="Clear settings search"
                className="min-h-[30px] min-w-[30px] absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-md text-[#8A9BB8] hover:text-[#E6F1FF] hover:bg-[#151B2B] transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {hasSearchQuery && (
            <span className="font-mono-tabular text-[11px] text-[#8A9BB8] whitespace-nowrap shrink-0">
              {matchedSectionCount} {matchedSectionCount === 1 ? 'section' : 'sections'} matched
            </span>
          )}
        </div>
      </section>

      {accountSlot}

      {hasSearchQuery && matchedSectionCount === 0 && (
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-[#E6F1FF]">
            No settings matched &ldquo;{trimmedQuery}&rdquo;
          </p>
          <p className="text-xs text-[#8A9BB8]">
            Try searching for <span className="text-[#E6F1FF]">speed</span>,{' '}
            <span className="text-[#E6F1FF]">subtitles</span>,{' '}
            <span className="text-[#E6F1FF]">backup</span>,{' '}
            <span className="text-[#E6F1FF]">shortcuts</span>, or{' '}
            <span className="text-[#E6F1FF]">themes</span>.
          </p>
          <button
            type="button"
            onClick={() => setSettingsQuery('')}
            className="min-h-[38px] px-4 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/60 transition"
          >
            Clear search
          </button>
        </section>
      )}

      {visibleSections.studio && (
        <CollapsibleSection
          key={`studio-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
          id="vx-settings-studio"
          title={hl('Customization Studio')}
          summary="Accent colors, presets & backups"
          icon={<Sparkles className="w-4 h-4" />}
          defaultOpen={settingsSection !== 'all' || hasSearchQuery}
          storageKey={
            settingsSection === 'all' && !hasSearchQuery ? 'velox_settings_studio_open_v1' : undefined
          }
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
            onApplyLookPreset={onApplyLookPreset}
          />
        </CollapsibleSection>
      )}

      {visibleSections.subtitles && (
        <CollapsibleSection
          key={`subtitles-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
          id="vx-settings-subtitles"
          title={hl('Subtitles & Transcript')}
          summary="Presets, font, position, timing & local cache"
          icon={<ListTree className="w-4 h-4" />}
          defaultOpen={settingsSection !== 'all' || hasSearchQuery}
          storageKey={
            settingsSection === 'all' && !hasSearchQuery
              ? 'velox_settings_subtitles_open_v1'
              : undefined
          }
          contentClassName="p-0"
        >
          <SubtitleCustomizationSection />
        </CollapsibleSection>
      )}

      {visibleSections.playback && (
      <CollapsibleSection
        key={`playback-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
        id="vx-settings-playback"
        title={hl('Playback, Audio & Previews')}
        summary="Thumbnails, buffering, chapters, audio & data saver"
        icon={<Sliders className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all' || hasSearchQuery}
        storageKey={
          settingsSection === 'all' && !hasSearchQuery
            ? 'velox_settings_playback_open_v1'
            : undefined
        }
      >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-8 items-start">
        {/* 1. Thumbnails & Previews */}
        <div>
          <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
            <Sparkles className="w-4 h-4 text-[#00F0FF] shrink-0" />
            {hl('Link, Thumbnail & Seek Previews')}
          </h3>
          <div className="divide-y divide-[#1E2A42]">
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Link Previews Before Opening"
              description="Show thumbnail, title, channel, and duration cards when pasting a link or inspecting queue items."
              checked={settings.linkPreviewsEnabled}
              onToggle={() => toggleSetting('linkPreviewsEnabled')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Animated Thumbnail Previews"
              description="Preview videos by hovering over thumbnails in Queue, Watch History, YouTube Up Next, and Offline Queue."
              checked={settings.animatedThumbnails}
              onToggle={() => toggleSetting('animatedThumbnails')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Seek Bar Preview Tooltips"
              description="Show floating thumbnail frames, timestamps, and chapter titles while scrubbing along the timeline."
              checked={settings.scrubberPreviewsEnabled}
              onToggle={() => toggleSetting('scrubberPreviewsEnabled')}
            />
          </div>
        </div>

        {/* 2. Data Saver & Buffering Presets */}
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
              <DatabaseZap className="w-4 h-4 text-[#00F0FF] shrink-0" />
              Data Saver &amp; Buffering Presets
            </h3>
            <div className="divide-y divide-[#1E2A42]">
              <SettingSwitchRow
                highlightQuery={trimmedQuery}
                title="Data Saver Mode"
                description="Caps stream resolution, disables hover frame preloading, pauses background enrichment, and minimizes buffering."
                checked={settings.dataSaverEnabled}
                onToggle={() => toggleSetting('dataSaverEnabled')}
              />
            </div>
          </div>

          {settings.dataSaverEnabled && (
            <div className="pt-3 border-t border-[#1E2A42] space-y-2">
              <p className="text-xs font-medium text-[#C7D4EA]">Data Saver Resolution Cap</p>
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
                      className={`min-h-[38px] px-2 rounded-md text-xs font-mono-tabular font-bold border transition whitespace-nowrap ${
                        selected
                          ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                          : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                      }`}
                    >
                      {opt.id}p
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <SettingSwitchRow
            highlightQuery={trimmedQuery}
            title="Automatic Buffer Control"
            description="Measure real download speed and stall frequency to tune buffer depth, start quality, and prefetch automatically. Your selected preset acts as the upper limit."
            checked={settings.autoBufferControlEnabled}
            onToggle={() =>
              onUpdateSettings({
                ...settings,
                autoBufferControlEnabled: !settings.autoBufferControlEnabled,
              })
            }
          />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#C7D4EA]">
                {settings.autoBufferControlEnabled
                  ? 'Stream Buffering Preset (Upper Limit)'
                  : 'Stream Buffering Preset'}
              </p>
              {settings.dataSaverEnabled && (
                <span className="text-[11px] font-mono-tabular text-[#00F0FF]">
                  Overridden by Data Saver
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
                    className={`min-h-[64px] rounded-lg p-2.5 text-left border transition flex flex-col justify-between gap-1 ${
                      selected
                        ? 'bg-[#00F0FF]/10 border-[#00F0FF]/70 text-[#E6F1FF]'
                        : 'bg-[#070910]/60 border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E6F1FF]">{preset.label}</span>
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

          <PlaybackHealthHistorySection
            currentPresetId={settings.bufferingPreset}
            onApplyPreset={(presetId) =>
              onUpdateSettings({ ...settings, bufferingPreset: presetId })
            }
          />
        </div>

        {/* 3. AI Content & Channel Filter */}
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
              <ShieldAlert className="w-4 h-4 text-[#00F0FF] shrink-0" />
              AI Content &amp; Channel Filter
            </h3>
            <div className="divide-y divide-[#1E2A42]">
              <SettingSwitchRow
                highlightQuery={trimmedQuery}
                title="Hide Likely AI-Generated Content"
                description="Hide Queue and Up Next videos that exceed your threshold or appear on your blocked channels list."
                checked={settings.hideAiContent}
                onToggle={() => toggleSetting('hideAiContent')}
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#C7D4EA]">Auto-Hide Likelihood Threshold</p>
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
                    className={`min-h-[50px] rounded-lg px-2.5 py-2 text-left border transition ${
                      selected
                        ? 'bg-[#FF2A6D]/15 border-[#FF2A6D]/80 text-[#E6F1FF]'
                        : 'bg-[#070910]/60 border-[#23304C] text-[#C7D4EA] hover:border-[#293858]'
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
            <p className="text-xs font-medium text-[#C7D4EA]">
              Hidden Channels{' '}
              <span className="font-mono-tabular text-[#8A9BB8]">
                ({settings.hiddenAiChannels.length})
              </span>
            </p>
            <form onSubmit={handleAddHiddenChannel} className="flex items-center gap-2">
              <input
                type="text"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Channel name or @handle to hide..."
                aria-label="Channel name to hide"
                className="flex-1 min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                className="min-h-[40px] inline-flex items-center gap-1 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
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
                    className="inline-flex items-center gap-1 rounded-md bg-[#070910] border border-[#293858] pl-2.5 pr-1 py-0.5 text-xs text-[#E6F1FF]"
                  >
                    <span className="truncate max-w-[160px]">{ch}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveHiddenChannel(ch)}
                      aria-label={`Unhide channel ${ch}`}
                      className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4. Video Chapters */}
        <div>
          <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
            <ListTree className="w-4 h-4 text-[#00F0FF] shrink-0" />
            Video Chapters
          </h3>
          <div className="divide-y divide-[#1E2A42]">
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Show Chapters Sidebar Panel"
              description="Display the resizable chapters list with per-chapter loop toggles and Sync to video time in Speed Lab."
              checked={settings.showChaptersPanel}
              onToggle={() => toggleSetting('showChaptersPanel')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Auto-Load YouTube Chapters"
              description="Detect creator chapters and description timestamps automatically when loading a YouTube video."
              checked={settings.autoLoadYouTubeChapters}
              onToggle={() => toggleSetting('autoLoadYouTubeChapters')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Allow Auto-Generated Chapters"
              description="Show machine-generated chapters when descriptions omit timestamps. Turn off for creator or custom chapters only."
              checked={settings.allowAutoGeneratedChapters}
              onToggle={() => toggleSetting('allowAutoGeneratedChapters')}
            />
            <div className="pt-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">
                  Chapters List Height
                </p>
                <p className="text-xs text-[#8A9BB8] font-mono-tabular mt-0.5">
                  {Math.round(settings.chaptersPanelHeight)}px (drag sidebar handle to resize)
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
                className="min-h-[38px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* 5. Player Settings */}
        <div className="space-y-2">
          <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
            <SkipForward className="w-4 h-4 text-[#00F0FF] shrink-0" />
            Player Settings
          </h3>

          <div className="divide-y divide-[#1E2A42]">
            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">Skip Button Step</p>
                <p className="text-xs text-[#8A9BB8] mt-0.5">
                  Distance for skip back/forward buttons and arrow shortcuts.
                </p>
              </div>
              <div
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]"
                role="group"
                aria-label="Skip step seconds"
              >
                {([5, 10] as const).map((step) => {
                  const active = settings.skipStepSeconds === step;
                  return (
                    <button
                      key={step}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, skipStepSeconds: step })}
                      className={`min-h-[34px] min-w-[52px] px-3 rounded-md font-mono-tabular text-xs font-bold transition whitespace-nowrap ${
                        active
                          ? 'bg-[#00F0FF] text-[#07080D]'
                          : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                      }`}
                    >
                      {step}s
                    </button>
                  );
                })}
              </div>
            </div>

            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Resume Video Playback"
              description="Resume videos where you left off. Finished or unstarted videos begin at 0:00."
              checked={settings.autoResumePlayback}
              onToggle={() => toggleSetting('autoResumePlayback')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Audio-Only Listening Mode"
              description="Switch the player viewport to a listening deck while keeping audio playing smoothly."
              checked={settings.audioOnlyMode}
              onToggle={() => toggleSetting('audioOnlyMode')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Mono Audio"
              description="Combine left and right stereo channels into mono for local files and processed streams."
              checked={settings.monoAudioEnabled}
              onToggle={() => toggleSetting('monoAudioEnabled')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Loudness Normalization"
              description="Balance quiet and loud passages for consistent volume across local and external videos."
              checked={settings.loudnessNormalizeEnabled}
              onToggle={() => toggleSetting('loudnessNormalizeEnabled')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Show YouTube End-Screen Annotations"
              description="Display creator end-screen video and channel cards inside the player during the outro."
              checked={settings.showYouTubeEndScreens}
              onToggle={() => toggleSetting('showYouTubeEndScreens')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Show Up Next Before Videos End"
              description="In playlists and the watch queue, show an Up Next card when the outro begins."
              checked={settings.showUpNextBeforeEnd}
              onToggle={() => toggleSetting('showUpNextBeforeEnd')}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Auto-Picture-in-Picture on Leave"
              description="Float the video automatically when switching tabs or leaving the app during playback."
              checked={injectorConfig.autoPictureInPicture}
              onToggle={() =>
                onUpdateInjectorConfig({
                  ...injectorConfig,
                  autoPictureInPicture: !injectorConfig.autoPictureInPicture,
                })
              }
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Auto-Next Video"
              description="Show the next video countdown and advance automatically when playback finishes."
              checked={autoNext}
              onToggle={onToggleAutoNext}
            />
            <SettingSwitchRow
              highlightQuery={trimmedQuery}
              title="Record Velox Watch History"
              description="Save local playback timestamps and speed history in your Watch History tab."
              checked={recordAppHistory}
              onToggle={onToggleRecordAppHistory}
            />

            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">
                  Autoplay Preview Countdown
                </p>
                <p className="text-xs text-[#8A9BB8] mt-0.5">
                  Delay before autoplay starts the next queued video.
                </p>
              </div>
              <div
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]"
                role="group"
                aria-label="Autoplay countdown seconds"
              >
                {[5, 8, 10, 15].map((sec) => {
                  const active = settings.autoplayCountdownSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, autoplayCountdownSec: sec })}
                      className={`min-h-[34px] min-w-[44px] px-2 rounded-md font-mono-tabular text-xs font-bold transition whitespace-nowrap ${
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
          </div>
        </div>

        {/* 5b. Focus & Offline Storage column */}
        <div className="space-y-8">
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
              <Sliders className="w-4 h-4 text-[#00F0FF] shrink-0" />
              Focus Settings
            </h3>
            <div className="divide-y divide-[#1E2A42]">
              <SettingSwitchRow
                highlightQuery={trimmedQuery}
                title="Show End-Screen Recommendations"
                description="Display up to six recommended videos after playback finishes when autoplay is off. Turn off to keep the player clear."
                checked={
                  settings.showEndScreenRecommendations && !settings.hideEndScreenRecommendations
                }
                onToggle={() => {
                  const currentlyShown =
                    settings.showEndScreenRecommendations && !settings.hideEndScreenRecommendations;
                  onUpdateSettings({
                    ...settings,
                    showEndScreenRecommendations: !currentlyShown,
                    hideEndScreenRecommendations: currentlyShown,
                  });
                }}
              />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2 pb-2.5 border-b border-[#1E2A42]">
              <HardDrive className="w-4 h-4 text-[#00F0FF] shrink-0" />
              Offline Library Storage
            </h3>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#8A9BB8]">Downloaded videos saved locally</span>
                <span className="font-mono-tabular text-xs font-bold text-[#E6F1FF]">
                  {offlineCount} {offlineCount === 1 ? 'video' : 'videos'} ·{' '}
                  {formatBytes(offlineTotalBytes)}
                </span>
              </div>
              <p className="text-xs text-[#8A9BB8] leading-relaxed">
                Stored inside your browser&apos;s IndexedDB vault so videos stay playable at
                0.25x–20x offline.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigateTab('studio')}
                  className="min-h-[40px] px-3.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
                >
                  Open Offline Queue
                </button>
                {offlineCount > 0 && !confirmClearOffline && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOffline(true)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/50 transition whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Offline Vault
                  </button>
                )}
                {confirmClearOffline && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClearOfflineDownloads();
                        setConfirmClearOffline(false);
                      }}
                      className="min-h-[40px] px-3.5 rounded-lg bg-[#FF2A6D] text-xs font-bold text-white hover:bg-[#ff4781] transition whitespace-nowrap shrink-0"
                    >
                      Confirm Delete All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearOffline(false)}
                      className="min-h-[40px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#8A9BB8] hover:text-[#E6F1FF] whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </CollapsibleSection>
      )}

      {/* 7. Customizable Keyboard Shortcuts */}
      {visibleSections.shortcuts && (
      <CollapsibleSection
        key={`shortcuts-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
        id="vx-settings-shortcuts"
        title={hl('Customizable Keyboard Shortcuts')}
        summary={`${SHORTCUT_ACTION_LIST.length} bindings`}
        icon={<Keyboard className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all' || hasSearchQuery}
        storageKey={
          settingsSection === 'all' && !hasSearchQuery
            ? 'velox_settings_shortcuts_open_v1'
            : undefined
        }
      >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#8A9BB8] max-w-xl leading-relaxed">
            Click any binding and press your preferred key or combination (e.g. Ctrl+Right Arrow).
            Press Esc to cancel.
          </p>
          <div className="flex items-center gap-3 shrink-0">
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
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#00F0FF]" />
              Reset Defaults
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={settings.keyboardShortcutsEnabled}
              aria-label="Enable keyboard shortcuts"
              onClick={() => toggleSetting('keyboardShortcutsEnabled')}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-lg px-1 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40"
            >
              <span>Enabled</span>
              <TogglePill checked={settings.keyboardShortcutsEnabled} />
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
                  <p className="text-xs font-semibold text-[#E6F1FF] truncate">
                    {hl(action.label)}
                  </p>
                  <p className="text-[11px] text-[#8A9BB8] truncate">
                    {hl(action.description)}
                  </p>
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
      {visibleSections.themes && (
      <CollapsibleSection
        key={`themes-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
        id="vx-settings-themes"
        title={hl('Dark Mode & Eye-Comfort Themes')}
        summary={`${VELOX_THEMES.length} themes`}
        icon={<Palette className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all' || hasSearchQuery}
        storageKey={
          settingsSection === 'all' && !hasSearchQuery ? 'velox_settings_themes_open_v1' : undefined
        }
      >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <p className="text-xs text-[#8A9BB8] max-w-xl leading-relaxed">
            Choose the built-in Cyber Dark deck or low-glare eye-friendly dark interfaces.
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={eyeComfortDim}
            onClick={onToggleEyeComfort}
            className="min-h-[40px] inline-flex items-center gap-2.5 rounded-lg px-2 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40"
          >
            <Eye className={`w-4 h-4 ${eyeComfortDim ? 'text-[#00F0FF]' : 'text-[#8A9BB8]'}`} />
            <span>Eye-Comfort Dimmer</span>
            <TogglePill checked={eyeComfortDim} />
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
      {visibleSections.security && (
      <CollapsibleSection
        key={`security-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
        id="vx-settings-security"
        title={hl('Security & Runtime Protection')}
        summary={settings.strictHttpsOnly ? 'Strict HTTPS ON' : 'Input & API guards'}
        icon={<ShieldCheck className="w-4 h-4" />}
        defaultOpen={settingsSection !== 'all' || hasSearchQuery}
        storageKey={
          settingsSection === 'all' && !hasSearchQuery
            ? 'velox_settings_security_open_v1'
            : undefined
        }
      >
      <div className="space-y-4">
        <p className="text-xs text-[#8A9BB8] max-w-2xl leading-relaxed">
          Active safeguards protecting links, imported bookmarks, player messaging, API routes, and
          production builds.
        </p>

        <div className="divide-y divide-[#1E2A42] border-t border-b border-[#1E2A42]">
          <SettingSwitchRow
            highlightQuery={trimmedQuery}
            title="Strict HTTPS-Only External Links"
            description="Reject unencrypted http:// video links when loading or queueing streams so external connections require HTTPS."
            checked={Boolean(settings.strictHttpsOnly)}
            onToggle={() => toggleSetting('strictHttpsOnly')}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#1E2A42]">
          <div className="py-3 sm:py-1 sm:pr-5">
            <p className="text-xs font-semibold text-[#E6F1FF]">Schema &amp; Input Guard</p>
            <p className="text-xs text-[#8A9BB8] mt-1 leading-relaxed">
              Validates saved queues, bookmarks, URLs, and player messages against strict schemas
              and blocks prototype tampering.
            </p>
          </div>
          <div className="py-3 sm:py-1 sm:px-5">
            <p className="text-xs font-semibold text-[#E6F1FF]">API &amp; Redirect Shield</p>
            <p className="text-xs text-[#8A9BB8] mt-1 leading-relaxed">
              Checks public DNS targets across redirects, enforces payload caps, applies security
              headers, and throttles API bursts.
            </p>
          </div>
          <div className="py-3 sm:py-1 sm:pl-5">
            <p className="text-xs font-semibold text-[#E6F1FF]">Build &amp; Source Hardening</p>
            <p className="text-xs text-[#8A9BB8] mt-1 leading-relaxed">
              Strips debug logs and source maps, hashes asset chunks, and hardens application code
              for production builds.
            </p>
          </div>
        </div>
      </div>
      </CollapsibleSection>
      )}

      {/* 10. Performance, Ambilight, Customizable PiP, LL-HLS & Thread Scaling */}
      {visibleSections.perf && (
        <CollapsibleSection
          key={`perf-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
          id="vx-settings-perf"
          title={hl('Performance, Ambilight & PiP')}
          summary="Low-latency HLS, shaders & floating player"
          icon={<Gauge className="w-4 h-4" />}
          defaultOpen={settingsSection === 'advanced' || hasSearchQuery}
          storageKey={
            settingsSection === 'all' && !hasSearchQuery ? 'velox_settings_perf_open_v1' : undefined
          }
          contentClassName="p-0"
        >
          <PerformanceAndPipSettingsSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />
        </CollapsibleSection>
      )}

      {/* 11. Plugin & Script Ecosystems (Chromium, Chrome Web Store, Firefox AMO, Userscripts) */}
      {visibleSections.plugins && (
        <CollapsibleSection
          key={`plugins-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
          id="vx-settings-plugins"
          title={hl('Plugin & Script Ecosystems')}
          summary="Browser extensions & userscript bridges"
          icon={<Layers className="w-4 h-4" />}
          defaultOpen={settingsSection === 'advanced' || hasSearchQuery}
          storageKey={
            settingsSection === 'all' && !hasSearchQuery
              ? 'velox_settings_plugins_open_v1'
              : undefined
          }
          contentClassName="p-0"
        >
          <PluginEcosystemSettingsSection
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />
        </CollapsibleSection>
      )}

      {/* 11b. Storage Health Check, Repair & Automatic Restore Points */}
      {visibleSections.storage && <StorageHealthAndRestoreSection />}

      {/* 12. Related Tools Shortcuts */}
      {visibleSections.more && (
      <CollapsibleSection
        key={`more-${settingsSection}-${hasSearchQuery ? 'q' : 'n'}`}
        id="vx-settings-more"
        title={hl('More Configuration & Guides')}
        summary="Bridge, Site Rules & Setup Guide"
        icon={<BookOpen className="w-4 h-4" />}
        defaultOpen={hasSearchQuery}
        storageKey={hasSearchQuery ? undefined : 'velox_settings_more_open_v1'}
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
      )}
    </div>
  );
};
