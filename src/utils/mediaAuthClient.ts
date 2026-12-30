import { firebaseAuth } from './firebaseClient';

export type ClientMediaTicketPurpose = 'stream' | 'download' | 'encode' | 'hls-relay';

export interface MediaQuotaSnapshot {
  streamUsedHour: number;
  streamLimitHour: number;
  downloadUsedHour: number;
  downloadLimitHour: number;
  downloadMbToday: number;
  downloadLimitMbDay: number;
  encodeUsedHour: number;
  encodeLimitHour: number;
  activeEncodes: number;
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('Sign in to your Velox account to use this feature.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function requestMediaTicket(
  targetUrl: string,
  purpose: ClientMediaTicketPurpose
): Promise<{ ticket: string; expiresAt: number; headers: Record<string, string> }> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('Sign in to your Velox account to authorize this media request.');
  }
  const token = await user.getIdToken();
  const res = await fetch('/api/auth/media-ticket', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      url: purpose === 'encode' ? 'encode-clip' : targetUrl,
      purpose,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ticket?: string;
    expiresAt?: number;
    error?: string;
  };
  if (!res.ok || !data.ticket) {
    throw new Error(data.error || 'Could not authorize media proxy request.');
  }
  return {
    ticket: data.ticket,
    expiresAt: data.expiresAt || Date.now() + 120_000,
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Velox-Media-Ticket': data.ticket,
    },
  };
}

export async function requestProxiedStreamUrl(targetUrl: string): Promise<string> {
  const { ticket } = await requestMediaTicket(targetUrl, 'stream');
  return `/api/proxy-stream?url=${encodeURIComponent(targetUrl)}&ticket=${encodeURIComponent(
    ticket
  )}`;
}

export async function requestHlsRelayUrl(playlistUrl: string): Promise<string> {
  const { ticket } = await requestMediaTicket(playlistUrl, 'hls-relay');
  return `/api/hls-relay/playlist?url=${encodeURIComponent(playlistUrl)}&ticket=${encodeURIComponent(
    ticket
  )}`;
}

export async function fetchMyMediaQuota(): Promise<MediaQuotaSnapshot | null> {
  const user = firebaseAuth.currentUser;
  if (!user) return null;
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/media-quota', { headers });
    if (!res.ok) return null;
    const data = (await res.json()) as { quota?: MediaQuotaSnapshot };
    return data.quota || null;
  } catch {
    return null;
  }
}
