import React from 'react';
import { CheckCircle2, Cpu, HardDrive, RefreshCw, Server, TriangleAlert } from 'lucide-react';
import { AdminDiagnosticsSnapshot, AdminServerHealthSnapshot, StaffRole } from '../../types';
import { canEditFlags } from '../../utils/adminService';
import { ActionableErrorBanner, EmptyStateCard } from '../StateViews';
import { AdminDiagnosticsPanels } from './AdminDiagnosticsPanels';

interface AdminHealthSectionProps {
  health: AdminServerHealthSnapshot | null;
  diagnostics?: AdminDiagnosticsSnapshot | null;
  loading: boolean;
  reprobing: boolean;
  errorMsg: string;
  actorRole: StaffRole;
  onRefresh: () => void;
  onReprobe: () => void;
  onAckAlert?: (id: string) => void;
  onAckAllAlerts?: () => void;
  onClearCrashes?: () => void;
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${s}s`;
  if (mins > 0) return `${mins}m ${s}s`;
  return `${s}s`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AdminHealthSection: React.FC<AdminHealthSectionProps> = ({
  health,
  diagnostics = null,
  loading,
  reprobing,
  errorMsg,
  actorRole,
  onRefresh,
  onReprobe,
  onAckAlert,
  onAckAllAlerts,
  onClearCrashes,
}) => {
  const allowReprobe = canEditFlags(actorRole);

  if (errorMsg) {
    return (
      <ActionableErrorBanner
        error={errorMsg}
        title="Unable to load server health"
        hint="Verify you are signed in with an authorized account and the backend server is responding."
        actions={[{ label: 'Retry', onClick: onRefresh, variant: 'primary' }]}
      />
    );
  }

  if (loading && !health) {
    return (
      <div className="space-y-4" role="status" aria-busy="true" aria-label="Loading server health">
        <div className="vx-skeleton h-36 rounded-xl border border-[#22304A]/65" />
        <div className="vx-skeleton h-44 rounded-xl border border-[#22304A]/65" />
      </div>
    );
  }

  if (!health) {
    return (
      <EmptyStateCard
        visual="rules"
        title="No health snapshot loaded"
        description="Run a live check to inspect server memory, uptime, FFmpeg encoders, and active media jobs."
        actions={[{ label: 'Check Server Health', onClick: onRefresh, variant: 'primary' }]}
      />
    );
  }

  const memPct =
    health.memory.totalBytes > 0
      ? Math.min(100, Math.round((health.memory.usedBytes / health.memory.totalBytes) * 100))
      : 0;
  const encoderList: Array<{ label: string; available: boolean }> = [
    { label: 'FFmpeg Binary', available: health.media.ffmpegAvailable },
    { label: 'FFprobe Binary', available: health.media.ffprobeAvailable },
    { label: 'H.264 Encoder', available: health.media.encoders.h264 },
    { label: 'VP9 Encoder', available: health.media.encoders.vp9 },
    { label: 'AAC Audio', available: health.media.encoders.aac },
    { label: 'Opus Audio', available: health.media.encoders.opus },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Server className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
                Server Runtime &amp; Capacity
              </h2>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-0.5">
                {health.platform} · Node {health.nodeVersion} · Checked{' '}
                <span className="font-mono-tabular">
                  {new Date(health.checkedAt).toLocaleTimeString()}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="rounded-lg min-h-[38px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {allowReprobe && (
              <button
                type="button"
                onClick={onReprobe}
                disabled={reprobing}
                className="rounded-lg min-h-[38px] inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Cpu className="w-3.5 h-3.5" />
                {reprobing ? 'Probing...' : 'Re-Probe Encoders'}
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-[#1A243B] pt-4">
          <div>
            <p className="text-xs text-[#8A9BB8]">Backend Status</p>
            <p
              className={`mt-1 inline-flex items-center gap-1.5 font-display text-base font-bold ${
                health.status === 'healthy' ? 'text-[#00FF88]' : 'text-[#FCEE0A]'
              }`}
            >
              {health.status === 'healthy' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <TriangleAlert className="w-4 h-4" />
              )}
              {health.status === 'healthy' ? 'Healthy' : 'Degraded'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8A9BB8]">Process Uptime</p>
            <p className="mt-1 font-mono-tabular text-base font-bold text-[#E6F1FF]">
              {formatUptime(health.uptimeSec)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8A9BB8]">CPU Cores &amp; Load (1m / 5m / 15m)</p>
            <p className="mt-1 font-mono-tabular text-base font-bold text-[#00F0FF]">
              {health.cpuCount} · {health.loadAvg.map((v) => v.toFixed(2)).join(' / ')}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8A9BB8]">Active Share Links</p>
            <p className="mt-1 font-mono-tabular text-base font-bold text-[#E6F1FF]">
              {health.shares.activeCount} / {health.shares.maxCapacity}
            </p>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-[#1A243B]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#E6F1FF]">
              <HardDrive className="w-3.5 h-3.5 text-[#00F0FF]" />
              OS Memory Utilization
            </span>
            <span className="font-mono-tabular text-[#8A9BB8]">
              {formatBytes(health.memory.usedBytes)} / {formatBytes(health.memory.totalBytes)} ({memPct}%)
              {' · '}RSS {formatBytes(health.memory.rssBytes)}
              {' · '}Heap {formatBytes(health.memory.heapUsedBytes)}
            </span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-[#070910] border border-[#23304C] overflow-hidden">
            <div
              className="h-full bg-[#00F0FF] transition-transform origin-left duration-200"
              style={{ transform: `scaleX(${memPct / 100})` }}
            />
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#E6F1FF]">
              Media Encoders &amp; Processing Queue
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Max upload ceiling {formatBytes(health.media.maxInputBytes)} · Concurrency cap{' '}
              <span className="font-mono-tabular">{health.media.maxConcurrentJobs}</span> jobs
            </p>
          </div>
          <span className="font-mono-tabular text-xs font-semibold text-[#FCEE0A]">
            {health.media.activeJobs} / {health.media.maxConcurrentJobs} running
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-3 border-t border-[#1A243B] pt-4">
          {encoderList.map((enc) => (
            <div key={enc.label} className="min-w-0">
              <p className="text-xs text-[#8A9BB8] truncate">{enc.label}</p>
              <p
                className={`mt-1 text-xs font-semibold ${
                  enc.available ? 'text-[#00FF88]' : 'text-[#FF6B9A]'
                }`}
              >
                {enc.available ? 'Available' : 'Missing'}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-5 pt-4 border-t border-[#1A243B]">
          <h4 className="font-display text-sm font-bold text-[#E6F1FF]">Recent Media Jobs</h4>
          {health.media.recentJobs.length === 0 ? (
            <p className="mt-2 text-xs text-[#8A9BB8]">
              No probe or clip encode jobs have executed since the server last started.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[580px]">
                <thead>
                  <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 px-3">Target</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Duration</th>
                    <th className="py-2 pl-3 text-right">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A243B] text-xs">
                  {health.media.recentJobs.map((job) => (
                    <tr key={job.id} className="h-[38px]">
                      <td className="py-2 pr-3 font-mono-tabular uppercase text-[#00F0FF]">
                        {job.kind}
                      </td>
                      <td className="py-2 px-3 text-[#E6F1FF] max-w-[260px] truncate">
                        {job.detail}
                      </td>
                      <td
                        className={`py-2 px-3 font-semibold capitalize ${
                          job.status === 'completed'
                            ? 'text-[#00FF88]'
                            : job.status === 'failed'
                              ? 'text-[#FF6B9A]'
                              : 'text-[#FCEE0A]'
                        }`}
                      >
                        {job.status}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-tabular text-[#8A9BB8]">
                        {typeof job.durationMs === 'number' ? `${job.durationMs} ms` : '—'}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono-tabular text-[#8A9BB8]">
                        {new Date(job.startedAt).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <AdminDiagnosticsPanels
        diagnostics={diagnostics}
        actorRole={actorRole}
        onAckAlert={(id) => onAckAlert?.(id)}
        onAckAllAlerts={() => onAckAllAlerts?.()}
        onClearCrashes={() => onClearCrashes?.()}
      />
    </div>
  );
};
