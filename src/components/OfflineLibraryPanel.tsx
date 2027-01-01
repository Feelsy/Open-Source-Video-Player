import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileVideo,
  HardDriveDownload,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCw,
  SkipForward,
  Trash2,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import { OfflineVideoRecord } from '../types';
import { formatClockSec } from '../utils/appWatchHistory';
import { getOfflineVideoBlob, triggerDeviceFileDownload, suggestDownloadFilename } from '../utils/offlineVault';
import {
  getVaultLockState,
  lockVaultNow,
  unlockVaultWithPassphrase,
  VaultLockState,
} from '../utils/vaultCrypto';
import {
  deleteDownloadJob,
  listDownloadJobs,
  pauseDownloadJob,
  ResumableDownloadJob,
  subscribeDownloadJobs,
} from '../utils/resumableDownload';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';
import {
  compareListItems,
  ListFilterToolbar,
  ListSortDirection,
  ListSortField,
} from './ListFilterToolbar';
import {
  copyTextWithFallback,
  RowContextMenu,
  RowContextMenuState,
  useLongPressMenu,
} from './RowContextMenu';
import { notifyToast } from './ToastProvider';

type OfflineTypeFilter = 'all' | 'file' | 'url' | 'hls';

const OFFLINE_TYPE_OPTIONS: Array<{ id: OfflineTypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'file', label: 'Local' },
  { id: 'url', label: 'Direct URL' },
  { id: 'hls', label: 'HLS' },
];

function offlineSiteOf(rec: OfflineVideoRecord): string {
  if (rec.sourceUrl) {
    try {
      return new URL(rec.sourceUrl).hostname.replace(/^www\./, '');
    } catch {
      return rec.sourceKind;
    }
  }
  return 'Local device';
}

interface OfflineLibraryPanelProps {
  records: OfflineVideoRecord[];
  offlineQueue: string[];
  activeOfflineId: string | null;
  autoAdvanceOffline: boolean;
  animatedThumbnails: boolean;
  canSaveActiveSource: boolean;
  isActiveEmbed: boolean;
  isDownloading: boolean;
  downloadProgressPct: number | null;
  downloadReceivedMb: number;
  downloadError: string;
  onSaveActiveOffline: () => void;
  onDownloadActiveToDevice: () => void;
  onImportLocalToOffline: (file: File) => void;
  onPlayOfflineVideo: (record: OfflineVideoRecord, resume: boolean) => void;
  onPlayOfflineNext?: (record: OfflineVideoRecord) => void;
  onPlayOfflineQueue: () => void;
  onAddToOfflineQueue: (id: string) => void;
  onMoveOfflineQueueItem: (id: string, dir: 'up' | 'down') => void;
  onRemoveFromOfflineQueue: (id: string) => void;
  onToggleAutoAdvanceOffline: () => void;
  onDeleteOfflineVideo: (id: string) => void;
  onResumeDownloadJob?: (job: ResumableDownloadJob) => void;
  onClose?: () => void;
}

function formatSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

const OfflineThumbCard: React.FC<{
  record: OfflineVideoRecord;
  animatedThumbnails: boolean;
}> = ({ record, animatedThumbnails }) => {
  const [blobPreviewUrl, setBlobPreviewUrl] = useState<string>('');
  const [hoverRequested, setHoverRequested] = useState(false);

  useEffect(() => {
    if (!animatedThumbnails || !hoverRequested || blobPreviewUrl) return;
    let revoked = false;
    let createdUrl = '';

    getOfflineVideoBlob(record.id)
      .then((blob) => {
        if (!blob || revoked) return;
        if (blob.type.startsWith('video/')) {
          createdUrl = URL.createObjectURL(blob);
          setBlobPreviewUrl(createdUrl);
        }
      })
      .catch(() => {});

    return () => {
      revoked = true;
    };
  }, [animatedThumbnails, hoverRequested, blobPreviewUrl, record.id]);

  useEffect(() => {
    return () => {
      if (blobPreviewUrl) {
        URL.revokeObjectURL(blobPreviewUrl);
      }
    };
  }, [blobPreviewUrl]);

  return (
    <div
      onMouseEnter={() => setHoverRequested(true)}
      onFocus={() => setHoverRequested(true)}
      className="shrink-0"
    >
      <AnimatedVideoThumbnail
        animatedEnabled={animatedThumbnails}
        kind={blobPreviewUrl ? 'video' : 'other'}
        videoPreviewSrc={blobPreviewUrl || undefined}
        staticSrc={record.thumbnailUrl}
        alt={record.title}
        durationLabel={record.durationSec > 0 ? formatClockSec(record.durationSec) : undefined}
        progressPercent={
          record.durationSec > 0 && record.lastPositionSec > 0
            ? Math.min(100, Math.round((record.lastPositionSec / record.durationSec) * 100))
            : 0
        }
        fallbackIcon={<FileVideo className="w-5 h-5 text-[#00F0FF]" />}
        className="w-24 sm:w-28 aspect-video rounded-md"
      />
    </div>
  );
};

export const OfflineLibraryPanel: React.FC<OfflineLibraryPanelProps> = ({
  records,
  offlineQueue,
  activeOfflineId,
  autoAdvanceOffline,
  animatedThumbnails,
  canSaveActiveSource,
  isActiveEmbed,
  isDownloading,
  downloadProgressPct,
  downloadReceivedMb,
  downloadError,
  onSaveActiveOffline,
  onDownloadActiveToDevice,
  onImportLocalToOffline,
  onPlayOfflineVideo,
  onPlayOfflineNext,
  onPlayOfflineQueue,
  onAddToOfflineQueue,
  onMoveOfflineQueueItem,
  onRemoveFromOfflineQueue,
  onToggleAutoAdvanceOffline,
  onDeleteOfflineVideo,
  onResumeDownloadJob,
  onClose,
}) => {
  const [subTab, setSubTab] = useState<'queue' | 'library'>('queue');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<ListSortField>('manual');
  const [sortDirection, setSortDirection] = useState<ListSortDirection>('desc');
  const [typeFilter, setTypeFilter] = useState<OfflineTypeFilter>('all');
  const [rowMenu, setRowMenu] = useState<RowContextMenuState | null>(null);
  const { bind: bindLongPress } = useLongPressMenu(500);
  const [isOfflineNetwork, setIsOfflineNetwork] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [vaultState, setVaultState] = useState<VaultLockState>(getVaultLockState);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const [downloadJobs, setDownloadJobs] = useState<ResumableDownloadJob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOffline = () => setIsOfflineNetwork(true);
    const onOnline = () => setIsOfflineNetwork(false);
    const onVaultChange = () => setVaultState(getVaultLockState());
    const refreshJobs = () => {
      void listDownloadJobs().then((rows) => {
        setDownloadJobs(rows.filter((j) => j.status !== 'completed'));
      });
    };
    refreshJobs();
    const unsubJobs = subscribeDownloadJobs(refreshJobs);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('velox:vault-lock-change', onVaultChange);
    return () => {
      unsubJobs();
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('velox:vault-lock-change', onVaultChange);
    };
  }, []);

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPassphrase) return;
    setVaultBusy(true);
    setVaultError('');
    try {
      await unlockVaultWithPassphrase(vaultPassphrase);
      setVaultPassphrase('');
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Unable to unlock offline vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  const recordById = new Map(records.map((r) => [r.id, r]));
  const queuedRecords = offlineQueue
    .map((id) => recordById.get(id))
    .filter((r): r is OfflineVideoRecord => Boolean(r));

  const hasFilterOrSort =
    Boolean(searchQuery.trim()) || typeFilter !== 'all' || sortBy !== 'manual';

  const applyFiltersAndSort = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (list: OfflineVideoRecord[]) => {
      const filtered = list.filter((rec) => {
        if (typeFilter !== 'all' && rec.sourceKind !== typeFilter) return false;
        if (q) {
          const hay = `${rec.title} ${offlineSiteOf(rec)} ${rec.sourceKind}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (sortBy === 'manual') return filtered;
      return [...filtered].sort((a, b) =>
        compareListItems(
          {
            site: offlineSiteOf(a),
            durationSec: a.durationSec || 0,
            date: a.savedAt || 0,
            title: a.title,
          },
          {
            site: offlineSiteOf(b),
            durationSec: b.durationSec || 0,
            date: b.savedAt || 0,
            title: b.title,
          },
          sortBy,
          sortDirection
        )
      );
    };
  }, [searchQuery, typeFilter, sortBy, sortDirection]);

  const visibleQueuedRecords = applyFiltersAndSort(queuedRecords);
  const visibleSavedRecords = applyFiltersAndSort(records);

  const resetOfflineFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setSortBy('manual');
    setSortDirection('desc');
  };

  const openOfflineRowMenu = (
    rec: OfflineVideoRecord,
    context: 'queue' | 'library',
    x: number,
    y: number
  ) => {
    const inQueue = offlineQueue.includes(rec.id);
    setRowMenu({
      x,
      y,
      title: rec.title,
      url: rec.sourceUrl,
      canPlay: true,
      canPlayNext: Boolean(onPlayOfflineNext) && rec.id !== activeOfflineId,
      canAddToQueue: !inQueue,
      addToQueueLabel: inQueue ? 'In offline queue' : 'Add to queue',
      canCopyLink: Boolean(rec.sourceUrl),
      canRemove: true,
      onPlay: () => onPlayOfflineVideo(rec, rec.lastPositionSec > 1),
      onPlayNext: () => onPlayOfflineNext?.(rec),
      onAddToQueue: () => onAddToOfflineQueue(rec.id),
      onCopyLink: () => {
        if (!rec.sourceUrl) return;
        void copyTextWithFallback(rec.sourceUrl).then((ok) => {
          notifyToast({
            kind: ok ? 'success' : 'error',
            title: ok ? 'Link copied' : 'Could not copy link',
            description: ok ? rec.title : 'Local file has no web link to copy.',
          });
        });
      },
      onRemove: () => {
        if (context === 'queue') onRemoveFromOfflineQueue(rec.id);
        else onDeleteOfflineVideo(rec.id);
      },
    });
  };

  const totalBytes = records.reduce((acc, r) => acc + (r.sizeBytes || 0), 0);

  const handleExportRecordToDevice = async (record: OfflineVideoRecord) => {
    const blob = await getOfflineVideoBlob(record.id);
    if (!blob) return;
    triggerDeviceFileDownload(blob, suggestDownloadFilename(record.title, record.mimeType));
  };

  return (
    <section
      aria-label="Offline Downloads and Offline Playback Queue"
      className={`rounded-xl bg-[#0D111C] border p-4 sm:p-6 space-y-4 ${
        onClose ? 'border-[#00F0FF]/40' : 'border-[#23304C]'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportLocalToOffline(file);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 text-[#00F0FF]" />
            Offline Library &amp; Queue
            {isOfflineNetwork && (
              <span className="inline-flex items-center gap-1 text-xs font-mono-tabular text-[#00F0FF]">
                <WifiOff className="w-3.5 h-3.5" />
                Offline Mode
              </span>
            )}
          </h2>
          <p className="text-xs text-[#8A9BB8] mt-0.5 font-mono-tabular">
            {records.length} saved locally · {formatSizeMb(totalBytes)} · Dedicated offline queue
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSaveActiveSource && (
            <>
              <button
                type="button"
                disabled={isDownloading}
                onClick={onSaveActiveOffline}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap disabled:opacity-60"
              >
                {isDownloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <HardDriveDownload className="w-4 h-4" />
                )}
                {isDownloading ? 'Saving...' : 'Save to Offline Queue'}
              </button>
              <button
                type="button"
                disabled={isDownloading}
                onClick={onDownloadActiveToDevice}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap disabled:opacity-60"
              >
                <Download className="w-4 h-4 text-[#00F0FF]" />
                Save File
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
            Add File
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Offline Library & Queue"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {isActiveEmbed && (
        <p className="text-[11px] text-[#8A9BB8]">
          Direct .mp4/.webm streams, local files, and reference clips can be saved directly to your device and Offline Queue. Embedded YouTube/Vimeo streams stay online-only inside their iframe.
        </p>
      )}

      {vaultState === 'locked' && (
        <form
          onSubmit={(e) => void handleUnlockVault(e)}
          className="rounded-lg bg-[#070910] border border-[#FFC857]/45 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
        >
          <div className="flex items-center gap-2 text-xs text-[#FFC857] shrink-0">
            <Lock className="w-4 h-4" />
            <span className="font-semibold">Offline Vault Locked</span>
          </div>
          <input
            type="password"
            value={vaultPassphrase}
            onChange={(e) => setVaultPassphrase(e.target.value)}
            placeholder="Enter vault passphrase to decrypt titles & media"
            aria-label="Offline vault passphrase"
            className="flex-1 min-h-[38px] rounded-md bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
          <button
            type="submit"
            disabled={vaultBusy || !vaultPassphrase}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-md bg-[#FFC857] px-3.5 text-xs font-bold text-[#07080D] hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {vaultBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
            Unlock Vault
          </button>
          {vaultError && (
            <p className="text-[11px] text-[#FF6B9A] sm:ml-2" role="alert">
              {vaultError}
            </p>
          )}
        </form>
      )}

      {vaultState === 'unlocked' && (
        <div className="rounded-lg bg-[#070910] border border-[#00F0FF]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#00F0FF]">
            <Unlock className="w-3.5 h-3.5" />
            Encrypted offline vault unlocked
          </span>
          <button
            type="button"
            onClick={() => lockVaultNow()}
            className="min-h-[32px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
          >
            <Lock className="w-3 h-3 text-[#00F0FF]" />
            Lock Now
          </button>
        </div>
      )}

      {isDownloading && downloadJobs.length === 0 && (
        <div className="rounded-lg bg-[#070910] border border-[#00F0FF]/40 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#E6F1FF] font-medium">Downloading video for offline playback...</span>
            <span className="font-mono-tabular text-[#00F0FF]">
              {downloadProgressPct !== null ? `${downloadProgressPct}% · ` : ''}
              {downloadReceivedMb.toFixed(1)} MB
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden">
            <div
              className="h-full bg-[#00F0FF] transition-all duration-150"
              style={{ width: `${downloadProgressPct ?? 35}%` }}
            />
          </div>
        </div>
      )}

      {downloadJobs.length > 0 && (
        <div className="space-y-2" aria-label="Active and paused downloads">
          {downloadJobs.map((job) => {
            const pct =
              job.totalBytes > 0
                ? Math.min(100, Math.round((job.bytesReceived / job.totalBytes) * 100))
                : null;
            const statusLabel =
              job.status === 'downloading'
                ? 'Downloading'
                : job.status === 'paused'
                  ? 'Paused'
                  : job.status === 'failed'
                    ? 'Interrupted'
                    : 'Queued';
            const barColor =
              job.status === 'failed'
                ? 'bg-[var(--vx-status-danger)]'
                : job.status === 'paused'
                  ? 'bg-[var(--vx-status-warn)]'
                  : 'bg-[#00F0FF]';
            return (
              <div
                key={job.id}
                className="rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#E6F1FF] truncate">{job.title}</p>
                    <p className="text-[11px] font-mono-tabular text-[#8A9BB8]">
                      {statusLabel} · {formatSizeMb(job.bytesReceived)}
                      {job.totalBytes > 0 ? ` / ${formatSizeMb(job.totalBytes)}` : ''}
                      {pct !== null ? ` (${pct}%)` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {job.status === 'downloading' ? (
                      <button
                        type="button"
                        onClick={() => pauseDownloadJob(job.id)}
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-md border border-[#293858] bg-[#151B2B] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
                      >
                        <Pause className="w-3 h-3" />
                        Pause
                      </button>
                    ) : onResumeDownloadJob ? (
                      <button
                        type="button"
                        onClick={() => onResumeDownloadJob(job)}
                        className="min-h-[32px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-2.5 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                      >
                        {job.status === 'failed' ? (
                          <RotateCw className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        {job.status === 'failed' ? 'Retry' : 'Resume'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void deleteDownloadJob(job.id)}
                      aria-label={`Remove download ${job.title}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md border border-[#293858] bg-[#151B2B] text-[#8A9BB8] hover:text-[#FF6B9A]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${barColor}`}
                    style={{ width: `${pct ?? (job.status === 'downloading' ? 35 : 0)}%` }}
                  />
                </div>
                {job.note && (
                  <p className="text-[11px] text-[var(--vx-status-warn)]">{job.note}</p>
                )}
                {job.error && (
                  <p className="text-[11px] text-[var(--vx-status-danger)]">{job.error}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {downloadError && (
        <ActionableErrorBanner
          compact
          kind="network"
          error={downloadError}
          actions={[
            ...(canSaveActiveSource
              ? [
                  {
                    label: 'Retry Download',
                    onClick: onSaveActiveOffline,
                    variant: 'primary' as const,
                  },
                ]
              : []),
            {
              label: 'Add Local File',
              onClick: () => fileInputRef.current?.click(),
            },
          ]}
        />
      )}

      {/* Sub-tabs: Dedicated Offline Queue vs Saved Offline Library */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          <button
            type="button"
            onClick={() => setSubTab('queue')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-medium transition whitespace-nowrap ${
              subTab === 'queue'
                ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Offline Queue ({queuedRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('library')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-medium transition whitespace-nowrap ${
              subTab === 'library'
                ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Saved Videos ({records.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoAdvanceOffline}
            aria-pressed={autoAdvanceOffline}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold border transition whitespace-nowrap ${
              autoAdvanceOffline
                ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45 text-[#00F0FF]'
                : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
            }`}
          >
            <SkipForward className="w-3.5 h-3.5" />
            Offline Auto-Next: {autoAdvanceOffline ? 'ON' : 'OFF'}
          </button>
          {queuedRecords.length > 0 && (
            <button
              type="button"
              onClick={onPlayOfflineQueue}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Play Offline Queue
            </button>
          )}
        </div>
      </div>

      {/* Shared Search / Sort / Type Filter Toolbar */}
      {(records.length > 0 || queuedRecords.length > 0) && (
        <ListFilterToolbar<OfflineTypeFilter>
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={
            subTab === 'queue'
              ? 'Search offline queue titles...'
              : 'Search saved offline videos...'
          }
          searchAriaLabel="Search offline library by title"
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortDirection={sortDirection}
          onToggleSortDirection={() =>
            setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
          }
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          typeOptions={OFFLINE_TYPE_OPTIONS}
          allowManualSort={subTab === 'queue'}
          resultCount={subTab === 'queue' ? visibleQueuedRecords.length : visibleSavedRecords.length}
          totalCount={subTab === 'queue' ? queuedRecords.length : records.length}
          hasActiveFilters={hasFilterOrSort}
          onResetFilters={resetOfflineFilters}
        />
      )}

      {/* Content */}
      {subTab === 'queue' ? (
        queuedRecords.length === 0 ? (
          <EmptyStateCard
            visual="offline"
            title="Your offline queue is empty"
            description="Save a direct video stream or import a local video file to watch smoothly with zero internet connection."
            actions={[
              ...(canSaveActiveSource
                ? [
                    {
                      label: 'Save Active Video',
                      onClick: onSaveActiveOffline,
                      variant: 'primary' as const,
                      icon: <HardDriveDownload className="w-3.5 h-3.5" />,
                    },
                  ]
                : []),
              {
                label: 'Add Local File',
                onClick: () => fileInputRef.current?.click(),
                variant: canSaveActiveSource ? 'secondary' : 'primary',
                icon: <Plus className="w-3.5 h-3.5" />,
              },
              ...(records.length > 0
                ? [
                    {
                      label: `Browse Saved (${records.length})`,
                      onClick: () => setSubTab('library'),
                    },
                  ]
                : []),
            ]}
          />
        ) : visibleQueuedRecords.length === 0 ? (
          <EmptyStateCard
            compact
            visual="filter"
            title="No offline queued videos match your filters"
            description="Try clearing your search or switching back to All types."
            actions={[
              {
                label: 'Clear Filters',
                onClick: resetOfflineFilters,
                variant: 'primary',
              },
            ]}
          />
        ) : (
          <ul className="max-h-72 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
            {visibleQueuedRecords.map((rec, idx) => {
              const isActive = activeOfflineId === rec.id;
              const longPress = bindLongPress((x, y) => openOfflineRowMenu(rec, 'queue', x, y));
              return (
                <li
                  key={rec.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openOfflineRowMenu(rec, 'queue', e.clientX, e.clientY);
                  }}
                  onTouchStart={longPress.onTouchStart}
                  onTouchMove={longPress.onTouchMove}
                  onTouchEnd={longPress.onTouchEnd}
                  onTouchCancel={longPress.onTouchCancel}
                  className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 p-2.5 ${
                    isActive ? 'bg-[#00F0FF]/10' : 'hover:bg-[#101626]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="font-mono-tabular text-[11px] text-[#8A9BB8] w-5 text-center shrink-0">
                      {idx + 1}
                    </span>
                    <OfflineThumbCard record={rec} animatedThumbnails={animatedThumbnails} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#E6F1FF] truncate">{rec.title}</p>
                      <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                        {formatSizeMb(rec.sizeBytes)}
                        {rec.lastPositionSec > 1 ? ` · Resume ${formatClockSec(rec.lastPositionSec)}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayOfflineVideo(rec, rec.lastPositionSec > 1)}
                      aria-label={`Play ${rec.title} offline`}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-2.5 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Play
                    </button>
                    <button
                      type="button"
                      disabled={hasFilterOrSort || idx === 0}
                      onClick={() => onMoveOfflineQueueItem(rec.id, 'up')}
                      aria-label={`Move ${rec.title} up in offline queue`}
                      className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white disabled:opacity-35"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={hasFilterOrSort || idx === queuedRecords.length - 1}
                      onClick={() => onMoveOfflineQueueItem(rec.id, 'down')}
                      aria-label={`Move ${rec.title} down in offline queue`}
                      className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white disabled:opacity-35"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFromOfflineQueue(rec.id)}
                      aria-label={`Remove ${rec.title} from offline queue`}
                      className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : records.length === 0 ? (
        <EmptyStateCard
          visual="offline"
          title="No videos saved on this device yet"
          description="Save a playable MP4/WebM stream or pick a video from your device to keep it ready offline."
          actions={[
            ...(canSaveActiveSource
              ? [
                  {
                    label: 'Save Active Video',
                    onClick: onSaveActiveOffline,
                    variant: 'primary' as const,
                    icon: <HardDriveDownload className="w-3.5 h-3.5" />,
                  },
                ]
              : []),
            {
              label: 'Add Local File',
              onClick: () => fileInputRef.current?.click(),
              variant: canSaveActiveSource ? 'secondary' : 'primary',
              icon: <Plus className="w-3.5 h-3.5" />,
            },
          ]}
        />
      ) : visibleSavedRecords.length === 0 ? (
        <EmptyStateCard
          compact
          visual="filter"
          title="No saved videos match your filters"
          description="Try clearing your search or switching back to All types."
          actions={[
            {
              label: 'Clear Filters',
              onClick: resetOfflineFilters,
              variant: 'primary',
            },
          ]}
        />
      ) : (
        <ul className="max-h-72 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
          {visibleSavedRecords.map((rec) => {
            const inQueue = offlineQueue.includes(rec.id);
            const isActive = activeOfflineId === rec.id;
            const longPress = bindLongPress((x, y) => openOfflineRowMenu(rec, 'library', x, y));
            return (
              <li
                key={rec.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openOfflineRowMenu(rec, 'library', e.clientX, e.clientY);
                }}
                onTouchStart={longPress.onTouchStart}
                onTouchMove={longPress.onTouchMove}
                onTouchEnd={longPress.onTouchEnd}
                onTouchCancel={longPress.onTouchCancel}
                className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 p-2.5 ${
                  isActive ? 'bg-[#00F0FF]/10' : 'hover:bg-[#101626]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <OfflineThumbCard record={rec} animatedThumbnails={animatedThumbnails} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#E6F1FF] truncate">{rec.title}</p>
                    <p className="text-[11px] font-mono-tabular text-[#8A9BB8] mt-0.5">
                      {formatSizeMb(rec.sizeBytes)} · Offline Ready
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlayOfflineVideo(rec, rec.lastPositionSec > 1)}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-2.5 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Play
                  </button>
                  {!inQueue && (
                    <button
                      type="button"
                      onClick={() => onAddToOfflineQueue(rec.id)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
                      Queue
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleExportRecordToDevice(rec)}
                    aria-label={`Download ${rec.title} to device`}
                    title="Download file to device"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/50"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOfflineVideo(rec.id)}
                    aria-label={`Delete ${rec.title} from offline library`}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <RowContextMenu menu={rowMenu} onClose={() => setRowMenu(null)} />
    </section>
  );
};
