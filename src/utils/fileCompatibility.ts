import { parseSafeHttpUrl } from './runtimeValidation';
import {
  detectKnownVideoSite,
  extractFirstUrlFromText,
  extractTelegramPostInfo,
  extractTikTokUrlInfo,
  extractTwitterTweetInfo,
  isLikelySearchQuery,
  parseVideoLink,
} from './videoLinkParser';

export type CompatibilityStatus =
  | 'idle'
  | 'checking'
  | 'compatible'
  | 'warning'
  | 'incompatible'
  | 'unknown';

export interface CompatibilityReport {
  status: CompatibilityStatus;
  label: string;
  message: string;
  normalizedUrl?: string;
  extension?: string;
  mimeType?: string;
  mediaKind?: 'video' | 'audio' | 'stream' | 'site' | 'webpage' | 'file';
  contentLengthBytes?: number | null;
  supportsSeeking?: boolean | null;
  httpStatus?: number | null;
  canProceed: boolean;
  shouldRemoteProbe: boolean;
  skipRemoteProbe?: boolean;
  recommendation?: string;
}

const NON_MEDIA_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'odt',
  'ods',
  'rtf',
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'bz2',
  'xz',
  'exe',
  'msi',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'apk',
  'ipa',
  'iso',
  'bin',
  'dll',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'heic',
  'heif',
  'tiff',
  'avif',
  'txt',
  'csv',
  'tsv',
  'json',
  'xml',
  'yaml',
  'yml',
  'md',
  'log',
  'css',
  'js',
  'ts',
  'wasm',
  'ttf',
  'otf',
  'woff',
  'woff2',
]);

interface ExtensionProbeSpec {
  mediaKind: 'video' | 'audio' | 'stream';
  label: string;
  mimeCandidates: string[];
  limitedFallbackNote?: string;
}

const MEDIA_EXTENSION_SPECS: Record<string, ExtensionProbeSpec> = {
  mp4: {
    mediaKind: 'video',
    label: 'MP4 video',
    mimeCandidates: ['video/mp4; codecs="avc1.42E01E, mp4a.40.2"', 'video/mp4'],
  },
  m4v: {
    mediaKind: 'video',
    label: 'M4V video',
    mimeCandidates: ['video/x-m4v', 'video/mp4'],
  },
  mov: {
    mediaKind: 'video',
    label: 'MOV video',
    mimeCandidates: ['video/quicktime', 'video/mp4'],
    limitedFallbackNote:
      'QuickTime MOV files work best in Safari or when encoded with H.264/AAC; convert to MP4 if playback fails.',
  },
  webm: {
    mediaKind: 'video',
    label: 'WebM video',
    mimeCandidates: ['video/webm; codecs="vp9, opus"', 'video/webm; codecs="vp8, vorbis"', 'video/webm'],
  },
  ogv: {
    mediaKind: 'video',
    label: 'Ogg video',
    mimeCandidates: ['video/ogg; codecs="theora, vorbis"', 'video/ogg'],
    limitedFallbackNote: 'Ogg Theora has limited support in some browsers; MP4 or WebM is more reliable.',
  },
  ogg: {
    mediaKind: 'audio',
    label: 'Ogg audio',
    mimeCandidates: ['audio/ogg; codecs="opus"', 'audio/ogg; codecs="vorbis"', 'audio/ogg'],
  },
  mp3: {
    mediaKind: 'audio',
    label: 'MP3 audio',
    mimeCandidates: ['audio/mpeg'],
  },
  wav: {
    mediaKind: 'audio',
    label: 'WAV audio',
    mimeCandidates: ['audio/wav', 'audio/x-wav'],
  },
  m4a: {
    mediaKind: 'audio',
    label: 'M4A audio',
    mimeCandidates: ['audio/mp4; codecs="mp4a.40.2"', 'audio/mp4'],
  },
  aac: {
    mediaKind: 'audio',
    label: 'AAC audio',
    mimeCandidates: ['audio/aac', 'audio/mp4; codecs="mp4a.40.2"'],
  },
  flac: {
    mediaKind: 'audio',
    label: 'FLAC audio',
    mimeCandidates: ['audio/flac', 'audio/x-flac'],
    limitedFallbackNote: 'FLAC playback depends on your browser; use M4A, MP3, or WAV if it does not play.',
  },
  opus: {
    mediaKind: 'audio',
    label: 'Opus audio',
    mimeCandidates: ['audio/ogg; codecs="opus"', 'audio/webm; codecs="opus"'],
  },
  wma: {
    mediaKind: 'audio',
    label: 'WMA audio',
    mimeCandidates: ['audio/x-ms-wma'],
    limitedFallbackNote: 'WMA is not supported in most modern browsers. Convert to MP3, M4A, or WAV.',
  },
  m3u8: {
    mediaKind: 'stream',
    label: 'HLS stream (.m3u8)',
    mimeCandidates: ['application/vnd.apple.mpegurl', 'application/x-mpegURL'],
  },
  mkv: {
    mediaKind: 'video',
    label: 'MKV video',
    mimeCandidates: ['video/x-matroska; codecs="avc1.42E01E, mp4a.40.2"', 'video/x-matroska'],
    limitedFallbackNote: 'MKV containers often fail or play without audio in browsers. MP4 or WebM is recommended.',
  },
  avi: {
    mediaKind: 'video',
    label: 'AVI video',
    mimeCandidates: ['video/x-msvideo', 'video/avi'],
    limitedFallbackNote: 'AVI is rarely playable directly in web browsers. Convert to MP4 (H.264/AAC) or WebM.',
  },
  wmv: {
    mediaKind: 'video',
    label: 'WMV video',
    mimeCandidates: ['video/x-ms-wmv'],
    limitedFallbackNote: 'WMV is not supported in modern browsers. Convert to MP4 or WebM.',
  },
  flv: {
    mediaKind: 'video',
    label: 'FLV video',
    mimeCandidates: ['video/x-flv'],
    limitedFallbackNote: 'Flash Video (FLV) is no longer supported in browsers. Convert to MP4 or WebM.',
  },
  rmvb: {
    mediaKind: 'video',
    label: 'RMVB video',
    mimeCandidates: ['application/vnd.rn-realmedia-vbr'],
    limitedFallbackNote: 'RMVB cannot play in web browsers. Convert to MP4 or WebM.',
  },
  vob: {
    mediaKind: 'video',
    label: 'VOB video',
    mimeCandidates: ['video/dvd'],
    limitedFallbackNote: 'DVD VOB files are not supported in browsers. Convert to MP4 or WebM.',
  },
  mpg: {
    mediaKind: 'video',
    label: 'MPEG video',
    mimeCandidates: ['video/mpeg'],
    limitedFallbackNote: 'MPEG-1/2 files have limited browser support. Convert to MP4 or WebM.',
  },
  mpeg: {
    mediaKind: 'video',
    label: 'MPEG video',
    mimeCandidates: ['video/mpeg'],
    limitedFallbackNote: 'MPEG-1/2 files have limited browser support. Convert to MP4 or WebM.',
  },
  '3gp': {
    mediaKind: 'video',
    label: '3GP video',
    mimeCandidates: ['video/3gpp'],
    limitedFallbackNote: '3GP has limited browser support. Convert to MP4 or WebM if playback fails.',
  },
  ts: {
    mediaKind: 'video',
    label: 'MPEG-TS video',
    mimeCandidates: ['video/mp2t'],
    limitedFallbackNote: 'Standalone .ts segments play best via an HLS (.m3u8) playlist or after converting to MP4.',
  },
  divx: {
    mediaKind: 'video',
    label: 'DivX video',
    mimeCandidates: ['video/divx', 'video/x-msvideo'],
    limitedFallbackNote: 'DivX is not supported in modern browsers. Convert to MP4 or WebM.',
  },
  f4v: {
    mediaKind: 'video',
    label: 'F4V video',
    mimeCandidates: ['video/x-f4v', 'video/mp4'],
    limitedFallbackNote: 'F4V may not play in all browsers. Convert to MP4 or WebM.',
  },
  asf: {
    mediaKind: 'video',
    label: 'ASF video',
    mimeCandidates: ['video/x-ms-asf'],
    limitedFallbackNote: 'ASF is not supported in modern browsers. Convert to MP4 or WebM.',
  },
};

const PROBE_VIDEO_ONLY_FORMATS = new Set([
  'mp4',
  'm4v',
  'mov',
  'webm',
  'ogv',
  'mkv',
  'avi',
  'wmv',
  'flv',
  'rmvb',
  'vob',
  'mpg',
  'mpeg',
  '3gp',
  'ts',
  'divx',
  'f4v',
  'asf',
]);

let cachedProbeVideo: HTMLVideoElement | null = null;
let cachedProbeAudio: HTMLAudioElement | null = null;

function getProbeMediaElement(kind: 'video' | 'audio'): HTMLMediaElement | null {
  if (typeof document === 'undefined') return null;
  try {
    if (kind === 'video') {
      if (!cachedProbeVideo) cachedProbeVideo = document.createElement('video');
      return cachedProbeVideo;
    }
    if (!cachedProbeAudio) cachedProbeAudio = document.createElement('audio');
    return cachedProbeAudio;
  } catch {
    return null;
  }
}

function probeBrowserCanPlay(kind: 'video' | 'audio', mimeCandidates: string[]): 'probably' | 'maybe' | '' {
  const el = getProbeMediaElement(kind);
  if (!el || typeof el.canPlayType !== 'function') return 'maybe';
  let best: 'probably' | 'maybe' | '' = '';
  for (const mime of mimeCandidates) {
    const result = el.canPlayType(mime);
    if (result === 'probably') return 'probably';
    if (result === 'maybe') best = 'maybe';
  }
  return best;
}

function hasHlsPlaybackSupport(): boolean {
  if (typeof window === 'undefined') return true;
  const video = getProbeMediaElement('video');
  const nativeHls = video ? video.canPlayType('application/vnd.apple.mpegurl') !== '' : false;
  const hasMse = typeof window.MediaSource === 'function';
  return nativeHls || hasMse;
}

export function extractFileExtensionFromUrl(url: URL): string | undefined {
  const rawPath = url.pathname || '';
  const match = rawPath.match(/\.([a-z0-9]{2,6})$/i);
  if (match) return match[1].toLowerCase();

  // Check common query param formats (e.g. ?file=clip.mkv or ?format=mp4)
  for (const key of ['file', 'filename', 'name', 'download']) {
    const val = url.searchParams.get(key);
    if (val) {
      const qMatch = val.match(/\.([a-z0-9]{2,6})$/i);
      if (qMatch) return qMatch[1].toLowerCase();
    }
  }
  return undefined;
}

export function formatCompatibilityBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function evaluateLinkCompatibilityLocal(
  rawInput: string,
  options?: { strictHttpsOnly?: boolean }
): CompatibilityReport {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return {
      status: 'idle',
      label: '',
      message: '',
      canProceed: false,
      shouldRemoteProbe: false,
    };
  }

  const trimmed = rawInput.trim();

  if (isLikelySearchQuery(trimmed)) {
    return {
      status: 'idle',
      label: '',
      message: '',
      canProceed: false,
      shouldRemoteProbe: false,
    };
  }

  if (/^(javascript|vbscript|data|file|blob|ftp|ftps|about):/i.test(trimmed)) {
    return {
      status: 'incompatible',
      label: 'Unsupported link type',
      message: 'Only public HTTP and HTTPS links can be checked and played here.',
      canProceed: false,
      shouldRemoteProbe: false,
      recommendation: 'Use a direct web link or upload the file with the file picker instead.',
    };
  }

  const candidate = extractFirstUrlFromText(trimmed);
  if (!candidate) {
    return {
      status: 'incompatible',
      label: 'No valid link found',
      message: 'Paste a full web link or direct video URL (for example https://example.com/video.mp4).',
      canProceed: false,
      shouldRemoteProbe: false,
    };
  }

  if (options?.strictHttpsOnly && /^http:\/\//i.test(candidate)) {
    return {
      status: 'incompatible',
      label: 'HTTPS required',
      message: 'Strict HTTPS mode is enabled, so plain http:// links are blocked before loading.',
      canProceed: false,
      shouldRemoteProbe: false,
      recommendation: 'Switch the link to https:// or turn off Strict HTTPS mode in Settings.',
    };
  }

  const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  const parsedUrl = parseSafeHttpUrl(withScheme, {
    enforceHttps: Boolean(options?.strictHttpsOnly),
  });
  if (!parsedUrl) {
    return {
      status: 'incompatible',
      label: 'Invalid URL',
      message: 'This link format is invalid or contains embedded credentials.',
      canProceed: false,
      shouldRemoteProbe: false,
    };
  }

  const parsedSource = parseVideoLink(trimmed, {
    strictHttpsOnly: Boolean(options?.strictHttpsOnly),
  });
  if ('error' in parsedSource) {
    return {
      status: 'incompatible',
      label: 'Unsupported link',
      message: parsedSource.error,
      canProceed: false,
      shouldRemoteProbe: false,
    };
  }

  const normalizedUrl = parsedSource.originalUrl;

  if (parsedSource.kind === 'youtube') {
    return {
      status: 'compatible',
      label: 'Compatible · YouTube',
      message: 'Supported site — ready to load.',
      normalizedUrl,
      mediaKind: 'site',
      canProceed: true,
      shouldRemoteProbe: false,
      skipRemoteProbe: true,
    };
  }
  if (parsedSource.kind === 'vimeo') {
    return {
      status: 'compatible',
      label: 'Compatible · Vimeo',
      message: 'Supported site — ready to load.',
      normalizedUrl,
      mediaKind: 'site',
      canProceed: true,
      shouldRemoteProbe: false,
      skipRemoteProbe: true,
    };
  }
  if (parsedSource.kind === 'twitch') {
    return {
      status: 'compatible',
      label: 'Compatible · Twitch',
      message: 'Supported live stream — ready to load.',
      normalizedUrl,
      mediaKind: 'site',
      canProceed: true,
      shouldRemoteProbe: false,
      skipRemoteProbe: true,
    };
  }

  const normalizedParsed = parseSafeHttpUrl(normalizedUrl);
  if (normalizedParsed) {
    if (extractTwitterTweetInfo(normalizedParsed)) {
      return {
        status: 'compatible',
        label: 'Compatible · X / Twitter',
        message: 'Supported site — ready to resolve & play.',
        normalizedUrl,
        mediaKind: 'site',
        canProceed: true,
        shouldRemoteProbe: false,
        skipRemoteProbe: true,
      };
    }
    if (extractTelegramPostInfo(normalizedParsed)) {
      return {
        status: 'compatible',
        label: 'Compatible · Telegram',
        message: 'Supported site — ready to resolve & play.',
        normalizedUrl,
        mediaKind: 'site',
        canProceed: true,
        shouldRemoteProbe: false,
        skipRemoteProbe: true,
      };
    }
    if (extractTikTokUrlInfo(normalizedParsed)) {
      return {
        status: 'compatible',
        label: 'Compatible · TikTok',
        message: 'Supported site — ready to resolve & play.',
        normalizedUrl,
        mediaKind: 'site',
        canProceed: true,
        shouldRemoteProbe: false,
        skipRemoteProbe: true,
      };
    }
    const knownSite = detectKnownVideoSite(normalizedParsed);
    if (knownSite) {
      return {
        status: 'compatible',
        label: `Compatible · ${knownSite.label}`,
        message: 'Supported site — ready to resolve & play.',
        normalizedUrl,
        mediaKind: 'site',
        canProceed: true,
        shouldRemoteProbe: false,
        skipRemoteProbe: true,
      };
    }

    const host = normalizedParsed.hostname.toLowerCase();
    const ext = extractFileExtensionFromUrl(normalizedParsed);

    if (ext && NON_MEDIA_EXTENSIONS.has(ext)) {
      return {
        status: 'incompatible',
        label: `Unsupported file (.${ext})`,
        message: `A .${ext} file is not a playable video or audio stream.`,
        normalizedUrl,
        extension: ext,
        mediaKind: 'file',
        canProceed: false,
        shouldRemoteProbe: false,
        recommendation: 'Paste a video link (MP4, WebM, M3U8, or a supported video page) instead.',
      };
    }

    if (ext === 'm3u8' || normalizedParsed.search.toLowerCase().includes('.m3u8')) {
      const hlsReady = hasHlsPlaybackSupport();
      return {
        status: hlsReady ? 'compatible' : 'warning',
        label: hlsReady ? 'Compatible · HLS (.m3u8)' : 'Limited · HLS (.m3u8)',
        message: hlsReady
          ? 'HLS adaptive stream is supported by this browser.'
          : 'This browser may have limited HLS streaming support.',
        normalizedUrl,
        extension: 'm3u8',
        mediaKind: 'stream',
        canProceed: true,
        shouldRemoteProbe: true,
        recommendation: hlsReady ? undefined : 'Try Safari, Chrome, or a direct MP4 link.',
      };
    }

    if (ext && MEDIA_EXTENSION_SPECS[ext]) {
      const spec = MEDIA_EXTENSION_SPECS[ext];
      const probeKind = PROBE_VIDEO_ONLY_FORMATS.has(ext) ? 'video' : 'audio';
      const support = probeBrowserCanPlay(probeKind, spec.mimeCandidates);

      if (support === 'probably') {
        return {
          status: 'compatible',
          label: `Compatible · ${spec.label}`,
          message: `Your browser reports full support for .${ext} playback.`,
          normalizedUrl,
          extension: ext,
          mediaKind: spec.mediaKind,
          canProceed: true,
          shouldRemoteProbe: true,
        };
      }

      if (support === 'maybe') {
        const isLimitedContainer = Boolean(spec.limitedFallbackNote);
        return {
          status: isLimitedContainer ? 'warning' : 'compatible',
          label: isLimitedContainer ? `Limited · ${spec.label}` : `Likely compatible · ${spec.label}`,
          message: isLimitedContainer
            ? spec.limitedFallbackNote || `Your browser may have partial support for .${ext}.`
            : `Checking link availability for .${ext} playback.`,
          normalizedUrl,
          extension: ext,
          mediaKind: spec.mediaKind,
          canProceed: true,
          shouldRemoteProbe: true,
          recommendation: isLimitedContainer
            ? 'You can still try playing it, or use MP4/WebM for best compatibility.'
            : undefined,
        };
      }

      return {
        status: 'warning',
        label: `Limited · ${spec.label}`,
        message:
          spec.limitedFallbackNote ||
          `Your browser cannot confirm direct playback for .${ext} files.`,
        normalizedUrl,
        extension: ext,
        mediaKind: spec.mediaKind,
        canProceed: true,
        shouldRemoteProbe: true,
        recommendation: 'Playback may fail or lack audio. MP4 (H.264/AAC) or WebM is recommended.',
      };
    }

    if (host.includes('dropbox.com') || host === 'raw.githubusercontent.com') {
      return {
        status: 'unknown',
        label: 'Checking cloud file',
        message: 'Checking file type and availability before loading...',
        normalizedUrl,
        mediaKind: 'file',
        canProceed: true,
        shouldRemoteProbe: true,
      };
    }
  }

  return {
    status: 'unknown',
    label: 'Checking link',
    message: 'Verifying file type and availability before loading...',
    normalizedUrl,
    mediaKind: 'webpage',
    canProceed: true,
    shouldRemoteProbe: true,
  };
}

export interface RemoteCompatibilityResponse {
  ok: boolean;
  status: CompatibilityStatus;
  mimeType?: string;
  contentLengthBytes?: number | null;
  supportsSeeking?: boolean | null;
  httpStatus?: number | null;
  message: string;
  recommendation?: string;
}

export async function checkRemoteLinkCompatibility(
  url: string,
  signal?: AbortSignal
): Promise<RemoteCompatibilityResponse | null> {
  try {
    const res = await fetch('/api/check-link-compatibility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RemoteCompatibilityResponse>;
    if (!data || typeof data.status !== 'string' || typeof data.message !== 'string') {
      return null;
    }
    return {
      ok: Boolean(data.ok),
      status: data.status as CompatibilityStatus,
      mimeType: typeof data.mimeType === 'string' ? data.mimeType : undefined,
      contentLengthBytes:
        typeof data.contentLengthBytes === 'number' && Number.isFinite(data.contentLengthBytes)
          ? data.contentLengthBytes
          : null,
      supportsSeeking: typeof data.supportsSeeking === 'boolean' ? data.supportsSeeking : null,
      httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
      message: data.message,
      recommendation: typeof data.recommendation === 'string' ? data.recommendation : undefined,
    };
  } catch {
    return null;
  }
}

export function mergeCompatibilityReports(
  local: CompatibilityReport,
  remote: RemoteCompatibilityResponse | null
): CompatibilityReport {
  if (!remote) {
    if (local.status === 'unknown') {
      return {
        ...local,
        status: 'unknown',
        label: 'Unverified link',
        message: 'Could not pre-check file headers. Ready to try resolving and playing.',
        canProceed: true,
        shouldRemoteProbe: false,
      };
    }
    return { ...local, shouldRemoteProbe: false };
  }

  const sizeText = formatCompatibilityBytes(remote.contentLengthBytes);
  const seekingText =
    remote.supportsSeeking === true
      ? 'seeking ready'
      : remote.supportsSeeking === false
        ? 'no byte-range seeking'
        : '';
  const metaParts = [remote.mimeType, sizeText, seekingText].filter(Boolean);
  const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : '';

  if (remote.status === 'incompatible') {
    return {
      ...local,
      status: 'incompatible',
      label: remote.httpStatus === 404 || remote.httpStatus === 410 ? 'Link not found' : 'Incompatible file',
      message: `${remote.message}${metaSuffix}`,
      mimeType: remote.mimeType,
      contentLengthBytes: remote.contentLengthBytes,
      supportsSeeking: remote.supportsSeeking,
      httpStatus: remote.httpStatus,
      canProceed: false,
      shouldRemoteProbe: false,
      recommendation: remote.recommendation,
    };
  }

  // Keep a local browser warning (e.g., MKV/AVI codec warning) even if server returned 200 OK
  if (local.status === 'warning' && remote.status === 'compatible') {
    return {
      ...local,
      status: 'warning',
      mimeType: remote.mimeType,
      contentLengthBytes: remote.contentLengthBytes,
      supportsSeeking: remote.supportsSeeking,
      httpStatus: remote.httpStatus,
      message: `${local.message}${metaSuffix}`,
      canProceed: true,
      shouldRemoteProbe: false,
      recommendation: local.recommendation || remote.recommendation,
    };
  }

  if (remote.status === 'warning') {
    return {
      ...local,
      status: 'warning',
      label: remote.httpStatus ? `Warning · HTTP ${remote.httpStatus}` : 'Compatibility warning',
      message: `${remote.message}${metaSuffix}`,
      mimeType: remote.mimeType,
      contentLengthBytes: remote.contentLengthBytes,
      supportsSeeking: remote.supportsSeeking,
      httpStatus: remote.httpStatus,
      canProceed: true,
      shouldRemoteProbe: false,
      recommendation: remote.recommendation || local.recommendation,
    };
  }

  if (remote.status === 'compatible') {
    return {
      ...local,
      status: 'compatible',
      label: remote.mimeType?.startsWith('audio/')
        ? 'Compatible · Audio'
        : remote.mimeType?.includes('mpegurl')
          ? 'Compatible · HLS stream'
          : 'Compatible · Video',
      message: `${remote.message}${metaSuffix}`,
      mimeType: remote.mimeType,
      contentLengthBytes: remote.contentLengthBytes,
      supportsSeeking: remote.supportsSeeking,
      httpStatus: remote.httpStatus,
      canProceed: true,
      shouldRemoteProbe: false,
      recommendation: remote.recommendation,
    };
  }

  return {
    ...local,
    status: 'unknown',
    label: remote.mimeType === 'text/html' ? 'Webpage · will scan' : 'Unverified stream',
    message: `${remote.message}${metaSuffix}`,
    mimeType: remote.mimeType,
    contentLengthBytes: remote.contentLengthBytes,
    supportsSeeking: remote.supportsSeeking,
    httpStatus: remote.httpStatus,
    canProceed: true,
    shouldRemoteProbe: false,
    recommendation: remote.recommendation,
  };
}
