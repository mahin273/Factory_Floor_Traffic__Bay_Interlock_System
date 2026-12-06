import { ReactNode } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { useConnection } from '@/hooks/useConnection';
import { detectConflictingGreens } from '@/lib/invariants';
import { formatClockTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/useAppStore';

export function PageContainer({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const snapshot = useAppStore((s) =>
    selectedJunctionId ? s.snapshots[selectedJunctionId] : undefined,
  );
  const config = useAppStore((s) =>
    selectedJunctionId ? s.configs[selectedJunctionId] : undefined,
  );
  const { connection, isStale, lastSyncAt } = useConnection();

  const desiredConflict = detectConflictingGreens(config, snapshot?.desired_signals);
  const actualConflict = detectConflictingGreens(config, snapshot?.actual_signals);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <AppHeader title={title} />
      <main className="flex-1 p-4 lg:p-6 space-y-4">
        {connection === 'OFFLINE' && (
          <ErrorAlert
            title="BACKEND OFFLINE"
            code="CONNECTION_LOST"
            message="Unable to reach backend API or SSE stream. Controls are disabled until connectivity resumes."
          />
        )}

        {isStale && (
          <ErrorAlert
            variant="warning"
            title={`STALE DATA — last sync ${formatClockTime(lastSyncAt)}`}
            code="STALE"
            message="No snapshot or heartbeat received in over 12 seconds. Controls are disabled."
          />
        )}

        {desiredConflict.hasConflict && snapshot && (
          <ErrorAlert
            title={`SAFETY VIOLATION: conflicting greens in desired signals (snapshot v${snapshot.version})`}
            code="INVARIANT_BREACH"
            message={`Conflicting phases: ${desiredConflict.conflictingPhases.join(', ')} (${desiredConflict.conflictingDirections.join(', ')})`}
          />
        )}

        {actualConflict.hasConflict && snapshot && (
          <ErrorAlert
            title={`SAFETY VIOLATION: conflicting greens in actual signals (snapshot v${snapshot.version})`}
            code="INVARIANT_BREACH"
            message={`Conflicting phases: ${actualConflict.conflictingPhases.join(', ')} (${actualConflict.conflictingDirections.join(', ')})`}
          />
        )}

        {snapshot?.mode === 'DEGRADED' && (
          <ErrorAlert
            variant="warning"
            title={`JUNCTION ${snapshot.id} IN DEGRADED / FAIL-SAFE MODE`}
            code={snapshot.degraded_reason ?? 'DEGRADED'}
            message="Automatic scheduler and manual overrides are suspended. Verify controller health and issue RETURN_TO_AUTOMATIC to recover."
          />
        )}

        <div className={cn(isStale && 'opacity-70')}>{children}</div>
      </main>
    </div>
  );
}
