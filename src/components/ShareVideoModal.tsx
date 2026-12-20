import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Inbox,
  Play,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { LocalShareBundle, VideoDetailsMetadata } from '../types';
import {
  MAX_EMBEDDED_SHARE_BYTES,
  blobToDataUrl,
  buildInAppShareLink,
  createServerShareCode,
  downloadShareBundleFile,
  fetchServerShareCode,
  parseShareBundleFile,
} from '../utils/localShare';
import { formatClockSec } from '../utils/appWatchHistory';
import { EmptyStateCard } from './StateViews';
import { isSafeHttpUrl, sanitizeSafeMediaSrc } from '../utils/runtimeValidation';

interface ShareVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo';
  sourceLabel: string;
  embedVideoId: string;
  activeMediaUrl: string;
  activeOriginalUrl: string;
  currentTime: number;
  duration: number;
  speed: number;
  audioOnlyMode: boolean;
  monoAudioEnabled: boolean;
  loudnessNormalizeEnabled: boolean;
  details: VideoDetailsMetadata | null;
  inbox: LocalShareBundle[];
  onSaveToInbox: (bundle: LocalShareBundle) => void;
  onDeleteFromInbox: (id: string) => void;
  onPlayBundle: (bundle: LocalShareBundle) => void;
}

export const ShareVideoModal: React.FC<ShareVideoModalProps> = ({
  isOpen,
  onClose,
  sourceType,
  sourceLabel,
  embedVideoId,
  activeMediaUrl,
  activeOriginalUrl,
  currentTime,
  duration,
  speed,
  audioOnlyMode,
  monoAudioEnabled,
  loudnessNormalizeEnabled,
  details,
  inbox,
  onSaveToInbox,
  onDeleteFromInbox,
  onPlayBundle,
}) => {
  const [tab, setTab] = useState<'share' | 'receive'>('share');
  const [includeHostLink, setIncludeHostLink] = useState(false);
  const [includeTimestamp, setIncludeTimestamp] = useState(true);
  const [includeLocalMedia, setIncludeLocalMedia] = useState(sourceType === 'file');
  const [note, setNote] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const computeHostUrl = (): string | undefined => {
    if (sourceType === 'youtube' && embedVideoId) {
      return `https://www.youtube.com/watch?v=${embedVideoId}`;
    }
    if (sourceType === 'vimeo' && embedVideoId) {
      return `https://vimeo.com/${embedVideoId}`;
    }
    if (activeOriginalUrl && isSafeHttpUrl(activeOriginalUrl)) {
      return activeOriginalUrl;
    }
    return undefined;
  };

  const buildBasePayload = () => {
    const hostUrl = computeHostUrl();
    const playableStreamUrl =
      sourceType === 'youtube' && embedVideoId
        ? `https://www.youtube.com/watch?v=${embedVideoId}`
        : sourceType === 'vimeo' && embedVideoId
          ? `https://vimeo.com/${embedVideoId}`
          : activeOriginalUrl && isSafeHttpUrl(activeOriginalUrl)
            ? activeOriginalUrl
            : activeMediaUrl && !activeMediaUrl.startsWith('blob:') && isSafeHttpUrl(activeMediaUrl)
              ? activeMediaUrl
              : undefined;

    return {
      title: (details?.title || sourceLabel || 'Shared Velox Video').slice(0, 200),
      sourceKind: sourceType,
      sourceUrl: playableStreamUrl,
      videoId: embedVideoId || undefined,
      channelName: details?.channelName?.slice(0, 120) || undefined,
      thumbnailUrl: details?.thumbnailUrl && sanitizeSafeMediaSrc(details.thumbnailUrl)
        ? details.thumbnailUrl
        : undefined,
      descriptionSnippet: details?.description ? details.description.slice(0, 600) : undefined,
      durationSec: duration > 0 ? Math.round(duration) : undefined,
      resumeSec: includeTimestamp ? Math.max(0, Math.round(currentTime)) : 0,
      playbackSpeed: speed,
      audioOnlyMode,
      monoAudioEnabled,
      loudnessNormalizeEnabled,
      includeHostLink,
      hostWebsiteUrl: includeHostLink ? hostUrl : undefined,
      note: note.trim().slice(0, 320) || undefined,
    };
  };

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setErrorMsg('Clipboard unavailable. Select and copy manually.');
    }
  };

  const handleCreateCode = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const payload = buildBasePayload();
      const { shareCode, bundle } = await createServerShareCode(payload);
      setGeneratedCode(shareCode);
      setGeneratedLink(buildInAppShareLink(shareCode));
      onSaveToInbox(bundle);
      setStatusMsg(
        `Created share code ${shareCode}. Recipients can open it directly inside Velox without leaving the app.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate share code.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportFile = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const base = buildBasePayload();
      const bundle: LocalShareBundle = {
        version: 1,
        id: `share-${Date.now()}`,
        ...base,
        createdAt: Date.now(),
      };

      if (includeLocalMedia && (sourceType === 'file' || sourceType === 'sample') && activeMediaUrl.startsWith('blob:')) {
        const res = await fetch(activeMediaUrl);
        const blob = await res.blob();
        if (blob.size > MAX_EMBEDDED_SHARE_BYTES) {
          throw new Error(
            `This local video is ${(blob.size / (1024 * 1024)).toFixed(1)} MB (embedded share limit is 12 MB). Use Clip Video to trim a smaller shareable file or uncheck "Embed local file data".`
          );
        }
        bundle.embeddedMediaDataUrl = await blobToDataUrl(blob);
        bundle.embeddedMimeType = blob.type || 'video/mp4';
      }

      downloadShareBundleFile(bundle);
      onSaveToInbox(bundle);
      setStatusMsg('Saved shareable .veloxshare.json file and added it to your Local Shared Inbox.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export shareable file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLocally = () => {
    setErrorMsg('');
    const base = buildBasePayload();
    const bundle: LocalShareBundle = {
      version: 1,
      id: `share-local-${Date.now()}`,
      ...base,
      createdAt: Date.now(),
    };
    onSaveToInbox(bundle);
    setStatusMsg('Saved to your Local Shared Inbox for instant in-app replay.');
  };

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!codeInput.trim()) return;
    setBusy(true);
    try {
      const bundle = await fetchServerShareCode(codeInput);
      onSaveToInbox(bundle);
      onPlayBundle(bundle);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load share code.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const bundle = await parseShareBundleFile(file);
      onSaveToInbox(bundle);
      onPlayBundle(bundle);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open share file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share video locally in Velox"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-xl bg-[#0D111C] border border-[#293858] p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#E6F1FF] flex items-center gap-2">
              <Share2 className="w-5 h-5 text-[#00F0FF]" />
              Share Video Inside Velox
            </h2>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Recipients play the video directly inside Velox without opening an external host website.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          <button
            type="button"
            onClick={() => setTab('share')}
            className={`min-h-[42px] rounded-md text-xs font-bold transition ${
              tab === 'share'
                ? 'bg-[#00F0FF] text-[#07080D]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Share Current Video
          </button>
          <button
            type="button"
            onClick={() => setTab('receive')}
            className={`min-h-[42px] rounded-md text-xs font-bold transition inline-flex items-center justify-center gap-1.5 ${
              tab === 'receive'
                ? 'bg-[#00F0FF] text-[#07080D]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            Shared Inbox ({inbox.length})
          </button>
        </div>

        {tab === 'share' ? (
          <div className="space-y-4">
            <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-1">
              <p className="text-xs font-semibold text-[#E6F1FF] truncate">
                {details?.title || sourceLabel}
              </p>
              <p className="text-[11px] text-[#8A9BB8] font-mono-tabular">
                {speed.toFixed(2)}x · {includeTimestamp ? `Starts at ${formatClockSec(currentTime)}` : 'Starts at 0:00'}
                {audioOnlyMode ? ' · Audio-only' : ''}
                {monoAudioEnabled ? ' · Mono' : ''}
                {loudnessNormalizeEnabled ? ' · Normalized' : ''}
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2.5 cursor-pointer">
                <span className="text-[#C7D4EA]">Include current timestamp ({formatClockSec(currentTime)})</span>
                <input
                  type="checkbox"
                  checked={includeTimestamp}
                  onChange={(e) => setIncludeTimestamp(e.target.checked)}
                  className="accent-[#00F0FF] w-4 h-4"
                />
              </label>

              {(sourceType === 'file' || sourceType === 'sample') && (
                <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2.5 cursor-pointer">
                  <span className="text-[#C7D4EA]">Embed local video file inside .veloxshare.json (max 12 MB)</span>
                  <input
                    type="checkbox"
                    checked={includeLocalMedia}
                    onChange={(e) => setIncludeLocalMedia(e.target.checked)}
                    className="accent-[#00F0FF] w-4 h-4"
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-[#C7D4EA]">Allow recipient to open on host website (optional)</p>
                  <p className="text-[11px] text-[#8A9BB8]">Off by default so playback stays strictly inside Velox.</p>
                </div>
                <input
                  type="checkbox"
                  checked={includeHostLink}
                  onChange={(e) => setIncludeHostLink(e.target.checked)}
                  className="accent-[#00F0FF] w-4 h-4 shrink-0"
                />
              </label>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={200}
                placeholder="Optional message for the recipient..."
                aria-label="Share note"
                className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy || sourceType === 'file' || sourceType === 'sample'}
                onClick={() => void handleCreateCode()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition disabled:opacity-45"
              >
                <Share2 className="w-3.5 h-3.5" />
                Get Share Code
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportFile()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
              >
                <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                Export Share File
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveLocally}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
              >
                <Inbox className="w-3.5 h-3.5 text-[#00F0FF]" />
                Save to Inbox
              </button>
            </div>

            {generatedCode && (
              <div className="rounded-lg bg-[#070910] border border-[#00F0FF]/45 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#8A9BB8]">In-App Share Code (valid 24h)</span>
                  <span className="font-mono-tabular text-base font-bold text-[#00F0FF] tracking-wider">
                    {generatedCode}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={generatedLink}
                    aria-label="In-app share link"
                    className="flex-1 min-h-[38px] rounded bg-[#0D111C] border border-[#23304C] px-2.5 text-[11px] font-mono-tabular text-[#C7D4EA]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy('code', generatedCode)}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] px-2.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50"
                  >
                    {copiedId === 'code' ? <Check className="w-3.5 h-3.5 text-[#00F0FF]" /> : <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />}
                    Code
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy('link', generatedLink)}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded bg-[#00F0FF] px-2.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                  >
                    {copiedId === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Link
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleRedeemCode} className="flex items-center gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter share code (e.g. VX-84K2AB)"
                aria-label="Enter Velox share code"
                className="flex-1 min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-4 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] whitespace-nowrap disabled:opacity-45"
              >
                Play in Velox
              </button>
            </form>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.veloxshare.json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
              >
                <FolderOpen className="w-4 h-4 text-[#00F0FF]" />
                Import .veloxshare.json File
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {inbox.length === 0 ? (
                <EmptyStateCard
                  compact
                  visual="shared"
                  title="No locally shared videos yet"
                  description="Import a .veloxshare.json packet from someone else or share your active video with its exact timestamp and speed."
                  actions={[
                    {
                      label: 'Import Share File',
                      onClick: () => fileInputRef.current?.click(),
                      variant: 'primary',
                    },
                    {
                      label: 'Share Active Video',
                      onClick: () => setTab('share'),
                    },
                  ]}
                />
              ) : (
                inbox.map((item) => {
                  const safeHost =
                    item.includeHostLink && item.hostWebsiteUrl && isSafeHttpUrl(item.hostWebsiteUrl)
                      ? item.hostWebsiteUrl
                      : undefined;
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg bg-[#070910] border border-[#23304C] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#E6F1FF] truncate">{item.title}</p>
                        <p className="text-[11px] text-[#8A9BB8] font-mono-tabular truncate">
                          {item.shareCode ? `${item.shareCode} · ` : ''}
                          {item.playbackSpeed.toFixed(2)}x · {formatClockSec(item.resumeSec)}
                          {item.channelName ? ` · ${item.channelName}` : ''}
                        </p>
                        {item.note && (
                          <p className="text-[11px] text-[#C7D4EA] mt-0.5 line-clamp-2">{item.note}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onPlayBundle(item);
                            onClose();
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-3 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Play
                        </button>
                        {safeHost && (
                          <a
                            href={safeHost}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open on host website"
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#00F0FF]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteFromInbox(item.id)}
                          aria-label={`Remove ${item.title}`}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {statusMsg && <p className="text-xs text-[#00F0FF]">{statusMsg}</p>}
        {errorMsg && (
          <p role="alert" className="text-xs text-[#FF6B9A]">
            {errorMsg}
          </p>
        )}
      </div>
    </div>
  );
};
