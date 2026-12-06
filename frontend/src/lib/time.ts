export function formatClockTime(epochMs: number | null | undefined): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

export function formatTimestamp(epochMs: number | null | undefined): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const time = d.toLocaleTimeString('en-GB', { hour12: false });
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${time}.${ms}`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export function computeWaitSeconds(
  oldestArrivedAt: number | null | undefined,
  serverTime: number | null | undefined,
): number | null {
  if (oldestArrivedAt === null || oldestArrivedAt === undefined || !serverTime) {
    return null;
  }
  return Math.max(0, Math.floor((serverTime - oldestArrivedAt) / 1000));
}

export function formatRemainingSeconds(
  deadlineMs: number | null | undefined,
  serverOffsetMs: number,
  nowMs: number,
): string | null {
  if (!deadlineMs) return null;
  const estServerNow = nowMs + serverOffsetMs;
  const remaining = Math.max(0, (deadlineMs - estServerNow) / 1000);
  return `${remaining.toFixed(1)} s`;
}
