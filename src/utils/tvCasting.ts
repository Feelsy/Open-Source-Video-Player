export interface CastCapabilities {
  remotePlayback: boolean;
  airPlay: boolean;
  presentationApi: boolean;
  webShare: boolean;
}

export interface TvServiceLink {
  id: string;
  label: string;
  service: string;
  url: string;
}

type RemoteVideoElement = HTMLVideoElement & {
  remote?: {
    state?: 'connecting' | 'connected' | 'disconnected';
    prompt: () => Promise<void>;
    watchAvailability?: (cb: (available: boolean) => void) => Promise<number>;
    cancelWatchAvailability?: (id?: number) => Promise<void>;
  };
  webkitShowPlaybackTargetPicker?: () => void;
};

export function detectCastCapabilities(videoEl: HTMLVideoElement | null): CastCapabilities {
  const el = videoEl as RemoteVideoElement | null;
  const remotePlayback =
    typeof window !== 'undefined' &&
    (Boolean(el?.remote && typeof el.remote.prompt === 'function') ||
      (typeof HTMLVideoElement !== 'undefined' && 'remote' in HTMLVideoElement.prototype));

  const airPlay =
    typeof window !== 'undefined' &&
    (Boolean(el && typeof el.webkitShowPlaybackTargetPicker === 'function') ||
      'WebKitPlaybackTargetAvailabilityEvent' in window);

  const presentationApi =
    typeof window !== 'undefined' && 'PresentationRequest' in window;

  const webShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return { remotePlayback, airPlay, presentationApi, webShare };
}

export async function promptWirelessCast(videoEl: HTMLVideoElement): Promise<void> {
  const el = videoEl as RemoteVideoElement;
  if (el.remote && typeof el.remote.prompt === 'function') {
    await el.remote.prompt();
    return;
  }
  if (typeof el.webkitShowPlaybackTargetPicker === 'function') {
    el.webkitShowPlaybackTargetPicker();
    return;
  }
  throw new Error(
    'Your browser does not expose a native wireless cast picker for this element. Use Smart TV Link Handoff or Chrome Cast Tab below.'
  );
}

export function promptAirPlayTargetPicker(videoEl: HTMLVideoElement): boolean {
  const el = videoEl as RemoteVideoElement;
  if (typeof el.webkitShowPlaybackTargetPicker === 'function') {
    el.webkitShowPlaybackTargetPicker();
    return true;
  }
  return false;
}

export async function startPresentationCast(targetUrl: string): Promise<void> {
  const WinPresentation = (
    window as unknown as {
      PresentationRequest?: new (urls: string[]) => {
        start: () => Promise<{ state: string }>;
      };
    }
  ).PresentationRequest;

  if (!WinPresentation) {
    throw new Error('Presentation API casting is only supported on Chromium desktop/Android browsers.');
  }
  const request = new WinPresentation([targetUrl]);
  await request.start();
}

export function buildTvCompanionUrl(params: {
  origin: string;
  sourceUrl?: string;
  timeSec?: number;
  speed?: number;
}): string {
  const base = new URL(params.origin);
  base.searchParams.set('tv', '1');
  if (params.sourceUrl) {
    base.searchParams.set('src', params.sourceUrl);
  }
  if (params.timeSec && params.timeSec > 1) {
    base.searchParams.set('t', String(Math.floor(params.timeSec)));
  }
  if (params.speed && params.speed !== 1) {
    base.searchParams.set('spd', params.speed.toFixed(2));
  }
  return base.toString();
}

export function buildSmartTvServiceLinks(params: {
  sourceType: 'sample' | 'file' | 'url' | 'hls' | 'youtube' | 'vimeo';
  embedVideoId: string;
  activeMediaUrl: string;
  activeOriginalUrl: string;
  currentTime: number;
}): TvServiceLink[] {
  const t = Math.max(0, Math.floor(params.currentTime || 0));
  const links: TvServiceLink[] = [];

  if (params.sourceType === 'youtube' && params.embedVideoId) {
    links.push({
      id: 'yt-tv',
      label: 'YouTube on Smart TV (Leanback)',
      service: 'Samsung / LG / Roku / Android TV / Apple TV',
      url: `https://www.youtube.com/tv#/watch?v=${encodeURIComponent(params.embedVideoId)}`,
    });
    links.push({
      id: 'yt-direct',
      label: 'Timestamped YouTube Handoff',
      service: 'Mobile App Cast / Smart TV App',
      url: `https://youtu.be/${encodeURIComponent(params.embedVideoId)}${t > 0 ? `?t=${t}` : ''}`,
    });
  } else if (params.sourceType === 'vimeo' && params.embedVideoId) {
    links.push({
      id: 'vimeo-tv',
      label: 'Vimeo Smart TV Link',
      service: 'Apple TV / Android TV / Roku Vimeo App',
      url: `https://vimeo.com/${encodeURIComponent(params.embedVideoId)}${t > 0 ? `#t=${t}s` : ''}`,
    });
  } else if (params.activeMediaUrl && !params.activeMediaUrl.startsWith('blob:')) {
    links.push({
      id: 'dlna-stream',
      label: 'Direct Stream URL (DLNA / IPTV / TV Player)',
      service: 'VLC · Kodi · Infuse · Roku Media Player · SmartThings',
      url: params.activeOriginalUrl || params.activeMediaUrl,
    });
  }

  return links;
}
