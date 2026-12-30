import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Sparkles, Trash2 } from 'lucide-react';
import { BufferingPresetId, PlaybackHealthReport } from '../types';
import {
  clearPlaybackHealthReports,
  getPresetLabel,
  loadPlaybackHealthReports,
} from '../utils/playbackHealth';

interface PlaybackHealthHistorySectionProps {
  currentPresetId: BufferingPresetId;
  onApplyPreset: (presetId: BufferingPresetId) => void;
}

function formatStall(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const PlaybackHealthHistorySection: React.FC<PlaybackHealthHistorySectionProps> = ({
  currentPresetId,
  onApplyPreset,
}) => {
  const [reports, setReports] = useState<PlaybackHealthReport[]>(loadPlaybackHealthReports);

  useEffect(() => {
    const sync = () => setReports(loadPlaybackHealthReports());
    window.addEventListener('velox:health-reports-updated', sync);
    window.addEventListener('velox:session-reset', sync);
    return () => {
      window.removeEventListener('velox:health-reports-updated', sync);
      window.removeEventListener('velox:session-reset', sync);
    };
  }, []);

  return (
    <div className="space-y-3 pt-4 border-t border-[#1E2A42]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-xs sm:text-sm font-bold text-[#E6F1FF] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#00F0FF] shrink-0" />
            Playback Health History
          </h4>
          <p className="text-[11px] text-[#8A9BB8] mt-0.5">
            Recent session stall times, speeds, quality switches, and recommended buffering presets. Stored locally in this browser.
          </p>
        </div>
        {reports.length > 0 && (
          <button
            type="button"
            onClick={() => clearPlaybackHealthReports()}
            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#C7D4EA] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/50 transition whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Reports
          </button>
        )}
      </div>

      {reports.length === 0 ? (
        <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5 text-xs text-[#8A9BB8]">
          No playback health reports yet. Finish a video session or play through a stream to see stall stats and preset suggestions here.
        </div>
      ) : (
        <ul className="max-h-72 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
          {reports.map((report) => {
            const hasStalls = report.stallCount > 0 || report.recoverySteps.length > 0;
            const canApply = report.recommendedPresetId !== currentPresetId;
            return (
              <li key={report.id} className="p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {hasStalls ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#FFC857] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#E6F1FF] truncate">
                        {report.title}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#8A9BB8] truncate">
                        {report.host || report.sourceKind}
                        {` · ${new Date(report.endedAt).toLocaleDateString()} ${new Date(
                          report.endedAt
                        ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
                        {report.relayUsed ? ' · Relay' : ''}
                      </p>
                    </div>
                  </div>
                  {canApply && (
                    <button
                      type="button"
                      onClick={() => onApplyPreset(report.recommendedPresetId)}
                      className="min-h-[32px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF]/12 border border-[#00F0FF]/45 px-2.5 text-[11px] font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 transition whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3 h-3" />
                      Use {getPresetLabel(report.recommendedPresetId)}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[#C7D4EA]">
                  <span>
                    Stalls: <strong className={report.stallCount > 0 ? 'text-[#FFC857]' : 'text-[#E6F1FF]'}>{formatStall(report.totalStallMs)} ({report.stallCount})</strong>
                  </span>
                  <span>
                    Avg: <strong className="text-[#E6F1FF]">{report.avgSpeed.toFixed(2)}x</strong>
                  </span>
                  <span>
                    Min: <strong className="text-[#E6F1FF]">{report.minSpeed.toFixed(2)}x</strong>
                  </span>
                  <span>
                    Switches: <strong className="text-[#E6F1FF]">{report.qualitySwitches}</strong>
                  </span>
                  {report.avgBitrateBps > 0 && (
                    <span className="text-[#00F0FF]">
                      {(report.avgBitrateBps / 1_000_000).toFixed(1)} Mbps
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-[#8A9BB8]">{report.recommendationReason}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
