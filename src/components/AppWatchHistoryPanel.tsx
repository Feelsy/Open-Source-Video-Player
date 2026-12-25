import React, { useMemo, useRef, useState } from 'react';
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
  formatClockSec,
  formatDurationCompact,
  formatHistoryTimestamp,
  getHistoryEntryPlatform,
  matchesHistoryFilters,
} from '../utils/appWatchHistory';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { EmptyStateCard } from './StateViews';
import { PythonToolboxPanel } from './PythonToolboxPanel';

interface AppWatchHistoryPanelProps {
  entries: WatchHistoryEntry[];
  isRecording: boolean;
  animatedThumbnails?: boolean;
  activeHistoryId: string | null;
  onToggleRecording: () => void;
  onPlayEntry: (entry: WatchHistoryEntry, resumeFromSaved: boolean) => void;
  onAddEntryToQueue: (entry: WatchHistoryEntry) => void;
  onPickLocalFile: (file: File) => void;
  onOpenSpeedLab?: () => void;
  onDeleteEntry: (id: string) => void;
  onClearHistory: () => void;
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

const HistoryThumbnail: React.FC<{
  entry: WatchHistoryEntry;
  animatedThumbnails: boolean;
}> = ({ entry, animatedThumbnails }) => {
  const percent = computeWatchPercent(entry.lastPositionSec, entry.durationSec);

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

  return (
    <AnimatedVideoThumbnail
      animatedEnabled={animatedThumbnails}
      kind={
        entry.sourceKind === 'youtube'
          ? 'youtube'
          : entry.sourceKind === 'url'
            ? 'video'
            : 'other'
      }
      videoId={entry.videoId}
      staticSrc={entry.thumbnailUrl}
      videoPreviewSrc={entry.sourceKind === 'url' ? entry.url : undefined}
      alt={entry.title}
      durationLabel={entry.durationSec > 0 ? formatClockSec(entry.durationSec) : undefined}
      progressPercent={percent}
      fallbackIcon={renderFallbackIcon()}
      className="w-24 sm:w-32 aspect-video rounded-md"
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
  onAddEntryToQueue,
  onPickLocalFile,
  onOpenSpeedLab,
  onDeleteEntry,
  onClearHistory,
}) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [domainQuery, setDomainQuery] = useState<string>('');
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [queueNotice, setQueueNotice] = useState<string>('');
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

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
    setTimeout(() => setQueueNotice(''), 3500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <section
        id="velox-watch-history"
        aria-label="Velox App Watch History"
        className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]"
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
              onClick={onToggleRecording}
              aria-pressed={isRecording}
              className={`min-h-[44px] px-3.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                isRecording
                  ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45 text-[#00F0FF]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {isRecording ? 'History: ON' : 'History: PAUSED'}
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

        {/* Watch Time Statistics Dashboard */}
        {entries.length > 0 && (
          <div className="mt-4 rounded-xl bg-[#070910] border border-[#23304C] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5" />
                Watch Time Statistics
              </h2>
              <span className="text-[11px] font-mono-tabular text-[#8A9BB8]">
                {stats.totalPlays} {stats.totalPlays === 1 ? 'play' : 'plays'} · {stats.totalVideos} unique · {stats.activeDaysCount} active {stats.activeDaysCount === 1 ? 'day' : 'days'}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="vx-stat-card vx-stat-cyan p-3.5 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[#8A9BB8]">
                  <Clock className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>Total Watched</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold vx-glow-cyan">
                  {formatDurationCompact(stats.totalWatchedMediaSec)}
                </p>
                <p className="text-[10px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  {formatDurationCompact(stats.totalRealTimeSec)} real time
                </p>
              </div>

              <div className="vx-stat-card vx-stat-magenta p-3.5 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[#8A9BB8]">
                  <Flame className="w-3.5 h-3.5 text-[#FF2A6D]" />
                  <span>Watch Streak</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold vx-glow-magenta">
                  {stats.currentStreakDays} {stats.currentStreakDays === 1 ? 'DAY' : 'DAYS'}
                </p>
                <p className="text-[10px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  Longest: {formatDurationCompact(stats.longestSessionSec)}
                </p>
              </div>

              <div className="vx-stat-card vx-stat-yellow p-3.5 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[#8A9BB8]">
                  <Gauge className="w-3.5 h-3.5 text-[#FCEE0A]" />
                  <span>Average Speed</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold vx-glow-yellow">
                  {stats.avgPlaybackSpeed.toFixed(2)}x
                </p>
                <p className="text-[10px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  {stats.completedCount}/{stats.totalVideos} completed ({stats.completionRatePct}%)
                </p>
              </div>

              <div className="vx-stat-card vx-stat-green p-3.5 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[#8A9BB8]">
                  <Zap className="w-3.5 h-3.5 text-[#00FF88]" />
                  <span>{stats.timeSavedBySpeedSec >= 0 ? 'Time Saved' : 'Slow-Mo Added'}</span>
                </div>
                <p className="mt-1.5 font-display font-mono-tabular text-2xl font-bold vx-glow-green">
                  {formatDurationCompact(Math.abs(stats.timeSavedBySpeedSec))}
                </p>
                <p className="text-[10px] text-[#8A9BB8] font-mono-tabular mt-0.5">
                  via playback speed
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {/* Last 7 Days Bar Strip */}
              <div className="rounded-lg bg-[#0D111C] border border-[#23304C] p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#C7D4EA]">Last 7 Days Activity</p>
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
              <div className="rounded-lg bg-[#0D111C] border border-[#23304C] p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#C7D4EA]">Top Platforms</p>
                <div className="space-y-2">
                  {stats.topPlatforms.map((plat) => (
                    <div key={plat.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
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

        {/* Dedicated Domain / Platform Filter Sub-Section */}
        <div className="mt-3 rounded-lg bg-[#070910] border border-[#23304C] p-3.5 space-y-3">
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
              placeholder="Filter by domain or platform (e.g. youtube.com, twitch.tv, vimeo.com)..."
              aria-label="Filter watch history by domain or platform"
              className="w-full min-h-[40px] rounded-lg bg-[#0D111C] border border-[#23304C] pl-9 pr-9 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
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

          {/* Interactive Domain Pills */}
          <div
            role="group"
            aria-label="Filter watched videos by platform domain"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => setSelectedDomain(null)}
              aria-pressed={selectedDomain === null}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold border transition whitespace-nowrap ${
                selectedDomain === null
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/50'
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
                  className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium border transition whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                      : facet.count > 0
                        ? 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
                        : 'bg-[#0D111C] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
                  }`}
                >
                  <span>{facet.label}</span>
                  <span className="font-mono-tabular text-[10px] opacity-80">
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
            <ul className="max-h-[65dvh] overflow-y-auto divide-y divide-[#23304C] rounded-lg border border-[#23304C] bg-[#070910]">
              {filteredEntries.map((entry) => {
                const isActive = activeHistoryId === entry.id;
                const resumable = canResumeEntry(entry);
                const platform = getHistoryEntryPlatform(entry);

                return (
                  <li
                    key={entry.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 transition ${
                      isActive ? 'bg-[#00F0FF]/8' : 'hover:bg-[#101626]'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <HistoryThumbnail
                        entry={entry}
                        animatedThumbnails={animatedThumbnails}
                      />

                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-[#E6F1FF] line-clamp-2 leading-snug">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-[#8A9BB8] mt-1 font-mono-tabular truncate">
                          {platform.label !== sourceLabel(entry.sourceKind)
                            ? `${platform.label} · ${sourceLabel(entry.sourceKind)}`
                            : sourceLabel(entry.sourceKind)}
                          {entry.hostname ? ` · ${entry.hostname}` : ''}
                          {` · ${entry.playbackSpeed.toFixed(2)}x`}
                          {entry.watchCount > 1 ? ` · ${entry.watchCount}×` : ''}
                          {` · ${formatHistoryTimestamp(entry.watchedAt)}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {entry.url ? (
                        <>
                          {resumable ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onPlayEntry(entry, true)}
                                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-md bg-[#00F0FF] px-3 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                              >
                                <Play className="w-3.5 h-3.5" />
                                Resume {formatClockSec(entry.lastPositionSec)}
                              </button>
                              <button
                                type="button"
                                onClick={() => onPlayEntry(entry, false)}
                                aria-label={`Restart ${entry.title} from beginning`}
                                title="Play from 0:00"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#00F0FF] hover:border-[#00F0FF]/50 transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPlayEntry(entry, false)}
                              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-md bg-[#00F0FF] px-3 text-[11px] font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Replay
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleQueueClick(entry)}
                            aria-label={`Add ${entry.title} to queue`}
                            className="min-h-[40px] inline-flex items-center gap-1 rounded-md bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
                            Queue
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => localFileInputRef.current?.click()}
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-md bg-[#151B2B] border border-[#293858] px-3 text-[11px] font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                        >
                          <FileVideo className="w-3.5 h-3.5 text-[#00F0FF]" />
                          Re-open File
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onDeleteEntry(entry.id)}
                        aria-label={`Remove ${entry.title} from watch history`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <PythonToolboxPanel entries={entries} />
    </div>
  );
};
