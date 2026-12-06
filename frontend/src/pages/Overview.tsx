import { IntersectionView } from '@/components/dashboard/IntersectionView';
import { OperationalStatus } from '@/components/dashboard/OperationalStatus';
import { QueueSummary } from '@/components/dashboard/QueueSummary';
import { RecentEvents } from '@/components/dashboard/RecentEvents';
import { SignalComparison } from '@/components/dashboard/SignalComparison';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/useAppStore';

export function OverviewPage() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const config = useAppStore((s) =>
    selectedJunctionId ? s.configs[selectedJunctionId] : undefined,
  );
  const snapshot = useAppStore((s) =>
    selectedJunctionId ? s.snapshots[selectedJunctionId] : undefined,
  );

  return (
    <PageContainer title="Overview">
      {!selectedJunctionId ? (
        <EmptyState
          title="No junction selected"
          description="Select or create a junction to view live interlock signals and traffic queues."
        />
      ) : !config || !snapshot ? (
        <div className="space-y-4">
          <Skeleton className="h-14 w-full" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Skeleton className="h-[420px] lg:col-span-7" />
            <div className="lg:col-span-5 space-y-4">
              <Skeleton className="h-[200px] w-full" />
              <Skeleton className="h-[200px] w-full" />
            </div>
          </div>
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <OperationalStatus snapshot={snapshot} />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7">
              <IntersectionView config={config} snapshot={snapshot} />
            </div>
            <div className="lg:col-span-5 space-y-4">
              <QueueSummary config={config} snapshot={snapshot} />
              <SignalComparison config={config} snapshot={snapshot} />
            </div>
          </div>

          <RecentEvents junctionId={snapshot.id} />
        </div>
      )}
    </PageContainer>
  );
}
