import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  History,
  ListVideo,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Youtube,
} from 'lucide-react';
import { QueueItem, YouTubeChannelProfile, YouTubePlaylistSummary } from '../types';
import {
  fetchYouTubePlaylistVideos,
  findOrCreateVeloxHistoryPlaylist,
  recordVideoToYouTubePlaylist,
  VELOX_HISTORY_PLAYLIST_TITLE,
  YouTubeAuthExpiredError,
} from '../utils/youtubeAuth';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';

interface YouTubeSyncPanelProps {
  activeYouTubeId: string | null;
  activeYouTubeTitle: string;
  registerWatchHistory: boolean;
  onToggleRegisterWatchHistory: () => void;
  onImportPlaylistToQueue: (items: QueueItem[], mode: 'replace' | 'append', title: string) => void;
  isCheckingAuth: boolean;
  needsAuth: boolean;
  accessToken: string | null;
  isSigningIn: boolean;
  channel: YouTubeChannelProfile | null;
  playlists: YouTubePlaylistSummary[];
  isLoadingAccount: boolean;
  parentAuthError: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onRefreshAccount: () => void;
  onSessionExpired: (message: string) => void;
  onPlaylistCreated: (playlist: YouTubePlaylistSummary) => void;
}

export const YouTubeSyncPanel: React.FC<YouTubeSyncPanelProps> = ({
  activeYouTubeId,
  activeYouTubeTitle,
  registerWatchHistory,
  onToggleRegisterWatchHistory,
  onImportPlaylistToQueue,
  isCheckingAuth,
  needsAuth,
  accessToken,
  isSigningIn,
  channel,
  playlists,
  isLoadingAccount,
  parentAuthError,
  onSignIn,
  onSignOut,
  onRefreshAccount,
  onSessionExpired,
  onPlaylistCreated,
}) => {
  const [busyPlaylistId, setBusyPlaylistId] = useState<string | null>(null);

  const [syncHistoryPlaylist, setSyncHistoryPlaylist] = useState<boolean>(() => {
    try {
      return localStorage.getItem('velox_yt_playlist_history_sync') === 'true';
    } catch {
      return false;
    }
  });
  const [historyPlaylistId, setHistoryPlaylistId] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<{
    mode: 'enable-auto' | 'log-single';
    videoId?: string;
    videoTitle?: string;
  } | null>(null);
  const [isSyncingVideo, setIsSyncingVideo] = useState<boolean>(false);
  const lastLoggedVideoRef = useRef<string | null>(null);

  const [avatarError, setAvatarError] = useState<boolean>(false);
  const [panelError, setPanelError] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string>('');

  const showTempNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(''), 4500);
  };

  useEffect(() => {
    try {
      localStorage.setItem('velox_yt_playlist_history_sync', String(syncHistoryPlaylist));
    } catch {
      // Ignore storage errors
    }
  }, [syncHistoryPlaylist]);

  useEffect(() => {
    setAvatarError(false);
  }, [channel?.thumbnailUrl]);

  useEffect(() => {
    const existingHistory = playlists.find(
      (p) => p.title.toLowerCase() === VELOX_HISTORY_PLAYLIST_TITLE.toLowerCase()
    );
    if (existingHistory) {
      setHistoryPlaylistId(existingHistory.id);
    } else if (needsAuth) {
      setHistoryPlaylistId(null);
      lastLoggedVideoRef.current = null;
    }
  }, [playlists, needsAuth]);

  // Auto-record watched YouTube videos into the synced "Velox Watch History" playlist when confirmed/enabled
  useEffect(() => {
    if (
      !syncHistoryPlaylist ||
      !accessToken ||
      needsAuth ||
      !activeYouTubeId ||
      lastLoggedVideoRef.current === activeYouTubeId
    ) {
      return;
    }

    let cancelled = false;
    const syncWatchEntry = async () => {
      setIsSyncingVideo(true);
      try {
        let targetPlaylistId = historyPlaylistId;
        if (!targetPlaylistId) {
          const playlist = await findOrCreateVeloxHistoryPlaylist(accessToken);
          targetPlaylistId = playlist.id;
          if (!cancelled) {
            setHistoryPlaylistId(playlist.id);
            onPlaylistCreated(playlist);
          }
        }
        await recordVideoToYouTubePlaylist(accessToken, targetPlaylistId, activeYouTubeId);
        if (!cancelled) {
          lastLoggedVideoRef.current = activeYouTubeId;
          showTempNotice(`Logged to "${VELOX_HISTORY_PLAYLIST_TITLE}" on YouTube.`);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof YouTubeAuthExpiredError) {
          onSessionExpired(err.message);
        } else {
          setPanelError(
            err instanceof Error
              ? err.message
              : 'Could not log video to your YouTube history playlist.'
          );
        }
      } finally {
        if (!cancelled) setIsSyncingVideo(false);
      }
    };

    void syncWatchEntry();
    return () => {
      cancelled = true;
    };
  }, [
    syncHistoryPlaylist,
    accessToken,
    needsAuth,
    activeYouTubeId,
    historyPlaylistId,
    onPlaylistCreated,
    onSessionExpired,
  ]);

  const handlePullPlaylist = async (
    playlist: YouTubePlaylistSummary,
    mode: 'replace' | 'append'
  ) => {
    if (!accessToken) return;
    setBusyPlaylistId(playlist.id);
    setPanelError('');
    try {
      const items = await fetchYouTubePlaylistVideos(accessToken, playlist.id);
      if (items.length === 0) {
        setPanelError(`"${playlist.title}" has no playable public/unlisted videos.`);
        return;
      }
      onImportPlaylistToQueue(items, mode, playlist.title);
      showTempNotice(
        `${mode === 'replace' ? 'Loaded' : 'Appended'} ${items.length} videos from "${playlist.title}".`
      );
    } catch (err) {
      if (err instanceof YouTubeAuthExpiredError) {
        onSessionExpired(err.message);
      } else {
        setPanelError(err instanceof Error ? err.message : 'Failed to load playlist videos.');
      }
    } finally {
      setBusyPlaylistId(null);
    }
  };

  const handleConfirmPlaylistMutation = async () => {
    if (!showConfirmModal || !accessToken) return;
    const modalData = showConfirmModal;
    setShowConfirmModal(null);
    setIsSyncingVideo(true);
    setPanelError('');

    try {
      let targetId = historyPlaylistId;
      if (!targetId) {
        const pl = await findOrCreateVeloxHistoryPlaylist(accessToken);
        targetId = pl.id;
        setHistoryPlaylistId(pl.id);
        onPlaylistCreated(pl);
      }

      if (modalData.mode === 'enable-auto') {
        setSyncHistoryPlaylist(true);
        if (activeYouTubeId && lastLoggedVideoRef.current !== activeYouTubeId) {
          await recordVideoToYouTubePlaylist(accessToken, targetId, activeYouTubeId);
          lastLoggedVideoRef.current = activeYouTubeId;
        }
        showTempNotice(
          `Enabled auto-logging to your private "${VELOX_HISTORY_PLAYLIST_TITLE}" playlist.`
        );
      } else if (modalData.videoId) {
        await recordVideoToYouTubePlaylist(accessToken, targetId, modalData.videoId);
        lastLoggedVideoRef.current = modalData.videoId;
        showTempNotice(`Saved video to "${VELOX_HISTORY_PLAYLIST_TITLE}" on YouTube.`);
      }
    } catch (err) {
      if (err instanceof YouTubeAuthExpiredError) {
        onSessionExpired(err.message);
      } else {
        setPanelError(
          err instanceof Error
            ? err.message
            : 'Could not update your YouTube playlist. Check account permissions.'
        );
      }
    } finally {
      setIsSyncingVideo(false);
    }
  };

  const combinedError = panelError || parentAuthError;

  return (
    <section
      aria-label="YouTube Account Sync and Watch History"
      className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Youtube className="w-4 h-4 text-[#FF2A6D]" />
          <h2 className="font-display text-base font-bold text-[#E6F1FF]">
            YouTube Account &amp; History Sync
          </h2>
        </div>
        <span className="text-xs text-[#8A9BB8]">
          {!needsAuth && channel ? 'Connected' : 'Not Connected'}
        </span>
      </div>

      {/* Standard Embed History Mode Toggle (works alongside browser YouTube sign-in) */}
      <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#E6F1FF]">
              Embed History Mode ({registerWatchHistory ? 'youtube.com' : 'youtube-nocookie'})
            </p>
            <p className="text-[11px] text-[#8A9BB8] mt-0.5">
              {registerWatchHistory
                ? 'Uses standard youtube.com embeds so signed-in browser sessions record watch history.'
                : 'Uses privacy-enhanced nocookie embeds (views are not added to YouTube history).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleRegisterWatchHistory}
            aria-pressed={registerWatchHistory}
            className={`min-h-[40px] px-3 rounded-md text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
              registerWatchHistory
                ? 'bg-[#00F0FF]/10 border-[#00F0FF]/50 text-[#00F0FF]'
                : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            {registerWatchHistory ? 'History On' : 'No-Cookie'}
          </button>
        </div>

        {activeYouTubeId && (
          <div className="mt-2.5 pt-2.5 border-t border-[#23304C] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#8A9BB8] truncate max-w-[200px]">
              Active: {activeYouTubeTitle}
            </span>
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(activeYouTubeId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#00F0FF] hover:underline whitespace-nowrap"
            >
              Open on YouTube
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>

      {isCheckingAuth ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#8A9BB8]">
          <Loader2 className="w-4 h-4 animate-spin text-[#00F0FF]" />
          Checking YouTube session...
        </div>
      ) : needsAuth ? (
        <div className="space-y-3">
          <p className="text-xs text-[#8A9BB8] leading-relaxed">
            Connect your YouTube account to pull your playlists and liked videos straight into the
            Velox Queue, and optionally log watched videos to a synced private{' '}
            <strong className="text-[#E6F1FF]">{VELOX_HISTORY_PLAYLIST_TITLE}</strong> playlist.
            YouTube does not expose an API for third-party apps to read or modify its built-in
            Watch History feed directly.
          </p>

          <GoogleSignInButton
            onClick={onSignIn}
            disabled={isSigningIn}
            label={isSigningIn ? 'Connecting YouTube...' : 'Sign in with Google'}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Connected Channel Card */}
          <div className="flex items-center justify-between gap-3 rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <div className="flex items-center gap-3 min-w-0">
              {channel?.thumbnailUrl && !avatarError ? (
                <img
                  src={channel.thumbnailUrl}
                  alt={channel.title}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-10 h-10 rounded-full object-cover border border-[#00F0FF]/40 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#151B2B] border border-[#293858] flex items-center justify-center shrink-0">
                  <Youtube className="w-5 h-5 text-[#FF2A6D]" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#E6F1FF] truncate">
                  {channel?.title || 'YouTube Account'}
                </p>
                <p className="text-[11px] text-[#8A9BB8] truncate">
                  {channel?.customUrl || 'Synced via YouTube Data API'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefreshAccount}
                disabled={isLoadingAccount}
                aria-label="Refresh YouTube playlists"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-[#00F0FF] transition"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingAccount ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanelError('');
                  onSignOut();
                }}
                aria-label="Disconnect YouTube account"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-[#FF6B9A] transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Private "Velox Watch History" Playlist Logger */}
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Sync &ldquo;{VELOX_HISTORY_PLAYLIST_TITLE}&rdquo; Playlist
                </p>
                <p className="text-[11px] text-[#8A9BB8] mt-0.5">
                  Saves watched YouTube videos to a private playlist on your channel so your watch
                  log follows your account everywhere.
                </p>
              </div>
              <button
                type="button"
                disabled={isSyncingVideo}
                onClick={() => {
                  if (syncHistoryPlaylist) {
                    setSyncHistoryPlaylist(false);
                  } else {
                    setShowConfirmModal({ mode: 'enable-auto' });
                  }
                }}
                className={`min-h-[40px] px-3 rounded-md text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                  syncHistoryPlaylist
                    ? 'bg-[#00F0FF]/10 border-[#00F0FF]/50 text-[#00F0FF]'
                    : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                }`}
              >
                {syncHistoryPlaylist ? 'Auto-Log On' : 'Enable'}
              </button>
            </div>

            {activeYouTubeId && !syncHistoryPlaylist && (
              <button
                type="button"
                disabled={isSyncingVideo}
                onClick={() =>
                  setShowConfirmModal({
                    mode: 'log-single',
                    videoId: activeYouTubeId,
                    videoTitle: activeYouTubeTitle,
                  })
                }
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
              >
                {isSyncingVideo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F0FF]" />
                ) : (
                  <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
                )}
                Log Active Video to YouTube Playlist
              </button>
            )}
          </div>

          {/* Account Playlists & Liked Videos */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5">
                <ListVideo className="w-3.5 h-3.5 text-[#00F0FF]" />
                Your YouTube Playlists &amp; Likes
              </h3>
              <span className="text-[11px] font-mono-tabular text-[#8A9BB8]">
                {playlists.length} available
              </span>
            </div>

            {isLoadingAccount ? (
              <div className="space-y-2" role="status" aria-busy="true" aria-label="Loading YouTube playlists">
                <div className="vx-skeleton h-12 rounded-lg border border-[#23304C]" />
                <div className="vx-skeleton h-12 rounded-lg border border-[#23304C]" />
              </div>
            ) : playlists.length === 0 ? (
              <EmptyStateCard
                compact
                visual="playlists"
                title="No playlists found yet"
                description="Create a playlist on YouTube or refresh to sync newly added playlists and liked videos."
                actions={[
                  {
                    label: 'Refresh Playlists',
                    onClick: onRefreshAccount,
                    variant: 'primary',
                    icon: <RefreshCw className="w-3.5 h-3.5" />,
                  },
                ]}
              />
            ) : (
              <ul className="max-h-60 overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
                {playlists.map((pl) => {
                  const isBusy = busyPlaylistId === pl.id;
                  return (
                    <li key={pl.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#E6F1FF] truncate">{pl.title}</p>
                        <p className="text-[11px] text-[#8A9BB8] font-mono-tabular">
                          {pl.isLikes ? 'Account Likes' : `${pl.itemCount} videos`}
                          {pl.privacyStatus ? ` · ${pl.privacyStatus}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePullPlaylist(pl, 'replace')}
                          className="min-h-[36px] px-2.5 rounded-md bg-[#00F0FF] text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap disabled:opacity-60"
                        >
                          {isBusy ? 'Loading...' : 'Queue'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePullPlaylist(pl, 'append')}
                          className="min-h-[36px] px-2.5 rounded-md bg-[#151B2B] border border-[#293858] text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap disabled:opacity-60"
                        >
                          + Add
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {combinedError && (
        <div className="mt-3">
          <ActionableErrorBanner
            compact
            kind={needsAuth ? 'auth' : 'sync'}
            error={combinedError}
            onDismiss={() => setPanelError('')}
            actions={[
              ...(needsAuth
                ? [
                    {
                      label: isSigningIn ? 'Connecting...' : 'Reconnect YouTube',
                      onClick: onSignIn,
                      variant: 'primary' as const,
                      disabled: isSigningIn,
                    },
                  ]
                : [
                    {
                      label: 'Retry Sync',
                      onClick: () => {
                        setPanelError('');
                        onRefreshAccount();
                      },
                      variant: 'primary' as const,
                      icon: <RefreshCw className="w-3.5 h-3.5" />,
                    },
                  ]),
            ]}
          />
        </div>
      )}

      {statusNotice && (
        <div className="mt-3 flex items-start gap-2 text-xs text-[#00F0FF]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Confirmation Dialog for Creating / Modifying User's YouTube Playlist */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="yt-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-[#0D111C] border border-[#00F0FF]/40 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
              <div>
                <h3 id="yt-confirm-title" className="font-display text-base font-bold text-[#E6F1FF]">
                  {showConfirmModal.mode === 'enable-auto'
                    ? `Create & Sync "${VELOX_HISTORY_PLAYLIST_TITLE}"?`
                    : `Save Video to "${VELOX_HISTORY_PLAYLIST_TITLE}"?`}
                </h3>
                <p className="text-xs text-[#8A9BB8] mt-1.5 leading-relaxed">
                  {showConfirmModal.mode === 'enable-auto'
                    ? `This will create a private playlist named "${VELOX_HISTORY_PLAYLIST_TITLE}" on your YouTube account (${channel?.title || 'connected channel'}) if it doesn't already exist, and automatically add YouTube videos you play in Velox.`
                    : `This will add "${showConfirmModal.videoTitle || showConfirmModal.videoId}" to a private "${VELOX_HISTORY_PLAYLIST_TITLE}" playlist on your YouTube account (${channel?.title || 'connected channel'}).`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(null)}
                className="min-h-[44px] px-4 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/40 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPlaylistMutation}
                className="min-h-[44px] px-4 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
              >
                Confirm &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
