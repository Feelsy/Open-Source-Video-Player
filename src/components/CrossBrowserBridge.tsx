import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { BrowserLaunchProfile, InjectorConfig, SiteRule } from '../types';
import {
  buildBookmarkletUri,
  buildIOSShortcutScript,
  buildUserscriptFile,
  resolveEffectiveBridgeConfig,
} from '../utils/crossBrowserPayloads';
import { CollapsibleSection } from './CollapsibleSection';

interface CrossBrowserBridgeProps {
  config: InjectorConfig;
  onChangeConfig: (next: InjectorConfig) => void;
  rules: SiteRule[];
}

type BridgeFlagKey =
  | 'preservePitch'
  | 'antiResetGuard'
  | 'vocalCompressor'
  | 'autoPictureInPicture'
  | 'sponsorBlockEnabled'
  | 'blockVideoAds';

const LAUNCH_SPEED_OPTIONS = [0.5, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 20];

const BEHAVIOR_TOGGLES: Array<{
  key: BridgeFlagKey;
  title: string;
  description: string;
}> = [
  {
    key: 'preservePitch',
    title: 'Smooth Pitch Lock',
    description: 'Prevent chipmunk distortion at higher speeds',
  },
  {
    key: 'antiResetGuard',
    title: 'Anti-Reset Guard',
    description: 'Stop sites from forcing playback back to 1x or 2x',
  },
  {
    key: 'vocalCompressor',
    title: 'Vocal Clarity EQ',
    description: 'Level speech volume at 4x–20x',
  },
  {
    key: 'autoPictureInPicture',
    title: 'Auto PiP on Leave',
    description: 'Float video when switching tabs or apps',
  },
  {
    key: 'sponsorBlockEnabled',
    title: 'SponsorBlock Skip',
    description: 'Skip YouTube sponsor reads automatically',
  },
  {
    key: 'blockVideoAds',
    title: 'Video Ad Blocker',
    description: 'Skip video ads and hide player overlays',
  },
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

export const CrossBrowserBridge: React.FC<CrossBrowserBridgeProps> = ({
  config,
  onChangeConfig,
  rules,
}) => {
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [customAppName, setCustomAppName] = useState<string>('');
  const [customAppPlatform, setCustomAppPlatform] = useState<string>('');
  const [customAppSpeed, setCustomAppSpeed] = useState<number>(1);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const selectedTargetId = config.selectedTargetId || 'default';
  const appProfiles: BrowserLaunchProfile[] = config.appLaunchSpeeds || [];
  const { effectiveSpeed, targetLabel } = useMemo(
    () => resolveEffectiveBridgeConfig(config),
    [config]
  );

  const enabledRulesCount = useMemo(
    () => rules.filter((r) => r.enabled).length,
    [rules]
  );

  const bookmarkletUri = useMemo(() => buildBookmarkletUri(config), [config]);
  const userscriptText = useMemo(() => buildUserscriptFile(config, rules), [config, rules]);
  const iosShortcutText = useMemo(() => buildIOSShortcutScript(config), [config]);

  const speedLabel = effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`;

  const copyPayload = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey('');
        copyTimerRef.current = null;
      }, 2500);
    } catch {
      setCopiedKey('');
    }
  };

  const downloadUserscript = () => {
    const blob = new Blob([userscriptText], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'velox-bridge.user.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toggleFlag = (key: BridgeFlagKey) => {
    const current =
      key === 'sponsorBlockEnabled' || key === 'blockVideoAds'
        ? config[key] !== false
        : Boolean(config[key]);
    onChangeConfig({
      ...config,
      [key]: !current,
    });
  };

  const isFlagEnabled = (key: BridgeFlagKey): boolean =>
    key === 'sponsorBlockEnabled' || key === 'blockVideoAds'
      ? config[key] !== false
      : Boolean(config[key]);

  const updateProfileSpeed = (id: string, speed: number) => {
    onChangeConfig({
      ...config,
      appLaunchSpeeds: appProfiles.map((p) => (p.id === id ? { ...p, launchSpeed: speed } : p)),
    });
  };

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customAppName.trim();
    if (!cleanName) return;
    const newProfile: BrowserLaunchProfile = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      platform: customAppPlatform.trim() || 'Custom Browser / App',
      launchSpeed: customAppSpeed,
    };
    onChangeConfig({
      ...config,
      selectedTargetId: newProfile.id,
      appLaunchSpeeds: [...appProfiles, newProfile],
    });
    setCustomAppName('');
    setCustomAppPlatform('');
    setCustomAppSpeed(1);
    setShowAddForm(false);
  };

  const handleDeleteProfile = (id: string) => {
    onChangeConfig({
      ...config,
      selectedTargetId: selectedTargetId === id ? 'default' : selectedTargetId,
      appLaunchSpeeds: appProfiles.filter((p) => p.id !== id),
    });
  };

  const resetAllLaunchSpeedsToNormal = () => {
    onChangeConfig({
      ...config,
      defaultSpeed: 1,
      selectedTargetId: 'default',
      appLaunchSpeeds: appProfiles.map((p) => ({ ...p, launchSpeed: 1 })),
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Bridge Defaults & Behavior */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF] tracking-wide">
              Cross-Browser &amp; App Bridge
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1 max-w-2xl leading-relaxed">
              Exports start at 1x (Normal) by default so players open cleanly, with optional
              per-browser launch speeds up to{' '}
              <span className="font-mono-tabular text-[#E6F1FF]">{config.maxSpeed}x</span>.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs text-[#8A9BB8] whitespace-nowrap">Max Speed</span>
            <div
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]"
              role="group"
              aria-label="Maximum speed cap"
            >
              {[16, 20].map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, maxSpeed: cap })}
                  className={`min-h-[36px] min-w-[48px] px-3 rounded-md font-mono-tabular text-xs font-bold transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                    config.maxSpeed === cap
                      ? 'bg-[#00F0FF] text-[#07080D]'
                      : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  {cap}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Hairline-divided behavior toggles */}
        <div className="mt-5 pt-2 border-t border-[#1E2A42] grid grid-cols-1 md:grid-cols-2 md:gap-x-8">
          {BEHAVIOR_TOGGLES.map((item) => {
            const enabled = isFlagEnabled(item.key);
            return (
              <div
                key={item.key}
                className="border-b border-[#1E2A42] last:border-b-0 md:[&:nth-last-child(-n+2)]:border-b-0"
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => toggleFlag(item.key)}
                  className="w-full min-h-[56px] py-3 flex items-center justify-between gap-4 text-left transition rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 group"
                >
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-semibold text-[#E6F1FF] group-hover:text-white transition-colors">
                      {item.title}
                    </span>
                    <span className="block text-xs text-[#8A9BB8] mt-0.5 leading-snug">
                      {item.description}
                    </span>
                  </div>
                  <TogglePill checked={enabled} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-Browser & App Launch Speed Profiles */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#1E2A42]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#E6F1FF]">
              App &amp; Browser Launch Speeds
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Active target: <span className="text-[#E6F1FF] font-medium">{targetLabel}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono-tabular text-[#00F0FF]">
                {effectiveSpeed === 1 ? '1.00x (Normal)' : `${effectiveSpeed.toFixed(2)}x`}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={resetAllLaunchSpeedsToNormal}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] hover:border-[#00F0FF]/45 transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All to 1x
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              aria-expanded={showAddForm}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
            >
              <Plus className="w-4 h-4" />
              {showAddForm ? 'Close Form' : 'Add Profile'}
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddProfile}
            className="py-4 border-b border-[#1E2A42] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
          >
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#C7D4EA]">App or Browser Name</span>
              <input
                id="custom-app-name"
                type="text"
                value={customAppName}
                onChange={(e) => setCustomAppName(e.target.value)}
                placeholder="e.g. Firefox Focus, Udemy"
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#C7D4EA]">Platform / Notes</span>
              <input
                id="custom-app-platform"
                type="text"
                value={customAppPlatform}
                onChange={(e) => setCustomAppPlatform(e.target.value)}
                placeholder="e.g. Android · iOS"
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#C7D4EA]">Launch Speed</span>
              <select
                id="custom-app-speed"
                value={customAppSpeed}
                onChange={(e) => setCustomAppSpeed(parseFloat(e.target.value))}
                className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
              >
                {LAUNCH_SPEED_OPTIONS.filter((v) => v <= config.maxSpeed).map((v) => (
                  <option key={v} value={v}>
                    {v === 1 ? '1x (Normal)' : `${v}x`}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0"
            >
              Save Profile
            </button>
          </form>
        )}

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Universal Default Target */}
          <div
            className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
              selectedTargetId === 'default'
                ? 'bg-[#151B2B]/80 border-[#00F0FF]/55'
                : 'bg-[#070910]/60 border-[#23304C] hover:border-[#293858]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E6F1FF]">Universal Default</p>
                <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                  Fallback across all browsers &amp; apps
                </p>
              </div>
              <select
                value={config.defaultSpeed}
                onChange={(e) =>
                  onChangeConfig({ ...config, defaultSpeed: parseFloat(e.target.value) })
                }
                aria-label="Universal default launch speed"
                className="min-h-[38px] shrink-0 rounded-md bg-[#0D111C] border border-[#293858] px-2 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
              >
                {LAUNCH_SPEED_OPTIONS.filter((v) => v <= config.maxSpeed).map((v) => (
                  <option key={v} value={v}>
                    {v === 1 ? '1x (Normal)' : `${v}x`}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onChangeConfig({ ...config, selectedTargetId: 'default' })}
              className={`min-h-[40px] w-full rounded-md text-xs font-semibold border transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                selectedTargetId === 'default'
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF] border-[#00F0FF]/60'
                  : 'bg-[#0D111C] text-[#C7D4EA] border-[#293858] hover:text-[#E6F1FF] hover:border-[#00F0FF]/40'
              }`}
            >
              {selectedTargetId === 'default' ? 'Active Target' : 'Select Target'}
            </button>
          </div>

          {/* Per-Browser & App Profiles */}
          {appProfiles.map((profile) => {
            const isSelected = selectedTargetId === profile.id;
            const isCustom = profile.id.startsWith('custom-');
            const profileUri = buildBookmarkletUri({
              ...config,
              selectedTargetId: profile.id,
            });
            return (
              <div
                key={profile.id}
                className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  isSelected
                    ? 'bg-[#151B2B]/80 border-[#00F0FF]/55'
                    : 'bg-[#070910]/60 border-[#23304C] hover:border-[#293858]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-[#E6F1FF] truncate">
                        {profile.name}
                      </p>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteProfile(profile.id)}
                          aria-label={`Remove ${profile.name}`}
                          className="p-1 text-[#8A9BB8] hover:text-[#FF6B9A] transition shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[#8A9BB8] truncate mt-0.5">{profile.platform}</p>
                  </div>

                  <select
                    value={profile.launchSpeed}
                    onChange={(e) => updateProfileSpeed(profile.id, parseFloat(e.target.value))}
                    aria-label={`${profile.name} launch speed`}
                    className="min-h-[38px] shrink-0 rounded-md bg-[#0D111C] border border-[#293858] px-2 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
                  >
                    {LAUNCH_SPEED_OPTIONS.filter((v) => v <= config.maxSpeed).map((v) => (
                      <option key={v} value={v}>
                        {v === 1 ? '1x (Normal)' : `${v}x`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ ...config, selectedTargetId: profile.id })}
                    className={`flex-1 min-h-[40px] rounded-md text-xs font-semibold border transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                      isSelected
                        ? 'bg-[#00F0FF]/15 text-[#00F0FF] border-[#00F0FF]/60'
                        : 'bg-[#0D111C] text-[#C7D4EA] border-[#293858] hover:text-[#E6F1FF] hover:border-[#00F0FF]/40'
                    }`}
                  >
                    {isSelected ? 'Active Target' : 'Select Target'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void copyPayload(`profile-${profile.id}`, profileUri)}
                    aria-label={`Copy ${profile.name} bookmarklet`}
                    className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-md bg-[#0D111C] border border-[#293858] text-xs font-medium text-[#C7D4EA] hover:text-[#E6F1FF] hover:border-[#00F0FF]/40 transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50"
                  >
                    {copiedKey === `profile-${profile.id}` ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#8A9BB8]" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Export Targets */}
      <div className="space-y-3">
        <CollapsibleSection
          id="vx-bridge-bookmarklet"
          title="01. Universal Floating Bookmarklet"
          summary={`${targetLabel} · ${speedLabel}`}
          defaultOpen={true}
          storageKey="velox_bridge_bookmarklet_open_v1"
        >
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed max-w-2xl">
            Save as a browser bookmark named <span className="text-[#E6F1FF] font-medium">Velox</span>{' '}
            in Brave, DuckDuckGo, Safari, or Chrome. Launches at{' '}
            <span className="font-mono-tabular text-[#E6F1FF] font-medium">{speedLabel}</span> and
            scales up to <span className="font-mono-tabular text-[#E6F1FF]">{config.maxSpeed}x</span>{' '}
            on tap.
          </p>

          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void copyPayload('bookmarklet', bookmarkletUri)}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
            >
              {copiedKey === 'bookmarklet' ? (
                <>
                  <Check className="w-4 h-4" />
                  Copied Bookmarklet URL
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy Bookmarklet Code
                </>
              )}
            </button>

            <a
              href={bookmarkletUri}
              onClick={(e) => {
                e.preventDefault();
                void copyPayload('bookmarklet', bookmarkletUri);
              }}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-4 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#00F0FF]" />
              Drag to Bookmarks Bar: Velox ({effectiveSpeed}x)
            </a>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-bridge-userscript"
          title="02. Auto-Attach Mobile Userscript"
          summary={`${enabledRulesCount} enabled sites · ${speedLabel}`}
          defaultOpen={false}
          storageKey="velox_bridge_userscript_open_v1"
        >
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed max-w-2xl">
            Automatically attaches on your{' '}
            <span className="font-mono-tabular text-[#E6F1FF]">{enabledRulesCount}</span> enabled
            domains at{' '}
            <span className="font-mono-tabular text-[#E6F1FF] font-medium">{speedLabel}</span>.
            Works with Brave, Safari Userscripts / Stay, and Kiwi / Firefox.
          </p>

          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={downloadUserscript}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
            >
              <Download className="w-4 h-4" />
              Download velox-bridge.user.js
            </button>

            <button
              type="button"
              onClick={() => void copyPayload('userscript', userscriptText)}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-4 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
            >
              {copiedKey === 'userscript' ? (
                <>
                  <Check className="w-4 h-4 text-[#00F0FF]" />
                  Copied Userscript Source
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#8A9BB8]" />
                  Copy Userscript Source
                </>
              )}
            </button>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-bridge-shortcut"
          title="03. iOS Share-Sheet Shortcut"
          summary={`Safari & in-app players · ${speedLabel}`}
          defaultOpen={false}
          storageKey="velox_bridge_shortcut_open_v1"
        >
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed max-w-2xl">
            Create a Shortcut with{' '}
            <span className="text-[#E6F1FF] font-medium">Run JavaScript on Webpage</span> enabled in
            the Share Sheet. Launches at{' '}
            <span className="font-mono-tabular text-[#E6F1FF] font-medium">{speedLabel}</span> from
            Safari or in-app web players.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void copyPayload('shortcut', iosShortcutText)}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
            >
              {copiedKey === 'shortcut' ? (
                <>
                  <Check className="w-4 h-4" />
                  Copied Shortcut Script
                </>
              ) : (
                <>
                  <Smartphone className="w-4 h-4" />
                  Copy iOS Shortcut Script
                </>
              )}
            </button>
            <p className="text-xs text-[#8A9BB8]">
              Includes required <code className="font-mono-tabular text-[#C7D4EA]">completion(true)</code> callback
            </p>
          </div>
        </CollapsibleSection>
      </div>
    </div>
  );
};
