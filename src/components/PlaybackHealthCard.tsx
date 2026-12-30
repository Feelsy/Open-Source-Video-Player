import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { BufferingPresetId, PlaybackHealthReport } from '../types';
import { getPresetLabel } from '../utils/playbackHealth';

interface PlaybackHealthCardProps {
  report: PlaybackHealthReport;
  onApplyPreset: (presetId: BufferingPresetId) => void;
  onDismiss: () => void;
}

function formatStallTime(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatMbps(bps: number): string {
  if (!bps || bps <= 0) return '—';
  return `${(bps / 1_000_000).toFixed(1)} Mbps`;
}

export const PlaybackHealthCard: React.FC<PlaybackHealthCardProps> = ({
  report,
  onApplyPreset,
  onDismiss,
}) => {
  const needsChange = report.recommendedPresetId !== report.currentPresetId;
  const hasIssues = report.stallCount > 0 || report.recoverySteps.length > 0;

  return (
    <section
      aria-label="Session Playback Health Report"
      className="mt-3 rounded-xl bg-[#0D111C] border border-[#23304C] p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {hasIssues ? (
            <AlertTriangle className="w-4 h-4 text-[#FFC857] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#00F0FF] shrink-0" />
          )}
          <div className="min-w-0">
            <h3 className="font-display text-xs sm:text-sm font-bold text-[#E6F1FF] truncate">
              Playback Health · {report.title}
            </h3>
            <p className="text-[11px] text-[#8A9BB8] truncate">
              {report.host || report.sourceKind}
              {report.relayUsed ? ' · Used HLS Relay' : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss health report"
          className="p-1.5 rounded-md text-[#8A9BB8] hover:text-[#E6F1FF] hover:bg-[#151B2B]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wider text-[#8A9BB8]">Stall Time</p>
          <p className={`font-mono-tabular text-xs font-bold mt-0.5 ${report.totalStallMs > 2000 ? 'text-[#FFC857]' : 'text-[#E6F1FF]'}`}>
            {formatStallTime(report.totalStallMs)} ({report.stallCount})
          </p>
        </div>
        <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wider text-[#8A9BB8]">Avg Speed</p>
          <p className="font-mono-tabular text-xs font-bold text-[#E6F1FF] mt-0.5">
            {report.avgSpeed.toFixed(2)}x
          </p>
        </div>
        <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wider text-[#8A9BB8]">Lowest Speed</p>
          <p className="font-mono-tabular text-xs font-bold text-[#E6F1FF] mt-0.5">
            {report.minSpeed.toFixed(2)}x
          </p>
        </div>
        <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wider text-[#8A9BB8]">Quality Switches</p>
          <p className="font-mono-tabular text-xs font-bold text-[#E6F1FF] mt-0.5">
            {report.qualitySwitches}
          </p>
        </div>
        <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2 col-span-2 sm:col-span-1">
          <p className="text-[10px] uppercase tracking-wider text-[#8A9BB8]">Throughput</p>
          <p className="font-mono-tabular text-xs font-bold text-[#00F0FF] mt-0.5">
            {formatMbps(report.avgBitrateBps)}
          </p>
        </div>
      </div>

      {report.recoverySteps.length > 0 && (
        <div className="flex items-start gap-2 text-[11px] text-[#C7D4EA] bg-[#151B2B] border border-[#293858] rounded-lg px-3 py-2">
          <Activity className="w-3.5 h-3.5 text-[#FFC857] shrink-0 mt-0.5" />
          <span className="break-words">
            Recovery steps: {report.recoverySteps.join(' → ')}
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1 border-t border-[#1E2A42]">
        <p className="text-xs text-[#C7D4EA] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
          <span>{report.recommendationReason}</span>
        </p>
        {needsChange && (
          <button
            type="button"
            onClick={() => onApplyPreset(report.recommendedPresetId)}
            className="min-h-[36px] inline-flex items-center justify-center rounded-lg bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0"
          >
            Apply {getPresetLabel(report.recommendedPresetId)}
          </button>
        )}
      </div>
    </section>
  );
};
