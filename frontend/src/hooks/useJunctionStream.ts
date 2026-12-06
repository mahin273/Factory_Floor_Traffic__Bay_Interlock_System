import { useEffect } from 'react';
import { fetchJunctionHistory } from '@/services/audit';
import { API_BASE_URL } from '@/services/http';
import { getJunction } from '@/services/junctions';
import { useAppStore } from '@/store/useAppStore';
import { AuditRecord, JunctionSnapshot } from '@/types/api';

export function useJunctionStream(junctionId: string | null): void {
  const setConnection = useAppStore((s) => s.setConnection);
  const markHeartbeat = useAppStore((s) => s.markHeartbeat);
  const upsertJunctionDetail = useAppStore((s) => s.upsertJunctionDetail);
  const applyStreamSnapshot = useAppStore((s) => s.applyStreamSnapshot);
  const pushAuditEvent = useAppStore((s) => s.pushAuditEvent);
  const setInitialAuditEvents = useAppStore((s) => s.setInitialAuditEvents);

  useEffect(() => {
    if (!junctionId) return;

    let cancelled = false;
    let eventSource: EventSource | null = null;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let failedPolls = 0;

    const stopPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPolling = () => {
      if (pollTimer !== null || cancelled) return;
      setConnection('POLLING');
      const pollOnce = async () => {
        try {
          const detail = await getJunction(junctionId);
          if (cancelled) return;
          failedPolls = 0;
          upsertJunctionDetail(detail.config, detail.snapshot);
          setConnection('POLLING');
        } catch {
          if (cancelled) return;
          failedPolls += 1;
          setConnection(failedPolls >= 2 ? 'OFFLINE' : 'RECONNECTING');
        }
      };
      void pollOnce();
      pollTimer = window.setInterval(() => void pollOnce(), 2000);
    };

    const connectSse = () => {
      if (cancelled) return;
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      const url = `${API_BASE_URL}/api/junctions/${encodeURIComponent(junctionId)}/stream`;
      const es = new EventSource(url);
      eventSource = es;

      es.addEventListener('open', () => {
        if (cancelled) return;
        failedPolls = 0;
        stopPolling();
        setConnection('LIVE');
      });

      es.addEventListener('heartbeat', (ev) => {
        if (cancelled) return;
        setConnection('LIVE');
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { time?: number };
          markHeartbeat(data.time);
        } catch {
          markHeartbeat();
        }
      });

      es.addEventListener('snapshot', (ev) => {
        if (cancelled) return;
        try {
          const snapshot = JSON.parse((ev as MessageEvent).data) as JunctionSnapshot;
          applyStreamSnapshot(snapshot);
          setConnection('LIVE');
        } catch {
          // Ignore malformed frame
        }
      });

      es.addEventListener('audit', (ev) => {
        if (cancelled) return;
        try {
          const record = JSON.parse((ev as MessageEvent).data) as AuditRecord;
          pushAuditEvent(record);
        } catch {
          // Ignore malformed frame
        }
      });

      es.onerror = () => {
        if (cancelled) return;
        es.close();
        eventSource = null;
        startPolling();
        if (reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connectSse();
          }, 5000);
        }
      };
    };

    // Bootstrap full config + initial snapshot + last 10 audit rows
    Promise.all([
      getJunction(junctionId),
      fetchJunctionHistory(junctionId, { page: 1, pageSize: 10, order: 'desc' }),
    ])
      .then(([detail, history]) => {
        if (cancelled) return;
        upsertJunctionDetail(detail.config, detail.snapshot);
        setInitialAuditEvents(junctionId, history.items);
      })
      .catch(() => {
        if (!cancelled) {
          setConnection('RECONNECTING');
        }
      });

    connectSse();

    return () => {
      cancelled = true;
      if (eventSource) eventSource.close();
      stopPolling();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [
    junctionId,
    setConnection,
    markHeartbeat,
    upsertJunctionDetail,
    applyStreamSnapshot,
    pushAuditEvent,
    setInitialAuditEvents,
  ]);
}
