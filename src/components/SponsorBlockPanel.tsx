import React from 'react';
import { RotateCcw, Shield, ShieldCheck, SkipForward } from 'lucide-react';
import { AdBlockConfig, AdBlockStats, SponsorCategory, SponsorSegment } from '../types';
import {
  formatSponsorDuration,
  getSponsorCategoryMeta,
  SPONSOR_CATEGORY_META,
} from '../utils/sponsorBlock';

interface SponsorBlockPanelProps {
  config: AdBlockConfig;
  stats: AdBlockStats;
  isYouTubeSource: boolean;
  segments: SponsorSegment[];
  isLoadingSegments: boolean;
  segmentsError: string;
  registerWatchHistory: boolean;
  onToggleRegisterWatchHistory: () => void;
  onUpdateConfig: (next: AdBlockConfig) => void;
  onToggleCategory: (cat: SponsorCategory) => void;
  onJumpToTime: (seconds: number) => void;
  onResetStats: () => void;
  onOpenBridge: () => void;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const SponsorBlockPanel: React.FC<SponsorBlockPanelProps> = ({
  config,
  stats,
  isYouTubeSource,
  segments,
  isLoadingSegments,
  segmentsError,
  registerWatchHistory,
  onToggleRegisterWatchHistory,
  onUpdateConfig,
  onToggleCategory,
  onJumpToTime,
  onResetStats,
  onOpenBridge,
}) => {
  return (
    <div className="mt-4 rounded-lg bg-[#070910] border border-[#23304C] p-3.5 sm:p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {config.sponsorBlockEnabled || config.blockVideoAds ? (
            <ShieldCheck className="w-4 h-4 text-[#00F0FF] shrink-0" />
          ) : (
            <Shield className="w-4 h-4 text-[#8A9BB8] shrink-0" />
          )}
          <div>
            <span className="text-xs font-semibold text-[#E6F1FF]">
              SponsorBlock &amp; Ad-Shield Controls
            </span>
            <p className="text-[11px] text-[#8A9BB8]">
              Skips YouTube sponsor segments, filters HLS ad breaks, and strips tracking links.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onResetStats}
          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#8A9BB8] hover:text-[#E6F1FF] transition whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Counters
        </button>
      </div>

      {/* Real Session Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-md bg-[#0D111C] border border-[#23304C] px-3 py-2">
          <span className="block text-[11px] text-[#8A9BB8]">Segments Skipped</span>
          <span className="font-mono-tabular text-sm font-bold text-[#00F0FF]">
            {stats.segmentsSkipped}
          </span>
        </div>
        <div className="rounded-md bg-[#0D111C] border border-[#23304C] px-3 py-2">
          <span className="block text-[11px] text-[#8A9BB8]">Time Saved</span>
          <span className="font-mono-tabular text-sm font-bold text-[#E6F1FF]">
            {formatSponsorDuration(stats.timeSavedSec)}
          </span>
        </div>
        <div className="rounded-md bg-[#0D111C] border border-[#23304C] px-3 py-2">
          <span className="block text-[11px] text-[#8A9BB8]">Stream Ads Blocked</span>
          <span className="font-mono-tabular text-sm font-bold text-[#FF2A6D]">
            {stats.adsBlocked}
          </span>
        </div>
        <div className="rounded-md bg-[#0D111C] border border-[#23304C] px-3 py-2">
          <span className="block text-[11px] text-[#8A9BB8]">Trackers Stripped</span>
          <span className="font-mono-tabular text-sm font-bold text-[#00F0FF]">
            {stats.trackersStripped}
          </span>
        </div>
      </div>

      {/* Core Shield Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() =>
            onUpdateConfig({
              ...config,
              sponsorBlockEnabled: !config.sponsorBlockEnabled,
            })
          }
          aria-pressed={config.sponsorBlockEnabled}
          className={`min-h-[48px] flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition ${
            config.sponsorBlockEnabled
              ? 'bg-[#151B2B] border-[#00F0FF]/50 text-[#E6F1FF]'
              : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8]'
          }`}
        >
          <div>
            <span className="block text-xs font-semibold">SponsorBlock Lookup</span>
            <span className="block text-[11px] text-[#8A9BB8]">Detect sponsor &amp; promo parts</span>
          </div>
          <span
            className={`font-mono-tabular text-xs font-bold ${
              config.sponsorBlockEnabled ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
            }`}
          >
            {config.sponsorBlockEnabled ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onUpdateConfig({
              ...config,
              autoSkipSponsors: !config.autoSkipSponsors,
            })
          }
          disabled={!config.sponsorBlockEnabled}
          aria-pressed={config.autoSkipSponsors}
          className={`min-h-[48px] flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition disabled:opacity-45 ${
            config.autoSkipSponsors && config.sponsorBlockEnabled
              ? 'bg-[#151B2B] border-[#00F0FF]/50 text-[#E6F1FF]'
              : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8]'
          }`}
        >
          <div>
            <span className="block text-xs font-semibold">Auto-Skip Segments</span>
            <span className="block text-[11px] text-[#8A9BB8]">Jump &amp; mute automatically</span>
          </div>
          <span
            className={`font-mono-tabular text-xs font-bold ${
              config.autoSkipSponsors && config.sponsorBlockEnabled
                ? 'text-[#00F0FF]'
                : 'text-[#5B6B88]'
            }`}
          >
            {config.autoSkipSponsors ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onUpdateConfig({
              ...config,
              blockVideoAds: !config.blockVideoAds,
              filterHlsAds: !config.blockVideoAds,
            })
          }
          aria-pressed={config.blockVideoAds}
          className={`min-h-[48px] flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition ${
            config.blockVideoAds
              ? 'bg-[#151B2B] border-[#FF2A6D]/50 text-[#E6F1FF]'
              : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8]'
          }`}
        >
          <div>
            <span className="block text-xs font-semibold">HLS &amp; Stream Ad Filter</span>
            <span className="block text-[11px] text-[#8A9BB8]">Strip ad cues &amp; ad servers</span>
          </div>
          <span
            className={`font-mono-tabular text-xs font-bold ${
              config.blockVideoAds ? 'text-[#FF2A6D]' : 'text-[#5B6B88]'
            }`}
          >
            {config.blockVideoAds ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onUpdateConfig({
              ...config,
              stripTrackingParams: !config.stripTrackingParams,
            })
          }
          aria-pressed={config.stripTrackingParams}
          className={`min-h-[48px] flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition ${
            config.stripTrackingParams
              ? 'bg-[#151B2B] border-[#00F0FF]/50 text-[#E6F1FF]'
              : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8]'
          }`}
        >
          <div>
            <span className="block text-xs font-semibold">Strip URL Trackers</span>
            <span className="block text-[11px] text-[#8A9BB8]">Remove utm, fbclid, si, gclid</span>
          </div>
          <span
            className={`font-mono-tabular text-xs font-bold ${
              config.stripTrackingParams ? 'text-[#00F0FF]' : 'text-[#5B6B88]'
            }`}
          >
            {config.stripTrackingParams ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {/* Privacy No-Cookie vs Watch History Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#0D111C] border border-[#23304C] px-3 py-2.5">
        <div>
          <span className="block text-xs font-semibold text-[#E6F1FF]">
            YouTube No-Cookie Ad &amp; Tracker Shield
          </span>
          <span className="block text-[11px] text-[#8A9BB8]">
            {registerWatchHistory
              ? 'Off — using standard YouTube embed so views register in your Watch History.'
              : 'On — using youtube-nocookie.com to block YouTube ad tracking cookies.'}
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleRegisterWatchHistory}
          aria-pressed={!registerWatchHistory}
          className={`min-h-[40px] px-3 rounded-md font-mono-tabular text-xs font-bold border transition whitespace-nowrap ${
            !registerWatchHistory
              ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
              : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
          }`}
        >
          {!registerWatchHistory ? 'No-Cookie: ON' : 'No-Cookie: OFF'}
        </button>
      </div>

      {/* SponsorBlock Categories */}
      {config.sponsorBlockEnabled && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#E6F1FF]">
              SponsorBlock Categories
            </span>
            <span className="text-[11px] text-[#8A9BB8]">
              {config.sponsorCategories.length} active
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {SPONSOR_CATEGORY_META.map((cat) => {
              const active = config.sponsorCategories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCategory(cat.id)}
                  aria-pressed={active}
                  className={`min-h-[40px] rounded-md px-2.5 text-xs font-medium border transition whitespace-nowrap flex items-center justify-between gap-1.5 ${
                    active
                      ? 'bg-[#151B2B] border-[#00F0FF]/45 text-[#E6F1FF]'
                      : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  <span className="truncate">{cat.shortLabel}</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: active ? cat.color : '#334155' }}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Detected Segments in Active YouTube Video */}
      {config.sponsorBlockEnabled && (
        <div className="space-y-2 border-t border-[#23304C] pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#E6F1FF]">
              Detected Segments in Video
            </span>
            <span className="text-[11px] font-mono-tabular text-[#8A9BB8]">
              {isYouTubeSource ? `${segments.length} found` : 'YouTube only'}
            </span>
          </div>

          {!isYouTubeSource ? (
            <p className="text-[11px] text-[#8A9BB8]">
              Load a YouTube link to inspect and auto-skip SponsorBlock segments, or enable the Cross-Browser Bridge HUD to skip ads and sponsors directly inside Brave, DuckDuckGo, Safari, or Chrome.{' '}
              <button
                type="button"
                onClick={onOpenBridge}
                className="text-[#00F0FF] hover:underline font-medium"
              >
                Open Bridge HUD
              </button>
            </p>
          ) : isLoadingSegments ? (
            <p className="text-[11px] text-[#8A9BB8]">
              Querying SponsorBlock community segments...
            </p>
          ) : segmentsError ? (
            <p className="text-[11px] text-[#FF6B9A]">{segmentsError}</p>
          ) : segments.length === 0 ? (
            <p className="text-[11px] text-[#8A9BB8]">
              No SponsorBlock segments reported for the selected categories on this video.
            </p>
          ) : (
            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
              {segments.map((seg) => {
                const meta = getSponsorCategoryMeta(seg.category);
                return (
                  <div
                    key={seg.UUID}
                    className="flex items-center justify-between gap-2 rounded-md bg-[#0D111C] border border-[#23304C] px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: meta.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-[#E6F1FF] truncate">{meta.label}</span>
                      <span className="font-mono-tabular text-[11px] text-[#8A9BB8] whitespace-nowrap">
                        {formatClock(seg.segment[0])}–{formatClock(seg.segment[1])}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToTime(seg.segment[1])}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
                    >
                      <SkipForward className="w-3 h-3" />
                      {seg.actionType === 'mute' ? 'Jump End' : 'Skip'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
