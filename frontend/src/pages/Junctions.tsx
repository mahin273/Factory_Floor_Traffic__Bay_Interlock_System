import { useState } from 'react';
import { Plus } from 'lucide-react';
import { JunctionFormSheet } from '@/components/junctions/JunctionForm';
import { JunctionTable } from '@/components/junctions/JunctionTable';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useJunctionsList } from '@/hooks/useJunctions';

export function JunctionsPage() {
  const { data: junctions, isLoading, error, refetch } = useJunctionsList();
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <PageContainer title="Junction Management">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Manage configured intersections, inspect phase definitions, or provision new junctions dynamically.
          </p>
          <Button onClick={() => setSheetOpen(true)} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Create Junction
          </Button>
        </div>

        {error ? (
          <ErrorAlert
            title="Failed to load junctions"
            message={error instanceof Error ? error.message : 'Request failed'}
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <Skeleton className="h-44 w-full" />
        ) : !junctions || junctions.length === 0 ? (
          <EmptyState
            title="No junctions configured"
            description="Create a junction to begin traffic control."
            action={
              <Button onClick={() => setSheetOpen(true)}>Create Junction</Button>
            }
          />
        ) : (
          <JunctionTable junctions={junctions} />
        )}

        <JunctionFormSheet open={sheetOpen} onOpenChange={setSheetOpen} />
      </div>
    </PageContainer>
  );
}
