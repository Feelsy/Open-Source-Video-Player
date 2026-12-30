import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  ListPlus,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { WatchRoomMedia, WatchRoomSnapshot } from '../types';
import {
  buildWatchRoomInviteUrl,
  type WatchRoomConnectionStatus,
  type WatchRoomPreview,
} from '../hooks/useWatchRoom';
import { isSafeHttpUrl } from '../utils/runtimeValidation';
import { ActionableErrorBanner } from './StateViews';

interface WatchRoomPanelProps {
  room: WatchRoomSnapshot | null;
  status: WatchRoomConnectionStatus;
  isHost: boolean;
  nickname: string;
  onNicknameChange: (name: string) => void;
  error: string;
  pendingInviteCode?: string;
  currentMediaTitle: string;
  canHostCurrentMedia: boolean;
  onStartRoom: (hostName: string) => Promise<{ ok: boolean; code?: string; error?: string }>;
  onLookupRoom: (code: string) => Promise<WatchRoomPreview | null>;
  onJoinRoom: (code: string, guestName: string) => boolean;
  onLeaveRoom: () => void;
  onCloseRoom: () => void;
  onResync?: () => void;
  onSuggestVideo: (url: string, title?: string, note?: string) => boolean;
  onApproveSuggestion: (suggestionId: string, mode: 'queue' | 'play-now') => boolean;
  onSkipSuggestion: (suggestionId: string) => boolean;
  onPlayQueueItem: (itemId: string) => boolean;
  onRemoveQueueItem: (itemId: string) => boolean;
  onDismissInvite?: () => void;
  onClosePanel: () => void;
  currentMedia?: WatchRoomMedia;
}

export const WatchRoomPanel: React.FC<WatchRoomPanelProps> = ({
  room,
  status,
  isHost,
  nickname,
  onNicknameChange,
  error,
  pendingInviteCode = '',
  currentMediaTitle,
  canHostCurrentMedia,
  onStartRoom,
  onLookupRoom,
  onJoinRoom,
  onLeaveRoom,
  onCloseRoom,
  onResync,
  onSuggestVideo,
  onApproveSuggestion,
  onSkipSuggestion,
  onPlayQueueItem,
  onRemoveQueueItem,
  onDismissInvite,
  onClosePanel,
}) => {
  const [joinCode, setJoinCode] = useState(pendingInviteCode);
  const [preview, setPreview] = useState<WatchRoomPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [suggestUrl, setSuggestUrl] = useState('');
  const [suggestTitle, setSuggestTitle] = useState('');
  const [suggestNote, setSuggestNote] = useState('');
  const [suggestNotice, setSuggestNotice] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (pendingInviteCode) {
      setJoinCode(pendingInviteCode);
    }
  }, [pendingInviteCode]);

  useEffect(() => {
    const clean = joinCode.trim().toUpperCase();
    if (room || !/^[A-Z2-9]{6}$/.test(clean)) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    void onLookupRoom(clean).then((info) => {
      if (cancelled) return;
      setPreview(info);
      setPreviewLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [joinCode, onLookupRoom, room]);

  const handleCopyInvite = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(buildWatchRoomInviteUrl(room.code));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setLocalError('Copy blocked by browser. Copy the room code instead.');
    }
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      setLocalError('Copy blocked by browser.');
    }
  };

  const handleSubmitSuggestion = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = suggestUrl.trim();
    if (!trimmedUrl || !isSafeHttpUrl(trimmedUrl)) {
      setLocalError('Paste a valid http:// or https:// video link to suggest.');
      return;
    }
    setLocalError('');
    const ok = onSuggestVideo(trimmedUrl, suggestTitle.trim(), suggestNote.trim());
    if (ok) {
      setSuggestUrl('');
      setSuggestTitle('');
      setSuggestNote('');
      setSuggestNotice('Sent to host for review.');
      window.setTimeout(() => setSuggestNotice(''), 2500);
    } else {
      setLocalError('Not connected to the room yet. Wait a second and retry.');
    }
  };

  const pendingSuggestions = room?.suggestions.filter((s) => s.status === 'pending') || [];
  const reviewedSuggestions = room?.suggestions.filter((s) => s.status !== 'pending').slice(0, 6) || [];
  const displayError = localError || error;

  return (
    <section
      id="vx-toolbar-panel-watchroom"
      aria-label="Shared Watch Room"
      className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#E6F1FF] truncate">
              Shared Watch Room
              {room && (
                <span className="ml-2 font-mono-tabular text-xs font-semibold text-[#00F0FF]">
                  {room.code}
                </span>
              )}
            </h3>
            <p className="text-[11px] text-[#8A9BB8] truncate">
              {room
                ? `${room.participants.length} watching · ${
                    isHost ? 'You control play, pause & speed' : 'Synced to host playback'
                  }`
                : 'Watch together in sync across devices from one link'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {room && (
            <span
              className={`font-mono-tabular text-[11px] font-semibold whitespace-nowrap ${
                status === 'connected'
                  ? 'text-emerald-400'
                  : status === 'reconnecting' || status === 'connecting'
                    ? 'text-[#F59E0B]'
                    : 'text-rose-400'
              }`}
            >
              {status === 'connected'
                ? 'Synced'
                : status === 'reconnecting'
                  ? 'Reconnecting'
                  : status === 'connecting'
                    ? 'Connecting'
                    : 'Offline'}
            </span>
          )}
          <button
            type="button"
            onClick={onClosePanel}
            aria-label="Close Watch Room panel"
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {displayError && (
        <ActionableErrorBanner
          compact
          kind="media"
          error={displayError}
          onDismiss={() => setLocalError('')}
        />
      )}

      {/* IDLE / CREATE OR JOIN VIEW */}
      {!room && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Host New Room */}
          <div className="rounded-xl bg-[#090D16] border border-[#1E2A42] p-3.5 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-[#E6F1FF]">Host a new room</h4>
              <p className="text-[11px] text-[#8A9BB8] mt-0.5 truncate">
                {canHostCurrentMedia
                  ? `Now loaded: ${currentMediaTitle}`
                  : 'Open a public link (YouTube, Vimeo, direct stream) to host.'}
              </p>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#9BB0D1]">Your nickname</span>
              <input
                type="text"
                value={nickname}
                onChange={(e) => onNicknameChange(e.target.value)}
                maxLength={32}
                placeholder="Host"
                className="w-full min-h-[38px] rounded-lg bg-[#111726] border border-[#263554] px-3 text-xs text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>
            <button
              type="button"
              disabled={!canHostCurrentMedia || status === 'connecting'}
              onClick={() => {
                setLocalError('');
                void onStartRoom(nickname.trim() || 'Host');
              }}
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/70 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {status === 'connecting' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crown className="w-3.5 h-3.5" />
              )}
              Start Watch Room
            </button>
          </div>

          {/* Join Existing Room */}
          <div className="rounded-xl bg-[#090D16] border border-[#1E2A42] p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#E6F1FF]">
                  {pendingInviteCode ? 'You were invited' : 'Join with a room code'}
                </h4>
                <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                  No sign-in needed—enter a nickname and join instantly.
                </p>
              </div>
              {pendingInviteCode && onDismissInvite && (
                <button
                  type="button"
                  onClick={onDismissInvite}
                  className="text-[11px] text-[#8A9BB8] hover:text-white shrink-0"
                >
                  Dismiss
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#9BB0D1]">Room code</span>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6))}
                  placeholder="ABC234"
                  maxLength={6}
                  className="w-full min-h-[38px] rounded-lg bg-[#111726] border border-[#263554] px-3 font-mono-tabular text-xs uppercase tracking-widest text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#9BB0D1]">Nickname</span>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => onNicknameChange(e.target.value)}
                  maxLength={32}
                  placeholder="Your name"
                  className="w-full min-h-[38px] rounded-lg bg-[#111726] border border-[#263554] px-3 text-xs text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
                />
              </label>
            </div>

            {previewLoading && (
              <p className="text-[11px] text-[#8A9BB8] inline-flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin text-[#00F0FF]" />
                Checking room...
              </p>
            )}
            {preview && !previewLoading && (
              <div className="rounded-lg bg-[#11192B] border border-[#23304C] px-2.5 py-2 text-[11px]">
                <p className="font-semibold text-[#E6F1FF] truncate">{preview.title}</p>
                <p className="text-[#8A9BB8] mt-0.5 font-mono-tabular">
                  {preview.participantCount} inside · {preview.isPlaying ? 'Playing' : 'Paused'}
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={joinCode.trim().length !== 6 || !nickname.trim() || status === 'connecting'}
              onClick={() => {
                setLocalError('');
                onJoinRoom(joinCode, nickname);
              }}
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5 text-[#00F0FF]" />
              Join Watch Room
            </button>
          </div>
        </div>
      )}

      {/* ACTIVE ROOM VIEW */}
      {room && (
        <div className="space-y-4">
          {/* Invite + Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#090D16] border border-[#1E2A42] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-2.5 font-mono-tabular text-xs font-bold tracking-wider text-[#00F0FF] hover:border-[#00F0FF] transition whitespace-nowrap"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {room.code}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition whitespace-nowrap"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
                {copiedLink ? 'Invite Link Copied' : 'Copy Invite Link'}
              </button>
              {!isHost && onResync && (
                <button
                  type="button"
                  onClick={onResync}
                  className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Re-sync
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!room.hostConnected && !isHost && (
                <span className="text-[11px] font-medium text-[#F59E0B]">
                  Host disconnected
                </span>
              )}
              <button
                type="button"
                onClick={isHost ? onCloseRoom : onLeaveRoom}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-rose-500/35 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 transition whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                {isHost ? 'End Room' : 'Leave Room'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Participants */}
            <div className="rounded-xl bg-[#090D16] border border-[#1E2A42] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-[#E6F1FF]">
                  Participants
                </h4>
                <span className="font-mono-tabular text-[11px] text-[#8A9BB8]">
                  {room.participants.length}
                </span>
              </div>
              <ul className="divide-y divide-[#172136] max-h-[180px] overflow-y-auto">
                {room.participants.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="text-[#E6F1FF] truncate">{p.nickname}</span>
                    {p.isHost ? (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#00F0FF] shrink-0">
                        <Crown className="w-3 h-3" />
                        Host
                      </span>
                    ) : (
                      <span className="text-[10.5px] text-[#8A9BB8] shrink-0">Guest</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            {/* Suggestions (Guest form + Host approval queue) */}
            <div className="lg:col-span-2 rounded-xl bg-[#090D16] border border-[#1E2A42] p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-[#E6F1FF]">
                  Next Video Suggestions
                  {pendingSuggestions.length > 0 && (
                    <span className="ml-1.5 font-mono-tabular text-[11px] text-[#F59E0B]">
                      ({pendingSuggestions.length} pending)
                    </span>
                  )}
                </h4>
              </div>

              {/* Any member (especially guests) can suggest next video */}
              <form onSubmit={handleSubmitSuggestion} className="space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={suggestUrl}
                    onChange={(e) => setSuggestUrl(e.target.value)}
                    placeholder="Paste a video link to suggest next..."
                    aria-label="Suggest next video URL"
                    className="flex-1 min-h-[36px] rounded-lg bg-[#111726] border border-[#263554] px-3 text-xs text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
                  />
                  <button
                    type="submit"
                    className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/60 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 transition whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Suggest
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={suggestTitle}
                    onChange={(e) => setSuggestTitle(e.target.value)}
                    maxLength={160}
                    placeholder="Optional title"
                    className="min-h-[32px] rounded-lg bg-[#111726] border border-[#22304A] px-2.5 text-[11.5px] text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
                  />
                  <input
                    type="text"
                    value={suggestNote}
                    onChange={(e) => setSuggestNote(e.target.value)}
                    maxLength={180}
                    placeholder="Optional note for host"
                    className="min-h-[32px] rounded-lg bg-[#111726] border border-[#22304A] px-2.5 text-[11.5px] text-[#E6F1FF] placeholder:text-[#617190] focus:outline-none focus:border-[#00F0FF]"
                  />
                </div>
                {suggestNotice && (
                  <p className="text-[11px] text-emerald-400">{suggestNotice}</p>
                )}
              </form>

              {/* Pending list */}
              {pendingSuggestions.length === 0 ? (
                <p className="text-[11.5px] text-[#8A9BB8] py-1">
                  No pending suggestions yet. Share the invite link so guests can suggest what to watch next.
                </p>
              ) : (
                <ul className="divide-y divide-[#172136] max-h-[210px] overflow-y-auto">
                  {pendingSuggestions.map((s) => (
                    <li key={s.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#E6F1FF] truncate">{s.title}</p>
                        <p className="text-[11px] text-[#8A9BB8] truncate">
                          Suggested by {s.suggestedByName}
                          {s.note ? ` · “${s.note}”` : ''}
                        </p>
                      </div>
                      {isHost ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onApproveSuggestion(s.id, 'play-now')}
                            className="min-h-[30px] inline-flex items-center gap-1 rounded-md bg-[#00F0FF]/15 border border-[#00F0FF]/60 px-2 text-[11px] font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" />
                            Play Now
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproveSuggestion(s.id, 'queue')}
                            className="min-h-[30px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2 text-[11px] font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
                          >
                            <ListPlus className="w-3 h-3 text-[#00F0FF]" />
                            Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => onSkipSuggestion(s.id)}
                            className="min-h-[30px] inline-flex items-center rounded-md bg-[#151B2B] border border-[#293858] px-2 text-[11px] font-semibold text-[#8A9BB8] hover:text-rose-300 hover:border-rose-500/40 whitespace-nowrap"
                          >
                            Skip
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-medium text-[#F59E0B] shrink-0">
                          Pending host
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {/* Room Up Next Queue */}
              {room.queue.length > 0 && (
                <div className="pt-2 border-t border-[#172136] space-y-1.5">
                  <h5 className="text-[11px] font-semibold text-[#9BB0D1]">
                    Approved Room Queue ({room.queue.length})
                  </h5>
                  <ul className="divide-y divide-[#172136]">
                    {room.queue.map((item) => (
                      <li key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-[#E6F1FF] truncate">{item.title}</p>
                          <p className="text-[10.5px] text-[#8A9BB8] truncate">
                            Added from {item.addedByName}
                          </p>
                        </div>
                        {isHost && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onPlayQueueItem(item.id)}
                              className="min-h-[28px] rounded-md bg-[#00F0FF]/15 border border-[#00F0FF]/60 px-2 text-[10.5px] font-semibold text-[#00F0FF]"
                            >
                              Play
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveQueueItem(item.id)}
                              aria-label="Remove from room queue"
                              className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-rose-300"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Recently reviewed suggestions */}
              {reviewedSuggestions.length > 0 && (
                <div className="pt-2 border-t border-[#172136] flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#8A9BB8]">
                  {reviewedSuggestions.map((s) => (
                    <span key={s.id} className="truncate max-w-[220px]">
                      {s.status === 'approved' ? 'Approved' : 'Skipped'}: {s.title}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
