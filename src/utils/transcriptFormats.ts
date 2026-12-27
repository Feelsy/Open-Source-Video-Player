import type { TranscriptCue } from '../types';
import { sanitizeFileName } from './runtimeValidation';

export function formatCueTimestamp(
  sec: number,
  format: 'clock' | 'tenths' = 'clock'
): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const whole = Math.floor(clamped);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const base = hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
  if (format === 'tenths') {
    const tenths = Math.floor((clamped - whole) * 10);
    return `${base}.${tenths}`;
  }
  return base;
}

function formatSubTimestamp(sec: number, msSeparator: ',' | '.'): string {
  const totalMs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return (
    `${String(hours).padStart(2, '0')}:` +
    `${String(minutes).padStart(2, '0')}:` +
    `${String(seconds).padStart(2, '0')}` +
    `${msSeparator}${String(ms).padStart(3, '0')}`
  );
}

export function formatSrtTimestamp(sec: number): string {
  return formatSubTimestamp(sec, ',');
}

export function formatVttTimestamp(sec: number): string {
  return formatSubTimestamp(sec, '.');
}

export function exportTranscriptToSrt(cues: TranscriptCue[]): string {
  return cues
    .filter((cue) => cue.text.trim().length > 0)
    .map((cue, index) => {
      const start = formatSrtTimestamp(cue.startSec);
      const end = formatSrtTimestamp(Math.max(cue.startSec + 0.2, cue.endSec));
      return `${index + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join('\n\n')
    .concat(cues.length > 0 ? '\n' : '');
}

export function exportTranscriptToVtt(cues: TranscriptCue[]): string {
  const body = cues
    .filter((cue) => cue.text.trim().length > 0)
    .map((cue) => {
      const start = formatVttTimestamp(cue.startSec);
      const end = formatVttTimestamp(Math.max(cue.startSec + 0.2, cue.endSec));
      return `${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}${body ? '\n' : ''}`;
}

export function exportTranscriptToTxt(
  cues: TranscriptCue[],
  title?: string,
  includeTimestamps = true
): string {
  const lines = cues
    .filter((cue) => cue.text.trim().length > 0)
    .map((cue) =>
      includeTimestamps
        ? `[${formatCueTimestamp(cue.startSec)}] ${cue.text.trim()}`
        : cue.text.trim()
    );
  if (title && title.trim()) {
    return `${title.trim()}\n\n${lines.join('\n')}\n`;
  }
  return `${lines.join('\n')}${lines.length > 0 ? '\n' : ''}`;
}

export function triggerTranscriptDownload(
  content: string,
  baseTitle: string,
  format: 'srt' | 'vtt' | 'txt'
): void {
  const safeBase = sanitizeFileName(baseTitle || 'velox-transcript', 'velox-transcript');
  const mimeMap = {
    srt: 'application/x-subrip;charset=utf-8',
    vtt: 'text/vtt;charset=utf-8',
    txt: 'text/plain;charset=utf-8',
  } as const;
  const blob = new Blob([content], { type: mimeMap[format] });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeBase}.${format}`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Binary search for the active subtitle cue at timeSec.
 * Returns -1 if no cue covers timeSec.
 */
export function findActiveCueIndex(cues: TranscriptCue[], timeSec: number): number {
  if (!cues.length || !Number.isFinite(timeSec) || timeSec < 0) return -1;
  let lo = 0;
  let hi = cues.length - 1;
  let candidate = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (cue.startSec <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate === -1) return -1;
  const active = cues[candidate];
  if (timeSec <= active.endSec + 0.12) {
    return candidate;
  }
  return -1;
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function buildTranscriptVideoKey(params: {
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo' | 'twitch';
  videoId?: string;
  originalUrl?: string;
  localFile?: File | null;
  fallbackLabel?: string;
}): string {
  if (params.sourceType === 'sample') return 'sample:ref';
  if (params.sourceType === 'youtube' && params.videoId) return `yt:${params.videoId}`;
  if (params.sourceType === 'file' && params.localFile) {
    const { name, size, lastModified } = params.localFile;
    return `file:${stableHash(`${name}:${size}:${lastModified}`)}`;
  }
  if (params.sourceType === 'file' && params.fallbackLabel) {
    return `file:${stableHash(params.fallbackLabel)}`;
  }
  if (params.originalUrl) {
    return `url:${stableHash(params.originalUrl.trim())}`;
  }
  return `${params.sourceType}:${stableHash(params.fallbackLabel || 'unknown')}`;
}
