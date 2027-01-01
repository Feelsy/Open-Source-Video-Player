import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  NotebookPen,
  PenTool,
  Plus,
  Trash2,
} from 'lucide-react';
import { VideoTimestampNote } from '../types';
import {
  loadValidatedStorage,
  safeSetStorageItem,
  TimestampNotesArraySchema,
} from '../utils/runtimeValidation';
import { formatClockSec } from '../utils/appWatchHistory';
import { createRestorePoint } from '../utils/restorePoints';
import { runWithUndo } from '../utils/undoAction';
import { EmptyStateCard } from './StateViews';

const NOTES_STORAGE_KEY = 'velox_timestamp_notes';
const MARKER_COLORS = ['#00F0FF', '#FACC15', '#34D399', '#FF4D7D', '#A78BFA'];

interface TimestampNotesPanelProps {
  videoKey: string;
  videoTitle: string;
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

function safeFileSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'velox-notes'
  );
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const TimestampNotesPanel: React.FC<TimestampNotesPanelProps> = ({
  videoKey,
  videoTitle,
  currentTime,
  duration,
  onSeek,
}) => {
  const [open, setOpen] = useState(false);
  const [allNotes, setAllNotes] = useState<VideoTimestampNote[]>(() =>
    loadValidatedStorage(NOTES_STORAGE_KEY, TimestampNotesArraySchema, [])
  );
  const [draftText, setDraftText] = useState('');
  const [markerColor, setMarkerColor] = useState(MARKER_COLORS[0]);
  const [showSketchPad, setShowSketchPad] = useState(false);
  const [exportFormat, setExportFormat] = useState<'md' | 'json' | 'csv' | 'srt' | 'vtt' | 'txt'>(
    'md'
  );

  const sketchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasSketchStrokeRef = useRef(false);

  useEffect(() => {
    safeSetStorageItem(NOTES_STORAGE_KEY, JSON.stringify(allNotes));
  }, [allNotes]);

  useEffect(() => {
    const onSessionReset = () => {
      setAllNotes([]);
      setDraftText('');
    };
    const onSnapshotRestored = () => {
      setAllNotes(loadValidatedStorage(NOTES_STORAGE_KEY, TimestampNotesArraySchema, []));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === NOTES_STORAGE_KEY) {
        setAllNotes(loadValidatedStorage(NOTES_STORAGE_KEY, TimestampNotesArraySchema, []));
      }
    };
    window.addEventListener('velox:session-reset', onSessionReset);
    window.addEventListener('velox:snapshot-restored', onSnapshotRestored);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('velox:session-reset', onSessionReset);
      window.removeEventListener('velox:snapshot-restored', onSnapshotRestored);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const videoNotes = useMemo(
    () =>
      allNotes
        .filter((n) => n.videoKey === videoKey)
        .sort((a, b) => a.timestampSec - b.timestampSec),
    [allNotes, videoKey]
  );

  const clearSketchPad = () => {
    const canvas = sketchCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasSketchStrokeRef.current = false;
  };

  const handleAddNote = () => {
    const text = draftText.trim();
    const sketchDataUrl =
      showSketchPad && hasSketchStrokeRef.current && sketchCanvasRef.current
        ? sketchCanvasRef.current.toDataURL('image/png')
        : undefined;
    if (!text && !sketchDataUrl) return;

    const note: VideoTimestampNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      videoKey,
      videoTitle: videoTitle || 'Velox Video',
      timestampSec: Math.max(0, Math.round(currentTime * 10) / 10),
      text: text || '(Visual marker sketch)',
      markerColor,
      sketchDataUrl,
      createdAt: Date.now(),
    };
    setAllNotes((prev) => [...prev.slice(-499), note]);
    setDraftText('');
    clearSketchPad();
  };

  const handleDeleteNote = (id: string) => {
    setAllNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleClearVideoNotes = () => {
    if (videoNotes.length === 0) return;
    const removedSnapshot = [...allNotes];
    const removedCount = videoNotes.length;
    void createRestorePoint('Pre-clear notes');
    runWithUndo({
      id: `clear-notes-${videoKey}`,
      title: `Cleared ${removedCount} note${removedCount === 1 ? '' : 's'}`,
      description: 'Notes for this video were removed.',
      onApply: () => {
        setAllNotes((prev) => prev.filter((n) => n.videoKey !== videoKey));
      },
      onUndo: () => {
        setAllNotes(removedSnapshot);
      },
    });
  };

  const handleExport = () => {
    if (videoNotes.length === 0) return;
    const slug = safeFileSlug(videoTitle);
    const lines = videoNotes.map((n) => ({
      time: formatClockSec(n.timestampSec),
      sec: n.timestampSec,
      text: n.text,
      color: n.markerColor,
    }));

    if (exportFormat === 'md') {
      const md = [
        `# ${videoTitle || 'Velox Notes'}`,
        '',
        ...lines.map((l) => `- **[${l.time}]** ${l.text}`),
        '',
      ].join('\n');
      triggerDownload(md, `${slug}-notes.md`, 'text/markdown;charset=utf-8');
    } else if (exportFormat === 'json') {
      triggerDownload(
        JSON.stringify({ title: videoTitle, notes: videoNotes }, null, 2),
        `${slug}-notes.json`,
        'application/json;charset=utf-8'
      );
    } else if (exportFormat === 'csv') {
      const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
      const csv = [
        'timestamp,seconds,color,note',
        ...lines.map((l) => `${esc(l.time)},${l.sec.toFixed(1)},${esc(l.color)},${esc(l.text)}`),
      ].join('\n');
      triggerDownload(csv, `${slug}-notes.csv`, 'text/csv;charset=utf-8');
    } else if (exportFormat === 'srt') {
      const srt = videoNotes
        .map((n, i) => {
          const end = n.timestampSec + 4;
          return `${i + 1}\n${formatSrtTime(n.timestampSec)} --> ${formatSrtTime(end)}\n${n.text}\n`;
        })
        .join('\n');
      triggerDownload(srt, `${slug}-notes.srt`, 'text/plain;charset=utf-8');
    } else if (exportFormat === 'vtt') {
      const vtt = [
        'WEBVTT',
        '',
        ...videoNotes.map((n) => {
          const end = n.timestampSec + 4;
          return `${formatVttTime(n.timestampSec)} --> ${formatVttTime(end)}\n${n.text}\n`;
        }),
      ].join('\n');
      triggerDownload(vtt, `${slug}-notes.vtt`, 'text/vtt;charset=utf-8');
    } else {
      const txt = lines.map((l) => `[${l.time}] ${l.text}`).join('\n');
      triggerDownload(txt, `${slug}-notes.txt`, 'text/plain;charset=utf-8');
    }
  };

  const getSketchPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sketchCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  return (
    <section
      aria-label="Timestamped notes and annotations"
      className="mt-3 rounded-xl bg-[#070910] border border-[#23304C] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#0D111C]">
        <div className="flex items-center gap-2 min-w-0">
          <NotebookPen className="w-4 h-4 text-[#00F0FF] shrink-0" />
          <h3 className="font-display text-sm font-bold text-[#E6F1FF] truncate">
            Timestamped Notes &amp; Markers
          </h3>
          {videoNotes.length > 0 && (
            <span className="font-mono-tabular text-[11px] text-[#00F0FF]">
              ({videoNotes.length})
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className={`min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-semibold transition ${
            open
              ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
              : 'bg-[#151B2B] border-[#293858] text-[#00F0FF] hover:border-[#00F0FF]/65'
          }`}
        >
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {open ? 'Hide Notes' : 'Open Notes'}
        </button>
      </div>

      {open && (
        <div className="p-4 space-y-4 border-t border-[#23304C]">
          {/* Timeline Marker Strip */}
          {duration > 0 && videoNotes.length > 0 && (
            <div className="relative h-4 rounded-full bg-[#151B2B] border border-[#23304C] overflow-hidden">
              {videoNotes.map((n) => {
                const pct = Math.max(1, Math.min(99, (n.timestampSec / Math.max(1, duration)) * 100));
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSeek(n.timestampSec)}
                    title={`${formatClockSec(n.timestampSec)} — ${n.text}`}
                    aria-label={`Jump to note at ${formatClockSec(n.timestampSec)}`}
                    style={{ left: `${pct}%`, backgroundColor: n.markerColor }}
                    className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 hover:scale-x-150 transition"
                  />
                );
              })}
            </div>
          )}

          {/* Note Composer */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-tabular text-xs font-bold text-[#00F0FF] px-2 py-1 rounded bg-[#0D111C] border border-[#23304C]">
                @{formatClockSec(currentTime)}
              </span>
              <div className="flex items-center gap-1.5">
                {MARKER_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setMarkerColor(hex)}
                    aria-label={`Marker color ${hex}`}
                    style={{ backgroundColor: hex }}
                    className={`w-5 h-5 rounded-full border-2 transition ${
                      markerColor === hex ? 'border-white scale-110' : 'border-transparent opacity-70'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowSketchPad((prev) => !prev)}
                className={`min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-md border text-[11px] font-semibold transition ml-auto ${
                  showSketchPad
                    ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                    : 'bg-[#151B2B] border-[#293858] text-[#C7D4EA] hover:border-[#00F0FF]/55'
                }`}
              >
                <PenTool className="w-3 h-3" />
                {showSketchPad ? 'Hide Sketch' : 'Add Quick Marker'}
              </button>
            </div>

            {showSketchPad && (
              <div className="space-y-1.5">
                <canvas
                  ref={sketchCanvasRef}
                  width={384}
                  height={120}
                  onPointerDown={(e) => {
                    const canvas = sketchCanvasRef.current;
                    if (!canvas) return;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return;
                    drawingRef.current = true;
                    hasSketchStrokeRef.current = true;
                    const p = getSketchPos(e);
                    ctx.strokeStyle = markerColor;
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(p.x, p.y);
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!drawingRef.current) return;
                    const ctx = sketchCanvasRef.current?.getContext('2d');
                    if (!ctx) return;
                    const p = getSketchPos(e);
                    ctx.lineTo(p.x, p.y);
                    ctx.stroke();
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    drawingRef.current = false;
                  }}
                  className="w-full h-24 rounded-lg bg-[#0D111C] border border-[#293858] touch-none cursor-crosshair"
                />
                <button
                  type="button"
                  onClick={clearSketchPad}
                  className="text-[11px] text-[#8A9BB8] hover:text-[#FF6B9A]"
                >
                  Clear marker sketch
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="velox-note-input"
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddNote();
                }}
                placeholder="Type a note for the current timestamp..."
                aria-label="Timestamped note text"
                className="flex-1 min-h-[40px] rounded-lg bg-[#0D111C] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder-[#5E708F] focus:outline-none focus:border-[#00F0FF]/60"
              />
              <button
                type="button"
                onClick={handleAddNote}
                className="min-h-[40px] px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Note
              </button>
            </div>
          </div>

          {/* Notes List */}
          {videoNotes.length > 0 ? (
            <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {videoNotes.map((note) => (
                <li
                  key={note.id}
                  className="rounded-lg bg-[#0D111C] border border-[#23304C] p-2.5 flex items-start gap-3"
                  style={{ borderLeftWidth: 3, borderLeftColor: note.markerColor }}
                >
                  <button
                    type="button"
                    onClick={() => onSeek(note.timestampSec)}
                    className="font-mono-tabular text-xs font-bold text-[#00F0FF] bg-[#151B2B] border border-[#293858] px-2 py-1 rounded shrink-0 hover:border-[#00F0FF]"
                  >
                    {formatClockSec(note.timestampSec)}
                  </button>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs text-[#E6F1FF] break-words leading-relaxed">{note.text}</p>
                    {note.sketchDataUrl && (
                      <img
                        src={note.sketchDataUrl}
                        alt="Timestamp marker sketch"
                        className="h-14 rounded bg-[#070910] border border-[#23304C] object-contain"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(note.id)}
                    aria-label="Delete note"
                    className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#FF6B9A] hover:border-[#FF4D7D] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyStateCard
              compact
              visual="notes"
              title="No notes pinned to this video yet"
              description="Jump to any moment, type a takeaway, or sketch a quick marker directly onto the timestamp."
              actions={[
                {
                  label: 'Open Marker Sketch',
                  onClick: () => setShowSketchPad(true),
                  variant: 'primary',
                },
                {
                  label: 'Pin Current Moment',
                  onClick: () => {
                    const input = document.getElementById('velox-note-input');
                    if (input instanceof HTMLInputElement) {
                      input.focus();
                    } else {
                      handleAddNote();
                    }
                  },
                },
              ]}
            />
          )}

          {/* Multi-format Export Controls */}
          <div className="pt-2 border-t border-[#23304C] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor="velox-note-export-fmt" className="text-xs text-[#8A9BB8]">
                Export format
              </label>
              <select
                id="velox-note-export-fmt"
                value={exportFormat}
                onChange={(e) =>
                  setExportFormat(
                    e.target.value as 'md' | 'json' | 'csv' | 'srt' | 'vtt' | 'txt'
                  )
                }
                className="min-h-[36px] rounded-md bg-[#0D111C] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60"
              >
                <option value="md">Markdown (.md)</option>
                <option value="json">JSON (.json)</option>
                <option value="csv">CSV (.csv)</option>
                <option value="srt">SRT Subtitles (.srt)</option>
                <option value="vtt">WebVTT (.vtt)</option>
                <option value="txt">Plain Text (.txt)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              {videoNotes.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearVideoNotes}
                  className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#FF6B9A] hover:border-[#FF4D7D] transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Notes
                </button>
              )}
              <button
                type="button"
                disabled={videoNotes.length === 0}
                onClick={handleExport}
                className="min-h-[36px] px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF] hover:border-[#00F0FF] disabled:opacity-40 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Export Notes ({videoNotes.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
