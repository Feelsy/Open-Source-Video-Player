export const TRUSTED_DOMAINS_STORAGE_KEY = 'velox_trusted_link_domains_v1';

export type SafeLinkSource = 'bookmark' | 'import' | 'share' | 'external';

export interface SafeLinkRequest {
  url: string;
  label?: string;
  source: SafeLinkSource;
  savedOriginUrl?: string;
  onApproved?: (approvedUrl: string) => void;
}

export interface SafeLinkEvaluation {
  valid: boolean;
  normalizedUrl: string;
  hostname: string;
  protocol: string;
  isInsecureHttp: boolean;
  isTrusted: boolean;
  isDifferentFromSaved: boolean;
  savedHostname: string;
  shouldWarn: boolean;
  reason: string;
}

const DEFAULT_SEEDED_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'twitch.tv',
];

export function extractNormalizedHostname(rawUrl: string): {
  url: URL;
  hostname: string;
  protocol: string;
} | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname) return null;
    return { url: parsed, hostname, protocol: parsed.protocol };
  } catch {
    return null;
  }
}

export function normalizeDomainEntry(raw: string): string | null {
  const clean = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/^\.+|\.+$/g, '');
  if (!clean || clean.length > 160 || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) {
    return null;
  }
  return clean;
}

export function loadTrustedDomains(): string[] {
  try {
    const raw = localStorage.getItem(TRUSTED_DOMAINS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_SEEDED_DOMAINS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_SEEDED_DOMAINS];
    const out = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const norm = normalizeDomainEntry(item);
      if (norm) out.add(norm);
      if (out.size >= 120) break;
    }
    return Array.from(out).sort();
  } catch {
    return [...DEFAULT_SEEDED_DOMAINS];
  }
}

export function saveTrustedDomains(domains: string[]): string[] {
  const clean = Array.from(
    new Set(
      domains
        .map((d) => normalizeDomainEntry(d))
        .filter((d): d is string => Boolean(d))
    )
  )
    .sort()
    .slice(0, 120);
  try {
    localStorage.setItem(TRUSTED_DOMAINS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('velox:trusted-domains-changed', { detail: clean }));
  }
  return clean;
}

export function addTrustedDomain(rawDomain: string): string[] {
  const norm = normalizeDomainEntry(rawDomain);
  if (!norm) return loadTrustedDomains();
  const current = loadTrustedDomains();
  if (current.includes(norm)) return current;
  return saveTrustedDomains([...current, norm]);
}

export function removeTrustedDomain(rawDomain: string): string[] {
  const norm = normalizeDomainEntry(rawDomain);
  if (!norm) return loadTrustedDomains();
  return saveTrustedDomains(loadTrustedDomains().filter((d) => d !== norm));
}

export function isDomainTrusted(hostname: string, allowlist?: string[]): boolean {
  const list = allowlist ?? loadTrustedDomains();
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return list.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

export function evaluateLinkGuard(params: {
  url: string;
  source: SafeLinkSource;
  savedOriginUrl?: string;
  allowlist?: string[];
}): SafeLinkEvaluation {
  const parsed = extractNormalizedHostname(params.url);
  if (!parsed) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      protocol: '',
      isInsecureHttp: false,
      isTrusted: false,
      isDifferentFromSaved: false,
      savedHostname: '',
      shouldWarn: true,
      reason: 'Only http:// and https:// destinations are allowed.',
    };
  }

  const savedParsed = params.savedOriginUrl
    ? extractNormalizedHostname(params.savedOriginUrl)
    : null;
  const savedHostname = savedParsed?.hostname || '';
  const isDifferentFromSaved = Boolean(
    savedHostname &&
      savedHostname !== parsed.hostname &&
      !parsed.hostname.endsWith(`.${savedHostname}`)
  );
  const isInsecureHttp = parsed.protocol === 'http:';
  const isTrusted = isDomainTrusted(parsed.hostname, params.allowlist);

  let reason = '';
  if (isDifferentFromSaved) {
    reason = `This destination (${parsed.hostname}) differs from the saved domain (${savedHostname}).`;
  } else if (isInsecureHttp) {
    reason = 'This link uses unencrypted HTTP instead of HTTPS.';
  } else if (!isTrusted) {
    reason = `You have not trusted ${parsed.hostname} yet.`;
  }

  return {
    valid: true,
    normalizedUrl: parsed.url.toString(),
    hostname: parsed.hostname,
    protocol: parsed.protocol,
    isInsecureHttp,
    isTrusted,
    isDifferentFromSaved,
    savedHostname,
    shouldWarn: isDifferentFromSaved || isInsecureHttp || !isTrusted,
    reason,
  };
}

export function openVerifiedExternalAnchor(url: string): void {
  const parsed = extractNormalizedHostname(url);
  if (!parsed) return;
  const a = document.createElement('a');
  a.href = parsed.url.toString();
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

type GuardListener = (req: SafeLinkRequest, evaluation: SafeLinkEvaluation) => void;
const listeners = new Set<GuardListener>();

export function subscribeSafeLinkGuard(listener: GuardListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestSafeLinkOpen(req: SafeLinkRequest): void {
  const evaluation = evaluateLinkGuard({
    url: req.url,
    source: req.source,
    savedOriginUrl: req.savedOriginUrl,
  });

  if (!evaluation.valid) {
    listeners.forEach((l) => l(req, evaluation));
    return;
  }

  if (!evaluation.shouldWarn) {
    if (req.onApproved) {
      req.onApproved(evaluation.normalizedUrl);
    } else {
      openVerifiedExternalAnchor(evaluation.normalizedUrl);
    }
    return;
  }

  if (listeners.size === 0) {
    if (req.onApproved) req.onApproved(evaluation.normalizedUrl);
    else openVerifiedExternalAnchor(evaluation.normalizedUrl);
    return;
  }

  listeners.forEach((l) => l(req, evaluation));
}
