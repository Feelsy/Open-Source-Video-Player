import Hls, { HlsConfig, Loader, LoaderCallbacks, LoaderConfiguration, LoaderContext } from 'hls.js';
import { AdBlockConfig } from '../types';

export const DEFAULT_ADBLOCK_CONFIG: AdBlockConfig = {
  sponsorBlockEnabled: true,
  sponsorCategories: ['sponsor', 'selfpromo', 'interaction'],
  autoSkipSponsors: true,
  blockVideoAds: true,
  filterHlsAds: true,
  stripTrackingParams: true,
};

const KNOWN_AD_HOST_SUBSTRINGS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.',
  'imasdk.googleapis.com',
  'dai.google.com',
  'pagead2.googlesyndication.com',
  'amazon-adsystem.com',
  'adnxs.com',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'scorecardresearch.com',
  'quantserve.com',
  'moatads.com',
  'adsrvr.org',
  'fwmrm.net',
  'innovid.com',
  'spotxchange.com',
  'springserve.com',
  'teads.tv',
  'zedo.com',
  'adroll.com',
  'serving-sys.com',
  'casalemedia.com',
  'bidswitch.net',
];

const AD_PATH_REGEX = /\/(vast|vpaid|preroll|midroll|postroll|adtag|pagead|adserve|adserver|doubleclick)(\/|\?|\.|$)/i;

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'yclid',
  'ttclid',
  'igshid',
  'si',
  'pp',
  'feature',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'ref_src',
  'ref_url',
  'spm',
  'wt_mc',
  'oly_enc_id',
  'oly_anon_id',
  'vero_id',
  'wickedid',
  'mkt_tok',
]);

export function isAdOrTrackerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    for (const pattern of KNOWN_AD_HOST_SUBSTRINGS) {
      if (host === pattern || host.endsWith(`.${pattern}`) || host.includes(pattern)) {
        return true;
      }
    }
    if (AD_PATH_REGEX.test(parsed.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function stripTrackingParamsFromUrl(rawUrl: string): {
  cleanUrl: string;
  removedCount: number;
  unwrapped: boolean;
} {
  try {
    let url = new URL(rawUrl);
    let unwrapped = false;
    let removedCount = 0;

    // Unwrap common redirect/tracking hops
    for (let depth = 0; depth < 2; depth += 1) {
      const host = url.hostname.replace(/^www\./, '').toLowerCase();
      let candidate: string | null = null;
      if (host === 'l.facebook.com' || host === 'lm.facebook.com') {
        candidate = url.searchParams.get('u');
      } else if (host === 'youtube.com' && url.pathname === '/redirect') {
        candidate = url.searchParams.get('q');
      } else if (host === 'google.com' && url.pathname === '/url') {
        candidate = url.searchParams.get('q') || url.searchParams.get('url');
      }
      if (!candidate) break;
      try {
        const inner = new URL(decodeURIComponent(candidate));
        if (inner.protocol === 'http:' || inner.protocol === 'https:') {
          url = inner;
          unwrapped = true;
          continue;
        }
      } catch {
        break;
      }
      break;
    }

    const keys = Array.from(url.searchParams.keys());
    for (const key of keys) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        url.searchParams.delete(key);
        removedCount += 1;
      }
    }

    return {
      cleanUrl: url.toString(),
      removedCount,
      unwrapped,
    };
  } catch {
    return {
      cleanUrl: rawUrl,
      removedCount: 0,
      unwrapped: false,
    };
  }
}

/**
 * Strips SCTE-35 ad cue-out/cue-in blocks and known ad-server segment URLs from HLS playlists.
 */
export function filterHlsManifestAds(
  manifestText: string,
  baseUrl?: string
): { cleanedManifest: string; blockedSegments: number } {
  const lines = manifestText.split(/\r?\n/);
  const out: string[] = [];
  let inAdCueBlock = false;
  let pendingMeta: string[] = [];
  let blockedSegments = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^#EXT-X-CUE-OUT/i.test(trimmed)) {
      inAdCueBlock = true;
      blockedSegments += 1;
      pendingMeta = [];
      continue;
    }
    if (/^#EXT-X-CUE-IN/i.test(trimmed)) {
      inAdCueBlock = false;
      pendingMeta = [];
      continue;
    }
    if (/^#EXT-X-CUE-OUT-CONT/i.test(trimmed)) {
      continue;
    }
    if (/^#EXT-X-DATERANGE:.*CLASS=".*ad.*"/i.test(trimmed)) {
      blockedSegments += 1;
      continue;
    }

    if (inAdCueBlock) {
      if (trimmed && !trimmed.startsWith('#')) {
        blockedSegments += 1;
      }
      continue;
    }

    if (trimmed.startsWith('#EXTINF') || trimmed.startsWith('#EXT-X-BYTERANGE')) {
      pendingMeta.push(line);
      continue;
    }

    if (trimmed && !trimmed.startsWith('#')) {
      let resolved = trimmed;
      if (baseUrl) {
        try {
          resolved = new URL(trimmed, baseUrl).toString();
        } catch {
          resolved = trimmed;
        }
      }
      if (isAdOrTrackerUrl(resolved)) {
        blockedSegments += 1;
        pendingMeta = [];
        continue;
      }
      if (pendingMeta.length > 0) {
        out.push(...pendingMeta);
        pendingMeta = [];
      }
      out.push(line);
      continue;
    }

    if (pendingMeta.length > 0) {
      out.push(...pendingMeta);
      pendingMeta = [];
    }
    out.push(line);
  }

  if (pendingMeta.length > 0) {
    out.push(...pendingMeta);
  }

  return {
    cleanedManifest: out.join('\n'),
    blockedSegments,
  };
}

/**
 * Creates a custom Hls.js loader class that blocks ad-server network requests
 * and filters ad cue blocks out of HLS manifests before parsing.
 */
export function createAdFilteringHlsLoader(
  onAdBlocked: (count: number) => void
): new (config: HlsConfig) => Loader<LoaderContext> {
  const BaseLoader = Hls.DefaultConfig.loader;

  return class AdFilteringHlsLoader extends BaseLoader {
    load(
      context: LoaderContext,
      config: LoaderConfiguration,
      callbacks: LoaderCallbacks<LoaderContext>
    ): void {
      if (context.url && isAdOrTrackerUrl(context.url)) {
        onAdBlocked(1);
        callbacks.onError(
          { code: 403, text: 'Blocked by Velox Ad Shield' },
          context,
          null,
          this.stats
        );
        return;
      }

      const wrappedCallbacks: LoaderCallbacks<LoaderContext> = {
        ...callbacks,
        onSuccess: (response, stats, ctx, networkDetails) => {
          if (
            typeof response.data === 'string' &&
            response.data.includes('#EXTM3U')
          ) {
            const { cleanedManifest, blockedSegments } = filterHlsManifestAds(
              response.data,
              response.url || ctx.url
            );
            if (blockedSegments > 0) {
              onAdBlocked(blockedSegments);
            }
            callbacks.onSuccess(
              { ...response, data: cleanedManifest },
              stats,
              ctx,
              networkDetails
            );
            return;
          }
          callbacks.onSuccess(response, stats, ctx, networkDetails);
        },
      };

      super.load(context, config, wrappedCallbacks);
    }
  };
}
