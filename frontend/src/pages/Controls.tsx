import { CommandTracker } from '@/components/controls/CommandTracker';
import { ControllerSimulator } from '@/components/controls/ControllerSimulator';
import { ManualOverride } from '@/components/controls/ManualOverride';
import { StressTest } from '@/components/controls/StressTest';
import { VehicleSimulator } from '@/components/controls/VehicleSimulator';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppStore } from '@/store/useAppStore';

export function ControlsPage() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const config = useAppStore((s) =>
    selectedJunctionId ? s.configs[selectedJunctionId] : undefined,
  );
  const snapshot = useAppStore((s) =>
    selectedJunctionId ? s.snapshots[selectedJunctionId] : undefined,
  );

  return (
    <PageContainer title="Operator Controls">
      {!selectedJunctionId ? (
        <EmptyState
          title="No junction selected"
          description="Select a junction from the header to issue operator commands or run simulations."
        />
      ) : !config || !snapshot ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <Tabs defaultValue="operator">
            <TabsList>
              <TabsTrigger value="operator">Operator Commands</TabsTrigger>
              <TabsTrigger value="simulation">Simulation</TabsTrigger>
            </TabsList>

            <TabsContent value="operator" className="space-y-4">
              <ManualOverride config={config} snapshot={snapshot} />
            </TabsContent>

            <TabsContent value="simulation" className="space-y-4">
              <VehicleSimulator config={config} snapshot={snapshot} />
              <ControllerSimulator snapshot={snapshot} />
              <StressTest config={config} snapshot={snapshot} />
            </TabsContent>
          </Tabs>

          <CommandTracker />
        </div>
      )}
    </PageContainer>
  );
}
