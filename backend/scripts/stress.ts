import crypto from 'node:crypto';

const BASE_URL = process.env.API_URL ?? 'http://localhost:4000';
const JUNCTION_ID = process.env.JUNCTION_ID ?? 'A';

async function postJson(path: string, body: unknown) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runStressTest(): Promise<void> {
  const nowIso = new Date().toISOString();
  const sharedEventId = crypto.randomUUID();
  const clearVehicleId = `SIM-STRESS-CLEAR-${Date.now()}`;

  // Pre-seed arrival at seq 2 so request #6 (CLEARED seq 1) demonstrates out-of-order safety
  await postJson('/api/telemetry/events', {
    event_id: crypto.randomUUID(),
    junction_id: JUNCTION_ID,
    event_type: 'VEHICLE_ARRIVED',
    vehicle_id: clearVehicleId,
    vehicle_type: 'FORKLIFT',
    direction: 'SOUTH',
    sequence_no: 2,
    timestamp: nowIso,
  });

  const requests: Array<{ label: string; run: () => Promise<{ status: number; data: unknown }> }> = [
    {
      label: '1. TRUCK arrived NORTH',
      run: () =>
        postJson('/api/telemetry/events', {
          event_id: sharedEventId,
          junction_id: JUNCTION_ID,
          event_type: 'VEHICLE_ARRIVED',
          vehicle_id: `SIM-TRUCK-${Date.now()}`,
          vehicle_type: 'TRUCK',
          direction: 'NORTH',
          sequence_no: 1,
          timestamp: nowIso,
        }),
    },
    {
      label: '2. EMERGENCY arrived EAST',
      run: () =>
        postJson('/api/telemetry/events', {
          event_id: crypto.randomUUID(),
          junction_id: JUNCTION_ID,
          event_type: 'VEHICLE_ARRIVED',
          vehicle_id: `SIM-EMG-${Date.now()}`,
          vehicle_type: 'EMERGENCY',
          direction: 'EAST',
          sequence_no: 1,
          timestamp: nowIso,
        }),
    },
    {
      label: '3. MANUAL_GREEN_REQUEST NORTH (op-1)',
      run: () =>
        postJson(`/api/junctions/${JUNCTION_ID}/commands`, {
          command_id: crypto.randomUUID(),
          type: 'MANUAL_GREEN_REQUEST',
          operator_id: 'op-1',
          direction: 'NORTH',
          duration_seconds: 60,
        }),
    },
    {
      label: '4. FORKLIFT arrived WEST',
      run: () =>
        postJson('/api/telemetry/events', {
          event_id: crypto.randomUUID(),
          junction_id: JUNCTION_ID,
          event_type: 'VEHICLE_ARRIVED',
          vehicle_id: `SIM-FL-${Date.now()}`,
          vehicle_type: 'FORKLIFT',
          direction: 'WEST',
          sequence_no: 1,
          timestamp: nowIso,
        }),
    },
    {
      label: '5. Duplicate of #1 (same event_id)',
      run: () =>
        postJson('/api/telemetry/events', {
          event_id: sharedEventId,
          junction_id: JUNCTION_ID,
          event_type: 'VEHICLE_ARRIVED',
          vehicle_id: `SIM-TRUCK-${Date.now()}`,
          vehicle_type: 'TRUCK',
          direction: 'NORTH',
          sequence_no: 1,
          timestamp: nowIso,
        }),
    },
    {
      label: '6. Out-of-order CLEARED (seq 1 < arrived seq 2)',
      run: () =>
        postJson('/api/telemetry/events', {
          event_id: crypto.randomUUID(),
          junction_id: JUNCTION_ID,
          event_type: 'VEHICLE_CLEARED',
          vehicle_id: clearVehicleId,
          vehicle_type: 'FORKLIFT',
          direction: 'SOUTH',
          sequence_no: 1,
          timestamp: nowIso,
        }),
    },
  ];

  const settled = await Promise.allSettled(requests.map((r) => r.run()));
  console.log(`\nConcurrent Stress Test Results (${BASE_URL}, junction ${JUNCTION_ID}):`);
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      console.log(
        `  ${requests[idx].label} -> HTTP ${res.value.status} ${JSON.stringify(res.value.data)}`,
      );
    } else {
      console.error(`  ${requests[idx].label} -> ERROR ${String(res.reason)}`);
    }
  });

  const snapRes = await fetch(`${BASE_URL}/api/junctions/${JUNCTION_ID}`);
  const snap = await snapRes.json();
  console.log('\nSnapshot after burst:', JSON.stringify(snap.snapshot, null, 2));
}

runStressTest().catch((err) => {
  console.error('Stress test failed:', err);
  process.exit(1);
});
