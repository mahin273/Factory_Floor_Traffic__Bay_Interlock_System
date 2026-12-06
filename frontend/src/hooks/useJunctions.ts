import { useEffect } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createJunction,
  listJunctions,
  listQueuedVehicles,
} from '@/services/junctions';
import { useAppStore } from '@/store/useAppStore';
import { CreateJunctionRequest } from '@/types/api';

export function useJunctionsList() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const setSelectedJunctionId = useAppStore((s) => s.setSelectedJunctionId);

  const query = useQuery({
    queryKey: ['junctions'],
    queryFn: listJunctions,
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const items = query.data;
    if (!items || items.length === 0) return;
    if (!selectedJunctionId || !items.some((j) => j.id === selectedJunctionId)) {
      setSelectedJunctionId(items[0].id);
    }
  }, [query.data, selectedJunctionId, setSelectedJunctionId]);

  return query;
}

export function useCreateJunction() {
  const queryClient = useQueryClient();
  const setSelectedJunctionId = useAppStore((s) => s.setSelectedJunctionId);
  const upsertJunctionDetail = useAppStore((s) => s.upsertJunctionDetail);

  return useMutation({
    mutationFn: (payload: CreateJunctionRequest) => createJunction(payload),
    onSuccess: (data) => {
      upsertJunctionDetail(data.config, data.snapshot);
      setSelectedJunctionId(data.config.id);
      void queryClient.invalidateQueries({ queryKey: ['junctions'] });
    },
  });
}

export function useQueuedVehicles(junctionId: string | null) {
  const snapshotVersion = useAppStore(
    (s) => (junctionId ? s.snapshots[junctionId]?.version : undefined),
  );

  return useQuery({
    queryKey: ['junction-vehicles', junctionId, snapshotVersion],
    queryFn: () => listQueuedVehicles(junctionId!),
    enabled: Boolean(junctionId),
    placeholderData: keepPreviousData,
    refetchInterval: 5000,
  });
}
