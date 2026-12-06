import { TelemetryEventRequest, TelemetryEventResponse } from '@/types/api';
import { requestJson } from './http';

export function sendTelemetryEvent(
  payload: TelemetryEventRequest,
): Promise<TelemetryEventResponse> {
  return requestJson<TelemetryEventResponse>('/api/telemetry/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
