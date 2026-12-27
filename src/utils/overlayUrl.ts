export interface ValidatedMediaUrl {
  ok: true;
  url: string;
  fileName: string;
}

export interface InvalidMediaUrl {
  ok: false;
  error: string;
}

export function validateExternalMediaUrl(raw: string): ValidatedMediaUrl | InvalidMediaUrl {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a direct http:// or https:// media link.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// links are allowed.' };
  }

  const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || '';
  let fileName = parsed.hostname;
  if (lastSegment) {
    try {
      fileName = decodeURIComponent(lastSegment).slice(0, 64);
    } catch {
      fileName = lastSegment.slice(0, 64);
    }
  }

  return {
    ok: true,
    url: parsed.toString(),
    fileName,
  };
}

export function probeImageUrl(url: string, timeoutMs = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };

    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.referrerPolicy = 'no-referrer';
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

export function isGifUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return /\.gif$/i.test(parsed.pathname) || /[?&](format|fm)=gif/i.test(parsed.search);
  } catch {
    return /\.gif(\?|#|$)/i.test(url);
  }
}
