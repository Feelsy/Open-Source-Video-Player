import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Edit3,
  Laptop,
  Monitor,
  QrCode,
  RefreshCw,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import { PairedDeviceRecord } from '../types';
import {
  detectDeviceInfo,
  formatRelativeDeviceTime,
  getLocalDeviceLabel,
} from '../utils/deviceSync';

interface DeviceSyncPanelProps {
  isVerifiedSignedIn: boolean;
  email: string | null;
  liveSyncEnabled: boolean;
  onToggleLiveSync: (enabled: boolean) => void;
  pairedDevices: PairedDeviceRecord[];
  localDeviceId: string;
  onRenameDevice: (deviceId: string, label: string) => Promise<void>;
  onRemoveDevice: (deviceId: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
  highlightPairing?: boolean;
}

function PlatformIcon({ platform }: { platform: PairedDeviceRecord['platform'] }) {
  if (platform === 'mobile') return <Smartphone className="w-4 h-4 text-[#00F0FF]" />;
  if (platform === 'tablet') return <Tablet className="w-4 h-4 text-[#FFC857]" />;
  return <Monitor className="w-4 h-4 text-[#00FF88]" />;
}

export const DeviceSyncPanel: React.FC<DeviceSyncPanelProps> = ({
  isVerifiedSignedIn,
  email,
  liveSyncEnabled,
  onToggleLiveSync,
  pairedDevices,
  localDeviceId,
  onRenameDevice,
  onRemoveDevice,
  onSyncNow,
  highlightPairing = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState('');
  const [showQr, setShowQr] = useState(highlightPairing);
  const [syncingManual, setSyncingManual] = useState(false);

  const pairUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?pair=sync`;
  }, []);

  const localInfo = useMemo(() => detectDeviceInfo(), []);
  const localLabel = useMemo(() => getLocalDeviceLabel(), []);

  useEffect(() => {
    if (highlightPairing) {
      setShowQr(true);
    }
  }, [highlightPairing]);

  useEffect(() => {
    if (!showQr || !pairUrl) return;
    let active = true;
    QRCode.toDataURL(pairUrl, {
      width: 180,
      margin: 2,
      color: {
        dark: '#070910',
        light: '#F1F5F9',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [showQr, pairUrl]);

  const handleCopyPairLink = async () => {
    if (!pairUrl) return;
    try {
      await navigator.clipboard.writeText(pairUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setDeviceError('Could not copy the link automatically. Copy it manually from the box.');
    }
  };

  const handleStartEdit = (device: PairedDeviceRecord) => {
    setDeviceError('');
    setEditingId(device.deviceId);
    setDraftLabel(device.label);
  };

  const handleSaveEdit = async (deviceId: string) => {
    const trimmed = draftLabel.trim();
    if (!trimmed) {
      setDeviceError('Enter a name for this device.');
      return;
    }
    setBusyDeviceId(deviceId);
    setDeviceError('');
    try {
      await onRenameDevice(deviceId, trimmed);
      setEditingId(null);
      setDraftLabel('');
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : 'Could not rename this device.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRemove = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    setDeviceError('');
    try {
      await onRemoveDevice(deviceId);
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : 'Could not remove this device.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRefreshSync = async () => {
    setSyncingManual(true);
    setDeviceError('');
    try {
      await onSyncNow();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : 'Could not refresh sync right now.');
    } finally {
      setSyncingManual(false);
    }
  };

  const visibleDevices = useMemo(() => {
    if (pairedDevices.length > 0) return pairedDevices;
    if (!isVerifiedSignedIn) return [];
    return [
      {
        deviceId: localDeviceId,
        label: localLabel,
        platform: localInfo.platform,
        browser: localInfo.browser,
        os: localInfo.os,
        lastSeenAtMs: Date.now(),
      },
    ];
  }, [pairedDevices, isVerifiedSignedIn, localDeviceId, localLabel, localInfo]);

  return (
    <section
      id="velox-device-sync-panel"
      className={`rounded-lg border bg-[#0D111C] p-4 sm:p-5 transition-colors ${
        highlightPairing ? 'border-[#00F0FF]/70 shadow-[0_0_24px_rgba(0,240,255,0.12)]' : 'border-[#23304C]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#293858] bg-[#151B2B]">
            <Laptop className="w-4 h-4 text-[#00F0FF]" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Mobile &amp; Desktop Sync</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Keep your settings, presets, queue, and watch history updated live between your phone and computer.
            </p>
          </div>
        </div>

        {isVerifiedSignedIn && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshSync()}
              disabled={syncingManual}
              className="inline-flex items-center gap-1.5 rounded border border-[#293858] bg-[#151B2B] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-[#00F0FF]/60 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingManual ? 'animate-spin text-[#00F0FF]' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={liveSyncEnabled}
              onClick={() => onToggleLiveSync(!liveSyncEnabled)}
              className={`inline-flex items-center gap-2 rounded border px-2.5 py-1.5 text-xs font-medium transition ${
                liveSyncEnabled
                  ? 'border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88]'
                  : 'border-[#293858] bg-[#151B2B] text-slate-400 hover:text-slate-200'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveSyncEnabled ? 'bg-[#00FF88]' : 'bg-slate-500'
                }`}
              />
              {liveSyncEnabled ? 'Live sync on' : 'Manual only'}
            </button>
          </div>
        )}
      </div>

      {!isVerifiedSignedIn ? (
        <div className="mt-4 rounded-md border border-[#23304C] bg-[#070910] p-3.5 text-xs text-slate-300">
          {highlightPairing ? (
            <span>
              You opened a pairing link. Sign in above and verify your email to connect this device to your Velox account.
            </span>
          ) : (
            <span>
              Sign in and verify your email above to connect your mobile and desktop browsers and send videos between them.
            </span>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {highlightPairing && (
            <div className="rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-3 py-2 text-xs text-[#A5F3FC]">
              This device is signed in as <span className="font-medium text-white">{email}</span> and synced with your other devices.
            </div>
          )}

          {/* Pairing QR toggle & card */}
          <div className="rounded-md border border-[#23304C] bg-[#070910] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#00F0FF]" />
                <span className="text-xs font-medium text-slate-200">
                  Link a phone or second computer
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowQr((prev) => !prev)}
                className="rounded border border-[#293858] bg-[#151B2B] px-2.5 py-1 text-[11px] font-medium text-[#00F0FF] transition hover:border-[#00F0FF]/60"
              >
                {showQr ? 'Hide QR code' : 'Show QR code'}
              </button>
            </div>

            {showQr && (
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex h-[156px] w-[156px] shrink-0 items-center justify-center rounded-md border border-[#293858] bg-[#F1F5F9] p-1.5">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="QR code to open Velox on another device"
                      className="h-full w-full rounded-sm object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-600">Generating QR...</span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <p className="text-xs leading-relaxed text-slate-300">
                    Scan this code with your phone camera, then sign in with{' '}
                    <span className="font-medium text-white">{email}</span>. Both devices will sync live automatically.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    For your safety, this code only opens the Velox sign-in page and never contains your password or account key.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={pairUrl}
                      aria-label="Pairing link"
                      className="min-w-[200px] flex-1 rounded border border-[#23304C] bg-[#0D111C] px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-300 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyPairLink()}
                      className="inline-flex items-center gap-1.5 rounded border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-2.5 py-1.5 text-xs font-medium text-[#00F0FF] transition hover:bg-[#00F0FF]/20"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedLink ? 'Copied' : 'Copy link'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {deviceError && (
            <div className="rounded border border-[#FF2A6D]/40 bg-[#FF2A6D]/10 px-3 py-2 text-xs text-[#FF85AB]">
              {deviceError}
            </div>
          )}

          {/* Connected Devices */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Connected Devices ({visibleDevices.length})
              </h4>
              <span className="text-[11px] text-slate-500">
                Up to 20 devices per account
              </span>
            </div>

            <div className="divide-y divide-[#23304C] rounded-md border border-[#23304C] bg-[#070910]">
              {visibleDevices.map((device) => {
                const isThisDevice = device.deviceId === localDeviceId;
                const isEditing = editingId === device.deviceId;
                const isBusy = busyDeviceId === device.deviceId;
                return (
                  <div
                    key={device.deviceId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[#23304C] bg-[#151B2B]">
                        <PlatformIcon platform={device.platform} />
                      </div>
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={draftLabel}
                              onChange={(e) => setDraftLabel(e.target.value)}
                              maxLength={80}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleSaveEdit(device.deviceId);
                                if (e.key === 'Escape') {
                                  setEditingId(null);
                                  setDraftLabel('');
                                }
                              }}
                              aria-label="Device name"
                              className="w-48 max-w-full rounded border border-[#00F0FF]/50 bg-[#0D111C] px-2 py-1 text-xs text-white outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit(device.deviceId)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 rounded border border-[#00FF88]/40 bg-[#00FF88]/10 px-2 py-1 text-[11px] font-medium text-[#00FF88] hover:bg-[#00FF88]/20 disabled:opacity-50"
                            >
                              <Check className="w-3 h-3" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setDraftLabel('');
                              }}
                              className="inline-flex items-center rounded border border-[#293858] bg-[#151B2B] p-1 text-slate-400 hover:text-white"
                              aria-label="Cancel rename"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-xs font-medium text-white">
                              {device.label}
                            </span>
                            {isThisDevice && (
                              <span className="rounded border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#00F0FF]">
                                This device
                              </span>
                            )}
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span>
                            {device.os} &middot; {device.browser}
                          </span>
                          <span className="text-slate-600">&bull;</span>
                          <span className="font-mono-tabular">
                            {formatRelativeDeviceTime(device.lastSeenAtMs)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(device)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 rounded border border-[#293858] bg-[#151B2B] px-2 py-1 text-[11px] text-slate-300 transition hover:border-[#00F0FF]/50 hover:text-white disabled:opacity-50"
                          title="Rename device"
                        >
                          <Edit3 className="w-3 h-3" />
                          Rename
                        </button>
                        {!isThisDevice && (
                          <button
                            type="button"
                            onClick={() => void handleRemove(device.deviceId)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded border border-[#293858] bg-[#151B2B] px-2 py-1 text-[11px] text-slate-400 transition hover:border-[#FF2A6D]/60 hover:text-[#FF85AB] disabled:opacity-50"
                            title="Remove device from list"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
