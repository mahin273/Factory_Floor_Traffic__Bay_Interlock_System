import { Direction, HistoryResponse, Mode } from '@/types/api';
import { requestJson } from './http';

export interface HistoryParams {
  types?: string[];
  direction?: Direction;
  mode?: Mode;
  q?: string;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export function fetchJunctionHistory(
  junctionId: string,
  params: HistoryParams,
): Promise<HistoryResponse> {
  const qs = new URLSearchParams();
  if (params.types && params.types.length > 0) {
    qs.set('type', params.types.join(','));
  }
  if (params.direction) qs.set('direction', params.direction);
  if (params.mode) qs.set('mode', params.mode);
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.order) qs.set('order', params.order);
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('page_size', String(params.pageSize));

  const query = qs.toString();
  return requestJson<HistoryResponse>(
    `/api/junctions/${encodeURIComponent(junctionId)}/history${query ? `?${query}` : ''}`,
  );
}
