import React from 'react';
import {
  Cpu,
  MonitorDown,
  PictureInPicture2,
  Radio,
  Sparkles,
} from 'lucide-react';
import {
  BackgroundTabThrottleMode,
  PipControlId,
  PipCornerSnap,
  VeloxAppSettings,
} from '../types';
import { ThreadPoolPlan } from '../utils/threadPoolScaler';

interface PerformanceAndPipSettingsSectionProps {
  settings: VeloxAppSettings;
  onUpdateSettings: (next: VeloxAppSettings) => void;
  threadPlan?: ThreadPoolPlan | null;
}

const PIP_BUTTON_OPTIONS: Array<{ id: PipControlId; label: string }> = [
  { id: 'play-pause', label: 'Play / Pause' },
  { id: 'rewind-10', label: 'Rewind 10s' },
  { id: 'forward-10', label: 'Forward 10s' },
  { id: 'prev-track', label: 'Previous Track' },
  { id: 'next-track', label: 'Next Track' },
  { id: 'mute', label: 'Mute' },
  { id: 'subtitles', label: 'Subtitles' },
  { id: 'speed-cycle', label: 'Speed Cycle' },
];

const CORNER_OPTIONS: Array<{ id: PipCornerSnap; label: string }> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const THROTTLE_OPTIONS: Array<{ id: BackgroundTabThrottleMode; label: string; desc: string }> = [
  {
    id: 'drop-video',
    label: 'Drop Video (Keep Audio)',
    desc: 'Suspend video visual rendering, Ambilight & shaders while unfocused',
  },
  {
    id: 'pause-all',
    label: 'Pause Video & Audio',
    desc: 'Pause playback entirely whenever tab is minimized or hidden',
  },
  {
    id: 'off',
    label: 'No Throttling',
    desc: 'Keep rendering continuously in background tabs',
  },
];

const TogglePill: React.FC<{ checked: boolean }> = ({ checked }) => (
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
);

export const PerformanceAndPipSettingsSection: React.FC<PerformanceAndPipSettingsSectionProps> = ({
  settings,
  onUpdateSettings,
  threadPlan,
}) => {
  const togglePipButton = (id: PipControlId) => {
    const exists = settings.pipControlIds.includes(id);
    if (exists) {
      if (settings.pipControlIds.length <= 2) return; // Keep minimum 2 controls
      onUpdateSettings({
        ...settings,
        pipControlIds: settings.pipControlIds.filter((c) => c !== id),
      });
    } else {
      if (settings.pipControlIds.length >= 4) return; // Keep maximum 4 controls
      onUpdateSettings({
        ...settings,
        pipControlIds: [...settings.pipControlIds, id],
      });
    }
  };

  return (
    <div className="p-5 sm:p-6 space-y-6">
      {/* Background Tab Throttling */}
      <div className="space-y-3">
        <div className="flex items-start gap-2.5">
          <MonitorDown className="w-4 h-4 text-[#00F0FF] mt-0.5 shrink-0" />
          <div>
            <h3 className="font-display text-sm font-bold text-[#E6F1FF]">
              Intelligent Background Tab Throttling
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
              Automatically save CPU, GPU, and battery when this window is minimized or in an
              unfocused browser tab.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {THROTTLE_OPTIONS.map((opt) => {
            const active =
              (settings.backgroundTabThrottleEnabled ? settings.backgroundTabMode : 'off') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    backgroundTabThrottleEnabled: opt.id !== 'off',
                    backgroundTabMode: opt.id,
                  })
                }
                className={`min-h-[58px] p-3 rounded-lg border text-left transition ${
                  active
                    ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#00F0FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                }`}
              >
                <p className="text-xs font-bold">{opt.label}</p>
                <p className="text-[11px] text-[#8A9BB8] mt-0.5 leading-snug">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Ambient Lighting (Ambilight Mode) */}
      <div className="pt-5 border-t border-[#23304C] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#00F0FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
                Ambilight Ambient Glow
              </h3>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Dynamic color-matched glow sampling edge pixels around the active video frame.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.ambilightEnabled}
            aria-label="Toggle Ambilight Ambient Glow"
            onClick={() =>
              onUpdateSettings({ ...settings, ambilightEnabled: !settings.ambilightEnabled })
            }
            className="min-h-[40px] inline-flex items-center px-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
          >
            <TogglePill checked={settings.ambilightEnabled} />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#8A9BB8]">Blur Radius</span>
              <span className="font-mono-tabular text-[#00F0FF]">{settings.ambilightBlurPx}px</span>
            </div>
            <input
              type="range"
              min={12}
              max={96}
              step={2}
              value={settings.ambilightBlurPx}
              onChange={(e) =>
                onUpdateSettings({ ...settings, ambilightBlurPx: parseInt(e.target.value, 10) })
              }
              aria-label="Ambilight blur radius"
              className="studio-slider"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#8A9BB8]">Brightness</span>
              <span className="font-mono-tabular text-[#00F0FF]">
                {settings.ambilightBrightness}%
              </span>
            </div>
            <input
              type="range"
              min={40}
              max={180}
              step={5}
              value={settings.ambilightBrightness}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  ambilightBrightness: parseInt(e.target.value, 10),
                })
              }
              aria-label="Ambilight brightness"
              className="studio-slider"
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#8A9BB8]">Saturation</span>
              <span className="font-mono-tabular text-[#00F0FF]">
                {settings.ambilightSaturation}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={250}
              step={5}
              value={settings.ambilightSaturation}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  ambilightSaturation: parseInt(e.target.value, 10),
                })
              }
              aria-label="Ambilight saturation"
              className="studio-slider"
            />
          </div>
        </div>

        {/* Atmosphere & Feedback toggles */}
        <div className="pt-4 border-t border-[#1E2A42] divide-y divide-[#1E2A42]">
          <div className="flex items-center justify-between gap-3 py-3 first:pt-0">
            <div>
              <h4 className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">
                Cinematic page color wash
              </h4>
              <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
                Gently washes the page background with the playing video&apos;s colors and stops at
                the header. Pauses on embeds, low power, and High Contrast.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.cinematicWashEnabled}
              aria-label="Toggle Cinematic page color wash"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  cinematicWashEnabled: !settings.cinematicWashEnabled,
                })
              }
              className="min-h-[40px] inline-flex items-center px-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <TogglePill checked={settings.cinematicWashEnabled} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <h4 className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">Pointer glow</h4>
              <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
                Soft accent light along card and primary button edges as your cursor moves. Whisper-soft
                in Calm and Daylight themes; off on touch screens and reduced motion.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.pointerGlowEnabled}
              aria-label="Toggle Pointer glow"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  pointerGlowEnabled: !settings.pointerGlowEnabled,
                })
              }
              className="min-h-[40px] inline-flex items-center px-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <TogglePill checked={settings.pointerGlowEnabled} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 last:pb-0">
            <div>
              <h4 className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">Speed change flash</h4>
              <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
                Briefly shows a large speed readout (such as 2.0×) in the center of the player when
                you change speed. Never blocks clicks.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.speedFlashEnabled}
              aria-label="Toggle Speed change flash"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  speedFlashEnabled: !settings.speedFlashEnabled,
                })
              }
              className="min-h-[40px] inline-flex items-center px-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <TogglePill checked={settings.speedFlashEnabled} />
            </button>
          </div>
        </div>
      </div>

      {/* Customizable Mini-Player (PiP) Controls */}
      <div className="pt-5 border-t border-[#23304C] space-y-3">
        <div className="flex items-start gap-2.5">
          <PictureInPicture2 className="w-4 h-4 text-[#00F0FF] mt-0.5 shrink-0" />
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
              Customizable Mini-Player (PiP) Controls
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Choose 2 to 4 buttons shown in the floating mini-player ({settings.pipControlIds.length}
              /4 selected) and pick its default corner snap position.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PIP_BUTTON_OPTIONS.map((opt) => {
            const selected = settings.pipControlIds.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => togglePipButton(opt.id)}
                className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold transition ${
                  selected
                    ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                    : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#00F0FF]/55'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#8A9BB8]">Default Corner Snap</span>
          {CORNER_OPTIONS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onUpdateSettings({ ...settings, pipCornerSnap: c.id })}
              className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition ${
                settings.pipCornerSnap === c.id
                  ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Low-Latency Chunked Transfer (LL-HLS / LL-DASH) */}
      <div className="pt-5 border-t border-[#23304C] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Radio className="w-4 h-4 text-[#00F0FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
                Low-Latency Chunked Transfer (LL-HLS / LL-DASH)
              </h3>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Process sub-second partial fragments for 1–3s live delay with gentle catch-up.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.lowLatencyLiveEnabled}
            aria-label="Toggle Low-Latency Chunked Transfer"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                lowLatencyLiveEnabled: !settings.lowLatencyLiveEnabled,
              })
            }
            className="min-h-[40px] inline-flex items-center px-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
          >
            <TogglePill checked={settings.lowLatencyLiveEnabled} />
          </button>
        </div>

        <div className="space-y-1 max-w-sm">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#8A9BB8]">Target Live Delay</span>
            <span className="font-mono-tabular text-[#00F0FF]">
              {settings.lowLatencyTargetSec.toFixed(1)}s
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={3}
            step={0.1}
            value={settings.lowLatencyTargetSec}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                lowLatencyTargetSec: parseFloat(e.target.value),
              })
            }
            aria-label="Low-latency target delay in seconds"
            className="studio-slider"
          />
        </div>
      </div>

      {/* Dynamic Thread-Pool Scaling */}
      <div className="pt-5 border-t border-[#23304C] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Cpu className="w-4 h-4 text-[#00F0FF] mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF]">
                Dynamic Thread-Pool Scaling
              </h3>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Auto-tune worker/decoding threads by resolution, bitrate, memory, and battery state
                to reduce thermal throttling.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.dynamicThreadScalingEnabled}
            aria-label="Toggle Dynamic Thread-Pool Scaling"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                dynamicThreadScalingEnabled: !settings.dynamicThreadScalingEnabled,
              })
            }
            className="min-h-[40px] inline-flex items-center gap-2 px-1 text-xs font-medium text-[#8A9BB8] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
          >
            <span>{settings.dynamicThreadScalingEnabled ? 'Auto' : 'Fixed'}</span>
            <TogglePill checked={settings.dynamicThreadScalingEnabled} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#8A9BB8]">Max Thread Cap</span>
          {[0, 1, 2, 4, 8].map((cap) => (
            <button
              key={cap}
              type="button"
              onClick={() => onUpdateSettings({ ...settings, maxWorkerThreadsCap: cap })}
              className={`min-h-[34px] px-3 rounded-lg border font-mono-tabular text-xs font-bold transition ${
                settings.maxWorkerThreadsCap === cap
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {cap === 0 ? 'Auto' : `${cap} threads`}
            </button>
          ))}
        </div>

        {threadPlan && (
          <p className="text-[11px] font-mono-tabular text-[#8A9BB8]">
            Active budget: <strong className="text-[#00F0FF]">{threadPlan.recommendedThreads}</strong>{' '}
            / {threadPlan.hardwareCores} cores · {threadPlan.profileLabel} ({threadPlan.reason})
          </p>
        )}
      </div>
    </div>
  );
};
