import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  BookmarkPlus,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Film,
  FolderHeart,
  GripVertical,
  ListMusic,
  Loader2,
  Play,
  Plus,
  ShieldAlert,
  SkipForward,
  Trash2,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import { BookmarkCollection, LinkPreviewData, QueueItem } from '../types';
import { assessAiContentLikelihood, shouldHideAiItem } from '../utils/aiContentDetector';
import { fetchLinkPreview } from '../utils/linkPreview';
import {
  exportItemsAsNetscapeBookmarks,
  parseBookmarkOrLinkBatch,
} from '../utils/queueParser';
import { parseVideoLink } from '../utils/videoLinkParser';
import { evaluateLinkCompatibilityLocal } from '../utils/fileCompatibility';
import { AnimatedVideoThumbnail } from './AnimatedVideoThumbnail';
import { EmptyStateCard } from './StateViews';
import { VideoCard } from './VideoCard';
import { VirtualList } from './VirtualList';
import {
  compareListItems,
  ListFilterToolbar,
  ListSortDirection,
  ListSortField,
} from './ListFilterToolbar';
import {
  copyTextWithFallback,
  RowContextMenu,
  RowContextMenuState,
  useLongPressMenu,
} from './RowContextMenu';
import { notifyToast } from './ToastProvider';

type QueueTypeFilter = 'all' | 'youtube' | 'stream' | 'direct' | 'other';

const QUEUE_TYPE_OPTIONS: Array<{ id: QueueTypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'stream', label: 'Streams' },
  { id: 'direct', label: 'Direct' },
  { id: 'other', label: 'Web' },
];

function classifyQueueType(item: QueueItem): QueueTypeFilter {
  if (item.sourceKind === 'YouTube') return 'youtube';
  if (item.sourceKind === 'HLS' || item.sourceKind === 'Twitch' || item.sourceKind === 'Kick') {
    return 'stream';
  }
  if (item.sourceKind === 'Direct') return 'direct';
  return 'other';
}

interface LinkQueueSpotProps {
  queue: QueueItem[];
  activeQueueId: string | null;
  autoAdvance: boolean;
  collections: BookmarkCollection[];
  canAddCurrentLink: boolean;
  animatedThumbnails: boolean;
  dataSaverEnabled: boolean;
  linkPreviewsEnabled: boolean;
  hideAiContent: boolean;
  aiHideThreshold: number;
  hiddenAiChannels: string[];
  onAddCurrentLinkToQueue: () => void;
  onInsertLinks: (items: QueueItem[], playFirstIfIdle: boolean) => void;
  onPlayQueueItem: (item: QueueItem) => void;
  onPlayQueueItemNext?: (item: QueueItem) => void;
  onMoveQueueItem: (id: string, direction: 'up' | 'down') => void;
  onReorderQueueItem?: (fromId: string, toId: string, placement: 'before' | 'after') => void;
  onRemoveQueueItem: (id: string) => void;
  onClearQueue: () => void;
  onToggleAutoAdvance: () => void;
  onToggleHideAiContent: () => void;
  onHideChannel: (channelName: string) => void;
  onUpdateQueueItemMeta: (id: string, meta: Partial<QueueItem>) => void;
  onSaveCollection: (name: string, items: QueueItem[]) => void;
  onLoadCollection: (collection: BookmarkCollection, mode: 'replace' | 'append') => void;
  onDeleteCollection: (id: string) => void;
  onClose?: () => void;
}

export const LinkQueueSpot: React.FC<LinkQueueSpotProps> = ({
  queue,
  activeQueueId,
  autoAdvance,
  collections,
  canAddCurrentLink,
  animatedThumbnails,
  dataSaverEnabled,
  linkPreviewsEnabled,
  hideAiContent,
  aiHideThreshold,
  hiddenAiChannels,
  onAddCurrentLinkToQueue,
  onInsertLinks,
  onPlayQueueItem,
  onPlayQueueItemNext,
  onMoveQueueItem,
  onReorderQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onToggleAutoAdvance,
  onToggleHideAiContent,
  onHideChannel,
  onUpdateQueueItemMeta,
  onSaveCollection,
  onLoadCollection,
  onDeleteCollection,
  onClose,
}) => {
  const [viewSection, setViewSection] = useState<'queue' | 'collections'>('queue');
  const [composerOpen, setComposerOpen] = useState<boolean>(queue.length === 0);
  const [batchText, setBatchText] = useState<string>('');
  const [groupName, setGroupName] = useState<string>('');
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showHiddenOverride, setShowHiddenOverride] = useState<boolean>(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [expandedPreview, setExpandedPreview] = useState<{
    id: string;
    data: LinkPreviewData;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<ListSortField>('manual');
  const [sortDirection, setSortDirection] = useState<ListSortDirection>('asc');
  const [typeFilter, setTypeFilter] = useState<QueueTypeFilter>('all');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; placement: 'before' | 'after' } | null>(null);
  const [rowMenu, setRowMenu] = useState<RowContextMenuState | null>(null);
  const { bind: bindLongPress } = useLongPressMenu(500);
  const bookmarkFileRef = useRef<HTMLInputElement | null>(null);
  const queueListWrapperRef = useRef<HTMLDivElement | null>(null);

  const previewParsed = useMemo(() => parseBookmarkOrLinkBatch(batchText), [batchText]);

  const batchCompatibility = useMemo(() => {
    const ready: QueueItem[] = [];
    const warnings: Array<{ item: QueueItem; label: string }> = [];
    const incompatible: Array<{ item: QueueItem; label: string }> = [];

    for (const item of previewParsed.items) {
      const report = evaluateLinkCompatibilityLocal(item.url);
      if (report.status === 'incompatible') {
        incompatible.push({ item, label: report.label });
      } else if (report.status === 'warning') {
        ready.push(item);
        warnings.push({ item, label: report.label });
      } else {
        ready.push(item);
      }
    }

    return { ready, warnings, incompatible };
  }, [previewParsed.items]);

  const queueEntries = useMemo(() => {
    return queue.map((item, idx) => {
      const parsed = parseVideoLink(item.url);
      const ytId = !('error' in parsed) && parsed.kind === 'youtube' ? parsed.videoId : undefined;
      const fallbackThumb =
        item.thumbnailUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg` : undefined);
      const assessment = assessAiContentLikelihood({
        title: item.title,
        channelTitle: item.channelTitle,
        url: item.url,
        hiddenChannels: hiddenAiChannels,
      });
      const isHiddenByAi = shouldHideAiItem(assessment, hideAiContent, aiHideThreshold);
      return {
        item,
        index: idx,
        ytId,
        thumbSrc: fallbackThumb,
        isDirectVideo: !('error' in parsed) && parsed.kind === 'direct',
        assessment,
        isHiddenByAi,
      };
    });
  }, [queue, hiddenAiChannels, hideAiContent, aiHideThreshold]);

  const hiddenCount = useMemo(
    () => queueEntries.filter((e) => e.isHiddenByAi).length,
    [queueEntries]
  );

  const hasFilterOrSort =
    Boolean(searchQuery.trim()) || typeFilter !== 'all' || sortBy !== 'manual';
  const canReorderManually = !hasFilterOrSort && !(hideAiContent && hiddenCount > 0 && !showHiddenOverride);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = queueEntries.filter((e) => {
      if (hideAiContent && !showHiddenOverride && e.isHiddenByAi && e.item.id !== activeQueueId) {
        return false;
      }
      if (typeFilter !== 'all' && classifyQueueType(e.item) !== typeFilter) {
        return false;
      }
      if (q) {
        const hay = `${e.item.title} ${e.item.channelTitle || ''} ${e.item.hostname} ${e.item.sourceKind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'manual') return filtered;
    return [...filtered].sort((a, b) =>
      compareListItems(
        {
          site: a.item.hostname || a.item.sourceKind,
          durationSec: a.item.durationSec ?? 0,
          date: a.item.addedAt || 0,
          title: a.item.title,
        },
        {
          site: b.item.hostname || b.item.sourceKind,
          durationSec: b.item.durationSec ?? 0,
          date: b.item.addedAt || 0,
          title: b.item.title,
        },
        sortBy,
        sortDirection
      )
    );
  }, [
    queueEntries,
    hideAiContent,
    showHiddenOverride,
    activeQueueId,
    searchQuery,
    typeFilter,
    sortBy,
    sortDirection,
  ]);

  const resetQueueFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setSortBy('manual');
    setSortDirection('asc');
  };

  const openQueueRowMenu = (item: QueueItem, x: number, y: number) => {
    const itemIdx = queue.findIndex((q) => q.id === item.id);
    const activeIdx = activeQueueId ? queue.findIndex((q) => q.id === activeQueueId) : -1;
    const alreadyUpNext =
      activeIdx >= 0 ? itemIdx === activeIdx + 1 : itemIdx === 0;
    setRowMenu({
      x,
      y,
      title: item.title,
      url: item.url,
      canPlay: true,
      canPlayNext: Boolean(onPlayQueueItemNext) && item.id !== activeQueueId && !alreadyUpNext,
      canAddToQueue: false,
      addToQueueLabel: 'In queue',
      canCopyLink: Boolean(item.url),
      canRemove: true,
      onPlay: () => onPlayQueueItem(item),
      onPlayNext: () => onPlayQueueItemNext?.(item),
      onCopyLink: () => {
        void copyTextWithFallback(item.url).then((ok) => {
          notifyToast({
            kind: ok ? 'success' : 'error',
            title: ok ? 'Link copied' : 'Could not copy link',
            description: ok ? item.title : 'Try copying the link from the address bar.',
          });
        });
      },
      onRemove: () => onRemoveQueueItem(item.id),
    });
  };

  const moveWithFocus = (id: string, direction: 'up' | 'down') => {
    onMoveQueueItem(id, direction);
    window.requestAnimationFrame(() => {
      const btn = queueListWrapperRef.current?.querySelector<HTMLButtonElement>(
        `[data-queue-move="${CSS.escape(id)}-${direction}"]`
      );
      if (btn && !btn.disabled) {
        btn.focus({ preventScroll: true });
      }
    });
  };

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const handlePasteBatch = async () => {
    setErrorMsg('');
    try {
      if (!navigator.clipboard?.readText) {
        setErrorMsg('Clipboard read permission unavailable—paste links into the box below.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setErrorMsg('Your clipboard is empty.');
        return;
      }
      setBatchText((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
    } catch {
      setErrorMsg('Allow clipboard access or paste links directly into the text box.');
    }
  };

  const handleImportBookmarkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseBookmarkOrLinkBatch(content);
      if (parsed.items.length === 0) {
        setErrorMsg('No HTTP or HTTPS links were found inside that bookmark file.');
        return;
      }
      const derivedName =
        parsed.detectedGroupName ||
        file.name.replace(/\.(html?|json|txt)$/i, '').slice(0, 50) ||
        'Imported Bookmarks';
      onInsertLinks(parsed.items, queue.length === 0);
      onSaveCollection(derivedName, parsed.items);
      setComposerOpen(false);
      showTempNotice(
        `Queued ${parsed.items.length} links and saved group "${derivedName}".`
      );
    } catch {
      setErrorMsg('Could not read that bookmark file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleInsertToQueue = () => {
    setErrorMsg('');
    const parsed = parseBookmarkOrLinkBatch(batchText);
    if (parsed.items.length === 0) {
      setErrorMsg(
        'Paste one or more valid HTTP/HTTPS links, Markdown links, or exported browser bookmarks.'
      );
      return;
    }

    const compatibleItems: QueueItem[] = [];
    let skippedCount = 0;
    for (const item of parsed.items) {
      const report = evaluateLinkCompatibilityLocal(item.url);
      if (report.status === 'incompatible') {
        skippedCount += 1;
      } else {
        compatibleItems.push(item);
      }
    }

    if (compatibleItems.length === 0) {
      setErrorMsg(
        'All pasted links point to unsupported file types or invalid URLs. Paste video, audio, or supported site links.'
      );
      return;
    }

    onInsertLinks(compatibleItems, queue.length === 0);
    const desiredName = groupName.trim() || parsed.detectedGroupName || '';
    const skippedSuffix =
      skippedCount > 0
        ? ` (skipped ${skippedCount} unsupported ${skippedCount === 1 ? 'link' : 'links'})`
        : '';
    if (desiredName) {
      onSaveCollection(desiredName, compatibleItems);
      showTempNotice(
        `Added ${compatibleItems.length} links to queue and saved group "${desiredName}"${skippedSuffix}.`
      );
    } else {
      showTempNotice(`Added ${compatibleItems.length} links to queue${skippedSuffix}.`);
    }

    setBatchText('');
    setGroupName('');
    setComposerOpen(false);
    setViewSection('queue');
  };

  const handleSaveBatchOrQueueAsGroup = () => {
    setErrorMsg('');
    const parsed = batchText.trim() ? parseBookmarkOrLinkBatch(batchText) : null;
    const sourceItems = parsed && parsed.items.length > 0 ? parsed.items : queue;
    if (sourceItems.length === 0) {
      setErrorMsg('Add links to the box or queue before saving a bookmark group.');
      return;
    }

    const nameToSave =
      groupName.trim() ||
      parsed?.detectedGroupName ||
      `Bookmark Group ${collections.length + 1}`;

    onSaveCollection(nameToSave, sourceItems);
    showTempNotice(`Saved ${sourceItems.length} links in group "${nameToSave}".`);
    if (parsed && parsed.items.length > 0) {
      setBatchText('');
      setGroupName('');
    }
    setViewSection('collections');
  };

  const handleExportBookmarksHtml = () => {
    if (queue.length === 0) return;
    const html = exportItemsAsNetscapeBookmarks(queue, 'Velox Queue');
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'velox-queue-bookmarks.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showTempNotice('Exported queue as browser-compatible bookmarks HTML.');
  };

  const handleInspectQueueItem = async (item: QueueItem) => {
    if (expandedPreview?.id === item.id) {
      setExpandedPreview(null);
      return;
    }
    setPreviewingId(item.id);
    try {
      const data = await fetchLinkPreview(item.url);
      if (data) {
        setExpandedPreview({ id: item.id, data });
        onUpdateQueueItemMeta(item.id, {
          title: data.title || item.title,
          thumbnailUrl: data.thumbnailUrl || item.thumbnailUrl,
          channelTitle: data.channel || item.channelTitle,
          durationLabel: data.durationLabel || item.durationLabel,
          durationSec: data.durationSec ?? item.durationSec,
        });
      }
    } finally {
      setPreviewingId(null);
    }
  };

  const effectiveAnimated = animatedThumbnails && !dataSaverEnabled;

  return (
    <section
      aria-label="Link Queue and Bookmark Collections"
      className={`rounded-xl bg-[#0D111C] border p-4 sm:p-6 ${
        onClose ? 'border-[#00F0FF]/40' : 'border-[#23304C]'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF] tracking-wide flex items-center gap-2">
            <ListMusic className="w-4 h-4 text-[#00F0FF]" />
            Queue &amp; Bookmark Groups
          </h2>
          <p className="text-xs text-[#8A9BB8] mt-0.5 font-mono-tabular">
            {queue.length} queued {queue.length === 1 ? 'link' : 'links'}
            <span aria-hidden="true"> · </span>
            {collections.length} saved {collections.length === 1 ? 'group' : 'groups'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAddCurrentLink && (
            <button
              type="button"
              onClick={onAddCurrentLinkToQueue}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-2 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 active:scale-[0.98] transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#00F0FF]" />
              Queue Active
            </button>
          )}
          <button
            type="button"
            onClick={() => setComposerOpen((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] active:scale-[0.98] transition-colors whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-4 h-4" />
            {composerOpen ? 'Hide Importer' : 'Insert Links'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Queue & Bookmark Groups"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-white hover:border-[#00F0FF]/50 transition shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Section Switcher: Active Queue vs Saved Bookmark Groups */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          <button
            type="button"
            onClick={() => setViewSection('queue')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-medium transition whitespace-nowrap ${
              viewSection === 'queue'
                ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Active Queue ({queue.length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection('collections')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-medium transition whitespace-nowrap ${
              viewSection === 'collections'
                ? 'bg-[#151B2B] text-[#00F0FF] border border-[#00F0FF]/35'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Bookmark Groups ({collections.length})
          </button>
        </div>

        {viewSection === 'queue' && queue.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleHideAiContent}
              aria-pressed={hideAiContent}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition whitespace-nowrap ${
                hideAiContent
                  ? 'bg-[#FF2A6D]/15 border-[#FF2A6D]/45 text-[#FF6B9A]'
                  : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Hide AI: {hideAiContent ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={onToggleAutoAdvance}
              aria-pressed={autoAdvance}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition whitespace-nowrap ${
                autoAdvance
                  ? 'bg-[#00F0FF]/10 border-[#00F0FF]/40 text-[#00F0FF]'
                  : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <SkipForward className="w-3.5 h-3.5" />
              Auto-Next: {autoAdvance ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={handleSaveBatchOrQueueAsGroup}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
            >
              <FolderHeart className="w-3.5 h-3.5 text-[#FF2A6D]" />
              Save Group
            </button>
            <button
              type="button"
              onClick={handleExportBookmarksHtml}
              aria-label="Export queue as HTML bookmarks"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
              Export
            </button>
            <button
              type="button"
              onClick={onClearQueue}
              className="min-h-[40px] inline-flex items-center gap-1 rounded-lg bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#8A9BB8] hover:text-[#FF6B9A] transition whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Batch Insert / Bookmark Collection Importer */}
      {composerOpen && (
        <div className="mt-4 rounded-lg bg-[#070910] border border-[#23304C] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="velox-batch-links"
              className="text-xs font-semibold text-[#E6F1FF]"
            >
              Insert Collection of Links or Browser Bookmarks
            </label>
            <span className="text-[11px] font-mono-tabular text-[#8A9BB8]">
              {previewParsed.items.length > 0
                ? `${previewParsed.items.length} ${previewParsed.items.length === 1 ? 'link' : 'links'} ready`
                : 'Supports URLs, Markdown, HTML bookmarks'}
            </span>
          </div>

          <textarea
            id="velox-batch-links"
            rows={4}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            placeholder={
              'Paste multiple links (one per line), Markdown [Title](https://...), or raw bookmark HTML:\nhttps://www.youtube.com/watch?v=...\nhttps://vimeo.com/...\nhttps://example.com/lecture.mp4'
            }
            className="w-full rounded-lg bg-[#0D111C] border border-[#23304C] p-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] font-mono focus:outline-none focus:border-[#00F0FF]"
          />

          {previewParsed.items.length > 0 && (
            <div
              role="status"
              aria-live="polite"
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-[11px] ${
                batchCompatibility.ready.length === 0
                  ? 'bg-[#2A1019]/70 border-[#FF2A6D]/45 text-[#FFD6E2]'
                  : batchCompatibility.incompatible.length > 0 ||
                      batchCompatibility.warnings.length > 0
                    ? 'bg-[#261D0C]/75 border-[#F59E0B]/40 text-[#FDE68A]'
                    : 'bg-[#081A22]/80 border-[#00F0FF]/35 text-[#CCF9FF]'
              }`}
            >
              <span className="inline-flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#00F0FF]" />
                {batchCompatibility.ready.length} compatible
              </span>
              {batchCompatibility.warnings.length > 0 && (
                <span className="inline-flex items-center gap-1 font-medium text-[#FBBF24]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {batchCompatibility.warnings.length} limited format
                </span>
              )}
              {batchCompatibility.incompatible.length > 0 && (
                <span className="inline-flex items-center gap-1 font-medium text-[#FF6B9A]">
                  <XCircle className="w-3.5 h-3.5" />
                  {batchCompatibility.incompatible.length} unsupported (will be skipped)
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Optional group name (e.g. Study Playlist)"
              aria-label="Bookmark group name"
              className="flex-1 min-h-[44px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePasteBatch}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
              >
                <ClipboardPaste className="w-4 h-4 text-[#00F0FF]" />
                Paste
              </button>

              <button
                type="button"
                onClick={() => bookmarkFileRef.current?.click()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 py-2 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
              >
                <FileUp className="w-4 h-4 text-[#00F0FF]" />
                Import .html
              </button>
              <input
                ref={bookmarkFileRef}
                type="file"
                accept=".html,.htm,.txt,.json,text/html,application/json"
                onChange={handleImportBookmarkFile}
                className="hidden"
              />

              <button
                type="button"
                onClick={handleInsertToQueue}
                className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] px-4 py-2 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] active:scale-[0.98] transition whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add to Queue
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="mt-3 text-xs text-[#FF6B9A]">
          {errorMsg}
        </p>
      )}
      {notice && <p className="mt-3 text-xs text-[#00F0FF]">{notice}</p>}

      {/* Active Queue List */}
      {viewSection === 'queue' && (
        <div ref={queueListWrapperRef} className="mt-4 space-y-2.5">
          {queue.length > 0 && (
            <ListFilterToolbar<QueueTypeFilter>
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Search queued titles, channels, or sites..."
              searchAriaLabel="Search video queue by title"
              sortBy={sortBy}
              onSortByChange={setSortBy}
              sortDirection={sortDirection}
              onToggleSortDirection={() =>
                setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
              }
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              typeOptions={QUEUE_TYPE_OPTIONS}
              allowManualSort
              resultCount={visibleEntries.length}
              totalCount={queue.length}
              hasActiveFilters={hasFilterOrSort}
              onResetFilters={resetQueueFilters}
            />
          )}

          {queue.length > 1 && !canReorderManually && visibleEntries.length > 0 && (
            <p className="text-[11px] text-[var(--vx-text-muted)]">
              Reordering is paused while a search, filter, or sort order is active.
            </p>
          )}

          {hideAiContent && hiddenCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#FF2A6D]/35 px-3 py-2 text-xs">
              <span className="text-[#C7D4EA]">
                <strong className="text-[#FF6B9A] font-mono-tabular">{hiddenCount}</strong> likely
                AI or blocked-channel {hiddenCount === 1 ? 'video' : 'videos'} hidden from queue
                (threshold {aiHideThreshold}%).
              </span>
              <button
                type="button"
                onClick={() => setShowHiddenOverride((prev) => !prev)}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded bg-[#151B2B] border border-[#293858] px-2.5 text-[11px] font-medium text-[#00F0FF] hover:border-[#00F0FF]/50 whitespace-nowrap"
              >
                {showHiddenOverride ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showHiddenOverride ? 'Re-hide AI items' : 'Show temporarily'}
              </button>
            </div>
          )}

          {queue.length === 0 ? (
            <EmptyStateCard
              visual="queue"
              title="Your link queue is empty"
              description="Paste a batch of video links or import a bookmarks HTML file from Brave, DuckDuckGo, Safari, or Chrome to binge-watch at your target speed."
              actions={[
                {
                  label: 'Paste From Clipboard',
                  onClick: () => void handlePasteBatch(),
                  variant: 'primary',
                  icon: <ClipboardPaste className="w-3.5 h-3.5" />,
                },
                {
                  label: 'Import Bookmarks',
                  onClick: () => bookmarkFileRef.current?.click(),
                  icon: <FileUp className="w-3.5 h-3.5" />,
                },
                ...(canAddCurrentLink
                  ? [
                      {
                        label: 'Add Active Video',
                        onClick: onAddCurrentLinkToQueue,
                        icon: <Plus className="w-3.5 h-3.5" />,
                      },
                    ]
                  : []),
              ]}
            />
          ) : visibleEntries.length === 0 ? (
            <EmptyStateCard
              compact
              visual="filter"
              title={
                hasFilterOrSort
                  ? 'No queued videos match your filters'
                  : `All ${queue.length} queued videos matched your AI filter`
              }
              description={
                hasFilterOrSort
                  ? 'Try clearing your search or switching back to All types.'
                  : 'Temporarily reveal hidden items to inspect them or lower your filter sensitivity.'
              }
              actions={[
                ...(hasFilterOrSort
                  ? [
                      {
                        label: 'Clear Filters',
                        onClick: resetQueueFilters,
                        variant: 'primary' as const,
                      },
                    ]
                  : [
                      {
                        label: 'Reveal Hidden Queue Items',
                        onClick: () => setShowHiddenOverride(true),
                        variant: 'primary' as const,
                        icon: <Eye className="w-3.5 h-3.5" />,
                      },
                    ]),
              ]}
            />
          ) : (
            <VirtualList
              items={visibleEntries}
              estimateRowHeight={108}
              overscan={4}
              ariaLabel="Video queue items"
              className="max-h-[58dvh] pr-0.5"
              getKey={(entry) => entry.item.id}
              renderRow={({ item, index, ytId, thumbSrc, isDirectVideo, assessment }) => {
                const isActive = item.id === activeQueueId;
                const scaleColors =
                  assessment.tier === 'very-likely'
                    ? 'bg-[#FF2A6D]/92 text-white border-[#FF6B9A]/60'
                    : assessment.tier === 'likely'
                      ? 'bg-[#D97706]/92 text-white border-[#FBBF24]/50'
                      : assessment.tier === 'possible'
                        ? 'bg-[#1E293B]/92 text-[#FDE68A] border-[#FDE68A]/35'
                        : 'bg-[#07080D]/90 text-[#00F0FF] border-[#00F0FF]/40';
                const meterColor =
                  assessment.tier === 'very-likely'
                    ? '#FF2A6D'
                    : assessment.tier === 'likely'
                      ? '#F59E0B'
                      : assessment.tier === 'possible'
                        ? '#FDE68A'
                        : '#00F0FF';

                const isExpanded = expandedPreview?.id === item.id;
                const isDragging = draggedId === item.id;
                const dropHere =
                  dropTarget && dropTarget.id === item.id && draggedId !== item.id
                    ? dropTarget.placement
                    : null;
                const longPress = bindLongPress((x, y) => openQueueRowMenu(item, x, y));

                return (
                  <li
                    key={item.id}
                    className={`py-1 relative ${
                      dropHere === 'before'
                        ? 'before:absolute before:inset-x-1 before:top-0 before:h-0.5 before:rounded-full before:bg-[var(--vx-accent)]'
                        : dropHere === 'after'
                          ? 'after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--vx-accent)]'
                          : ''
                    }`}
                  >
                    <VideoCard
                      active={isActive}
                      className={isDragging ? 'opacity-50' : ''}
                      thumbnailWidthClass="w-28 sm:w-32"
                      draggable={canReorderManually && Boolean(onReorderQueueItem)}
                      onDragStart={(e) => {
                        if (!canReorderManually || !onReorderQueueItem) return;
                        setDraggedId(item.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', item.id);
                      }}
                      onDragOver={(e) => {
                        if (!canReorderManually || !draggedId || draggedId === item.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const placement =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        setDropTarget((prev) =>
                          prev?.id === item.id && prev.placement === placement
                            ? prev
                            : { id: item.id, placement }
                        );
                      }}
                      onDragLeave={() => {
                        setDropTarget((prev) => (prev?.id === item.id ? null : prev));
                      }}
                      onDrop={(e) => {
                        if (!canReorderManually || !onReorderQueueItem) return;
                        e.preventDefault();
                        const fromId = draggedId || e.dataTransfer.getData('text/plain');
                        const rect = e.currentTarget.getBoundingClientRect();
                        const placement =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        setDraggedId(null);
                        setDropTarget(null);
                        if (fromId && fromId !== item.id) {
                          onReorderQueueItem(fromId, item.id, placement);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDropTarget(null);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openQueueRowMenu(item, e.clientX, e.clientY);
                      }}
                      onTouchStart={longPress.onTouchStart}
                      onTouchMove={longPress.onTouchMove}
                      onTouchEnd={longPress.onTouchEnd}
                      onTouchCancel={longPress.onTouchCancel}
                      onPrimaryClick={() => onPlayQueueItem(item)}
                      primaryAriaLabel={`Play queue item ${index + 1}: ${item.title}`}
                      leading={
                        <div className="flex flex-col items-center gap-0.5">
                          {canReorderManually && onReorderQueueItem && (
                            <span
                              title="Drag to reorder"
                              aria-hidden="true"
                              className="hidden sm:inline-flex text-[var(--vx-text-muted)] opacity-60 group-hover:opacity-100 cursor-grab active:cursor-grabbing"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className={isActive ? 'font-bold text-[var(--vx-accent)]' : 'font-bold'}>
                            #{String(index + 1).padStart(2, '0')}
                          </span>
                        </div>
                      }
                      thumbnail={
                        <div
                          className="h-full w-full"
                          title={`AI likelihood scale: ${assessment.score}% (${assessment.tierLabel}) — ${assessment.reasons.join(', ')}`}
                        >
                          <AnimatedVideoThumbnail
                            animatedEnabled={effectiveAnimated}
                            kind={ytId ? 'youtube' : isDirectVideo ? 'video' : 'other'}
                            videoId={ytId}
                            staticSrc={thumbSrc}
                            videoPreviewSrc={isDirectVideo ? item.url : undefined}
                            alt={item.title}
                            durationLabel={item.durationLabel}
                            fallbackIcon={
                              item.sourceKind === 'YouTube' ? (
                                <Youtube className="w-5 h-5 text-[var(--vx-status-danger)]" />
                              ) : (
                                <Film className="w-5 h-5 text-[var(--vx-accent)]" />
                              )
                            }
                            className="w-full h-full"
                          />
                        </div>
                      }
                      overlayTopLeft={
                        <div
                          className={`rounded border px-1.5 py-0.5 leading-none backdrop-blur-sm ${scaleColors}`}
                        >
                          <div className="text-[9px] font-mono tabular-nums font-bold whitespace-nowrap">
                            {assessment.shortLabel}
                          </div>
                          <div
                            aria-hidden="true"
                            className="mt-0.5 h-[2px] w-full rounded-full bg-black/45 overflow-hidden"
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${assessment.score}%`,
                                backgroundColor: meterColor,
                              }}
                            />
                          </div>
                        </div>
                      }
                      title={item.title}
                      meta={
                        <>
                          {item.channelTitle ? `${item.channelTitle} · ` : ''}
                          {item.sourceKind} · {item.hostname}
                          {item.durationLabel ? ` · ${item.durationLabel}` : ''}
                          {isActive ? ' · Playing' : ''}
                        </>
                      }
                      actions={
                        <>
                          {linkPreviewsEnabled && (
                            <button
                              type="button"
                              onClick={() => void handleInspectQueueItem(item)}
                              disabled={previewingId === item.id}
                              aria-label={`Preview details for ${item.title}`}
                              className={`min-h-[36px] px-2 inline-flex items-center gap-1 rounded border vx-type-label font-medium transition whitespace-nowrap ${
                                isExpanded
                                  ? 'bg-[var(--vx-accent-soft)] border-[var(--vx-accent-border)] text-[var(--vx-accent)]'
                                  : 'bg-[var(--vx-surface-raised)] border-[var(--vx-border)] text-[var(--vx-text-secondary)] hover:border-[var(--vx-accent-border)]'
                              }`}
                            >
                              {previewingId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Eye className="w-3 h-3 text-[var(--vx-accent)]" />
                              )}
                              Preview
                            </button>
                          )}
                          {item.channelTitle &&
                            item.channelTitle !== 'YouTube' &&
                            item.channelTitle !== 'Vimeo' && (
                              <button
                                type="button"
                                onClick={() => onHideChannel(item.channelTitle!)}
                                aria-label={`Hide channel ${item.channelTitle}`}
                                title={`Hide channel ${item.channelTitle}`}
                                className="min-h-[36px] min-w-[34px] flex items-center justify-center rounded border border-transparent text-[var(--vx-text-muted)] hover:text-[var(--vx-status-danger)] transition"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                          <button
                            type="button"
                            data-queue-move={`${item.id}-up`}
                            onClick={() => moveWithFocus(item.id, 'up')}
                            disabled={!canReorderManually || index === 0}
                            aria-label={`Move ${item.title} up`}
                            title="Move up"
                            className="min-h-[40px] min-w-[36px] sm:min-h-[36px] sm:min-w-[32px] flex items-center justify-center text-[var(--vx-text-muted)] hover:text-[var(--vx-text-primary)] disabled:opacity-30 transition"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            data-queue-move={`${item.id}-down`}
                            onClick={() => moveWithFocus(item.id, 'down')}
                            disabled={!canReorderManually || index === queue.length - 1}
                            aria-label={`Move ${item.title} down`}
                            title="Move down"
                            className="min-h-[40px] min-w-[36px] sm:min-h-[36px] sm:min-w-[32px] flex items-center justify-center text-[var(--vx-text-muted)] hover:text-[var(--vx-text-primary)] disabled:opacity-30 transition"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveQueueItem(item.id)}
                            aria-label={`Remove ${item.title} from queue`}
                            className="min-h-[36px] min-w-[34px] flex items-center justify-center text-[var(--vx-text-muted)] hover:text-[var(--vx-status-danger)] transition"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      }
                      footer={
                        isExpanded && expandedPreview ? (
                          <div className="vx-content-reveal space-y-1 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--vx-text-primary)]">
                                {expandedPreview.data.title}
                              </span>
                              <span className="font-mono tabular-nums vx-type-label text-[var(--vx-accent)]">
                                {expandedPreview.data.channel}
                                {expandedPreview.data.durationLabel
                                  ? ` · ${expandedPreview.data.durationLabel}`
                                  : ''}
                              </span>
                            </div>
                            <p className="vx-type-label text-[var(--vx-text-muted)]">
                              AI Likelihood:{' '}
                              <strong className="text-[var(--vx-text-primary)]">
                                {assessment.shortLabel}
                              </strong>{' '}
                              ({assessment.reasons.join(' · ')})
                            </p>
                          </div>
                        ) : undefined
                      }
                    />
                  </li>
                );
              }}
            />
          )}
        </div>
      )}

      {/* Saved Bookmark Collections View */}
      {viewSection === 'collections' && (
        <div className="mt-4">
          {collections.length === 0 ? (
            <EmptyStateCard
              visual="bookmarks"
              title="No bookmark groups saved yet"
              description="Save your current queue as a reusable collection, or import a browser bookmarks HTML file to organize playlists."
              actions={[
                ...(queue.length > 0
                  ? [
                      {
                        label: 'Save Active Queue',
                        onClick: handleSaveBatchOrQueueAsGroup,
                        variant: 'primary' as const,
                        icon: <BookmarkPlus className="w-3.5 h-3.5" />,
                      },
                    ]
                  : []),
                {
                  label: 'Import Bookmarks File',
                  onClick: () => bookmarkFileRef.current?.click(),
                  variant: queue.length > 0 ? 'secondary' : 'primary',
                  icon: <FileUp className="w-3.5 h-3.5" />,
                },
                {
                  label: 'Back to Queue',
                  onClick: () => setViewSection('queue'),
                },
              ]}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {collections.map((col) => (
                <div
                  key={col.id}
                  className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#E6F1FF] truncate">
                        {col.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => onDeleteCollection(col.id)}
                        aria-label={`Delete group ${col.name}`}
                        className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center text-[#8A9BB8] hover:text-[#FF6B9A] transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-[#8A9BB8] font-mono-tabular mt-0.5">
                      {col.items.length} {col.items.length === 1 ? 'link' : 'links'}
                      <span aria-hidden="true"> · </span>
                      {col.items
                        .slice(0, 2)
                        .map((i) => i.hostname)
                        .join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadCollection(col, 'replace');
                        setViewSection('queue');
                        showTempNotice(`Loaded "${col.name}" into queue.`);
                      }}
                      className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-md bg-[#00F0FF] px-3 py-1.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Load &amp; Play
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onLoadCollection(col, 'append');
                        setViewSection('queue');
                        showTempNotice(`Appended ${col.items.length} links from "${col.name}".`);
                      }}
                      className="min-h-[40px] inline-flex items-center justify-center rounded-md bg-[#151B2B] border border-[#293858] px-3 py-1.5 text-xs font-medium text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap"
                    >
                      Append
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <RowContextMenu menu={rowMenu} onClose={() => setRowMenu(null)} />
    </section>
  );
};
