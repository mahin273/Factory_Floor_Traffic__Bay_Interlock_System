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
  const [staleTick, setStaleTick] = useState(0);

  useEffect(() => {
    if (lastSyncAt === null) return;
    const remainingMs = lastSyncAt + STALE_THRESHOLD_MS + 50 - Date.now();
    if (remainingMs <= 0) {
      setStaleTick((t) => t + 1);
      return;
    }
    const id = window.setTimeout(() => setStaleTick((t) => t + 1), remainingMs);
    return () => window.clearTimeout(id);
  }, [lastSyncAt]);

  void staleTick;
  const nowMs = Date.now();
  const derived = deriveEffectiveConnection(rawConnection, lastSyncAt, nowMs);
  return {
    ...derived,
    lastSyncAt,
    nowMs,
  };
}
