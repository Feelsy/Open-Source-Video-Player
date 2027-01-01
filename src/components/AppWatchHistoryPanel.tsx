import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  FileVideo,
  Film,
  Flame,
  Gauge,
  Globe,
  History,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Trash2,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
import { WatchHistoryEntry, WatchHistorySourceKind } from '../types';
import {
  buildHistoryDomainFacets,
  canResumeEntry,
  computeWatchHistoryStats,
  computeWatchPercent,
  extractFrameThumbnailFromVideoUrl,
  formatClockSec,
  formatDurationCompact,
  formatHistoryTimestamp,
  getHistoryEntryPlatform,
  getHistoryFaviconUrls,
  getHistoryThumbnail,
  matchesHistoryFilters,
} from '../utils/appWatchHistory';
import { fetchLinkPreview } from '../utils/linkPreview';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { EmptyStateCard } from './StateViews';
import { VideoCard } from './VideoCard';
import { VirtualList } from './VirtualList';
import {
  copyTextWithFallback,
  RowContextMenu,
  RowContextMenuState,
  useLongPressMenu,
} from './RowContextMenu';
import { notifyToast } from './ToastProvider';

const PythonToolboxPanel = lazy(() =>
  import('./PythonToolboxPanel').then((m) => ({ default: m.PythonToolboxPanel }))
);

interface AppWatchHistoryPanelProps {
  entries: WatchHistoryEntry[];
  isRecording: boolean;
  animatedThumbnails?: boolean;
  activeHistoryId: string | null;
  onToggleRecording: () => void;
  onPlayEntry: (entry: WatchHistoryEntry, resumeFromSaved: boolean) => void;
  onPlayEntryNext?: (entry: WatchHistoryEntry) => void;
  onAddEntryToQueue: (entry: WatchHistoryEntry) => void;
  onPickLocalFile: (file: File) => void;
  onOpenSpeedLab?: () => void;
  onDeleteEntry: (id: string) => void;
  onClearHistory: () => void;
  onUpdateEntryThumbnail?: (id: string, thumbnailUrl: string, durationSec?: number) => void;
}

type HistoryFilter = 'all' | 'streams' | 'youtube' | 'files';

function sourceLabel(kind: WatchHistorySourceKind): string {
  switch (kind) {
    case 'youtube':
      return 'YouTube';
    case 'vimeo':
      return 'Vimeo';
    case 'hls':
      return 'HLS Stream';
    case 'file':
      return 'Local File';
    default:
      return 'Web / Direct';
  }
}

const SiteFaviconTile: React.FC<{ entry: WatchHistoryEntry }> = ({ entry }) => {
  const candidates = useMemo(() => getHistoryFaviconUrls(entry), [entry]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const platform = getHistoryEntryPlatform(entry);

  useEffect(() => {
    setCandidateIdx(0);
  }, [entry.id, entry.hostname, entry.url]);

  const activeSrc = candidateIdx < candidates.length ? candidates[candidateIdx] : null;

  const renderFallbackIcon = () => {
    switch (entry.sourceKind) {
      case 'youtube':
        return <Youtube className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#FF2A6D]" />;
      case 'hls':
        return <Radio className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#00F0FF]" />;
      case 'file':
        return <FileVideo className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#00F0FF]" />;
      case 'vimeo':
        return <Film className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#00F0FF]" />;
      default:
        return <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#C7D4EA]" />;
    }
  };

  return (
    <div
      title={platform.label}
      aria-label={`Source website: ${platform.label}`}
      className="w-5 h-5 sm:w-6 sm:h-6 rounded bg-[#07080D]/85 border border-[#23304C]/90 backdrop-blur-sm shadow-sm flex items-center justify-center overflow-hidden"
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={`${platform.label} icon`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setCandidateIdx((prev) => prev + 1)}
          className="w-3.5 h-3.5 sm:w-4 sm:h-4 object-contain rounded-[2px]"
        />
      ) : (
        renderFallbackIcon()
      )}
    </div>
  );
};

const HistoryThumbnail: React.FC<{
  entry: WatchHistoryEntry;
  animatedThumbnails: boolean;
}> = ({ entry, animatedThumbnails }) => {
  const resolvedStaticSrc = getHistoryThumbnail(
    entry.sourceKind,
    entry.videoId,
    entry.thumbnailUrl
  );

  const renderFallbackIcon = () => {
    switch (entry.sourceKind) {
      case 'youtube':
        return <Youtube className="w-5 h-5 text-[#FF2A6D]/85" />;
      case 'hls':
        return <Radio className="w-5 h-5 text-[#00F0FF]/85" />;
      case 'file':
        return <FileVideo className="w-5 h-5 text-[#00F0FF]/85" />;
      case 'vimeo':
        return <Film className="w-5 h-5 text-[#00F0FF]/85" />;
      default:
        return <Globe className="w-5 h-5 text-[#8A9BB8]" />;
    }
  };

  const isDirectVideoPreview =
    entry.sourceKind === 'url' &&
    Boolean(entry.url && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(entry.url));

  return (
    <AnimatedVideoThumbnail
      animatedEnabled={animatedThumbnails}
      kind={
        entry.sourceKind === 'youtube'
          ? 'youtube'
          : isDirectVideoPreview
            ? 'video'
            : 'other'
      }
      videoId={entry.videoId}
      staticSrc={resolvedStaticSrc}
      videoPreviewSrc={isDirectVideoPreview ? entry.url : undefined}
      alt={entry.title}
      durationLabel={entry.durationSec > 0 ? formatClockSec(entry.durationSec) : undefined}
      progressPercent={0}
      fallbackIcon={renderFallbackIcon()}
      className="w-full h-full"
    />
  );
};

export const AppWatchHistoryPanel: React.FC<AppWatchHistoryPanelProps> = ({
  entries,
  isRecording,
  animatedThumbnails = true,
  activeHistoryId,
  onToggleRecording,
  onPlayEntry,
  onPlayEntryNext,
  onAddEntryToQueue,
  onPickLocalFile,
  onOpenSpeedLab,
  onDeleteEntry,
  onClearHistory,
  onUpdateEntryThumbnail,
}) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [domainQuery, setDomainQuery] = useState<string>('');
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [queueNotice, setQueueNotice] = useState<string>('');
  const [rowMenu, setRowMenu] = useState<RowContextMenuState | null>(null);
  const { bind: bindLongPress } = useLongPressMenu(500);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const attemptedThumbIdsRef = useRef<Set<string>>(new Set());
  const backfillQueueRef = useRef<WatchHistoryEntry[]>([]);
  const activeWorkersRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const queueNoticeTimerRef = useRef<number | null>(null);
  const onUpdateEntryThumbnailRef = useRef(onUpdateEntryThumbnail);
  onUpdateEntryThumbnailRef.current = onUpdateEntryThumbnail;

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (queueNoticeTimerRef.current !== null) {
        window.clearTimeout(queueNoticeTimerRef.current);
        queueNoticeTimerRef.current = null;
      }
    };
  }, []);

  // Automatically backfill missing thumbnails for previously saved history entries (max 2 concurrent)
  useEffect(() => {
    if (!onUpdateEntryThumbnailRef.current) return;

    for (const entry of entries) {
      if (entry.thumbnailUrl) continue;
      if (attemptedThumbIdsRef.current.has(entry.id)) continue;
      const canFetch =
        (entry.sourceKind === 'youtube' && Boolean(entry.videoId)) ||
        Boolean(entry.url && /^https?:\/\//i.test(entry.url));
      if (!canFetch) continue;
      attemptedThumbIdsRef.current.add(entry.id);
      backfillQueueRef.current.push(entry);
    }

    if (backfillQueueRef.current.length === 0) return;

    const runWorker = async () => {
      activeWorkersRef.current += 1;
      try {
        while (!unmountedRef.current && backfillQueueRef.current.length > 0) {
          const entry = backfillQueueRef.current.shift();
          if (!entry) break;

          if (entry.sourceKind === 'youtube' && entry.videoId) {
            const ytThumb = getHistoryThumbnail('youtube', entry.videoId);
            if (ytThumb && !unmountedRef.current) {
              onUpdateEntryThumbnailRef.current?.(entry.id, ytThumb);
            }
            continue;
          }

          if (!entry.url) continue;

          let foundThumb: string | undefined;
          let foundDur: number | undefined;
          try {
            const preview = await fetchLinkPreview(entry.url);
            if (preview?.thumbnailUrl && /^https?:\/\//i.test(preview.thumbnailUrl)) {
              foundThumb = preview.thumbnailUrl;
            }
            if (preview?.durationSec && preview.durationSec > 0) {
              foundDur = preview.durationSec;
            }
          } catch {
            // Proceed to video frame fallback below
          }

          if (
            !foundThumb &&
            !unmountedRef.current &&
            (entry.sourceKind === 'url' || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(entry.url))
          ) {
            foundThumb = await extractFrameThumbnailFromVideoUrl(entry.url);
          }

          if (foundThumb && !unmountedRef.current) {
            onUpdateEntryThumbnailRef.current?.(entry.id, foundThumb, foundDur);
          }
        }
      } finally {
        activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
      }
    };

    while (activeWorkersRef.current < 2 && backfillQueueRef.current.length > 0) {
      void runWorker();
    }
  }, [entries]);

  const allDomainFacets = useMemo(() => buildHistoryDomainFacets(entries), [entries]);
  const stats = useMemo(() => computeWatchHistoryStats(entries), [entries]);
  const maxDayWatchSec = useMemo(
    () => Math.max(60, ...stats.last7Days.map((d) => d.watchedSec)),
    [stats.last7Days]
  );

  const visibleDomainFacets = useMemo(() => {
    const dq = domainQuery.trim().toLowerCase();
    if (!dq) return allDomainFacets;
    return allDomainFacets.filter(
      (facet) =>
        facet.key.toLowerCase().includes(dq) ||
        facet.label.toLowerCase().includes(dq) ||
        facet.domainHint.toLowerCase().includes(dq)
    );
  }, [allDomainFacets, domainQuery]);

  const filteredEntries = useMemo(
    () =>
      entries.filter((entry) =>
        matchesHistoryFilters(entry, {
          categoryFilter: filter,
          selectedDomain,
          domainQuery,
          searchQuery,
        })
      ),
    [entries, filter, selectedDomain, domainQuery, searchQuery]
  );

  const filterOptions: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'streams', label: 'Links & Streams' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'files', label: 'Local Files' },
  ];

  const hasActiveFilters =
    filter !== 'all' || Boolean(selectedDomain) || Boolean(domainQuery.trim()) || Boolean(searchQuery.trim());

  const resetAllFilters = () => {
    setFilter('all');
    setSelectedDomain(null);
    setDomainQuery('');
    setSearchQuery('');
  };

  const handleQueueClick = (entry: WatchHistoryEntry) => {
    onAddEntryToQueue(entry);
    setQueueNotice(`Added "${entry.title}" to your Speed Lab Queue.`);
    if (queueNoticeTimerRef.current !== null) {
      window.clearTimeout(queueNoticeTimerRef.current);
    }
    queueNoticeTimerRef.current = window.setTimeout(() => {
      queueNoticeTimerRef.current = null;
      setQueueNotice('');
    }, 3500);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <section
        id="velox-watch-history"
        aria-label="Velox App Watch History"
        className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6"
      >
        <input
          ref={localFileInputRef}
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onPickLocalFile(file);
            }
            e.target.value = '';
          }}
          className="hidden"
        />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
              <History className="w-5 h-5 text-[#00F0FF] shrink-0" />
              Velox Watch History
              <span className="font-mono-tabular text-xs font-medium text-[#8A9BB8]">
                ({entries.length})
              </span>
            </h1>
            <p className="text-xs text-[#8A9BB8] mt-0.5">
              Local playback log saved on this device · Separate from YouTube account sync
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={isRecording}
              onClick={onToggleRecording}
              className="min-h-[40px] inline-flex items-center gap-2 px-2 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/40 rounded-md"
            >
              <span>{isRecording ? 'Recording' : 'Paused'}</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  isRecording ? 'bg-[#00F0FF] border-[#00F0FF]' : 'bg-[#070910] border-[#293858]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform ${
                    isRecording ? 'translate-x-[22px] bg-[#07080D]' : 'translate-x-1 bg-[#8A9BB8]'
                  }`}
                />
              </span>
            </button>

            {entries.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[44px] px-3.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-medium text-[#8A9BB8] hover:text-[#FF6B9A] transition whitespace-nowrap"
              >
                Clear All
              </button>
            )}

            {confirmClear && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="min-h-[44px] px-3.5 rounded-lg bg-[#FF2A6D] text-xs font-bold text-white hover:bg-[#ff4781] transition whitespace-nowrap"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[44px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs text-[#8A9BB8] hover:text-white transition whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Watch Time Statistics */}
        {entries.length > 0 && (
          <div className="mt-5 pt-5 border-t border-[#1E2A42] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-[#E6F1FF] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#00F0FF] shrink-0" />
                Watch Time Statistics
              </h2>
              <span className="text-xs font-mono-tabular text-[#8A9BB8]">
                {stats.totalPlays} {stats.totalPlays === 1 ? 'play' : 'plays'} · {stats.totalVideos} unique · {stats.activeDaysCount} active {stats.activeDaysCount === 1 ? 'day' : 'days'}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg bg-[#070910]/70 border border-[#1E2A42] p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-[#8A9BB8]">
                  <Clock className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
                  <span>Total Watched</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold text-[#E6F1FF]">
                  {formatDurationCompact(stats.totalWatchedMediaSec)}
                </p>
                <p className="text-[11px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  {formatDurationCompact(stats.totalRealTimeSec)} real time
                </p>
              </div>

              <div className="rounded-lg bg-[#070910]/70 border border-[#1E2A42] p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-[#8A9BB8]">
                  <Flame className="w-3.5 h-3.5 text-[#FF6B9A] shrink-0" />
                  <span>Watch Streak</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold text-[#E6F1FF]">
                  {stats.currentStreakDays} {stats.currentStreakDays === 1 ? 'day' : 'days'}
                </p>
                <p className="text-[11px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  Longest: {formatDurationCompact(stats.longestSessionSec)}
                </p>
              </div>

              <div className="rounded-lg bg-[#070910]/70 border border-[#1E2A42] p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-[#8A9BB8]">
                  <Gauge className="w-3.5 h-3.5 text-[#FCEE0A] shrink-0" />
                  <span>Average Speed</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold text-[#E6F1FF]">
                  {stats.avgPlaybackSpeed.toFixed(2)}x
                </p>
                <p className="text-[11px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  {stats.completedCount}/{stats.totalVideos} completed ({stats.completionRatePct}%)
                </p>
              </div>

              <div className="rounded-lg bg-[#070910]/70 border border-[#1E2A42] p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-[#8A9BB8]">
                  <Zap className="w-3.5 h-3.5 text-[#00FF88] shrink-0" />
                  <span>{stats.timeSavedBySpeedSec >= 0 ? 'Time Saved' : 'Slow-Mo Added'}</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold text-[#00F0FF]">
                  {formatDurationCompact(Math.abs(stats.timeSavedBySpeedSec))}
                </p>
                <p className="text-[11px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  via playback speed
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {/* Last 7 Days Bar Strip */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#C7D4EA]">Last 7 Days Activity</p>
                <div className="grid grid-cols-7 gap-1.5 items-end h-20 pt-2">
                  {stats.last7Days.map((day) => {
                    const heightPct = day.watchedSec > 0 ? Math.max(12, Math.round((day.watchedSec / maxDayWatchSec) * 100)) : 4;
                    return (
                      <div
                        key={day.dateKey}
                        title={`${day.dayLabel}: ${formatDurationCompact(day.watchedSec)} (${day.count} ${day.count === 1 ? 'video' : 'videos'})`}
                        className="flex flex-col items-center gap-1 h-full justify-end"
                      >
                        <div className="w-full flex-1 flex items-end justify-center">
                          <div
                            className={`w-full max-w-[26px] rounded-t transition-all ${
                              day.watchedSec > 0 ? 'bg-[#00F0FF]' : 'bg-[#23304C]/70'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-mono-tabular text-[#8A9BB8]">
                          {day.dayLabel.slice(0, 2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Top Platforms Breakdown */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#C7D4EA]">Top Platforms</p>
                <div className="space-y-2.5">
                  {stats.topPlatforms.map((plat) => (
                    <div key={plat.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#E6F1FF] font-medium truncate">{plat.label}</span>
                        <span className="font-mono-tabular text-[#8A9BB8] shrink-0">
                          {formatDurationCompact(plat.watchedSec)} · {plat.sharePercent}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#151B2B] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#00F0FF]"
                          style={{ width: `${Math.max(4, Math.min(100, plat.sharePercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Title Search + Source Category Tabs */}
        <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 text-[#8A9BB8] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search watched titles..."
              aria-label="Search Velox watch history by title"
              className="w-full min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-9 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear title search"
                className="absolute right-1 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#8A9BB8] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C] shrink-0">
            {filterOptions.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`min-h-[36px] px-2.5 rounded-md text-[11px] font-medium transition whitespace-nowrap ${
                    active
                      ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/40'
                      : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dedicated Domain / Platform Filter */}
        <div className="mt-4 pt-4 border-t border-[#1E2A42] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="history-domain-search"
              className="text-xs font-semibold text-[#E6F1FF] flex items-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-[#00F0FF]" />
              Filter by Domain or Platform
            </label>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-[11px] font-medium text-[#00F0FF] hover:underline whitespace-nowrap"
              >
                Reset Filters
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <Globe className="w-4 h-4 text-[#00F0FF]/70 absolute left-3 pointer-events-none" />
            <input
              id="history-domain-search"
              type="text"
              value={domainQuery}
              onChange={(e) => setDomainQuery(e.target.value)}
              placeholder="Filter by domain or platform (e.g. youtube.com, odysee.com, rumble.com, bitchute.com)..."
              aria-label="Filter watch history by domain or platform"
              className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-9 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            {domainQuery && (
              <button
                type="button"
                onClick={() => setDomainQuery('')}
                aria-label="Clear domain filter"
                className="absolute right-1 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#8A9BB8] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Interactive Domain Filter Buttons */}
          <div
            role="group"
            aria-label="Filter watched videos by platform domain"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => setSelectedDomain(null)}
              aria-pressed={selectedDomain === null}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                selectedDomain === null
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#00F0FF]/50'
              }`}
            >
              All Domains
              <span className="font-mono-tabular opacity-80">({entries.length})</span>
            </button>

            {visibleDomainFacets.map((facet) => {
              const isSelected = selectedDomain === facet.key;
              return (
                <button
                  key={facet.key}
                  type="button"
                  onClick={() =>
                    setSelectedDomain((prev) => (prev === facet.key ? null : facet.key))
                  }
                  aria-pressed={isSelected}
                  className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium border transition whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-[#00F0FF]/14 border-[#00F0FF]/70 text-[#00F0FF]'
                      : facet.count > 0
                        ? 'bg-[#070910] border-[#23304C] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        : 'bg-transparent border-[#1E2A42] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
                  }`}
                >
                  <span>{facet.label}</span>
                  <span className="font-mono-tabular text-[11px] opacity-80">
                    ({facet.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {queueNotice && (
          <div className="mt-3 flex items-center gap-2 text-xs text-[#00F0FF]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{queueNotice}</span>
          </div>
        )}

        {/* History List / Empty States */}
        <div className="mt-4">
          {entries.length === 0 ? (
            <EmptyStateCard
              visual="history"
              title={
                selectedDomain || domainQuery.trim()
                  ? `No watched videos for "${selectedDomain || domainQuery.trim()}"`
                  : 'No videos watched yet'
              }
              description="Any video link, YouTube or Twitch stream, or local file you play in Speed Lab will appear here with its speed and resume spot."
              actions={[
                ...(onOpenSpeedLab
                  ? [
                      {
                        label: 'Open Speed Lab',
                        onClick: onOpenSpeedLab,
                        variant: 'primary' as const,
                        icon: <Play className="w-3.5 h-3.5" />,
                      },
                    ]
                  : []),
                {
                  label: 'Add Local Video',
                  onClick: () => localFileInputRef.current?.click(),
                  icon: <Plus className="w-3.5 h-3.5" />,
                },
                ...(hasActiveFilters
                  ? [
                      {
                        label: 'Show All Domains',
                        onClick: resetAllFilters,
                        variant: 'ghost' as const,
                      },
                    ]
                  : []),
              ]}
            />
          ) : filteredEntries.length === 0 ? (
            <EmptyStateCard
              compact
              visual="filter"
              title="No matching history entries"
              description="Try clearing your search or switching back to all domains to see your watch log."
              actions={[
                {
                  label: 'Reset Filters',
                  onClick: resetAllFilters,
                  variant: 'primary',
                  icon: <RotateCcw className="w-3.5 h-3.5" />,
                },
              ]}
            />
          ) : (
            <VirtualList
              items={filteredEntries}
              estimateRowHeight={104}
              overscan={5}
              ariaLabel="Watch history entries"
              className="max-h-[65dvh] space-y-2 pr-0.5"
              getKey={(entry) => entry.id}
              renderRow={(entry) => {
                const isActive = activeHistoryId === entry.id;
                const resumable = canResumeEntry(entry);
                const platform = getHistoryEntryPlatform(entry);
                const percent = computeWatchPercent(entry.lastPositionSec, entry.durationSec);
                const openHistoryMenu = (x: number, y: number) => {
                  setRowMenu({
                    x,
                    y,
                    title: entry.title,
                    url: entry.url,
                    canPlay: Boolean(entry.url) || entry.sourceKind === 'file',
                    canPlayNext: Boolean(entry.url && onPlayEntryNext),
                    canAddToQueue: Boolean(entry.url),
                    canCopyLink: Boolean(entry.url),
                    canRemove: true,
                    onPlay: () => {
                      if (entry.url) onPlayEntry(entry, resumable);
                      else if (entry.sourceKind === 'file') localFileInputRef.current?.click();
                    },
                    onPlayNext: () => onPlayEntryNext?.(entry),
                    onAddToQueue: () => handleQueueClick(entry),
                    onCopyLink: () => {
                      if (!entry.url) return;
                      void copyTextWithFallback(entry.url).then((ok) => {
                        notifyToast({
                          kind: ok ? 'success' : 'error',
                          title: ok ? 'Link copied' : 'Could not copy link',
                          description: ok ? entry.title : 'This item has no copyable web URL.',
                        });
                      });
                    },
                    onRemove: () => onDeleteEntry(entry.id),
                  });
                };
                const longPress = bindLongPress(openHistoryMenu);

                return (
                  <li key={entry.id} className="py-1">
                    <VideoCard
                      active={isActive}
                      progressPercent={percent}
                      thumbnailWidthClass="w-24 sm:w-32"
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openHistoryMenu(e.clientX, e.clientY);
                      }}
                      onTouchStart={longPress.onTouchStart}
                      onTouchMove={longPress.onTouchMove}
                      onTouchEnd={longPress.onTouchEnd}
                      onTouchCancel={longPress.onTouchCancel}
                      onPrimaryClick={
                        entry.url
                          ? () => onPlayEntry(entry, resumable)
                          : entry.sourceKind === 'file'
                            ? () => localFileInputRef.current?.click()
                            : undefined
                      }
                      primaryAriaLabel={
                        entry.url
                          ? `${resumable ? 'Resume' : 'Replay'} ${entry.title}`
                          : `Re-open ${entry.title}`
                      }
                      thumbnail={
                        <HistoryThumbnail
                          entry={entry}
                          animatedThumbnails={animatedThumbnails}
                        />
                      }
                      overlayTopLeft={<SiteFaviconTile entry={entry} />}
                      title={entry.title}
                      meta={
                        <>
                          {platform.label !== sourceLabel(entry.sourceKind)
                            ? `${platform.label} · ${sourceLabel(entry.sourceKind)}`
                            : sourceLabel(entry.sourceKind)}
                          {entry.hostname ? ` · ${entry.hostname}` : ''}
                          {` · ${entry.playbackSpeed.toFixed(2)}x`}
                          {entry.watchCount > 1 ? ` · ${entry.watchCount}×` : ''}
                          {` · ${formatHistoryTimestamp(entry.watchedAt)}`}
                        </>
                      }
                      actions={
                        <>
                          {entry.url ? (
                            <>
                              {resumable ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onPlayEntry(entry, true)}
                                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-md bg-[var(--vx-accent)] px-3 vx-type-label font-bold text-[var(--vx-accent-contrast)] hover:opacity-90 transition whitespace-nowrap"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    Resume {formatClockSec(entry.lastPositionSec)}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onPlayEntry(entry, false)}
                                    aria-label={`Restart ${entry.title} from beginning`}
                                    title="Play from 0:00"
                                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] text-[var(--vx-text-muted)] hover:text-[var(--vx-accent)] hover:border-[var(--vx-accent-border)] transition"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onPlayEntry(entry, false)}
                                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-md bg-[var(--vx-accent)] px-3 vx-type-label font-bold text-[var(--vx-accent-contrast)] hover:opacity-90 transition whitespace-nowrap"
                                >
                                  <Play className="w-3.5 h-3.5" />
                                  Replay
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleQueueClick(entry)}
                                aria-label={`Add ${entry.title} to queue`}
                                className="min-h-[38px] inline-flex items-center gap-1 rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] px-2.5 vx-type-label font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] transition whitespace-nowrap"
                              >
                                <Plus className="w-3.5 h-3.5 text-[var(--vx-accent)]" />
                                Queue
                              </button>
                            </>
                          ) : entry.sourceKind === 'file' ? (
                            <button
                              type="button"
                              onClick={() => localFileInputRef.current?.click()}
                              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] px-3 vx-type-label font-medium text-[var(--vx-text-primary)] hover:border-[var(--vx-accent-border)] transition whitespace-nowrap"
                            >
                              <FileVideo className="w-3.5 h-3.5 text-[var(--vx-accent)]" />
                              Re-open File
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry.id)}
                            aria-label={`Remove ${entry.title} from watch history`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md bg-[var(--vx-surface-raised)] border border-[var(--vx-border)] text-[var(--vx-text-muted)] hover:text-[var(--vx-status-danger)] transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      }
                    />
                  </li>
                );
              }}
            />
          )}
        </div>
      </section>

      <Suspense fallback={null}>
        <PythonToolboxPanel entries={entries} />
      </Suspense>
      <RowContextMenu menu={rowMenu} onClose={() => setRowMenu(null)} />
    </div>
  );
};
