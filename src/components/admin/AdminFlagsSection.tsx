import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, ShieldAlert } from 'lucide-react';
import { BufferingPresetId, GlobalFeatureConfig, StaffRole } from '../../types';
import { canEditFlags } from '../../utils/adminService';
import { BUFFERING_PRESETS } from '../../utils/bufferingPresets';
import { ActionableErrorBanner } from '../StateViews';

interface AdminFlagsSectionProps {
  config: GlobalFeatureConfig;
  actorRole: StaffRole;
  onSaveConfig: (next: GlobalFeatureConfig) => Promise<void>;
}

const FLAG_ITEMS: Array<{
  key: keyof Pick<
    GlobalFeatureConfig,
    | 'multiSyncEnabled'
    | 'pluginEcosystemEnabled'
    | 'ambilightDefault'
    | 'lowLatencyLiveDefault'
    | 'dynamicThreadScalingDefault'
    | 'sponsorBlockDefault'
  >;
  title: string;
  description: string;
}> = [
  {
    key: 'multiSyncEnabled',
    title: 'Multi-Sync Split-Screen View',
    description: 'Expose the Multi-Sync split-screen workspace in Velox navigation for all users.',
  },
  {
    key: 'pluginEcosystemEnabled',
    title: 'Plugin & Userscript Ecosystem',
    description: 'Enable Chrome, Edge, Firefox AMO, and userscript bridge settings globally.',
  },
  {
    key: 'ambilightDefault',
    title: 'Ambilight Ambient Glow Default',
    description: 'Default setting for dynamic edge-sampled ambient glow around the video frame.',
  },
  {
    key: 'lowLatencyLiveDefault',
    title: 'Low-Latency Live Streams Default',
    description: 'Default LL-HLS / LL-DASH low-latency chunked playback behavior for live feeds.',
  },
  {
    key: 'dynamicThreadScalingDefault',
    title: 'Dynamic Thread-Pool Scaling Default',
    description: 'Automatically scale software decoding worker limits based on resolution and CPU state.',
  },
  {
    key: 'sponsorBlockDefault',
    title: 'SponsorBlock Segment Filtering Default',
    description: 'Enable sponsor and filler segment detection by default for newly initialized sessions.',
  },
];

export const AdminFlagsSection: React.FC<AdminFlagsSectionProps> = ({
  config,
  actorRole,
  onSaveConfig,
}) => {
  const [draft, setDraft] = useState<GlobalFeatureConfig>(config);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const editable = canEditFlags(actorRole);
  const isOwner = actorRole === 'owner';

  const isDirty =
    draft.multiSyncEnabled !== config.multiSyncEnabled ||
    draft.pluginEcosystemEnabled !== config.pluginEcosystemEnabled ||
    draft.ambilightDefault !== config.ambilightDefault ||
    draft.lowLatencyLiveDefault !== config.lowLatencyLiveDefault ||
    draft.dynamicThreadScalingDefault !== config.dynamicThreadScalingDefault ||
    draft.sponsorBlockDefault !== config.sponsorBlockDefault ||
    draft.maintenanceMode !== config.maintenanceMode ||
    draft.maintenanceMessage !== config.maintenanceMessage ||
    draft.globalMaxSpeed !== config.globalMaxSpeed ||
    draft.defaultAutoplayCountdownSec !== config.defaultAutoplayCountdownSec ||
    draft.defaultBufferingPreset !== config.defaultBufferingPreset;

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      await onSaveConfig(draft);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save global flags.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="vx-panel rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
              Global Feature Flags
            </h2>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
              {editable
                ? 'Toggle platform features and defaults. Draft changes stay local until you click Save Changes.'
                : 'Read-only preview. Admin or Owner access is required to modify global flags.'}
            </p>
          </div>
          {editable && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={() => setDraft(config)}
                className="vx-btn-dashed vx-chamfer-sm min-h-[38px] inline-flex items-center gap-1.5 px-3 text-xs font-bold uppercase disabled:opacity-40 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Discard
              </button>
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={handleSave}
                className="vx-btn-cyber vx-chamfer-sm min-h-[38px] inline-flex items-center gap-1.5 px-4 text-xs font-bold uppercase disabled:opacity-40 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mt-4">
            <ActionableErrorBanner
              compact
              error={errorMsg}
              title="Failed to save feature flags"
              onDismiss={() => setErrorMsg('')}
            />
          </div>
        )}

        <div className="mt-5 divide-y divide-[#1A243B]">
          {FLAG_ITEMS.map((item) => {
            const on = draft[item.key];
            return (
              <div
                key={item.key}
                className="py-3.5 flex items-center justify-between gap-4 first:pt-1"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">{item.title}</p>
                  <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  disabled={!editable}
                  onClick={() => setDraft((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                  className={`vx-chamfer-sm min-h-[40px] min-w-[74px] px-3.5 font-mono-tabular text-xs font-bold border transition whitespace-nowrap shrink-0 disabled:opacity-50 ${
                    on
                      ? 'vx-btn-green'
                      : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  {on ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="vx-panel rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <h3 className="font-display text-base font-bold text-[#E6F1FF]">
          Global Playback Defaults
        </h3>
        <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
          Caps and presets synced across Velox clients on startup.
        </p>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block">
            <span className="block text-xs font-semibold text-[#8A9BB8] mb-1.5">
              Max Speed Ceiling (x)
            </span>
            <input
              type="number"
              min={1}
              max={20}
              step={0.5}
              disabled={!editable}
              value={draft.globalMaxSpeed}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  globalMaxSpeed: Math.max(1, Math.min(20, Number(e.target.value) || 20)),
                }))
              }
              className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 font-mono-tabular text-sm text-[#00F0FF] focus:outline-none focus:border-[#00F0FF] disabled:opacity-50"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#8A9BB8] mb-1.5">
              Autoplay Countdown (sec)
            </span>
            <input
              type="number"
              min={0}
              max={30}
              step={1}
              disabled={!editable}
              value={draft.defaultAutoplayCountdownSec}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultAutoplayCountdownSec: Math.max(
                    0,
                    Math.min(30, Math.round(Number(e.target.value) || 0))
                  ),
                }))
              }
              className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 font-mono-tabular text-sm text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF] disabled:opacity-50"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#8A9BB8] mb-1.5">
              Default Buffering Preset
            </span>
            <select
              disabled={!editable}
              value={draft.defaultBufferingPreset}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultBufferingPreset: e.target.value as BufferingPresetId,
                }))
              }
              className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs sm:text-sm text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF] disabled:opacity-50"
            >
              {BUFFERING_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {/* Owner-only Maintenance Mode */}
      <section className="vx-stat-card vx-stat-yellow rounded-xl p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 text-[#FCEE0A] shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display text-base font-bold text-[#E6F1FF]">
                Maintenance Mode Banner
              </h3>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
                {isOwner
                  ? 'Displays a global notice banner at the top of Velox while keeping playback controls accessible.'
                  : 'Owner-only control. Only the Owner role can toggle global maintenance mode.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draft.maintenanceMode}
            disabled={!isOwner}
            onClick={() =>
              setDraft((prev) => ({ ...prev, maintenanceMode: !prev.maintenanceMode }))
            }
            className={`vx-chamfer-sm min-h-[40px] min-w-[82px] px-3.5 font-mono-tabular text-xs font-bold border transition whitespace-nowrap shrink-0 disabled:opacity-45 ${
              draft.maintenanceMode
                ? 'bg-[#FCEE0A]/20 border-[#FCEE0A] text-[#FCEE0A]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            {draft.maintenanceMode ? 'ACTIVE' : 'OFF'}
          </button>
        </div>
        <label className="block mt-4">
          <span className="block text-xs font-semibold text-[#8A9BB8] mb-1.5">
            Banner Message (max 280 characters)
          </span>
          <input
            type="text"
            maxLength={280}
            disabled={!isOwner}
            value={draft.maintenanceMessage}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
            }
            placeholder="e.g. Scheduled server encoder upgrade between 02:00–02:30 UTC."
            className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#FCEE0A] disabled:opacity-50"
          />
        </label>
      </section>
    </div>
  );
};
