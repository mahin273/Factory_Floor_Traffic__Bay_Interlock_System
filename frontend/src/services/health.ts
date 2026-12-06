import { HealthResponse } from '@/types/api';
import { requestJson } from './http';

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health');
}
