import { useEffect, useState } from 'react';
import { ConnectionState, useAppStore } from '@/store/useAppStore';

export const STALE_THRESHOLD_MS = 12_000;

export function isDataStale(
  lastSyncAt: number | null,
  nowMs: number,
  thresholdMs = STALE_THRESHOLD_MS,
): boolean {
  if (lastSyncAt === null) return false;
  return nowMs - lastSyncAt > thresholdMs;
}

export function deriveEffectiveConnection(
  rawConnection: ConnectionState,
  lastSyncAt: number | null,
  nowMs: number,
): { connection: ConnectionState; isStale: boolean; controlsDisabled: boolean } {
  const stale = isDataStale(lastSyncAt, nowMs);
  return {
    connection: rawConnection,
    isStale: stale,
    controlsDisabled: rawConnection === 'OFFLINE' || stale,
  };
}

export function useConnection() {
  const rawConnection = useAppStore((s) => s.connection);
  const lastSyncAt = useAppStore((s) => s.lastSyncAt);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const derived = deriveEffectiveConnection(rawConnection, lastSyncAt, nowMs);
  return {
    ...derived,
    lastSyncAt,
    nowMs,
  };
}
