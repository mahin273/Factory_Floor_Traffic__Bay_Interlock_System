import { JunctionCommandRequest, JunctionCommandResponse } from '@/types/api';
import { requestJson } from './http';

export function sendJunctionCommand(
  junctionId: string,
  payload: JunctionCommandRequest,
): Promise<JunctionCommandResponse> {
  return requestJson<JunctionCommandResponse>(
    `/api/junctions/${encodeURIComponent(junctionId)}/commands`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}
