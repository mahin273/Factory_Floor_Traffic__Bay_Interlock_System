import { useEffect } from 'react';
import { listQueuedVehicles } from '@/services/junctions';
import { sendTelemetryEvent } from '@/services/telemetry';
import { useAppStore } from '@/store/useAppStore';

export function useAutoClearSimulation(junctionId: string | null): void {
  const enabled = useAppStore((s) => s.autoClearOnGreen);

  useEffect(() => {
    if (!enabled || !junctionId) return;

    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy) return;
      const state = useAppStore.getState();
      const snapshot = state.snapshots[junctionId];
      if (
        !snapshot ||
        snapshot.stage !== 'GREEN' ||
        !snapshot.stage_confirmed ||
        snapshot.mode === 'DEGRADED' ||
        state.connection === 'OFFLINE'
      ) {
        return;
      }

      busy = true;
      try {
        const queued = await listQueuedVehicles(junctionId);
        const target = queued.find(
          (v) => snapshot.desired_signals[v.direction] === 'GREEN',
        );
        if (!target) return;

        await sendTelemetryEvent({
          event_id: crypto.randomUUID(),
          junction_id: junctionId,
          event_type: 'VEHICLE_CLEARED',
          vehicle_id: target.vehicle_id,
          vehicle_type: target.vehicle_type,
          direction: target.direction,
          sequence_no: target.arrived_seq + 1,
          timestamp: new Date().toISOString(),
        });
      } catch {
        // Ignore transient simulation errors
      } finally {
        busy = false;
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [enabled, junctionId]);
}
