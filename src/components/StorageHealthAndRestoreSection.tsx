import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  MAX_RESTORE_POINTS,
  RestorePointMeta,
  createRestorePoint,
  deleteRestorePoint,
  listRestorePoints,
  restoreFromPoint,
} from '../utils/restorePoints';
import { subscribeStorageFailures } from '../utils/reliabilityLog';
import {
  StorageHealthReport,
  inspectStorageHealth,
  repairStorageKeys,
} from '../utils/storageHealth';
import { getStorageGuardSnapshot } from '../utils/storageGuard';
import { CollapsibleSection } from './CollapsibleSection';
import { notifyToast } from './ToastProvider';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}

export const StorageHealthAndRestoreSection: React.FC<{
  onSnapshotRestored?: () => void;
}> = ({ onSnapshotRestored }) => {
  const [health, setHealth] = useState<StorageHealthReport | null>(null);
  const [points, setPoints] = useState<RestorePointMeta[]>([]);
  const [checking, setChecking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingPoint, setSavingPoint] = useState(false);

  const refreshAll = useCallback(async () => {
    setChecking(true);
    try {
      const [report, list] = await Promise.all([
        inspectStorageHealth(),
        listRestorePoints(),
      ]);
      setHealth(report);
      setPoints(list);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const unsubFailures = subscribeStorageFailures(() => {
      void refreshAll();
    });
    const handlePointsChange = () => {
      void listRestorePoints().then(setPoints);
    };
    window.addEventListener('velox:restore-points-change', handlePointsChange);
    return () => {
      unsubFailures();
      window.removeEventListener('velox:restore-points-change', handlePointsChange);
    };
  }, [refreshAll]);

  const handleRepair = async () => {
    const result = repairStorageKeys();
    if (result.failedCount > 0) {
      notifyToast({
        kind: 'error',
        title: 'Some storage keys could not be saved',
        description: `${result.failedCount} failed. Free browser space and try again.`,
      });
    } else if (result.repairedCount > 0) {
      notifyToast({
        kind: 'success',
        title: `Repaired ${result.repairedCount} storage key${result.repairedCount === 1 ? '' : 's'}`,
        description: 'Missing or invalid entries were restored with safe defaults.',
      });
      onSnapshotRestored?.();
    } else {
      notifyToast({
        kind: 'success',
        title: 'Storage looks healthy',
        description: 'All core settings and library keys are valid.',
      });
    }
    await refreshAll();
  };

  const handleCreatePoint = async () => {
    setSavingPoint(true);
    try {
      const saved = await createRestorePoint('Manual snapshot');
      if (saved) {
        notifyToast({
          kind: 'success',
          title: 'Restore point saved',
          description: `Keeping the latest ${MAX_RESTORE_POINTS} snapshots locally.`,
        });
      }
      await refreshAll();
    } finally {
      setSavingPoint(false);
    }
  };

  const handleRestorePoint = async (point: RestorePointMeta) => {
    setBusyId(point.id);
    try {
      const data = await restoreFromPoint(point.id);
      if (data) {
        notifyToast({
          kind: 'success',
          title: 'Snapshot restored',
          description: `Rolled back to "${point.reason}".`,
        });
        onSnapshotRestored?.();
      } else {
        notifyToast({
          kind: 'error',
          title: 'Could not read that restore point',
        });
      }
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePoint = async (id: string) => {
    setBusyId(id);
    try {
      await deleteRestorePoint(id);
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  };

  const quotaPct =
    health && health.quotaBytes && health.quotaBytes > 0 && health.quotaUsedBytes !== null
      ? Math.min(100, Math.round((health.quotaUsedBytes / health.quotaBytes) * 100))
      : null;

  const hasIssues = Boolean(
    health && (health.issues.length > 0 || health.recentFailures.length > 0)
  );

  return (
    <CollapsibleSection
      id="storage-health-restore"
      icon={<Database className="w-4 h-4 text-[var(--vx-accent)]" />}
      title="Storage Health & Restore Points"
      summary={
        hasIssues
          ? `${(health?.issues.length ?? 0) + (health?.recentFailures.length ?? 0)} alerts`
          : `${points.length}/${MAX_RESTORE_POINTS} snapshots saved`
      }
      storageKey="velox_settings_storage_health_open_v1"
      defaultOpen={hasIssues}
    >
      <div className="space-y-4">
        {/* Usage & Quota Card */}
        <div className="rounded-lg border border-[var(--vx-border)] bg-[var(--vx-surface-deep)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {hasIssues ? (
                <AlertTriangle className="w-4 h-4 text-[var(--vx-status-warn)] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--vx-status-success)] shrink-0" />
              )}
              <span className="text-xs font-semibold text-[var(--vx-text-primary)]">
                {hasIssues ? 'Storage needs attention' : 'Local storage healthy'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={checking}
                onClick={() => void refreshAll()}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] px-2.5 text-xs font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                Re-check
              </button>
              <button
                type="button"
                onClick={() => void handleRepair()}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-md border border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)] px-2.5 text-xs font-semibold text-[var(--vx-accent)] hover:bg-[var(--vx-accent)] hover:text-[var(--vx-accent-contrast)] transition"
              >
                <Wrench className="w-3.5 h-3.5" />
                Repair &amp; Re-save
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface)] p-2.5">
              <p className="text-[var(--vx-text-muted)]">Settings &amp; Queue (localStorage)</p>
              <p className="mt-1 font-mono-tabular font-semibold text-[var(--vx-text-primary)]">
                {health ? `${formatBytes(health.localUsedBytes)} · ${health.localKeyCount} keys` : 'Checking...'}
              </p>
            </div>
            <div className="rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface)] p-2.5">
              <p className="text-[var(--vx-text-muted)]">Total Device Quota Used</p>
              <p className="mt-1 font-mono-tabular font-semibold text-[var(--vx-text-primary)]">
                {health && health.quotaUsedBytes !== null && health.quotaBytes !== null
                  ? `${formatBytes(health.quotaUsedBytes)} / ${formatBytes(health.quotaBytes)} (${quotaPct ?? 0}%)`
                  : 'Browser quota unavailable'}
              </p>
            </div>
          </div>

          {quotaPct !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--vx-surface-raised)]">
              <div
                className={`h-full transition-all ${
                  quotaPct > 85
                    ? 'bg-[var(--vx-status-danger)]'
                    : quotaPct > 65
                      ? 'bg-[var(--vx-status-warn)]'
                      : 'bg-[var(--vx-accent)]'
                }`}
                style={{ width: `${Math.max(2, quotaPct)}%` }}
              />
            </div>
          )}

          {health && health.issues.length > 0 && (
            <div className="rounded-md border border-[var(--vx-status-warn)]/40 bg-[var(--vx-surface)] p-2.5 space-y-1">
              <p className="text-xs font-semibold text-[var(--vx-status-warn)]">
                Missing or corrupted keys detected
              </p>
              <ul className="space-y-0.5 text-xs text-[var(--vx-text-muted)]">
                {health.issues.map((issue) => (
                  <li key={issue.key}>
                    <span className="text-[var(--vx-text-primary)] font-medium">{issue.label}</span>{' '}
                    ({issue.problem})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {health && health.recentFailures.length > 0 && (
            <div className="rounded-md border border-[var(--vx-status-danger)]/45 bg-[var(--vx-surface)] p-2.5 space-y-1">
              <p className="text-xs font-semibold text-[var(--vx-status-danger)]">
                Recent failed saves
              </p>
              <ul className="space-y-1 text-xs text-[var(--vx-text-muted)]">
                {health.recentFailures.slice(-4).reverse().map((fail, idx) => (
                  <li key={`${fail.ts}-${idx}`} className="font-mono-tabular">
                    {new Date(fail.ts).toTimeString().slice(0, 8)} · [{fail.key}] {fail.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(() => {
            const guard = getStorageGuardSnapshot();
            if (guard.evictions.length === 0 && guard.bytesByKey.length === 0) return null;
            return (
              <div className="rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface)] p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p className="font-semibold text-[var(--vx-text-primary)]">
                    Active Save Guard &amp; Cache Breakdown
                  </p>
                  <span className="font-mono-tabular text-[11px] text-[var(--vx-text-muted)]">
                    {guard.failureCount} failed writes · {guard.evictions.length} cache evictions
                  </span>
                </div>
                {guard.bytesByKey.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[var(--vx-text-muted)]">
                    {guard.bytesByKey.slice(0, 6).map((item) => (
                      <div key={item.key} className="flex items-center justify-between gap-2">
                        <span className="truncate">{item.key}</span>
                        <span className="shrink-0 text-[var(--vx-text-primary)]">
                          {formatBytes(item.bytes)}
                          {item.rebuildable ? ' (cache)' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {guard.evictions.length > 0 && (
                  <div className="border-t border-[var(--vx-border)] pt-2 space-y-1">
                    <p className="text-[11px] font-semibold text-[var(--vx-status-warn)]">
                      Recently cleared rebuildable caches
                    </p>
                    <ul className="space-y-0.5 text-[11px] font-mono-tabular text-[var(--vx-text-muted)]">
                      {guard.evictions.slice(0, 5).map((ev, idx) => (
                        <li key={`${ev.ts}-${ev.key}-${idx}`}>
                          {new Date(ev.ts).toTimeString().slice(0, 8)} · {ev.key} ({formatBytes(ev.bytesFreed)}) — {ev.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Automatic Restore Points */}
        <div className="rounded-lg border border-[var(--vx-border)] bg-[var(--vx-surface-deep)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[var(--vx-accent)] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[var(--vx-text-primary)]">
                  Automatic Restore Points
                </p>
                <p className="text-[11px] text-[var(--vx-text-muted)]">
                  Saved automatically before cloud sync, import, or bulk clears (keeps last {MAX_RESTORE_POINTS}).
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingPoint}
              onClick={() => void handleCreatePoint()}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] px-2.5 text-xs font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingPoint ? 'Saving...' : 'Save Snapshot Now'}
            </button>
          </div>

          {points.length === 0 ? (
            <p className="rounded-md border border-dashed border-[var(--vx-border)] p-3 text-center text-xs text-[var(--vx-text-muted)]">
              No restore points saved yet. Velox will create one automatically before your next sync, import, or clear.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--vx-border)] rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface)]">
              {points.map((pt) => (
                <li
                  key={pt.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[var(--vx-text-primary)] truncate">
                      {pt.reason}
                    </p>
                    <p className="text-[11px] font-mono-tabular text-[var(--vx-text-muted)]">
                      {formatShortTime(pt.createdAt)} · {formatBytes(pt.approxBytes)} ·{' '}
                      {pt.counts.queue} queue · {pt.counts.history} history · {pt.counts.presets} presets
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === pt.id}
                      onClick={() => void handleRestorePoint(pt)}
                      className="min-h-[32px] inline-flex items-center gap-1 rounded-md border border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)] px-2.5 text-[11px] font-semibold text-[var(--vx-accent)] hover:bg-[var(--vx-accent)] hover:text-[var(--vx-accent-contrast)] disabled:opacity-50 transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore
                    </button>
                    <button
                      type="button"
                      disabled={busyId === pt.id}
                      onClick={() => void handleDeletePoint(pt.id)}
                      aria-label={`Delete restore point ${pt.reason}`}
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] text-[var(--vx-text-muted)] hover:text-[var(--vx-status-danger)] disabled:opacity-50 transition"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </CollapsibleSection>
  );
};
