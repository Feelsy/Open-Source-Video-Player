import { useCallback, useEffect, useRef, useState } from 'react';
import { addBreadcrumb } from '../utils/reliabilityLog';
import { flushPendingOutages, reportOutageEvent } from '../utils/telemetryClient';

export type ServiceOverallStatus = 'online' | 'slow' | 'offline';

export interface EndpointStatus {
  ok: boolean;
  latencyMs: number | null;
  checkedAt: number | null;
}

export interface ServiceStatusState {
  status: ServiceOverallStatus;
  outageStartedAt: number | null;
  outageElapsedMs: number;
  server: EndpointStatus;
  firebase: EndpointStatus;
  checking: boolean;
  checkNow: () => Promise<void>;
}

const POLL_INTERVAL_MS = 3 * 60_000;
const SLOW_THRESHOLD_MS = 1200;
const PROBE_TIMEOUT_MS = 4500;

async function measureEndpoint(
  url: string,
  options?: { noCors?: boolean }
): Promise<{ ok: boolean; latencyMs: number | null }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, latencyMs: null };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const start = performance.now();
  try {
    const res = await fetch(url, {
      method: options?.noCors ? 'GET' : 'GET',
      cache: 'no-store',
      mode: options?.noCors ? 'no-cors' : 'same-origin',
      signal: controller.signal,
    });
    const latencyMs = Math.round(performance.now() - start);
    if (options?.noCors) {
      return { ok: true, latencyMs };
    }
    return { ok: res.ok, latencyMs };
  } catch {
    return { ok: false, latencyMs: null };
  } finally {
    window.clearTimeout(timer);
  }
}

export function formatOutageDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function useServiceStatus(): ServiceStatusState {
  const [status, setStatus] = useState<ServiceOverallStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online'
  );
  const [outageStartedAt, setOutageStartedAt] = useState<number | null>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? Date.now() : null
  );
  const [outageElapsedMs, setOutageElapsedMs] = useState(0);
  const [checking, setChecking] = useState(false);
  const [server, setServer] = useState<EndpointStatus>({
    ok: true,
    latencyMs: null,
    checkedAt: null,
  });
  const [firebase, setFirebase] = useState<EndpointStatus>({
    ok: true,
    latencyMs: null,
    checkedAt: null,
  });

  const statusRef = useRef<ServiceOverallStatus>(status);
  const outageStartRef = useRef<number | null>(outageStartedAt);
  const outageEndpointRef = useRef<'server' | 'firebase'>('server');

  const applyTransition = useCallback(
    (
      next: ServiceOverallStatus,
      endpoint: 'server' | 'firebase',
      latencyMs: number | null
    ) => {
      const prev = statusRef.current;
      const now = Date.now();
      if (prev === next) return;

      if (prev === 'online' && next !== 'online') {
        outageStartRef.current = now;
        outageEndpointRef.current = endpoint;
        setOutageStartedAt(now);
        setOutageElapsedMs(0);
        addBreadcrumb('network', `Connection became ${next} (${endpoint})`);
      } else if (prev !== 'online' && next === 'online') {
        const startedAt = outageStartRef.current ?? now;
        const durationMs = Math.max(0, now - startedAt);
        reportOutageEvent({
          endpoint: outageEndpointRef.current,
          status: prev,
          startedAt,
          endedAt: now,
          durationMs,
          latencyMs,
        });
        outageStartRef.current = null;
        setOutageStartedAt(null);
        setOutageElapsedMs(0);
        addBreadcrumb('network', `Connection restored after ${formatOutageDuration(durationMs)}`);
        flushPendingOutages();
      } else {
        // Switching between slow <-> offline
        outageEndpointRef.current = endpoint;
        addBreadcrumb('network', `Connection changed from ${prev} to ${next}`);
      }

      statusRef.current = next;
      setStatus(next);
    },
    []
  );

  const checkNow = useCallback(async () => {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const now = Date.now();
      setServer((s) => ({ ...s, ok: false, latencyMs: null, checkedAt: now }));
      setFirebase((f) => ({ ...f, ok: false, latencyMs: null, checkedAt: now }));
      applyTransition('offline', 'server', null);
      return;
    }

    setChecking(true);
    try {
      const now = Date.now();
      const [srv, fb] = await Promise.all([
        measureEndpoint('/api/health/ping'),
        // Lightweight reachability probe (zero Firestore reads or quota cost)
        measureEndpoint('https://firestore.googleapis.com/', { noCors: true }),
      ]);
      setServer({ ok: srv.ok, latencyMs: srv.latencyMs, checkedAt: now });
      setFirebase({ ok: fb.ok, latencyMs: fb.latencyMs, checkedAt: now });

      if (!srv.ok && !fb.ok) {
        applyTransition('offline', 'server', null);
      } else if (!srv.ok) {
        applyTransition('offline', 'server', srv.latencyMs);
      } else if (
        (srv.latencyMs !== null && srv.latencyMs >= SLOW_THRESHOLD_MS) ||
        (fb.latencyMs !== null && fb.latencyMs >= SLOW_THRESHOLD_MS) ||
        !fb.ok
      ) {
        const worstEndpoint =
          !fb.ok || (fb.latencyMs ?? 0) > (srv.latencyMs ?? 0) ? 'firebase' : 'server';
        const worstLatency =
          worstEndpoint === 'firebase' ? fb.latencyMs : srv.latencyMs;
        applyTransition('slow', worstEndpoint, worstLatency);
      } else {
        applyTransition('online', 'server', srv.latencyMs);
      }
    } finally {
      setChecking(false);
    }
  }, [applyTransition]);

  useEffect(() => {
    const onOffline = () => {
      const now = Date.now();
      setServer((s) => ({ ...s, ok: false, latencyMs: null, checkedAt: now }));
      applyTransition('offline', 'server', null);
    };
    const onOnline = () => {
      flushPendingOutages();
      void checkNow();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    void checkNow();
    const timer = window.setInterval(() => {
      void checkNow();
    }, POLL_INTERVAL_MS);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [applyTransition, checkNow]);

  // Tick outage elapsed time only while slow or offline
  useEffect(() => {
    if (status === 'online' || !outageStartedAt) return;
    const tick = () => setOutageElapsedMs(Math.max(0, Date.now() - outageStartedAt));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [status, outageStartedAt]);

  return {
    status,
    outageStartedAt,
    outageElapsedMs,
    server,
    firebase,
    checking,
    checkNow,
  };
}
