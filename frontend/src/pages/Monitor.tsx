import { useEffect, useState } from 'react';
import { IntersectionView } from '@/components/dashboard/IntersectionView';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { ControllerBadge, ModeBadge, StageBadge } from '@/components/shared/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useQueuedVehicles } from '@/hooks/useJunctions';
import { formatPhasesSummary, formatVehicleType } from '@/lib/format';
import { formatClockTime, formatRemainingSeconds } from '@/lib/time';
import { useAppStore } from '@/store/useAppStore';

export function MonitorPage() {
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const serverOffsetMs = useAppStore((s) => s.serverOffsetMs);
  const config = useAppStore((s) =>
    selectedJunctionId ? s.configs[selectedJunctionId] : undefined,
  );
  const snapshot = useAppStore((s) =>
    selectedJunctionId ? s.snapshots[selectedJunctionId] : undefined,
  );
  const { data: queuedVehicles = [] } = useQueuedVehicles(selectedJunctionId);

  const needsTicker = Boolean(snapshot?.pending_command || snapshot?.manual);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!needsTicker) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [needsTicker]);

  return (
    <PageContainer title="Junction Monitor">
      {!selectedJunctionId ? (
        <EmptyState
          title="No junction selected"
          description="Select a junction from the header to inspect live telemetry and controller state."
        />
      ) : !config || !snapshot ? (
        <div className="space-y-4">
          <Skeleton className="h-[440px] w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-7">
              <IntersectionView config={config} snapshot={snapshot} />
            </div>

            <div className="xl:col-span-5 space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Controller & Interlock State</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Mode / Stage</span>
                    <div className="flex items-center gap-2">
                      <ModeBadge mode={snapshot.mode} />
                      <StageBadge stage={snapshot.stage} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Controller Status</span>
                    <ControllerBadge status={snapshot.controller} />
                  </div>

                  <Separator />

                  <div className="space-y-1">
                    <div className="font-medium text-muted-foreground">Pending Command</div>
                    {snapshot.pending_command ? (
                      <div className="font-mono-num space-y-1">
                        <div>ID: {snapshot.pending_command.command_id}</div>
                        <div>Stage: {snapshot.pending_command.stage}</div>
                        <div>
                          Issued: {formatClockTime(snapshot.pending_command.issued_at)} · ACK deadline in{' '}
                          <span className="text-primary">
                            {formatRemainingSeconds(
                              snapshot.pending_command.ack_deadline_at,
                              serverOffsetMs,
                              nowMs,
                            )}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="font-mono-num text-muted-foreground">None</div>
                    )}
                  </div>

                  <Separator />

                  <div className="space-y-1">
                    <div className="font-medium text-muted-foreground">Manual Lease</div>
                    {snapshot.manual ? (
                      <div className="font-mono-num space-y-1">
                        <div>
                          Operator: {snapshot.manual.operator_id} · Phase: {snapshot.manual.phase}
                        </div>
                        <div>
                          Expires: {formatClockTime(snapshot.manual.expires_at)} (
                          {formatRemainingSeconds(
                            snapshot.manual.expires_at,
                            serverOffsetMs,
                            nowMs,
                          )}
                          )
                        </div>
                      </div>
                    ) : (
                      <div className="font-mono-num text-muted-foreground">Inactive</div>
                    )}
                  </div>

                  <Separator />

                  <div className="grid grid-cols-2 gap-2 font-mono-num">
                    <div>
                      <div className="text-muted-foreground font-sans">Emergency</div>
                      <div>
                        {snapshot.emergency
                          ? `${snapshot.emergency.direction} since ${formatClockTime(snapshot.emergency.since)}`
                          : 'None'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground font-sans">Degraded Reason</div>
                      <div>{snapshot.degraded_reason ?? 'None'}</div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Junction Configuration</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs font-mono-num">
                  <div>Phases: {formatPhasesSummary(config.phases)}</div>
                  <div className="text-muted-foreground">
                    Yellow: {config.timings.yellowS}s · All-Red: {config.timings.allRedS}s · MinGreen:{' '}
                    {config.timings.minGreenS}s · MaxGreen: {config.timings.maxGreenS}s
                  </div>
                  <div className="text-muted-foreground">
                    Starvation: {config.timings.starvationS}s · ACK Timeout:{' '}
                    {config.timings.ackTimeoutMs}ms · Manual Max: {config.timings.manualMaxS}s
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Currently Queued Vehicles</CardTitle>
              <span className="font-mono-num text-xs text-muted-foreground">
                {queuedVehicles.length} active
              </span>
            </CardHeader>
            <CardContent className="p-0">
              {queuedVehicles.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No vehicles currently queued"
                    description="Vehicles arriving via telemetry remain listed here until cleared."
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Vehicle ID</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Direction</TableHead>
                      <TableHead className="text-right">Arrived Seq</TableHead>
                      <TableHead className="text-right">Arrived At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {queuedVehicles.map((v) => (
                      <TableRow key={v.vehicle_id}>
                        <TableCell className="font-mono-num font-medium">
                          {v.vehicle_id}
                        </TableCell>
                        <TableCell className="font-mono-num text-xs">
                          {formatVehicleType(v.vehicle_type)}
                        </TableCell>
                        <TableCell className="font-mono-num text-xs">
                          {v.direction}
                        </TableCell>
                        <TableCell className="text-right font-mono-num text-xs">
                          {v.arrived_seq}
                        </TableCell>
                        <TableCell className="text-right font-mono-num text-xs text-muted-foreground">
                          {formatClockTime(v.arrived_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PageContainer>
  );
}
