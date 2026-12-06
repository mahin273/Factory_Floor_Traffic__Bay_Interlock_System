import {
  CreateJunctionRequest,
  JunctionDetailResponse,
  JunctionSummary,
  QueuedVehicle,
} from '@/types/api';
import { requestJson } from './http';

export function listJunctions(): Promise<JunctionSummary[]> {
  return requestJson<JunctionSummary[]>('/api/junctions');
}

export function getJunction(junctionId: string): Promise<JunctionDetailResponse> {
  return requestJson<JunctionDetailResponse>(
    `/api/junctions/${encodeURIComponent(junctionId)}`,
  );
}

export function createJunction(
  payload: CreateJunctionRequest,
): Promise<JunctionDetailResponse> {
  return requestJson<JunctionDetailResponse>('/api/junctions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listQueuedVehicles(junctionId: string): Promise<QueuedVehicle[]> {
  return requestJson<QueuedVehicle[]>(
    `/api/junctions/${encodeURIComponent(junctionId)}/vehicles`,
  );
}
