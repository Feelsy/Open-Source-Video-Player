import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileVideo,
  HardDriveDownload,
  Loader2,
  Lock,
  Play,
  Plus,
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
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';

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
  onPlayOfflineQueue: () => void;
  onAddToOfflineQueue: (id: string) => void;
  onMoveOfflineQueueItem: (id: string, dir: 'up' | 'down') => void;
  onRemoveFromOfflineQueue: (id: string) => void;
  onToggleAutoAdvanceOffline: () => void;
  onDeleteOfflineVideo: (id: string) => void;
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
  onPlayOfflineQueue,
  onAddToOfflineQueue,
  onMoveOfflineQueueItem,
  onRemoveFromOfflineQueue,
  onToggleAutoAdvanceOffline,
  onDeleteOfflineVideo,
  onClose,
}) => {
  const [subTab, setSubTab] = useState<'queue' | 'library'>('queue');
  const [isOfflineNetwork, setIsOfflineNetwork] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [vaultState, setVaultState] = useState<VaultLockState>(getVaultLockState);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOffline = () => setIsOfflineNetwork(true);
    const onOnline = () => setIsOfflineNetwork(false);
    const onVaultChange = () => setVaultState(getVaultLockState());
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('velox:vault-lock-change', onVaultChange);
    return () => {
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

      {isDownloading && (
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
        ) : (
          <ul className="max-h-72 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
            {queuedRecords.map((rec, idx) => {
              const isActive = activeOfflineId === rec.id;
              return (
                <li
                  key={rec.id}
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
                      disabled={idx === 0}
                      onClick={() => onMoveOfflineQueueItem(rec.id, 'up')}
                      aria-label={`Move ${rec.title} up in offline queue`}
                      className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white disabled:opacity-35"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queuedRecords.length - 1}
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
      ) : (
        <ul className="max-h-72 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
          {records.map((rec) => {
            const inQueue = offlineQueue.includes(rec.id);
            const isActive = activeOfflineId === rec.id;
            return (
              <li
                key={rec.id}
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
    </section>
  );
};
