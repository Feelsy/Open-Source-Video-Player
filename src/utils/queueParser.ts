import { QueueItem, QueueSourceBadge } from '../types';
import {
  JsonBookmarkImportSchema,
  parseSafeHttpUrl,
  safeJsonParse,
  sanitizePlainText,
} from './runtimeValidation';
import {
  detectKnownVideoSite,
  extractTelegramPostInfo,
  extractTikTokUrlInfo,
  extractTwitterTweetInfo,
  parseVideoLink,
} from './videoLinkParser';

export interface ParsedBatchResult {
  items: QueueItem[];
  detectedGroupName?: string;
  skippedCount: number;
}

function classifySource(rawUrl: string): {
  cleanUrl: string;
  hostname: string;
  sourceKind: QueueSourceBadge;
  fallbackTitle: string;
  thumbnailUrl?: string;
} | null {
  const parsed = parseVideoLink(rawUrl);
  if ('error' in parsed) return null;

  try {
    const u = new URL(parsed.originalUrl);
    const hostname = u.hostname.replace(/^www\./, '');
    if (parsed.kind === 'youtube') {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'YouTube',
        fallbackTitle: parsed.label,
        thumbnailUrl: `https://i.ytimg.com/vi/${encodeURIComponent(parsed.videoId)}/mqdefault.jpg`,
      };
    }
    if (parsed.kind === 'vimeo') {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'Vimeo',
        fallbackTitle: parsed.label,
      };
    }
    if (parsed.kind === 'hls') {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'HLS',
        fallbackTitle: parsed.label,
      };
    }
    if (parsed.kind === 'direct') {
      const lastSeg = u.pathname.split('/').filter(Boolean).pop();
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'Direct',
        fallbackTitle: lastSeg ? sanitizePlainText(decodeURIComponent(lastSeg), 120) : parsed.label,
      };
    }
    if (extractTwitterTweetInfo(u)) {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'X',
        fallbackTitle: parsed.label,
      };
    }
    if (extractTelegramPostInfo(u)) {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'Telegram',
        fallbackTitle: parsed.label,
      };
    }
    if (extractTikTokUrlInfo(u)) {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: 'TikTok',
        fallbackTitle: parsed.label,
      };
    }
    const knownSite = detectKnownVideoSite(u);
    if (knownSite) {
      return {
        cleanUrl: parsed.originalUrl,
        hostname,
        sourceKind: knownSite.badge,
        fallbackTitle: parsed.label,
      };
    }
    return {
      cleanUrl: parsed.originalUrl,
      hostname,
      sourceKind: 'Webpage',
      fallbackTitle: hostname,
    };
  } catch {
    return null;
  }
}

function makeQueueItem(
  rawUrl: string,
  titleHint?: string,
  indexOffset = 0
): QueueItem | null {
  const info = classifySource(rawUrl);
  if (!info) return null;
  const cleanTitle = sanitizePlainText(titleHint, 120);
  return {
    id: `q-${Date.now()}-${indexOffset}-${Math.random().toString(36).slice(2, 7)}`,
    url: info.cleanUrl,
    title: cleanTitle && cleanTitle.length > 0 ? cleanTitle : info.fallbackTitle,
    hostname: info.hostname,
    sourceKind: info.sourceKind,
    thumbnailUrl: info.thumbnailUrl,
    addedAt: Date.now() + indexOffset,
  };
}

/**
 * Parses Netscape/Brave/Chrome/Safari/DuckDuckGo HTML bookmark files,
 * Markdown bookmark lists, JSON link arrays, or multi-line plain URL text.
 */
export function parseBookmarkOrLinkBatch(rawInput: string): ParsedBatchResult {
  if (typeof rawInput !== 'string') {
    return { items: [], skippedCount: 0 };
  }
  const trimmed = rawInput.trim().slice(0, 1_500_000);
  if (!trimmed) {
    return { items: [], skippedCount: 0 };
  }

  const seenUrls = new Set<string>();
  const items: QueueItem[] = [];
  let detectedGroupName: string | undefined;
  let skippedCount = 0;

  const pushCandidate = (url: string, titleHint?: string) => {
    if (items.length >= 200) return;
    const item = makeQueueItem(url, titleHint, items.length);
    if (!item) {
      skippedCount += 1;
      return;
    }
    if (seenUrls.has(item.url)) {
      return;
    }
    seenUrls.add(item.url);
    items.push(item);
  };

  // 1. HTML Bookmarks file (Netscape-Bookmark-file-1 / Brave / Chrome / Safari / DuckDuckGo)
  if (/<a\b[^>]*href=/i.test(trimmed)) {
    try {
      const doc = new DOMParser().parseFromString(trimmed, 'text/html');
      const heading = doc.querySelector('h3, h1');
      if (heading?.textContent?.trim()) {
        const headingText = sanitizePlainText(heading.textContent, 60);
        if (headingText && !/^bookmarks$/i.test(headingText)) {
          detectedGroupName = headingText;
        }
      }
      const anchors = Array.from(doc.querySelectorAll('a[href]')).slice(0, 400);
      for (const a of anchors) {
        const href = a.getAttribute('href') || '';
        if (!parseSafeHttpUrl(href)) {
          skippedCount += 1;
          continue;
        }
        pushCandidate(href, a.textContent || undefined);
      }
      if (items.length > 0 || skippedCount > 0) {
        return { items, detectedGroupName, skippedCount };
      }
    } catch {
      // Fall through to text parser
    }
  }

  // 2. JSON array of URLs or { url, title } objects (prototype-pollution safe)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsedJson = safeJsonParse(trimmed, JsonBookmarkImportSchema, 1_500_000);
    if (parsedJson) {
      const list = Array.isArray(parsedJson) ? parsedJson : parsedJson.items;
      if (!Array.isArray(parsedJson) && parsedJson.name) {
        detectedGroupName = sanitizePlainText(parsedJson.name, 60) || undefined;
      }
      for (const entry of list.slice(0, 150)) {
        if (typeof entry === 'string') {
          pushCandidate(entry);
        } else if (typeof entry === 'object' && entry !== null) {
          const rawUrl = entry.url || entry.titleUrl || null;
          if (rawUrl) {
            const rawTitle = entry.title
              ? entry.title.replace(/^Watched\s+/i, '')
              : entry.name;
            pushCandidate(rawUrl, rawTitle);
          }
        }
      }
      if (items.length > 0 || skippedCount > 0) {
        return { items, detectedGroupName, skippedCount };
      }
    }
  }

  // 3. Multi-line text, Markdown `[Title](https://...)`, or `Title | https://...`
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;

    // Markdown links on the line
    const mdMatches = Array.from(cleanLine.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi));
    if (mdMatches.length > 0) {
      for (const m of mdMatches) {
        pushCandidate(m[2], m[1]);
      }
      continue;
    }

    // All HTTP/HTTPS URLs on the line
    const urlMatches = Array.from(cleanLine.matchAll(/https?:\/\/[^\s<>"'`]+/gi));
    if (urlMatches.length > 0) {
      const firstUrlIndex = urlMatches[0].index ?? 0;
      const prefixTitle =
        urlMatches.length === 1 && firstUrlIndex > 0
          ? cleanLine
              .slice(0, firstUrlIndex)
              .replace(/[-|:–—•*]+$/g, '')
              .replace(/^[-•*\d.)\s]+/, '')
              .trim()
          : undefined;

      for (const m of urlMatches) {
        const cleanedUrl = m[0].replace(/[),.;]+$/, '');
        pushCandidate(cleanedUrl, prefixTitle);
      }
      continue;
    }

    // Bare domain line (e.g. youtu.be/abc123)
    if (!/\s/.test(cleanLine) && cleanLine.includes('.')) {
      pushCandidate(cleanLine);
    } else if (cleanLine.startsWith('#') && !detectedGroupName) {
      detectedGroupName = cleanLine.replace(/^#+\s*/, '').trim().slice(0, 60);
    }
  }

  return { items, detectedGroupName, skippedCount };
}

export function exportItemsAsNetscapeBookmarks(
  items: QueueItem[],
  folderName = 'Velox Queue'
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Velox Bookmark Queue</TITLE>',
    '<H1>Velox Bookmark Queue</H1>',
    '<DL><p>',
    `  <DT><H3>${esc(folderName)}</H3>`,
    '  <DL><p>',
    ...items.map(
      (item) =>
        `    <DT><A HREF="${esc(item.url)}" ADD_DATE="${Math.floor(item.addedAt / 1000)}">${esc(item.title)}</A>`
    ),
    '  </DL><p>',
    '</DL><p>',
  ];
  return lines.join('\n');
}
