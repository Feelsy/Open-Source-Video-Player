import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Search,
  VolumeX,
  X,
} from 'lucide-react';
import { LiveChatMessage, LiveChatResponse } from '../types';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';

interface LiveChatPanelProps {
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  videoId?: string;
  sourceUrl?: string;
  onLiveDetected?: (info: {
    isLive: boolean;
    provider: LiveChatResponse['provider'];
    viewerCountText?: string;
    hasChat: boolean;
  }) => void;
  onClose: () => void;
}

const MAX_MESSAGES = 250;

function isSafeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const LiveChatPanel: React.FC<LiveChatPanelProps> = ({
  sourceType,
  videoId,
  sourceUrl,
  onLiveDetected,
  onClose,
}) => {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [provider, setProvider] = useState<LiveChatResponse['provider']>('none');
  const [isLive, setIsLive] = useState<boolean>(false);
  const [viewerCountText, setViewerCountText] = useState<string>('');
  const [channelName, setChannelName] = useState<string>('');
  const [embedChatUrl, setEmbedChatUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [viewMode, setViewMode] = useState<'feed' | 'embed'>('feed');
  const [paused, setPaused] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mutedAuthors, setMutedAuthors] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const continuationRef = useRef<string | null>(null);
  const apiKeyRef = useRef<string | null>(null);
  const clientVersionRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;
  const onLiveDetectedRef = useRef(onLiveDetected);
  onLiveDetectedRef.current = onLiveDetected;

  const canQuery =
    (sourceType === 'youtube' && Boolean(videoId)) ||
    (sourceType === 'twitch' && Boolean(videoId)) ||
    ((sourceType === 'url' || sourceType === 'hls' || sourceType === 'vimeo') &&
      Boolean(sourceUrl && /^https?:\/\//i.test(sourceUrl)));

  const clearPoll = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const mergeMessages = useCallback((incoming: LiveChatMessage[]) => {
    if (!incoming || incoming.length === 0) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const added = incoming.filter((m) => m.id && !seen.has(m.id));
      if (added.length === 0) return prev;
      const merged = [...prev, ...added];
      return merged.length > MAX_MESSAGES ? merged.slice(merged.length - MAX_MESSAGES) : merged;
    });
  }, []);

  const fetchBatch = useCallback(
    async (isInitial: boolean) => {
      if (!canQuery) return;
      if (!isInitial && document.visibilityState === 'hidden') {
        pollTimerRef.current = window.setTimeout(() => void fetchBatch(false), 5000);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (isInitial) {
        setLoading(true);
        setError('');
        setNote('');
      }

      try {
        const params = new URLSearchParams();
        const host =
          typeof window !== 'undefined' && window.location.hostname
            ? window.location.hostname
            : 'localhost';
        params.set('embedDomain', host);

        if (
          !isInitial &&
          continuationRef.current &&
          apiKeyRef.current &&
          sourceType === 'youtube'
        ) {
          params.set('continuation', continuationRef.current);
          params.set('apiKey', apiKeyRef.current);
          if (clientVersionRef.current) {
            params.set('clientVersion', clientVersionRef.current);
          }
        } else if (sourceType === 'youtube' && videoId) {
          params.set('videoId', videoId);
        } else if (sourceType === 'twitch' && videoId) {
          params.set('channel', videoId);
        } else if (sourceUrl) {
          params.set('url', sourceUrl);
        }

        const res = await fetch(`/api/live-chat?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error('Could not reach live chat from the hosting website.');
        }
        const data = (await res.json()) as LiveChatResponse;

        if (isInitial) {
          setProvider(data.provider || 'none');
          setIsLive(Boolean(data.isLive));
          setViewerCountText(data.viewerCountText || '');
          setChannelName(data.channelName || '');
          const safeEmbed = isSafeHttpsUrl(data.embedChatUrl);
          setEmbedChatUrl(safeEmbed);
          setNote(data.note || '');
          if (data.provider === 'twitch' && safeEmbed) {
            setViewMode('embed');
          } else {
            setViewMode('feed');
          }
          onLiveDetectedRef.current?.({
            isLive: Boolean(data.isLive),
            provider: data.provider || 'none',
            viewerCountText: data.viewerCountText,
            hasChat: Boolean(
              (data.messages && data.messages.length > 0) ||
                data.continuation ||
                safeEmbed
            ),
          });
        }

        if (Array.isArray(data.messages) && data.messages.length > 0) {
          mergeMessages(data.messages);
        }

        if (data.continuation) {
          continuationRef.current = data.continuation;
        }
        if (data.apiKey) {
          apiKeyRef.current = data.apiKey;
        }
        if (data.clientVersion) {
          clientVersionRef.current = data.clientVersion;
        }

        if (data.continuation && data.apiKey && sourceType === 'youtube') {
          const waitMs = Math.max(2500, Math.min(15000, data.pollIntervalMs || 4000));
          pollTimerRef.current = window.setTimeout(() => {
            void fetchBatch(false);
          }, waitMs);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (isInitial) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to extract live chat from this website.'
          );
        } else {
          // Retry gracefully on transient poll hiccup
          pollTimerRef.current = window.setTimeout(() => void fetchBatch(false), 7000);
        }
      } finally {
        if (isInitial) setLoading(false);
      }
    },
    [canQuery, sourceType, videoId, sourceUrl, mergeMessages]
  );

  // Reset & fetch when active stream source changes
  useEffect(() => {
    clearPoll();
    continuationRef.current = null;
    apiKeyRef.current = null;
    clientVersionRef.current = null;
    setMessages([]);
    setProvider('none');
    setIsLive(false);
    setViewerCountText('');
    setChannelName('');
    setEmbedChatUrl(null);
    setNote('');
    setError('');
    setMutedAuthors([]);
    setSearchQuery('');
    setPaused(false);

    if (canQuery) {
      void fetchBatch(true);
    }

    return () => {
      clearPoll();
    };
  }, [canQuery, sourceType, videoId, sourceUrl, clearPoll, fetchBatch]);

  // Auto-scroll to latest message when not paused
  useEffect(() => {
    if (pausedRef.current || viewMode !== 'feed' || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length, viewMode]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((msg) => {
      if (mutedAuthors.includes(msg.authorName)) return false;
      if (!q) return true;
      return (
        msg.message.toLowerCase().includes(q) ||
        msg.authorName.toLowerCase().includes(q)
      );
    });
  }, [messages, mutedAuthors, searchQuery]);

  const handleCopyMessage = async (msg: LiveChatMessage) => {
    try {
      await navigator.clipboard.writeText(`${msg.authorName}: ${msg.message}`);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleMuteAuthor = (author: string) => {
    setMutedAuthors((prev) => (prev.includes(author) ? prev : [...prev, author]));
  };

  const safeExternalEmbed = isSafeHttpsUrl(embedChatUrl);

  return (
    <aside
      aria-label="Livestream live chat"
      className="w-full lg:w-[340px] shrink-0 rounded-lg bg-[#070910] border border-[#23304C] flex flex-col overflow-hidden h-[380px] lg:h-full lg:min-h-[340px]"
    >
      {/* Header */}
      <div className="px-3 py-2 bg-[#0D111C] border-b border-[#23304C] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
            <span className="text-xs font-display font-bold tracking-wide text-[#E6F1FF] truncate">
              Live Chat
            </span>
            {isLive && (
              <span className="text-[10px] font-mono-tabular font-bold text-[#FF4D7D]">
                · LIVE
              </span>
            )}
          </div>
          {(channelName || viewerCountText) && (
            <p className="text-[10px] text-[#8A9BB8] truncate mt-0.5 font-mono-tabular">
              {[channelName, viewerCountText].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {viewMode === 'feed' && messages.length > 0 && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-pressed={paused}
              title={paused ? 'Resume auto-scroll' : 'Pause auto-scroll'}
              aria-label={paused ? 'Resume live chat scroll' : 'Pause live chat scroll'}
              className={`min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md border transition ${
                paused
                  ? 'bg-[#00F0FF]/15 border-[#00F0FF]/60 text-[#00F0FF]'
                  : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
              }`}
            >
              {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              clearPoll();
              continuationRef.current = null;
              apiKeyRef.current = null;
              void fetchBatch(true);
            }}
            title="Refresh live chat"
            aria-label="Refresh live chat"
            className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50 transition"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-[#00F0FF]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Hide live chat"
            aria-label="Close live chat panel"
            className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF] transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Switch + Search (only when extracted feed or embed toggle applies) */}
      {(safeExternalEmbed || messages.length > 0) && (
        <div className="px-2.5 py-2 border-b border-[#23304C] bg-[#0A0E17] space-y-2 shrink-0">
          {safeExternalEmbed && (
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#070910] border border-[#23304C]">
              <button
                type="button"
                onClick={() => setViewMode('feed')}
                className={`min-h-[28px] rounded text-[11px] font-semibold transition ${
                  viewMode === 'feed'
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Extracted Feed
              </button>
              <button
                type="button"
                onClick={() => setViewMode('embed')}
                className={`min-h-[28px] rounded text-[11px] font-semibold transition ${
                  viewMode === 'embed'
                    ? 'bg-[#00F0FF] text-[#07080D]'
                    : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                Host Embed
              </button>
            </div>
          )}

          {viewMode === 'feed' && messages.length > 0 && (
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-[#5E708F] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter chat..."
                  aria-label="Filter live chat messages"
                  className="w-full min-h-[30px] rounded bg-[#070910] border border-[#23304C] pl-6 pr-6 text-[11px] text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear chat filter"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#8A9BB8] hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {mutedAuthors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMutedAuthors([])}
                  className="min-h-[30px] px-2 rounded bg-[#151B2B] border border-[#293858] text-[10px] text-[#00F0FF] whitespace-nowrap"
                >
                  Unmute ({mutedAuthors.length})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Content */}
      {viewMode === 'embed' && safeExternalEmbed ? (
        <div className="flex-1 min-h-0 flex flex-col bg-black">
          <iframe
            src={safeExternalEmbed}
            title="Hosted livestream chat"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
            className="w-full flex-1 border-0 bg-[#0D111C]"
          />
          <div className="px-2.5 py-1.5 bg-[#0D111C] border-t border-[#23304C] flex items-center justify-between text-[10px] text-[#8A9BB8]">
            <span>Embedded from host site</span>
            <a
              href={safeExternalEmbed}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 text-[#00F0FF] hover:underline"
            >
              Pop out
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>
      ) : (
        <div
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            if (!atBottom && !paused) {
              setPaused(true);
            }
          }}
          className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5"
        >
          {loading && messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-center p-4">
              <Loader2 className="w-5 h-5 animate-spin text-[#00F0FF]" />
              <p className="text-xs text-[#8A9BB8]">Extracting live chat from host...</p>
            </div>
          ) : error && messages.length === 0 ? (
            <div className="h-full flex items-center justify-center p-2">
              <ActionableErrorBanner
                compact
                kind="network"
                error={error}
                title="Live chat unavailable"
                actions={[
                  {
                    label: 'Retry',
                    onClick: () => void fetchBatch(true),
                    variant: 'primary',
                    icon: <RefreshCw className="w-3.5 h-3.5" />,
                  },
                  ...(safeExternalEmbed
                    ? [
                        {
                          label: 'Host Embed',
                          onClick: () => setViewMode('embed'),
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="h-full flex items-center justify-center p-1">
              <EmptyStateCard
                compact
                visual={searchQuery ? 'filter' : 'chat'}
                title={
                  searchQuery
                    ? 'No matching messages'
                    : !canQuery
                      ? 'Waiting for a livestream'
                      : provider === 'twitch' && safeExternalEmbed
                        ? 'Twitch uses embedded chat'
                        : 'No chat messages yet'
                }
                description={
                  searchQuery
                    ? 'Clear the filter to see all live chat messages again.'
                    : !canQuery
                      ? 'Load a YouTube Live, Twitch, or livestream link to extract chat here.'
                      : provider === 'twitch' && safeExternalEmbed
                        ? 'Switch to Host Embed to read and follow Twitch chat live.'
                        : note || 'Messages will appear here as soon as viewers start chatting.'
                }
                actions={[
                  ...(searchQuery
                    ? [
                        {
                          label: 'Clear Filter',
                          onClick: () => setSearchQuery(''),
                          variant: 'primary' as const,
                        },
                      ]
                    : []),
                  ...(safeExternalEmbed && viewMode === 'feed'
                    ? [
                        {
                          label: 'Open Host Embed',
                          onClick: () => setViewMode('embed'),
                          variant: 'primary' as const,
                        },
                      ]
                    : []),
                  ...(!searchQuery && canQuery && !(provider === 'twitch' && safeExternalEmbed)
                    ? [
                        {
                          label: 'Refresh',
                          onClick: () => void fetchBatch(true),
                          icon: <RefreshCw className="w-3.5 h-3.5" />,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const safeAvatar = isSafeHttpsUrl(msg.authorAvatarUrl);
              const badgeColor =
                msg.authorBadge === 'owner'
                  ? 'text-[#FBBF24]'
                  : msg.authorBadge === 'moderator'
                    ? 'text-[#60A5FA]'
                    : msg.authorBadge === 'member'
                      ? 'text-[#34D399]'
                      : '';
              const badgeText =
                msg.authorBadge === 'owner'
                  ? 'OWNER'
                  : msg.authorBadge === 'moderator'
                    ? 'MOD'
                    : msg.authorBadge === 'member'
                      ? 'MEMBER'
                      : '';

              return (
                <div
                  key={msg.id}
                  className={`group rounded-lg px-2 py-1.5 text-xs transition ${
                    msg.isSuperChat
                      ? 'bg-[#F59E0B]/15 border border-[#F59E0B]/45'
                      : 'hover:bg-[#111827]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {safeAvatar ? (
                      <img
                        src={safeAvatar}
                        alt=""
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-5 h-5 rounded-full object-cover shrink-0 mt-0.5 bg-[#151B2B]"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-full bg-[#151B2B] border border-[#293858] text-[9px] font-bold text-[#00F0FF] flex items-center justify-center shrink-0 mt-0.5 uppercase"
                      >
                        {msg.authorName.slice(0, 1) || '?'}
                      </span>
                    )}

                    <div className="min-w-0 flex-1 break-words leading-snug">
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <span
                          className={`font-semibold text-[11px] ${
                            msg.authorBadge === 'owner'
                              ? 'text-[#FBBF24]'
                              : msg.authorBadge === 'moderator'
                                ? 'text-[#60A5FA]'
                                : 'text-[#9FB2CF]'
                          }`}
                        >
                          {msg.authorName}
                        </span>
                        {badgeText && (
                          <span className={`text-[9px] font-mono-tabular font-bold ${badgeColor}`}>
                            {badgeText}
                          </span>
                        )}
                        {msg.isSuperChat && msg.amountText && (
                          <span className="text-[10px] font-mono-tabular font-bold text-[#FBBF24]">
                            {msg.amountText}
                          </span>
                        )}
                        {msg.timestampText && (
                          <span className="text-[10px] font-mono-tabular text-[#5E708F]">
                            {msg.timestampText}
                          </span>
                        )}
                      </div>
                      <p className="text-[#E6F1FF] text-[12px] mt-0.5 whitespace-pre-wrap">
                        {msg.message}
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(msg)}
                        title="Copy message"
                        aria-label={`Copy message from ${msg.authorName}`}
                        className="p-1 rounded text-[#8A9BB8] hover:text-[#00F0FF]"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-[#00F0FF]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMuteAuthor(msg.authorName)}
                        title={`Hide messages from ${msg.authorName}`}
                        aria-label={`Mute ${msg.authorName}`}
                        className="p-1 rounded text-[#8A9BB8] hover:text-[#FF6B9A]"
                      >
                        <VolumeX className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Footer Jump to Latest when paused */}
      {viewMode === 'feed' && paused && filteredMessages.length > 0 && (
        <button
          type="button"
          onClick={() => {
            setPaused(false);
            if (listRef.current) {
              listRef.current.scrollTop = listRef.current.scrollHeight;
            }
          }}
          className="w-full py-1.5 bg-[#00F0FF] text-[#07080D] text-[11px] font-bold hover:opacity-90 transition shrink-0"
        >
          Jump to latest messages
        </button>
      )}
    </aside>
  );
};
