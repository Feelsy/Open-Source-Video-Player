import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Plus, RotateCcw, Smartphone, Trash2 } from 'lucide-react';
import { BrowserLaunchProfile, InjectorConfig, SiteRule } from '../types';
import {
  buildBookmarkletUri,
  buildIOSShortcutScript,
  buildUserscriptFile,
  resolveEffectiveBridgeConfig,
} from '../utils/crossBrowserPayloads';

interface CrossBrowserBridgeProps {
  config: InjectorConfig;
  onChangeConfig: (next: InjectorConfig) => void;
  rules: SiteRule[];
}

const LAUNCH_SPEED_OPTIONS = [0.5, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 20];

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

  const selectedTargetId = config.selectedTargetId || 'default';
  const appProfiles: BrowserLaunchProfile[] = config.appLaunchSpeeds || [];
  const { effectiveSpeed, targetLabel } = useMemo(
    () => resolveEffectiveBridgeConfig(config),
    [config]
  );

  const bookmarkletUri = useMemo(() => buildBookmarkletUri(config), [config]);
  const userscriptText = useMemo(() => buildUserscriptFile(config, rules), [config, rules]);
  const iosShortcutText = useMemo(() => buildIOSShortcutScript(config), [config]);

  const copyPayload = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2500);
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

  const toggleFlag = (
    key:
      | 'preservePitch'
      | 'antiResetGuard'
      | 'vocalCompressor'
      | 'autoPictureInPicture'
      | 'sponsorBlockEnabled'
      | 'blockVideoAds'
  ) => {
    const current = config[key] !== undefined ? Boolean(config[key]) : true;
    onChangeConfig({
      ...config,
      [key]: !current,
    });
  };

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
    <div className="space-y-6">
      {/* Configuration Header Panel */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
              Cross-Browser &amp; App Bridge
            </h1>
            <p className="text-sm text-[#8A9BB8] mt-1 max-w-2xl">
              Launches at <strong className="text-[#00F0FF]">1x (Normal)</strong> by default so
              websites and apps open naturally without breaking players, while letting you customize
              per-browser or per-app launch speeds up to {config.maxSpeed}x.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#8A9BB8]">Max Speed Cap</span>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
              {[16, 20].map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, maxSpeed: cap })}
                  className={`min-h-[44px] px-3.5 rounded-md font-mono-tabular text-xs font-bold transition ${
                    config.maxSpeed === cap
                      ? 'bg-[#00F0FF] text-[#07080D]'
                      : 'text-[#8A9BB8] hover:text-white'
                  }`}
                >
                  {cap}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Behavior Toggles */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => toggleFlag('preservePitch')}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.preservePitch
                ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">Smooth Pitch Lock</div>
              <div className="text-[11px] text-[#8A9BB8]">Prevent chipmunk distortion</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.preservePitch ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
              }`}
            >
              {config.preservePitch ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFlag('antiResetGuard')}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.antiResetGuard
                ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">Anti-Reset Guard</div>
              <div className="text-[11px] text-[#8A9BB8]">Stop sites forcing 1x/2x</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.antiResetGuard ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
              }`}
            >
              {config.antiResetGuard ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFlag('vocalCompressor')}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.vocalCompressor
                ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">Vocal Clarity EQ</div>
              <div className="text-[11px] text-[#8A9BB8]">Level speech at 4x–20x</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.vocalCompressor ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
              }`}
            >
              {config.vocalCompressor ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFlag('autoPictureInPicture')}
            aria-pressed={config.autoPictureInPicture}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.autoPictureInPicture
                ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">Auto PiP on Leave</div>
              <div className="text-[11px] text-[#8A9BB8]">Float video when switching apps</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.autoPictureInPicture ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
              }`}
            >
              {config.autoPictureInPicture ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFlag('sponsorBlockEnabled')}
            aria-pressed={config.sponsorBlockEnabled !== false}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.sponsorBlockEnabled !== false
                ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">SponsorBlock Skip</div>
              <div className="text-[11px] text-[#8A9BB8]">Skip YouTube sponsor reads</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.sponsorBlockEnabled !== false ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
              }`}
            >
              {config.sponsorBlockEnabled !== false ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleFlag('blockVideoAds')}
            aria-pressed={config.blockVideoAds !== false}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition ${
              config.blockVideoAds !== false
                ? 'bg-[#151B2B] border-[#FF2A6D]/55 text-[#E6F1FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <div>
              <div className="text-xs font-semibold">Video Ad Blocker</div>
              <div className="text-[11px] text-[#8A9BB8]">Skip video ads &amp; hide overlays</div>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold ${
                config.blockVideoAds !== false ? 'text-[#FF2A6D]' : 'text-[#5B6B88]'
              }`}
            >
              {config.blockVideoAds !== false ? 'ON' : 'OFF'}
            </span>
          </button>

          <div className="sm:col-span-2 lg:col-span-3 rounded-lg border border-[#23304C] bg-[#070910] px-4 py-2.5 flex items-center justify-between gap-3">
            <div>
              <span className="block text-xs font-semibold text-[#E6F1FF]">Default Launch Speed</span>
              <span className="block text-[11px] text-[#8A9BB8]">Universal fallback across browsers &amp; apps</span>
            </div>
            <select
              value={config.defaultSpeed}
              onChange={(e) =>
                onChangeConfig({ ...config, defaultSpeed: parseFloat(e.target.value) })
              }
              aria-label="Default launch speed"
              className="min-h-[44px] rounded-md bg-[#151B2B] border border-[#293858] px-3 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
            >
              {LAUNCH_SPEED_OPTIONS.filter((v) => v <= config.maxSpeed).map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? '1x (Normal)' : `${v}x`}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Per-Browser & App Launch Speed Profiles */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
              App &amp; Browser Launch Speeds
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Active export target: <span className="text-[#00F0FF]">{targetLabel}</span>
              <span aria-hidden="true"> · </span>
              Launch speed:{' '}
              <span className="font-mono-tabular text-[#E6F1FF]">
                {effectiveSpeed === 1 ? '1.00x (Normal)' : `${effectiveSpeed.toFixed(2)}x`}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetAllLaunchSpeedsToNormal}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-medium text-[#8A9BB8] hover:text-[#E6F1FF] transition whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All to 1x
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add App / Browser
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddProfile}
            className="mb-4 rounded-lg bg-[#070910] border border-[#23304C] p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
          >
            <div>
              <label htmlFor="custom-app-name" className="block text-[11px] text-[#8A9BB8] mb-1">
                App or Browser Name
              </label>
              <input
                id="custom-app-name"
                type="text"
                value={customAppName}
                onChange={(e) => setCustomAppName(e.target.value)}
                placeholder="e.g. Firefox Focus, Udemy"
                className="w-full min-h-[44px] rounded-md bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
            <div>
              <label htmlFor="custom-app-platform" className="block text-[11px] text-[#8A9BB8] mb-1">
                Platform / Notes
              </label>
              <input
                id="custom-app-platform"
                type="text"
                value={customAppPlatform}
                onChange={(e) => setCustomAppPlatform(e.target.value)}
                placeholder="e.g. Android · iOS"
                className="w-full min-h-[44px] rounded-md bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
            <div>
              <label htmlFor="custom-app-speed" className="block text-[11px] text-[#8A9BB8] mb-1">
                Launch Speed
              </label>
              <select
                id="custom-app-speed"
                value={customAppSpeed}
                onChange={(e) => setCustomAppSpeed(parseFloat(e.target.value))}
                className="w-full min-h-[44px] rounded-md bg-[#0D111C] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
              >
                {LAUNCH_SPEED_OPTIONS.filter((v) => v <= config.maxSpeed).map((v) => (
                  <option key={v} value={v}>
                    {v === 1 ? '1x (Normal)' : `${v}x`}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-md bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
            >
              Save Profile
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Universal Default Target Card */}
          <div
            className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 transition ${
              selectedTargetId === 'default'
                ? 'bg-[#151B2B] border-[#00F0FF]/55'
                : 'bg-[#070910] border-[#23304C]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E6F1FF]">Universal Default</p>
                <p className="text-[11px] text-[#8A9BB8]">All browsers · Starts normal (1x)</p>
              </div>
              <select
                value={config.defaultSpeed}
                onChange={(e) =>
                  onChangeConfig({ ...config, defaultSpeed: parseFloat(e.target.value) })
                }
                aria-label="Universal default launch speed"
                className="min-h-[40px] rounded-md bg-[#0D111C] border border-[#293858] px-2 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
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
              className={`min-h-[40px] w-full rounded-md text-xs font-semibold border transition ${
                selectedTargetId === 'default'
                  ? 'bg-[#00F0FF] text-[#07080D] border-[#00F0FF]'
                  : 'bg-[#0D111C] text-[#E6F1FF] border-[#293858] hover:border-[#00F0FF]/50'
              }`}
            >
              {selectedTargetId === 'default' ? 'Active Export Target' : 'Use Universal Default'}
            </button>
          </div>

          {/* Per-Browser & App Profile Cards */}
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
                className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 transition ${
                  isSelected
                    ? 'bg-[#151B2B] border-[#00F0FF]/55'
                    : 'bg-[#070910] border-[#23304C]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-[#E6F1FF] truncate">{profile.name}</p>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteProfile(profile.id)}
                          aria-label={`Remove ${profile.name}`}
                          className="text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[#8A9BB8] truncate">{profile.platform}</p>
                  </div>

                  <select
                    value={profile.launchSpeed}
                    onChange={(e) => updateProfileSpeed(profile.id, parseFloat(e.target.value))}
                    aria-label={`${profile.name} launch speed`}
                    className="min-h-[40px] rounded-md bg-[#0D111C] border border-[#293858] px-2 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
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
                    className={`flex-1 min-h-[40px] rounded-md text-xs font-semibold border transition whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#00F0FF] text-[#07080D] border-[#00F0FF]'
                        : 'bg-[#0D111C] text-[#E6F1FF] border-[#293858] hover:border-[#00F0FF]/50'
                    }`}
                  >
                    {isSelected ? 'Active Export Target' : 'Select Target'}
                  </button>

                  <button
                    type="button"
                    onClick={() => copyPayload(`profile-${profile.id}`, profileUri)}
                    aria-label={`Copy ${profile.name} bookmarklet`}
                    className="min-h-[40px] px-3 inline-flex items-center gap-1 rounded-md bg-[#0D111C] border border-[#293858] text-xs font-medium text-[#C7D4EA] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                  >
                    {copiedKey === `profile-${profile.id}` ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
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

      {/* 3 Deployment Targets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Target 1: Universal Mobile Bookmarklet */}
        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs text-[#8A9BB8]">
              {targetLabel} · Launch {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
            </p>
            <h2 className="font-display text-base font-bold text-[#E6F1FF] mt-1">
              01. Universal Floating Bookmarklet
            </h2>
            <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2">
              Save as a browser bookmark named <strong className="text-[#00F0FF]">Velox</strong> in
              Brave, DuckDuckGo, Safari, or Chrome. Starts at{' '}
              <strong className="text-[#00F0FF]">
                {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
              </strong>{' '}
              and lets you jump up to {config.maxSpeed}x on tap.
            </p>
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={() => copyPayload('bookmarklet', bookmarkletUri)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-4 py-2.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition shadow-[0_0_14px_rgba(0,240,255,0.2)]"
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
                copyPayload('bookmarklet', bookmarkletUri);
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-4 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#00F0FF]" />
              Drag to Desktop Bar: Velox ({effectiveSpeed}x)
            </a>
          </div>
        </article>

        {/* Target 2: Auto-Injecting Mobile Userscript */}
        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs text-[#8A9BB8]">
              {targetLabel} · Launch {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
            </p>
            <h2 className="font-display text-base font-bold text-[#E6F1FF] mt-1">
              02. Auto-Attach Mobile Userscript
            </h2>
            <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2">
              Automatically attaches on your enabled domains ({rules.filter((r) => r.enabled).length}{' '}
              sites, including DuckDuckGo Videos) at{' '}
              <strong className="text-[#00F0FF]">
                {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
              </strong>
              . Compatible with <strong className="text-[#00F0FF]">Brave</strong>, Safari{' '}
              <strong className="text-[#00F0FF]">Userscripts / Stay</strong>, and{' '}
              <strong className="text-[#00F0FF]">Kiwi / Firefox</strong>.
            </p>
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={downloadUserscript}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-4 py-2.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
            >
              <Download className="w-4 h-4 text-[#00F0FF]" />
              Download velox-bridge.user.js
            </button>

            <button
              type="button"
              onClick={() => copyPayload('userscript', userscriptText)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-4 py-2 text-xs font-medium text-[#C7D4EA] hover:text-white transition"
            >
              {copiedKey === 'userscript' ? (
                <>
                  <Check className="w-4 h-4 text-[#00F0FF]" />
                  Copied Userscript Source
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy Userscript Source
                </>
              )}
            </button>
          </div>
        </article>

        {/* Target 3: Apple Shortcuts Share Sheet */}
        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 flex flex-col justify-between">
          <div>
            <p className="text-xs text-[#8A9BB8]">
              {targetLabel} · Launch {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
            </p>
            <h2 className="font-display text-base font-bold text-[#E6F1FF] mt-1">
              03. iOS Share-Sheet Shortcut
            </h2>
            <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2">
              Create a Shortcut with <strong className="text-[#00F0FF]">Run JavaScript on Webpage</strong>{' '}
              enabled in the Share Sheet. Launches at{' '}
              <strong className="text-[#00F0FF]">
                {effectiveSpeed === 1 ? '1x (Normal)' : `${effectiveSpeed}x`}
              </strong>{' '}
              when crossing over from Safari or in-app web players.
            </p>
          </div>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={() => copyPayload('shortcut', iosShortcutText)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF2A6D] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#ff4781] transition shadow-[0_0_14px_rgba(255,42,109,0.22)]"
            >
              {copiedKey === 'shortcut' ? (
                <>
                  <Check className="w-4 h-4" />
                  Copied Shortcut Payload
                </>
              ) : (
                <>
                  <Smartphone className="w-4 h-4" />
                  Copy iOS Shortcut Script
                </>
              )}
            </button>
            <p className="text-[11px] text-[#8A9BB8] text-center">
              Includes required <code className="font-mono-tabular">completion(true)</code> callback
            </p>
          </div>
        </article>
      </div>
    </div>
  );
};
