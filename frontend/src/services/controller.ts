import {
  ControllerAckRequest,
  ControllerBehavior,
  JunctionSnapshot,
} from '@/types/api';
import { requestJson } from './http';

export function sendControllerAck(
  payload: ControllerAckRequest,
): Promise<{ status: string; snapshot: JunctionSnapshot }> {
  return requestJson('/api/controller/ack', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setControllerBehavior(
  junctionId: string,
  behavior: ControllerBehavior,
  delayMs?: number,
): Promise<{ status: string; junction_id: string; behavior: ControllerBehavior }> {
  return requestJson(
    `/api/sim/junctions/${encodeURIComponent(junctionId)}/controller-behavior`,
    {
      method: 'POST',
      body: JSON.stringify({
        behavior,
        ...(delayMs !== undefined ? { delay_ms: delayMs } : {}),
      }),
    },
  );
}
