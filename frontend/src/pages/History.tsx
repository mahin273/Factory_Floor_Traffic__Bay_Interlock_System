import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AuditFilters } from '@/components/history/AuditFilters';
import { AuditTable } from '@/components/history/AuditTable';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { useAuditHistory } from '@/hooks/useAudit';
import { useAppStore } from '@/store/useAppStore';
import { Direction, Mode } from '@/types/api';

export function HistoryPage() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const newRecordCount = useAppStore((s) =>
    selectedJunctionId ? (s.pendingHistoryNewCount[selectedJunctionId] ?? 0) : 0,
  );
  const clearPendingHistoryCount = useAppStore((s) => s.clearPendingHistoryCount);

  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [direction, setDirection] = useState<Direction | 'ALL'>('ALL');
  const [mode, setMode] = useState<Mode | 'ALL'>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
    if (selectedJunctionId) {
      clearPendingHistoryCount(selectedJunctionId);
    }
  }, [selectedJunctionId, clearPendingHistoryCount]);

  const query = useAuditHistory(selectedJunctionId, {
    types: selectedTypes.length > 0 ? selectedTypes : undefined,
    direction: direction === 'ALL' ? undefined : direction,
    mode: mode === 'ALL' ? undefined : mode,
    q: debouncedQ || undefined,
    order,
    page,
    pageSize,
  });

  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const loadNewRecords = () => {
    setPage(1);
    if (selectedJunctionId) {
      clearPendingHistoryCount(selectedJunctionId);
    }
    void query.refetch();
  };

  return (
    <PageContainer title="Event History">
      {!selectedJunctionId ? (
        <EmptyState
          title="No junction selected"
          description="Select a junction to inspect its immutable audit trail."
        />
      ) : (
        <div className="space-y-4">
          <AuditFilters
            selectedTypes={selectedTypes}
            onTypesChange={(next) => {
              setSelectedTypes(next);
              setPage(1);
            }}
            direction={direction}
            onDirectionChange={(next) => {
              setDirection(next);
              setPage(1);
            }}
            mode={mode}
            onModeChange={(next) => {
              setMode(next);
              setPage(1);
            }}
            searchInput={searchInput}
            onSearchInputChange={setSearchInput}
            order={order}
            onToggleOrder={() => {
              setOrder((o) => (o === 'desc' ? 'asc' : 'desc'));
              setPage(1);
            }}
            onReset={() => {
              setSelectedTypes([]);
              setDirection('ALL');
              setMode('ALL');
              setSearchInput('');
              setDebouncedQ('');
              setOrder('desc');
              setPage(1);
            }}
          />

          {newRecordCount > 0 && (
            <div className="flex items-center justify-between rounded-md border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs">
              <span className="font-mono-num text-foreground">
                {newRecordCount} new audit record{newRecordCount === 1 ? '' : 's'} received
              </span>
              <Button size="sm" variant="outline" onClick={loadNewRecords} className="gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" />
                Load latest
              </Button>
            </div>
          )}

          <AuditTable
            items={query.data?.items ?? []}
            isLoading={query.isLoading}
            error={query.error instanceof Error ? query.error : null}
            onRetry={() => void query.refetch()}
          />

          <div className="flex items-center justify-between text-xs font-mono-num text-muted-foreground">
            <span>
              Total: {total} records · Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || query.isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages || query.isFetching}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
