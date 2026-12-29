import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Search, Trash2 } from 'lucide-react';
import { AuditLogRecord, AuditModule, StaffRole } from '../../types';
import { buildAuditLogsCsv, ROLE_META } from '../../utils/adminService';
import { EmptyStateCard } from '../StateViews';

interface AdminAuditSectionProps {
  logs: AuditLogRecord[];
  actorRole: StaffRole;
  loading: boolean;
  onDeleteLog: (logId: string) => Promise<void>;
}

const MODULE_FILTERS: Array<{ id: 'all' | AuditModule; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'users', label: 'Users' },
  { id: 'flags', label: 'Flags' },
  { id: 'rules', label: 'Rules' },
  { id: 'extensions', label: 'Extensions' },
  { id: 'server', label: 'Server' },
];

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AdminAuditSection: React.FC<AdminAuditSectionProps> = ({
  logs,
  actorRole,
  loading,
  onDeleteLog,
}) => {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<'all' | AuditModule>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const isOwner = actorRole === 'owner';

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (moduleFilter !== 'all' && entry.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        entry.actorEmail.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.targetLabel.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q)
      );
    });
  }, [logs, search, moduleFilter]);

  const handleExportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`velox-audit-log-${stamp}.csv`, buildAuditLogsCsv(filteredLogs), 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `velox-audit-log-${stamp}.json`,
      JSON.stringify(filteredLogs, null, 2),
      'application/json'
    );
  };

  return (
    <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
            Audit Log &amp; Activity Feed
          </h2>
          <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
            Append-only log of role updates, configuration saves, rule changes, allowlist edits, and server probes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={handleExportCsv}
            className="rounded-lg min-h-[38px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={handleExportJson}
            className="rounded-lg min-h-[38px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter audit logs by module">
          {MODULE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setModuleFilter(f.id)}
              className={`rounded-lg min-h-[34px] px-3 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                moduleFilter === f.id
                  ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[#5B6B88] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, action, target..."
            aria-label="Search audit log"
            className="w-full min-h-[38px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
        </div>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2" role="status" aria-busy="true" aria-label="Loading audit log">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="vx-skeleton h-11 rounded-md border border-[#22304A]/60" />
          ))}
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="mt-5">
          <EmptyStateCard
            visual="history"
            title="No audit entries found"
            description={
              logs.length === 0
                ? 'Administrative changes will be recorded automatically here once edits are saved.'
                : 'Adjust your search query or module filter to view older entries.'
            }
          />
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                <th className="py-2.5 pr-2 w-8" aria-label="Expand diff" />
                <th className="py-2.5 pr-3">Timestamp</th>
                <th className="py-2.5 px-3">Actor</th>
                <th className="py-2.5 px-3">Module</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Summary</th>
                {isOwner && <th className="py-2.5 pl-3 text-right">Purge</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A243B] text-xs">
              {filteredLogs.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const hasDiff =
                  Object.keys(entry.beforeSnapshot).length > 0 ||
                  Object.keys(entry.afterSnapshot).length > 0;

                return (
                  <React.Fragment key={entry.id}>
                    <tr className="h-[44px] hover:bg-[#151B2B]/40">
                      <td className="py-2 pr-2">
                        {hasDiff ? (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                            aria-label="Toggle change snapshot"
                            className="p-1 text-[#8A9BB8] hover:text-[#00F0FF]"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 font-mono-tabular text-[#8A9BB8] whitespace-nowrap">
                        {new Date(entry.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-2 px-3">
                        <p className="font-semibold text-[#E6F1FF] truncate max-w-[180px]">
                          {entry.actorEmail}
                        </p>
                        <p className={`text-xs ${ROLE_META[entry.actorRole].colorClass}`}>
                          {ROLE_META[entry.actorRole].label}
                        </p>
                      </td>
                      <td className="py-2 px-3 capitalize text-[#8A9BB8]">{entry.module}</td>
                      <td className="py-2 px-3 font-mono-tabular text-[#00F0FF] whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td className="py-2 px-3 text-[#E6F1FF] max-w-[260px] truncate">
                        {entry.summary}
                      </td>
                      {isOwner && (
                        <td className="py-2 pl-3 text-right">
                          {confirmDeleteId === entry.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  void onDeleteLog(entry.id);
                                }}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#FF2A6D]/15 border border-[#FF2A6D]/50 text-[#FF6B9A] hover:bg-[#FF2A6D]/25 whitespace-nowrap"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-xs text-[#8A9BB8] hover:text-[#E6F1FF]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(entry.id)}
                              aria-label="Delete audit entry"
                              className="p-1.5 rounded-lg border border-[#23304C] text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                    {isExpanded && hasDiff && (
                      <tr className="bg-[#070910]/80">
                        <td colSpan={isOwner ? 7 : 6} className="px-4 py-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                            <div>
                              <p className="font-semibold text-[#8A9BB8] mb-1">Before Snapshot</p>
                              <pre className="p-2.5 rounded-md bg-[#0D111C] border border-[#23304C] font-mono-tabular text-[#8A9BB8] overflow-x-auto">
                                {JSON.stringify(entry.beforeSnapshot, null, 2)}
                              </pre>
                            </div>
                            <div>
                              <p className="font-semibold text-[#00FF88] mb-1">After Snapshot</p>
                              <pre className="p-2.5 rounded-md bg-[#0D111C] border border-[#23304C] font-mono-tabular text-[#E6F1FF] overflow-x-auto">
                                {JSON.stringify(entry.afterSnapshot, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
