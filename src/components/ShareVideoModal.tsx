import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  FolderOpen,
  Inbox,
  Link2,
  ListPlus,
  Loader2,
  LogIn,
  Play,
  Send,
  Share2,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AppDialog } from './AppDialog';
import { LinkShareRequest, LocalShareBundle, VideoDetailsMetadata } from '../types';
import {
  MAX_EMBEDDED_SHARE_BYTES,
  blobToDataUrl,
  buildInAppShareLink,
  createServerShareCode,
  downloadShareBundleFile,
  downloadUrlShortcutFile,
  fetchServerShareCode,
  parseAnyLinkOrShareFile,
} from '../utils/localShare';
import { formatClockSec } from '../utils/appWatchHistory';
import { EmptyStateCard } from './StateViews';
import { isSafeHttpUrl, sanitizeSafeMediaSrc } from '../utils/runtimeValidation';
import { evaluateLinkCompatibilityLocal } from '../utils/fileCompatibility';
import { sendLinkShareToUser } from '../utils/linkShareService';
import { formatFriendlyFirestoreError } from '../utils/firebaseClient';
import { requestSafeLinkOpen } from '../utils/safeLinkGuard';
import {
  buildSharePosterUrl,
  readLiveDocumentAccentHex,
  readLiveDocumentThemeBg,
} from '../utils/sharePoster';
import { VeloxBrandMark } from './VeloxBrandMark';

interface ShareAuthUserSummary {
  uid: string;
  email?: string | null;
  emailVerified?: boolean;
  displayName?: string | null;
}

interface ShareVideoModalProps {
  isOpen: boolean;
  initialTab?: 'share' | 'receive';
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
  onAddPendingLocal: (bundle: LocalShareBundle) => void;
  onAcceptLocalPending: (bundle: LocalShareBundle, action: 'play' | 'queue') => void;
  onDeclineLocalPending: (id: string) => void;
  onDeleteFromInbox: (id: string) => void;
  onPlayBundle: (bundle: LocalShareBundle) => void;
  authUser?: ShareAuthUserSummary | null;
  senderDisplayName?: string;
  onSignIn?: () => void;
  cloudIncomingShares: LinkShareRequest[];
  cloudSentShares: LinkShareRequest[];
  onAcceptCloudShare: (item: LinkShareRequest, action: 'play' | 'queue') => Promise<void>;
  onDeclineCloudShare: (item: LinkShareRequest) => Promise<void>;
  onDeleteCloudShare: (item: LinkShareRequest) => Promise<void>;
  onOpenWatchRoom?: () => void;
  watchRoomCode?: string;
}

export const ShareVideoModal: React.FC<ShareVideoModalProps> = ({
  isOpen,
  initialTab = 'share',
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
  onAddPendingLocal,
  onAcceptLocalPending,
  onDeclineLocalPending,
  onDeleteFromInbox,
  onPlayBundle,
  authUser,
  senderDisplayName,
  onSignIn,
  cloudIncomingShares,
  cloudSentShares,
  onAcceptCloudShare,
  onDeclineCloudShare,
  onDeleteCloudShare,
  onOpenWatchRoom,
  watchRoomCode,
}) => {
  const [tab, setTab] = useState<'share' | 'receive'>(initialTab);
  const [sendSourceMode, setSendSourceMode] = useState<'current' | 'custom'>('current');
  const [customLinkUrl, setCustomLinkUrl] = useState('');
  const [customLinkTitle, setCustomLinkTitle] = useState('');
  const [customFileName, setCustomFileName] = useState('');
  const [customSourceKind, setCustomSourceKind] = useState<'link' | 'file-bundle'>('link');
  const [recipientEmail, setRecipientEmail] = useState('');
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
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sendFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setStatusMsg('');
      setErrorMsg('');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const pendingCloud = cloudIncomingShares.filter((item) => item.status === 'pending');
  const pendingLocal = inbox.filter((item) => item.approvalStatus === 'pending');
  const savedInbox = inbox.filter((item) => item.approvalStatus !== 'pending');
  const totalPendingCount = pendingCloud.length + pendingLocal.length;

  const computeCurrentHostUrl = (): string | undefined => {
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

  const getCurrentPlayableUrl = (): string | undefined => {
    if (sourceType === 'youtube' && embedVideoId) {
      return `https://www.youtube.com/watch?v=${embedVideoId}`;
    }
    if (sourceType === 'vimeo' && embedVideoId) {
      return `https://vimeo.com/${embedVideoId}`;
    }
    if (activeOriginalUrl && isSafeHttpUrl(activeOriginalUrl)) {
      return activeOriginalUrl;
    }
    if (activeMediaUrl && !activeMediaUrl.startsWith('blob:') && isSafeHttpUrl(activeMediaUrl)) {
      return activeMediaUrl;
    }
    return undefined;
  };

  const effectiveSendUrl =
    sendSourceMode === 'custom' ? customLinkUrl.trim() : getCurrentPlayableUrl() || '';
  const effectiveSendTitle =
    sendSourceMode === 'custom'
      ? customLinkTitle.trim() || customFileName || 'Shared Link'
      : (details?.title || sourceLabel || 'Shared Velox Video').slice(0, 200);
  const sendUrlCompat = effectiveSendUrl
    ? evaluateLinkCompatibilityLocal(effectiveSendUrl)
    : null;

  const buildBasePayload = () => {
    const isCustom = sendSourceMode === 'custom';
    const hostUrl = isCustom
      ? isSafeHttpUrl(customLinkUrl.trim())
        ? customLinkUrl.trim()
        : undefined
      : computeCurrentHostUrl();
    const playableStreamUrl = isCustom
      ? isSafeHttpUrl(customLinkUrl.trim())
        ? customLinkUrl.trim()
        : undefined
      : getCurrentPlayableUrl();

    return {
      title: effectiveSendTitle.slice(0, 200),
      sourceKind: isCustom ? ('url' as const) : sourceType,
      sourceUrl: playableStreamUrl,
      videoId: isCustom ? undefined : embedVideoId || undefined,
      channelName: isCustom ? undefined : details?.channelName?.slice(0, 120) || undefined,
      thumbnailUrl:
        !isCustom && details?.thumbnailUrl && sanitizeSafeMediaSrc(details.thumbnailUrl)
          ? details.thumbnailUrl
          : undefined,
      descriptionSnippet:
        !isCustom && details?.description ? details.description.slice(0, 600) : undefined,
      durationSec: !isCustom && duration > 0 ? Math.round(duration) : undefined,
      resumeSec: !isCustom && includeTimestamp ? Math.max(0, Math.round(currentTime)) : 0,
      playbackSpeed: speed,
      audioOnlyMode: !isCustom ? audioOnlyMode : false,
      monoAudioEnabled: !isCustom ? monoAudioEnabled : false,
      loudnessNormalizeEnabled: !isCustom ? loudnessNormalizeEnabled : false,
      includeHostLink: isCustom ? true : includeHostLink,
      hostWebsiteUrl: isCustom || includeHostLink ? hostUrl : undefined,
      note: note.trim().slice(0, 320) || undefined,
      fileName: isCustom && customFileName ? customFileName : undefined,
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

  const handlePickFileToSend = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const parsed = await parseAnyLinkOrShareFile(file);
      if (!parsed.sourceUrl) {
        throw new Error('This file does not contain a web link that can be sent directly.');
      }
      setSendSourceMode('custom');
      setCustomLinkUrl(parsed.sourceUrl);
      setCustomLinkTitle(parsed.title || file.name);
      setCustomFileName(file.name);
      setCustomSourceKind('file-bundle');
      setStatusMsg(`Loaded link from "${file.name}". Ready to send or export.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read that link file.');
    }
  };

  const handleSendToUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    if (!authUser) {
      setErrorMsg('Sign in first to send a link directly to another user.');
      return;
    }
    if (!authUser.emailVerified) {
      setErrorMsg('Verify your email address first before sending direct links.');
      return;
    }
    if (!effectiveSendUrl) {
      setErrorMsg(
        sendSourceMode === 'custom'
          ? 'Paste a link or attach a link file to send.'
          : 'The current video is a local file. Switch to "Custom Link / File" or use "Export Share File".'
      );
      return;
    }
    if (sendUrlCompat?.status === 'incompatible') {
      setErrorMsg(sendUrlCompat.message);
      return;
    }
    if (!recipientEmail.trim()) {
      setErrorMsg('Enter the recipient’s email address.');
      return;
    }

    setBusy(true);
    try {
      const sent = await sendLinkShareToUser({
        recipientEmail: recipientEmail.trim(),
        senderName: senderDisplayName || authUser.displayName || 'Velox User',
        title: effectiveSendTitle,
        url: effectiveSendUrl,
        sourceKind: sendSourceMode === 'custom' ? customSourceKind : 'link',
        fileName: sendSourceMode === 'custom' ? customFileName : '',
        note: note.trim(),
        playbackSpeed: speed,
        resumeSec: sendSourceMode === 'current' && includeTimestamp ? Math.max(0, Math.round(currentTime)) : 0,
      });
      setStatusMsg(
        `Sent "${sent.title}" to ${sent.recipientEmail}. They can accept or decline it in their Incoming tab.`
      );
      setRecipientEmail('');
      setNote('');
    } catch (err) {
      setErrorMsg(formatFriendlyFirestoreError(err, 'Unable to send link request.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCode = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (sendSourceMode === 'custom' && !effectiveSendUrl) {
      setErrorMsg('Paste a link or pick a link file before creating a share code.');
      return;
    }
    if (sendUrlCompat?.status === 'incompatible') {
      setErrorMsg(sendUrlCompat.message);
      return;
    }
    setBusy(true);
    try {
      const payload = buildBasePayload();
      const { shareCode, bundle } = await createServerShareCode(payload);
      setGeneratedCode(shareCode);
      setGeneratedLink(
        buildInAppShareLink(shareCode, {
          title: payload.title,
          startSec: payload.resumeSec,
          speed: payload.playbackSpeed,
          accentHex: readLiveDocumentAccentHex(),
          themeBg: readLiveDocumentThemeBg(),
        })
      );
      onSaveToInbox({ ...bundle, approvalStatus: 'accepted' });
      setStatusMsg(
        `Created share code ${shareCode}. Recipients will be prompted to accept or decline before playing.`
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
        approvalStatus: 'accepted',
        createdAt: Date.now(),
      };

      if (
        sendSourceMode === 'current' &&
        includeLocalMedia &&
        (sourceType === 'file' || sourceType === 'sample') &&
        activeMediaUrl.startsWith('blob:')
      ) {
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
      setStatusMsg('Exported .veloxshare.json file and saved a copy in your inbox.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export shareable file.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportUrlShortcut = () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!effectiveSendUrl) {
      setErrorMsg('No web link available to export as a .url file.');
      return;
    }
    try {
      downloadUrlShortcutFile(effectiveSendTitle, effectiveSendUrl);
      setStatusMsg('Downloaded a universal .url link file you can send through any app.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export .url file.');
    }
  };

  const handleSaveLocally = () => {
    setErrorMsg('');
    const base = buildBasePayload();
    const bundle: LocalShareBundle = {
      version: 1,
      id: `share-local-${Date.now()}`,
      ...base,
      approvalStatus: 'accepted',
      createdAt: Date.now(),
    };
    onSaveToInbox(bundle);
    setStatusMsg('Saved to your inbox for quick replay.');
  };

  const handleRedeemCodeForReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!codeInput.trim()) return;
    setBusy(true);
    try {
      const bundle = await fetchServerShareCode(codeInput);
      onAddPendingLocal({ ...bundle, approvalStatus: 'pending' });
      setCodeInput('');
      setStatusMsg('Added to Pending Requests below — review and click Accept & Play or Decline.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load share code.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFileForReview = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setBusy(true);
    try {
      const bundle = await parseAnyLinkOrShareFile(file);
      onAddPendingLocal({ ...bundle, approvalStatus: 'pending' });
      setStatusMsg(`Imported "${file.name}" into Pending Requests — review and accept or decline.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open link file.');
    } finally {
      setBusy(false);
    }
  };

  const renderCompatibilityTag = (url?: string) => {
    if (!url) return null;
    const compat = evaluateLinkCompatibilityLocal(url);
    if (compat.status === 'idle') return null;
    return (
      <span
        className={`inline-flex items-center gap-1 text-[10px] font-medium ${
          compat.status === 'incompatible'
            ? 'text-[#FF6B9A]'
            : compat.status === 'warning'
              ? 'text-[#FBBF24]'
              : compat.status === 'compatible'
                ? 'text-[#00F0FF]'
                : 'text-[#8A9BB8]'
        }`}
      >
        {compat.status === 'incompatible' ? (
          <XCircle className="w-3 h-3 shrink-0" />
        ) : compat.status === 'warning' ? (
          <AlertTriangle className="w-3 h-3 shrink-0" />
        ) : compat.status === 'compatible' ? (
          <CheckCircle2 className="w-3 h-3 shrink-0" />
        ) : (
          <Link2 className="w-3 h-3 shrink-0" />
        )}
        {compat.label}
      </span>
    );
  };

  return (
    <AppDialog
      open={isOpen}
      onClose={onClose}
      size="lg"
      title="Send & Receive Links"
      subtitle="Send a link or link file to someone directly, or review incoming links before accepting."
      icon={<VeloxBrandMark size={22} />}
    >
      <div className="space-y-4">

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          <button
            type="button"
            onClick={() => setTab('share')}
            className={`min-h-[42px] rounded-md text-xs font-bold transition inline-flex items-center justify-center gap-1.5 ${
              tab === 'share'
                ? 'bg-[#00F0FF] text-[#07080D]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            Send Link / File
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
            Incoming
            {totalPendingCount > 0 ? (
              <span
                className={`ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full px-1 text-[10px] font-bold font-mono-tabular ${
                  tab === 'receive'
                    ? 'bg-[#07080D] text-[#00F0FF]'
                    : 'bg-[#00F0FF] text-[#07080D]'
                }`}
              >
                {totalPendingCount}
              </span>
            ) : (
              <span className="font-mono-tabular opacity-75">({savedInbox.length})</span>
            )}
          </button>
        </div>

        {onOpenWatchRoom && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-[#090D16] border border-[#23304C] px-3 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-[#00F0FF] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E6F1FF] truncate">
                  {watchRoomCode
                    ? `Active Watch Room · ${watchRoomCode}`
                    : 'Watch together in real time'}
                </p>
                <p className="text-[11px] text-[#8A9BB8] truncate">
                  Share one link so guests sync to your play, pause &amp; speed.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWatchRoom();
              }}
              className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition whitespace-nowrap shrink-0"
            >
              {watchRoomCode ? 'Open Room' : 'Start Room'}
            </button>
          </div>
        )}

        {tab === 'share' ? (
          <div className="space-y-4">
            {/* Source Toggle */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSendSourceMode('current')}
                className={`flex-1 min-h-[36px] rounded-lg border text-xs font-semibold transition ${
                  sendSourceMode === 'current'
                    ? 'bg-[#151B2B] border-[#00F0FF]/60 text-[#00F0FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Current Video
              </button>
              <button
                type="button"
                onClick={() => setSendSourceMode('custom')}
                className={`flex-1 min-h-[36px] rounded-lg border text-xs font-semibold transition ${
                  sendSourceMode === 'custom'
                    ? 'bg-[#151B2B] border-[#00F0FF]/60 text-[#00F0FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Custom Link / File
              </button>
            </div>

            {sendSourceMode === 'current' ? (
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
            ) : (
              <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#C7D4EA]">
                    Paste a link or attach a link file
                  </span>
                  <div>
                    <input
                      ref={sendFileInputRef}
                      type="file"
                      accept=".veloxshare.json,.json,.url,.webloc,.txt,.html,.htm,application/json,text/plain,text/html"
                      onChange={(e) => void handlePickFileToSend(e)}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => sendFileInputRef.current?.click()}
                      className="min-h-[32px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      Pick Link File
                    </button>
                  </div>
                </div>
                <input
                  type="url"
                  value={customLinkUrl}
                  onChange={(e) => {
                    setCustomLinkUrl(e.target.value);
                    setCustomFileName('');
                    setCustomSourceKind('link');
                  }}
                  placeholder="https://..."
                  aria-label="Link URL to send"
                  className="w-full min-h-[40px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                />
                <input
                  type="text"
                  value={customLinkTitle}
                  onChange={(e) => setCustomLinkTitle(e.target.value)}
                  maxLength={160}
                  placeholder="Optional title (e.g. Lecture replay)"
                  aria-label="Optional title for link"
                  className="w-full min-h-[40px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                />
                {customLinkUrl.trim() && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {renderCompatibilityTag(customLinkUrl.trim())}
                    {customFileName && (
                      <span className="text-[10px] text-[#8A9BB8] truncate max-w-[200px]">
                        From: {customFileName}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Direct Send to User */}
            <form
              onSubmit={(e) => void handleSendToUser(e)}
              className="rounded-lg bg-[#070910] border border-[#293858] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Send directly to a user
                </p>
                <span className="text-[10px] text-[#8A9BB8]">Requires their acceptance</span>
              </div>

              {!authUser ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A9BB8]">
                  <span>Sign in to send links directly to another user&apos;s inbox.</span>
                  {onSignIn && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Sign in
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="Recipient email address"
                      aria-label="Recipient email address"
                      className="flex-1 min-h-[40px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                    />
                    <button
                      type="submit"
                      disabled={busy || !recipientEmail.trim() || !effectiveSendUrl || sendUrlCompat?.status === 'incompatible'}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition disabled:opacity-45 whitespace-nowrap"
                    >
                      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Send Request
                    </button>
                  </div>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                    placeholder="Optional message for the recipient..."
                    aria-label="Share note"
                    className="w-full min-h-[38px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                  />
                </div>
              )}
            </form>

            {sendSourceMode === 'current' && (
              <div className="space-y-2 text-xs">
                <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2 cursor-pointer">
                  <span className="text-[#C7D4EA]">Include current timestamp ({formatClockSec(currentTime)})</span>
                  <input
                    type="checkbox"
                    checked={includeTimestamp}
                    onChange={(e) => setIncludeTimestamp(e.target.checked)}
                    className="accent-[#00F0FF] w-4 h-4"
                  />
                </label>

                {(sourceType === 'file' || sourceType === 'sample') && (
                  <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2 cursor-pointer">
                    <span className="text-[#C7D4EA]">Embed local video file inside .veloxshare.json (max 12 MB)</span>
                    <input
                      type="checkbox"
                      checked={includeLocalMedia}
                      onChange={(e) => setIncludeLocalMedia(e.target.checked)}
                      className="accent-[#00F0FF] w-4 h-4"
                    />
                  </label>
                )}

                <label className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2 cursor-pointer">
                  <div>
                    <p className="text-[#C7D4EA]">Allow recipient to open on host website</p>
                    <p className="text-[11px] text-[#8A9BB8]">Off by default to keep playback inside Velox.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeHostLink}
                    onChange={(e) => setIncludeHostLink(e.target.checked)}
                    className="accent-[#00F0FF] w-4 h-4 shrink-0"
                  />
                </label>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[#8A9BB8]">
                Or share via code or downloadable link file:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={busy || (sendSourceMode === 'current' && (sourceType === 'file' || sourceType === 'sample')) || (sendSourceMode === 'custom' && !effectiveSendUrl)}
                  onClick={() => void handleCreateCode()}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Share Code
                </button>
                <button
                  type="button"
                  disabled={busy || !effectiveSendUrl}
                  onClick={handleExportUrlShortcut}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Export .url
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleExportFile()}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Share File
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveLocally}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-45"
                >
                  <Inbox className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Save Local
                </button>
              </div>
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
                <div className="overflow-hidden rounded-[var(--vx-radius-sm)] border border-[var(--vx-border)] bg-[var(--vx-surface-deep)]">
                  <img
                    src={buildSharePosterUrl({
                      title: effectiveSendTitle,
                      startSec: sendSourceMode === 'current' && includeTimestamp ? currentTime : 0,
                      speed,
                      accentHex: readLiveDocumentAccentHex(),
                      themeBg: readLiveDocumentThemeBg(),
                    })}
                    alt={`Share preview card for ${effectiveSendTitle}`}
                    loading="lazy"
                    className="w-full aspect-[1200/630] object-cover"
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Import Share Code or Link File for Review */}
            <div className="space-y-2">
              <form onSubmit={(e) => void handleRedeemCodeForReview(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter share code (e.g. VX-84K2AB)"
                  aria-label="Enter Velox share code"
                  className="flex-1 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="submit"
                  disabled={busy || !codeInput.trim()}
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF]/50 whitespace-nowrap disabled:opacity-45"
                >
                  Load to Review
                </button>
              </form>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".veloxshare.json,.json,.url,.webloc,.txt,.html,.htm,application/json,text/plain,text/html"
                  onChange={(e) => void handleImportFileForReview(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
                >
                  <FolderOpen className="w-4 h-4 text-[#00F0FF]" />
                  Import Link File (.veloxshare.json, .url, .webloc, .txt, .html)
                </button>
              </div>
            </div>

            {/* Pending Requests awaiting user acceptance */}
            {totalPendingCount > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#00F0FF]">
                  Pending Approval ({totalPendingCount})
                </p>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {pendingCloud.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg bg-[#081A22]/75 border border-[#00F0FF]/40 p-3 space-y-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#E6F1FF] truncate">{item.title}</p>
                          <span className="text-[10px] text-[#00F0FF] whitespace-nowrap shrink-0">
                            From {item.senderName}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8A9BB8] truncate">{item.url}</p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {renderCompatibilityTag(item.url)}
                          {item.fileName && (
                            <span className="text-[10px] text-[#8A9BB8] truncate max-w-[160px]">
                              File: {item.fileName}
                            </span>
                          )}
                          <span className="text-[10px] text-[#8A9BB8] font-mono-tabular">
                            {item.playbackSpeed.toFixed(2)}x · {formatClockSec(item.resumeSec)}
                          </span>
                        </div>
                        {item.note && (
                          <p className="text-[11px] text-[#C7D4EA] mt-1 italic">&ldquo;{item.note}&rdquo;</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyItemId === item.id}
                          onClick={async () => {
                            setBusyItemId(item.id);
                            try {
                              await onAcceptCloudShare(item, 'play');
                              onClose();
                            } finally {
                              setBusyItemId(null);
                            }
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-3 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF] disabled:opacity-50"
                        >
                          <Play className="w-3 h-3" />
                          Accept &amp; Play
                        </button>
                        <button
                          type="button"
                          disabled={busyItemId === item.id}
                          onClick={async () => {
                            setBusyItemId(item.id);
                            try {
                              await onAcceptCloudShare(item, 'queue');
                              setStatusMsg(`Accepted "${item.title}" and added to your queue.`);
                            } finally {
                              setBusyItemId(null);
                            }
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 disabled:opacity-50"
                        >
                          <ListPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
                          Queue
                        </button>
                        <button
                          type="button"
                          disabled={busyItemId === item.id}
                          onClick={async () => {
                            setBusyItemId(item.id);
                            try {
                              await onDeclineCloudShare(item);
                              setStatusMsg(`Declined "${item.title}".`);
                            } finally {
                              setBusyItemId(null);
                            }
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#FF6B9A] hover:border-[#FF2A6D]/50 disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}

                  {pendingLocal.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg bg-[#081A22]/75 border border-[#00F0FF]/40 p-3 space-y-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#E6F1FF] truncate">{item.title}</p>
                          <span className="text-[10px] text-[#00F0FF] whitespace-nowrap shrink-0">
                            {item.shareCode
                              ? `Code ${item.shareCode}`
                              : item.fileName
                                ? 'Link File'
                                : 'Shared Link'}
                          </span>
                        </div>
                        {item.sourceUrl && (
                          <p className="text-[11px] text-[#8A9BB8] truncate">{item.sourceUrl}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {renderCompatibilityTag(item.sourceUrl)}
                          {item.fileName && (
                            <span className="text-[10px] text-[#8A9BB8] truncate max-w-[160px]">
                              {item.fileName}
                            </span>
                          )}
                          <span className="text-[10px] text-[#8A9BB8] font-mono-tabular">
                            {item.playbackSpeed.toFixed(2)}x · {formatClockSec(item.resumeSec)}
                          </span>
                        </div>
                        {item.note && (
                          <p className="text-[11px] text-[#C7D4EA] mt-1 italic">&ldquo;{item.note}&rdquo;</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onAcceptLocalPending(item, 'play');
                            onClose();
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF] px-3 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF]"
                        >
                          <Play className="w-3 h-3" />
                          Accept &amp; Play
                        </button>
                        {item.sourceUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              onAcceptLocalPending(item, 'queue');
                              setStatusMsg(`Accepted "${item.title}" and added to your queue.`);
                            }}
                            className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
                          >
                            <ListPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
                            Queue
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onDeclineLocalPending(item.id);
                            setStatusMsg(`Declined "${item.title}".`);
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#FF6B9A] hover:border-[#FF2A6D]/50"
                        >
                          <X className="w-3.5 h-3.5" />
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sent by You */}
            {authUser && cloudSentShares.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#8A9BB8]">
                  Sent by You ({cloudSentShares.length})
                </p>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {cloudSentShares.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#E6F1FF] truncate">{item.title}</p>
                        <p className="text-[10px] text-[#8A9BB8] truncate">
                          To {item.recipientEmail} ·{' '}
                          <span
                            className={
                              item.status === 'accepted'
                                ? 'text-[#00F0FF]'
                                : item.status === 'declined'
                                  ? 'text-[#FF6B9A]'
                                  : 'text-[#FBBF24]'
                            }
                          >
                            {item.status === 'accepted'
                              ? 'Accepted'
                              : item.status === 'declined'
                                ? 'Declined'
                                : 'Pending'}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteCloudShare(item)}
                        aria-label={`Remove sent request ${item.title}`}
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accepted / Saved Inbox */}
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {savedInbox.length === 0 && totalPendingCount === 0 ? (
                <EmptyStateCard
                  compact
                  visual="shared"
                  title="No shared links or files yet"
                  description="Import a link file (.veloxshare.json, .url, .webloc, .txt, .html), enter a share code, or have someone send a link directly to your account."
                  actions={[
                    {
                      label: 'Import Link File',
                      onClick: () => fileInputRef.current?.click(),
                      variant: 'primary',
                    },
                    {
                      label: 'Send a Link',
                      onClick: () => setTab('share'),
                    },
                  ]}
                />
              ) : (
                savedInbox.length > 0 && (
                  <>
                    <p className="text-xs font-semibold text-[#8A9BB8]">
                      Accepted &amp; Saved ({savedInbox.length})
                    </p>
                    {savedInbox.map((item) => {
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
                              <button
                                type="button"
                                onClick={() =>
                                  requestSafeLinkOpen({
                                    url: safeHost,
                                    source: 'share',
                                    savedOriginUrl: item.sourceUrl,
                                    label: item.title,
                                  })
                                }
                                aria-label="Open on host website"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#00F0FF]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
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
                    })}
                  </>
                )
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
    </AppDialog>
  );
};
