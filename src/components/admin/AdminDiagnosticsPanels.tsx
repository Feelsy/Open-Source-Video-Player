import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bug,
  Check,
  ChevronDown,
  ChevronUp,
  Gauge,
  Radio,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { AdminDiagnosticsSnapshot, StaffRole, TrackedFeatureKey } from '../../types';
import { canEditFlags } from '../../utils/adminService';

interface AdminDiagnosticsPanelsProps {
  diagnostics: AdminDiagnosticsSnapshot | null;
  actorRole: StaffRole;
  onAckAlert: (id: string) => void;
  onAckAllAlerts: () => void;
  onClearCrashes: () => void;
}

const FEATURE_LABELS: Record<TrackedFeatureKey, string> = {
  cloud_sync: 'Cloud Sync',
  offline_download: 'Offline Download',
  share_code: 'Share Code Creation',
  transcript_generation: 'Transcript Generation',
  casting: 'Casting / TV Handoff',
};

function formatDurationMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

export const AdminDiagnosticsPanels: React.FC<AdminDiagnosticsPanelsProps> = ({
  diagnostics,
  actorRole,
  onAckAlert,
  onAckAllAlerts,
  onClearCrashes,
}) => {
  const [routeWindow, setRouteWindow] = useState<'1h' | '24h'>('1h');
  const [expandedCrash, setExpandedCrash] = useState<string | null>(null);
  const canClear = canEditFlags(actorRole);

  if (!diagnostics) return null;

  const routes = routeWindow === '1h' ? diagnostics.routes1h : diagnostics.routes24h;
  const unackAlerts = diagnostics.alerts.filter((a) => !a.acknowledgedAt);

  return (
    <div className="space-y-6">
      {/* 1. 1-Minute Self-Check Timeline & Alert History */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Activity className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display text-base font-bold text-[#E6F1FF]">
                Background Self-Check &amp; Alerts
              </h3>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Runs every 60 seconds automatically · {diagnostics.healthHistory.length} recent samples
              </p>
            </div>
          </div>
          {unackAlerts.length > 0 && (
            <button
              type="button"
              onClick={onAckAllAlerts}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[#293858] bg-[#151B2B] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
              Acknowledge all ({unackAlerts.length})
            </button>
          )}
        </div>

        {/* Memory & status sparkline */}
        {diagnostics.healthHistory.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-end gap-1 h-16 px-1 rounded-lg bg-[#070910] border border-[#23304C] overflow-hidden">
              {diagnostics.healthHistory.slice(-60).map((sample) => {
                const heightPct = Math.max(12, Math.min(100, sample.memoryPct));
                const barColor =
                  sample.status === 'degraded'
                    ? 'bg-[#FF6B9A]'
                    : sample.memoryPct >= 85
                      ? 'bg-[#FCEE0A]'
                      : 'bg-[#00FF88]/80';
                return (
                  <span
                    key={sample.checkedAt}
                    title={`${new Date(sample.checkedAt).toLocaleTimeString()} · ${sample.status} · Mem ${sample.memoryPct}% · Jobs ${sample.activeJobs}/${sample.maxJobs}${sample.diskFreePct !== null ? ` · Disk ${sample.diskFreePct}% free` : ''}`}
                    className={`flex-1 min-w-[3px] rounded-t-sm ${barColor}`}
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
            <p className="text-[11px] font-mono-tabular text-[#8A9BB8]">
              Last check: {new Date(diagnostics.healthHistory[diagnostics.healthHistory.length - 1].checkedAt).toLocaleTimeString()} ·
              Mem {diagnostics.healthHistory[diagnostics.healthHistory.length - 1].memoryPct}% ·
              {diagnostics.healthHistory[diagnostics.healthHistory.length - 1].diskFreePct !== null
                ? ` Disk ${diagnostics.healthHistory[diagnostics.healthHistory.length - 1].diskFreePct}% free`
                : ' Disk stats unavailable'}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[#8A9BB8]">Waiting for first background self-check sample.</p>
        )}

        {/* Alert history log */}
        {diagnostics.alerts.length === 0 ? (
          <p className="text-xs text-[#8A9BB8] border-t border-[#1A243B] pt-3">
            No degraded transitions or threshold alerts recorded.
          </p>
        ) : (
          <ul className="divide-y divide-[#1A243B] border-t border-[#1A243B]">
            {diagnostics.alerts.slice(0, 10).map((alert) => (
              <li
                key={alert.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold text-[#E6F1FF]">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        alert.severity === 'critical' ? 'text-[#FF6B9A]' : 'text-[#FCEE0A]'
                      }`}
                    />
                    <span className={alert.acknowledgedAt ? 'opacity-60' : ''}>{alert.title}</span>
                  </p>
                  <p className="text-[11px] text-[#8A9BB8] mt-0.5 pl-5">
                    {alert.detail} ·{' '}
                    <span className="font-mono-tabular">
                      {new Date(alert.createdAt).toLocaleString()}
                    </span>
                    {alert.acknowledgedBy ? ` · Acked by ${alert.acknowledgedBy}` : ''}
                  </p>
                </div>
                {!alert.acknowledgedAt && (
                  <button
                    type="button"
                    onClick={() => onAckAlert(alert.id)}
                    className="min-h-[30px] px-2.5 rounded-md border border-[#293858] bg-[#151B2B] text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                  >
                    Acknowledge
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. Worst Routes (1h / 24h) */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#E6F1FF]">
              Worst Routes (Errors &amp; Slow Requests)
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Slow threshold: 1,500 ms · Ranked by 5xx errors, slow count, and p95 latency
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
            {(['1h', '24h'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setRouteWindow(w)}
                className={`min-h-[30px] px-3 rounded-md text-xs font-mono-tabular font-semibold transition ${
                  routeWindow === w
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Last {w}
              </button>
            ))}
          </div>
        </div>

        {routes.length === 0 ? (
          <p className="text-xs text-[#8A9BB8]">No API route samples recorded in this window yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                  <th className="py-2 pr-3">Route</th>
                  <th className="py-2 px-3 text-right">Reqs</th>
                  <th className="py-2 px-3 text-right">5xx</th>
                  <th className="py-2 px-3 text-right">Slow</th>
                  <th className="py-2 px-3 text-right">Avg</th>
                  <th className="py-2 pl-3 text-right">p95</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A243B] text-xs font-mono-tabular">
                {routes.map((row) => (
                  <tr key={`${row.method}-${row.route}`} className="h-[36px]">
                    <td className="py-2 pr-3 text-[#E6F1FF] max-w-[260px] truncate">
                      <span className="text-[#00F0FF] mr-1.5">{row.method}</span>
                      {row.route}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">{row.requests}</td>
                    <td className={`py-2 px-3 text-right font-semibold ${row.errors5xx > 0 ? 'text-[#FF6B9A]' : 'text-[#8A9BB8]'}`}>
                      {row.errors5xx}
                    </td>
                    <td className={`py-2 px-3 text-right font-semibold ${row.slowCount > 0 ? 'text-[#FCEE0A]' : 'text-[#8A9BB8]'}`}>
                      {row.slowCount}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">{row.avgMs} ms</td>
                    <td className="py-2 pl-3 text-right text-[#E6F1FF]">{row.p95Ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Grouped Crash Reports */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Bug className="w-5 h-5 text-[#FF6B9A] shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display text-base font-bold text-[#E6F1FF]">
                Grouped Crash Reports ({diagnostics.crashes.length})
              </h3>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Equal faults collapse into one row · URLs, queries, titles, and emails scrubbed
              </p>
            </div>
          </div>
          {canClear && diagnostics.crashes.length > 0 && (
            <button
              type="button"
              onClick={onClearCrashes}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[#293858] bg-[#151B2B] px-3 text-xs font-semibold text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF6B9A]/50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear reports
            </button>
          )}
        </div>

        {diagnostics.crashes.length === 0 ? (
          <p className="text-xs text-[#8A9BB8]">No client crashes reported.</p>
        ) : (
          <ul className="divide-y divide-[#1A243B]">
            {diagnostics.crashes.map((c) => {
              const isOpen = expandedCrash === c.fingerprint;
              return (
                <li key={c.fingerprint} className="py-3 space-y-2">
                  <button
                    type="button"
                    onClick={() => setExpandedCrash(isOpen ? null : c.fingerprint)}
                    className="w-full text-left flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF] break-words">
                        {c.errorText}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                        v{c.appVersion} · {c.screen} · {c.source} · Last{' '}
                        {new Date(c.lastSeenAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded-md bg-[#FF6B9A]/15 border border-[#FF6B9A]/40 px-2 py-0.5 font-mono-tabular text-xs font-bold text-[#FF6B9A]">
                        {c.count}×
                      </span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#8A9BB8]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#8A9BB8]" />
                      )}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-3">
                      {c.cleanedStack && (
                        <div>
                          <p className="text-[11px] font-semibold text-[#8A9BB8] mb-1">
                            Cleaned Stack
                          </p>
                          <pre className="text-[11px] font-mono-tabular text-[#C7D4EA] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                            {c.cleanedStack}
                          </pre>
                        </div>
                      )}
                      <div>
                        <p className="text-[11px] font-semibold text-[#8A9BB8] mb-1">
                          Scrubbed Event Trail ({c.trail.length}/30)
                        </p>
                        {c.trail.length === 0 ? (
                          <p className="text-[11px] text-[#8A9BB8]">No trail attached.</p>
                        ) : (
                          <ul className="space-y-0.5 text-[11px] font-mono-tabular text-[#C7D4EA] max-h-44 overflow-y-auto">
                            {c.trail.map((ev, idx) => (
                              <li key={`${ev.ts}-${idx}`}>
                                {new Date(ev.ts).toTimeString().slice(0, 8)} [{ev.category}] {ev.message}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 4. Feature Success Rates */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-3">
        <h3 className="font-display text-base font-bold text-[#E6F1FF]">
          Feature Success Rates
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[560px]">
            <thead>
              <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                <th className="py-2 pr-3">Feature</th>
                <th className="py-2 px-3 text-right">Tries</th>
                <th className="py-2 px-3 text-right">Failures</th>
                <th className="py-2 px-3 text-right">Success</th>
                <th className="py-2 pl-3">Last Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A243B] text-xs">
              {diagnostics.features.map((f) => {
                const rate = f.tries > 0 ? Math.round(((f.tries - f.failures) / f.tries) * 100) : null;
                return (
                  <tr key={f.feature} className="h-[38px]">
                    <td className="py-2 pr-3 font-semibold text-[#E6F1FF]">
                      {FEATURE_LABELS[f.feature] || f.feature}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-tabular text-[#8A9BB8]">{f.tries}</td>
                    <td className={`py-2 px-3 text-right font-mono-tabular font-semibold ${f.failures > 0 ? 'text-[#FF6B9A]' : 'text-[#8A9BB8]'}`}>
                      {f.failures}
                    </td>
                    <td className={`py-2 px-3 text-right font-mono-tabular font-semibold ${rate === null ? 'text-[#8A9BB8]' : rate >= 90 ? 'text-[#00FF88]' : rate >= 70 ? 'text-[#FCEE0A]' : 'text-[#FF6B9A]'}`}>
                      {rate === null ? '—' : `${rate}%`}
                    </td>
                    <td className="py-2 pl-3 text-[#8A9BB8] max-w-[260px] truncate">
                      {f.lastError || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Stream Reliability (Host x Mode) */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <Radio className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-base font-bold text-[#E6F1FF]">
              Stream Reliability by Host &amp; Mode
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Tracks direct, proxy, relay, and embed starts, first frames, stalls, and fatal errors
            </p>
          </div>
        </div>
        {diagnostics.streams.length === 0 ? (
          <p className="text-xs text-[#8A9BB8]">No stream playback events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[580px]">
              <thead>
                <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                  <th className="py-2 pr-3">Host</th>
                  <th className="py-2 px-3">Mode</th>
                  <th className="py-2 px-3 text-right">Starts</th>
                  <th className="py-2 px-3 text-right">1st Frame</th>
                  <th className="py-2 px-3 text-right">Stalls</th>
                  <th className="py-2 pl-3 text-right">Fatal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A243B] text-xs font-mono-tabular">
                {diagnostics.streams.map((s) => (
                  <tr key={`${s.host}-${s.mode}`} className="h-[36px]">
                    <td className="py-2 pr-3 text-[#E6F1FF] truncate max-w-[200px]">{s.host}</td>
                    <td className="py-2 px-3 uppercase text-[#00F0FF]">{s.mode}</td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">{s.starts}</td>
                    <td className="py-2 px-3 text-right text-[#00FF88]">{s.firstFrames}</td>
                    <td className={`py-2 px-3 text-right ${s.stalls > 0 ? 'text-[#FCEE0A]' : 'text-[#8A9BB8]'}`}>
                      {s.stalls}
                    </td>
                    <td className={`py-2 pl-3 text-right font-semibold ${s.fatalErrors > 0 ? 'text-[#FF6B9A]' : 'text-[#8A9BB8]'}`}>
                      {s.fatalErrors}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 6. Performance Watch (p75) */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <Gauge className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-base font-bold text-[#E6F1FF]">
              Performance Watch (75th Percentile)
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Grouped by screen and device class · Long tasks count tasks over 50 ms
            </p>
          </div>
        </div>
        {diagnostics.perf.length === 0 ? (
          <p className="text-xs text-[#8A9BB8]">No user-side speed samples recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                  <th className="py-2 pr-3">Screen</th>
                  <th className="py-2 px-3">Device</th>
                  <th className="py-2 px-3 text-right">Load</th>
                  <th className="py-2 px-3 text-right">Input Delay</th>
                  <th className="py-2 px-3 text-right">CLS</th>
                  <th className="py-2 px-3 text-right">Long Tasks</th>
                  <th className="py-2 pl-3 text-right">1st Frame</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A243B] text-xs font-mono-tabular">
                {diagnostics.perf.map((p) => (
                  <tr key={`${p.screen}-${p.deviceType}`} className="h-[36px]">
                    <td className="py-2 pr-3 text-[#E6F1FF]">{p.screen}</td>
                    <td className="py-2 px-3 capitalize text-[#8A9BB8]">{p.deviceType}</td>
                    <td className="py-2 px-3 text-right text-[#E6F1FF]">
                      {p.pageLoadP75Ms !== null ? `${p.pageLoadP75Ms} ms` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">
                      {p.inputDelayP75Ms !== null ? `${p.inputDelayP75Ms} ms` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">
                      {p.clsP75 !== null ? p.clsP75.toFixed(3) : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8A9BB8]">
                      {p.longTaskP75 !== null ? p.longTaskP75 : '—'}
                    </td>
                    <td className="py-2 pl-3 text-right text-[#00F0FF]">
                      {p.ttffP75Ms !== null ? `${p.ttffP75Ms} ms` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 7. Connection Outage Log */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 space-y-3">
        <div className="flex items-start gap-2.5">
          <WifiOff className="w-5 h-5 text-[#FCEE0A] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-base font-bold text-[#E6F1FF]">
              Connection Outage Log
            </h3>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Client-observed offline and slow endpoint windows
            </p>
          </div>
        </div>
        {diagnostics.outages.length === 0 ? (
          <p className="text-xs text-[#8A9BB8]">No outages or slow windows logged.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[520px]">
              <thead>
                <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                  <th className="py-2 pr-3">Endpoint</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Started</th>
                  <th className="py-2 px-3 text-right">Duration</th>
                  <th className="py-2 pl-3 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A243B] text-xs font-mono-tabular">
                {diagnostics.outages.map((o) => (
                  <tr key={o.id} className="h-[36px]">
                    <td className="py-2 pr-3 capitalize text-[#E6F1FF]">{o.endpoint}</td>
                    <td className={`py-2 px-3 uppercase font-semibold ${o.status === 'offline' ? 'text-[#FF6B9A]' : 'text-[#FCEE0A]'}`}>
                      {o.status}
                    </td>
                    <td className="py-2 px-3 text-[#8A9BB8]">
                      {new Date(o.startedAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right text-[#E6F1FF]">
                      {formatDurationMs(o.durationMs)}
                    </td>
                    <td className="py-2 pl-3 text-right text-[#8A9BB8]">
                      {o.latencyMs !== null ? `${o.latencyMs} ms` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
