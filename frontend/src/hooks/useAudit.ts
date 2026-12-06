import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchJunctionHistory, HistoryParams } from '@/services/audit';

export function useAuditHistory(
  junctionId: string | null,
  params: HistoryParams,
) {
  return useQuery({
    queryKey: ['audit-history', junctionId, params],
    queryFn: () => fetchJunctionHistory(junctionId!, params),
    enabled: Boolean(junctionId),
    placeholderData: keepPreviousData,
  });
}
