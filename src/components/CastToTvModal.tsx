import React, { useMemo, useState } from 'react';
import {
  Airplay,
  Cast,
  Check,
  Copy,
  ExternalLink,
  MonitorPlay,
  Share2,
  Tv,
  X,
} from 'lucide-react';
import {
  buildSmartTvServiceLinks,
  buildTvCompanionUrl,
  detectCastCapabilities,
  promptAirPlayTargetPicker,
  promptWirelessCast,
  startPresentationCast,
} from '../utils/tvCasting';
import { ActionableErrorBanner } from './StateViews';

interface CastToTvModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo';
  sourceLabel: string;
  embedVideoId: string;
  activeMediaUrl: string;
  activeOriginalUrl: string;
  currentTime: number;
  speed: number;
  videoElement: HTMLVideoElement | null;
  tvModeActive: boolean;
  onToggleTvMode: () => void;
}

export const CastToTvModal: React.FC<CastToTvModalProps> = ({
  isOpen,
  onClose,
  sourceType,
  sourceLabel,
  embedVideoId,
  activeMediaUrl,
  activeOriginalUrl,
  currentTime,
  speed,
  videoElement,
  tvModeActive,
  onToggleTvMode,
}) => {
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const capabilities = useMemo(
    () => detectCastCapabilities(videoElement),
    [videoElement, isOpen]
  );

  const tvCompanionUrl = useMemo(
    () =>
      buildTvCompanionUrl({
        origin: typeof window !== 'undefined' ? window.location.origin : 'https://localhost',
        sourceUrl:
          activeOriginalUrl ||
          (activeMediaUrl && !activeMediaUrl.startsWith('blob:') ? activeMediaUrl : undefined),
        timeSec: currentTime,
        speed,
      }),
    [activeOriginalUrl, activeMediaUrl, currentTime, speed]
  );

  const serviceLinks = useMemo(
    () =>
      buildSmartTvServiceLinks({
        sourceType,
        embedVideoId,
        activeMediaUrl,
        activeOriginalUrl,
        currentTime,
      }),
    [sourceType, embedVideoId, activeMediaUrl, activeOriginalUrl, currentTime]
  );

  if (!isOpen) return null;

  const isHtml5Video = sourceType === 'file' || sourceType === 'url' || sourceType === 'hls';

  const handleWirelessCast = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!isHtml5Video || !videoElement) {
      setErrorMsg(
        'Native browser device cast works on direct video files/streams. For YouTube/Vimeo, use Smart TV App Handoff or Cast Tab below.'
      );
      return;
    }

    try {
      await promptWirelessCast(videoElement);
      setStatusMsg('Opened wireless TV / Chromecast picker.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('no available') || msg.toLowerCase().includes('notfound')) {
        setErrorMsg(
          'No Cast/Miracast receiver found on this network yet. Ensure your TV and device share the same Wi-Fi, or use Smart TV Handoff below.'
        );
      } else {
        setErrorMsg(
          msg ||
            'Your browser prevented wireless casting from this context. Try the Smart TV Browser Companion URL or Share Sheet below.'
        );
      }
    }
  };

  const handleAirPlay = () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!isHtml5Video || !videoElement) {
      setErrorMsg('Load a direct video file or stream first to open the AirPlay TV picker.');
      return;
    }
    const ok = promptAirPlayTargetPicker(videoElement);
    if (ok) {
      setStatusMsg('Opened AirPlay TV picker.');
    } else {
      setErrorMsg('AirPlay picker is available in Safari on iPhone, iPad, and macOS.');
    }
  };

  const handlePresentationCast = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      await startPresentationCast(tvCompanionUrl);
      setStatusMsg('Cast session launched on external TV display.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Display presentation cast was cancelled or unsupported in this browser.'
      );
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setErrorMsg('Clipboard unavailable. Select and copy the URL manually.');
    }
  };

  const handleNativeShare = async (urlToShare: string) => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: sourceLabel || 'Velox Video',
        text: `Watch on TV (${speed.toFixed(2)}x): ${sourceLabel}`,
        url: urlToShare,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cast to TV and Smart TV Services"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-xl bg-[#0D111C] border border-[#293858] p-5 sm:p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#E6F1FF] flex items-center gap-2">
              <Tv className="w-5 h-5 text-[#00F0FF]" />
              Cast to TV &amp; Smart TV Services
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-1 truncate max-w-[380px]">
              Active media: {sourceLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close TV casting panel"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Native Wireless Device Casting */}
        <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 space-y-3">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#E6F1FF]">
              Wireless TV &amp; Cast Receivers
            </h3>
            <p className="text-[11px] text-[#8A9BB8] mt-0.5">
              Chromecast, Google TV, Apple AirPlay 2 TVs, Miracast, Samsung &amp; LG Wireless Displays.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleWirelessCast}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF] px-3 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
            >
              <Cast className="w-4 h-4" />
              {capabilities.remotePlayback ? 'Cast Video to TV' : 'Wireless Cast'}
            </button>

            <button
              type="button"
              onClick={handleAirPlay}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
            >
              <Airplay className="w-4 h-4 text-[#00F0FF]" />
              AirPlay TV
            </button>

            <button
              type="button"
              disabled={!capabilities.presentationApi}
              onClick={handlePresentationCast}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap disabled:opacity-45"
            >
              <MonitorPlay className="w-4 h-4 text-[#00F0FF]" />
              Cast TV Display
            </button>
          </div>
        </div>

        {/* 2. Smart TV App & DLNA Handoff */}
        {serviceLinks.length > 0 && (
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#E6F1FF]">
              Smart TV App &amp; DLNA Handoff
            </h3>
            <div className="space-y-2">
              {serviceLinks.map((link) => (
                <div
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#0D111C] border border-[#23304C] p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#E6F1FF] truncate">{link.label}</p>
                    <p className="text-[11px] text-[#8A9BB8] truncate">{link.service}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(link.id, link.url)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                    >
                      {copiedId === link.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
                          Copy
                        </>
                      )}
                    </button>
                    {capabilities.webShare && (
                      <button
                        type="button"
                        onClick={() => handleNativeShare(link.url)}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                        Send
                      </button>
                    )}
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] inline-flex items-center gap-1 rounded bg-[#00F0FF] px-2.5 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. Smart TV Browser Companion & 10-Foot TV Mode */}
        <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#E6F1FF]">
                Smart TV Browser &amp; Big-Screen Mode
              </h3>
              <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                Open on Samsung Tizen, LG webOS, Fire TV Silk, or Android TV browsers with D-pad friendly sizing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onToggleTvMode();
                onClose();
              }}
              aria-pressed={tvModeActive}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-bold border transition whitespace-nowrap ${
                tvModeActive
                  ? 'bg-[#FF2A6D] border-[#FF2A6D] text-white'
                  : 'bg-[#151B2B] border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/50'
              }`}
            >
              {tvModeActive ? 'Exit TV Big-Screen Mode' : 'Launch TV Big-Screen Mode'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={tvCompanionUrl}
              aria-label="Smart TV companion link"
              className="flex-1 min-h-[40px] rounded-md bg-[#0D111C] border border-[#23304C] px-3 text-[11px] font-mono-tabular text-[#C7D4EA]"
            />
            <button
              type="button"
              onClick={() => handleCopy('tv-companion', tvCompanionUrl)}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-3 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
            >
              {copiedId === 'tv-companion' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Copy TV Link
                </>
              )}
            </button>
          </div>
        </div>

        {statusMsg && <p className="text-xs text-[#00F0FF]">{statusMsg}</p>}
        {errorMsg && (
          <ActionableErrorBanner
            compact
            kind="network"
            title="TV connection unavailable"
            error={errorMsg}
            onDismiss={() => setErrorMsg('')}
            actions={[
              {
                label: 'Retry Cast',
                onClick: () => void handleWirelessCast(),
                variant: 'primary',
              },
            ]}
          />
        )}
      </div>
    </div>
  );
};
