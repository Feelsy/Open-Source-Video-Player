import { WatchHistoryEntry } from '../types';

export interface PythonCapabilities {
  ok: boolean;
  pythonVersion?: string;
  isolatedMode?: boolean;
  tools?: string[];
  stdlibModules?: string[];
  error?: string;
}

export interface PythonHistorySummary {
  entryCount: number;
  completedCount: number;
  completionRatePct: number;
  meanSpeed: number;
  medianSpeed: number;
  p90Speed: number;
  stdDevSpeed: number;
  minSpeed: number;
  maxSpeed: number;
  consistencyLabel: string;
  peakHourUtc: number | null;
  peakWeekday: string;
  totalMediaSec: number;
  totalRealSec: number;
  timeSavedSec: number;
  efficiencyGainPct: number;
}

export interface PythonDomainBreakdown {
  domain: string;
  videos: number;
  plays: number;
  mediaSec: number;
  timeSavedSec: number;
  medianSpeed: number;
  recommendedSpeed: number;
  completionRatePct: number;
}

export interface PythonHistoryAnalysisResponse {
  ok: boolean;
  pythonVersion?: string;
  summary?: PythonHistorySummary;
  domains?: PythonDomainBreakdown[];
  exportContent?: string | null;
  exportMime?: string | null;
  exportFilename?: string | null;
  error?: string;
}

export interface PythonParsedChapter {
  startSec: number;
  clock: string;
  title: string;
}

export interface PythonSubtitleParseResponse {
  ok: boolean;
  pythonVersion?: string;
  format?: 'srt' | 'vtt' | 'timestamps';
  cueCount?: number;
  wordCount?: number;
  wordsPerMinute?: number;
  durationSec?: number;
  durationLabel?: string;
  chapters?: PythonParsedChapter[];
  chaptersText?: string;
  transcript?: string;
  error?: string;
}

export interface PythonSpeedMatrixRow {
  speed: number;
  realMinutes: number;
  realLabel: string;
  savedLabel: string;
  daysAtDailyBudget: number;
}

export interface PythonScheduleDay {
  day: number;
  date: string;
  weekday: string;
  mediaMinutes: number;
  watchMinutes: number;
  totalWithBreaksMinutes: number;
  remainingMediaMinutes: number;
  progressPct: number;
}

export interface PythonPacingPlanResponse {
  ok: boolean;
  pythonVersion?: string;
  totalDurationLabel?: string;
  currentSpeed?: number;
  exactRequiredSpeed?: number;
  recommendedSpeed?: number;
  exceedsVeloxMax?: boolean;
  effectiveWatchMinutes?: number;
  effectiveWatchLabel?: string;
  timeSavedMinutes?: number;
  timeSavedLabel?: string;
  totalDaysAtCurrentSpeed?: number;
  projectedFinishDate?: string;
  scheduleTruncated?: boolean;
  speedMatrix?: PythonSpeedMatrixRow[];
  schedule?: PythonScheduleDay[];
  error?: string;
}

export type PythonHistoryExportFormat = 'none' | 'csv' | 'markdown' | 'json';

function extractSafeHostname(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').slice(0, 120);
  } catch {
    return '';
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!data) {
    throw new Error('Server returned an empty response.');
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function fetchPythonStatus(): Promise<PythonCapabilities> {
  try {
    const res = await fetch('/api/python/status', { cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as PythonCapabilities | null;
    if (!data) return { ok: false, error: 'Unable to reach Python helper.' };
    return data;
  } catch {
    return { ok: false, error: 'Python engine status check failed.' };
  }
}

export async function analyzeHistoryWithPython(
  entries: WatchHistoryEntry[],
  exportFormat: PythonHistoryExportFormat = 'none'
): Promise<PythonHistoryAnalysisResponse> {
  const compactEntries = entries.slice(0, 500).map((e) => ({
    title: e.title.slice(0, 200),
    domain: e.hostname || extractSafeHostname(e.url),
    url: e.url ? e.url.slice(0, 500) : '',
    sourceKind: e.sourceKind,
    durationSec: Number.isFinite(e.durationSec) ? Math.max(0, e.durationSec) : 0,
    watchedSec: Number.isFinite(e.lastPositionSec) ? Math.max(0, e.lastPositionSec) : 0,
    lastPositionSec: Number.isFinite(e.lastPositionSec) ? Math.max(0, e.lastPositionSec) : 0,
    playbackSpeed: Number.isFinite(e.playbackSpeed)
      ? Math.max(0.1, Math.min(20, e.playbackSpeed))
      : 1,
    playCount: Number.isFinite(e.watchCount) ? Math.max(1, Math.round(e.watchCount)) : 1,
    lastWatchedAt: Number.isFinite(e.watchedAt) ? Math.max(0, e.watchedAt) : 0,
    completed: Boolean(e.completed),
  }));

  return postJson<PythonHistoryAnalysisResponse>('/api/python/analyze-history', {
    entries: compactEntries,
    exportFormat,
  });
}

export async function parseSubtitlesWithPython(
  text: string,
  chapterGapSec = 12
): Promise<PythonSubtitleParseResponse> {
  return postJson<PythonSubtitleParseResponse>('/api/python/parse-subtitles', {
    text: text.slice(0, 95_000),
    chapterGapSec: Math.max(2, Math.min(300, chapterGapSec)),
  });
}

export async function planPacingWithPython(params: {
  totalMinutes: number;
  targetBudgetMinutes: number;
  dailyMinutes: number;
  breakEveryMinutes: number;
  breakDurationMinutes: number;
  currentSpeed: number;
}): Promise<PythonPacingPlanResponse> {
  return postJson<PythonPacingPlanResponse>('/api/python/plan-pacing', params);
}

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
