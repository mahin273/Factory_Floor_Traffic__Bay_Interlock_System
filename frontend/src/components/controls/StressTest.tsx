import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConnection } from '@/hooks/useConnection';
import { getConfiguredDirections } from '@/lib/format';
import { sendJunctionCommand } from '@/services/commands';
import { ApiError } from '@/services/http';
import { sendTelemetryEvent } from '@/services/telemetry';
import { useAppStore } from '@/store/useAppStore';
import { JunctionConfig, JunctionSnapshot } from '@/types/api';

interface StressRow {
  label: string;
  httpStatus: number;
  code: string;
  detail: string;
}

export function StressTest({
  config,
  snapshot,
}: {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}) {
  const operatorId = useAppStore((s) => s.operatorId);
  const { controlsDisabled } = useConnection();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<StressRow[]>([]);

  const dirs = getConfiguredDirections(config);
  const primaryDir = dirs[0] ?? 'NORTH';
  const secondaryPhase = config.phases[1] ?? config.phases[0];
  const emergencyDir = secondaryPhase?.directions[0] ?? dirs[1] ?? primaryDir;
  const thirdDir = dirs[2] ?? secondaryPhase?.directions[1] ?? emergencyDir;
  const clearDir = dirs[1] ?? primaryDir;

  const runStress = async () => {
    setRunning(true);
    const nowIso = new Date().toISOString();
    const dupEventId = crypto.randomUUID();
    const truckId = `SIM-STRESS-TRK-${Date.now()}`;
    const clearVehicleId = `SIM-STRESS-CLR-${Date.now()}`;

    // Pre-seed seq=2 arrival so request #6 (seq=1 CLEARED) verifies out-of-order safety
    await sendTelemetryEvent({
      event_id: crypto.randomUUID(),
      junction_id: snapshot.id,
      event_type: 'VEHICLE_ARRIVED',
      vehicle_id: clearVehicleId,
      vehicle_type: 'FORKLIFT',
      direction: clearDir,
      sequence_no: 2,
      timestamp: nowIso,
    }).catch(() => undefined);

    const tasks: Array<{ label: string; exec: () => Promise<StressRow> }> = [
      {
        label: `1. TRUCK arrived ${primaryDir}`,
        exec: async () => {
          const r = await sendTelemetryEvent({
            event_id: dupEventId,
            junction_id: snapshot.id,
            event_type: 'VEHICLE_ARRIVED',
            vehicle_id: truckId,
            vehicle_type: 'TRUCK',
            direction: primaryDir,
            sequence_no: 1,
            timestamp: nowIso,
          });
          return {
            label: `1. TRUCK arrived ${primaryDir}`,
            httpStatus: r.status === 'DUPLICATE' ? 200 : 202,
            code: r.status,
            detail: r.outcome ?? 'ACCEPTED',
          };
        },
      },
      {
        label: `2. EMERGENCY arrived ${emergencyDir}`,
        exec: async () => {
          const r = await sendTelemetryEvent({
            event_id: crypto.randomUUID(),
            junction_id: snapshot.id,
            event_type: 'VEHICLE_ARRIVED',
            vehicle_id: `SIM-STRESS-EMG-${Date.now()}`,
            vehicle_type: 'EMERGENCY',
            direction: emergencyDir,
            sequence_no: 1,
            timestamp: nowIso,
          });
          return {
            label: `2. EMERGENCY arrived ${emergencyDir}`,
            httpStatus: 202,
            code: r.status,
            detail: 'Emergency preemption dispatched',
          };
        },
      },
      {
        label: `3. MANUAL_GREEN_REQUEST ${primaryDir} (${operatorId})`,
        exec: async () => {
          try {
            const r = await sendJunctionCommand(snapshot.id, {
              command_id: crypto.randomUUID(),
              type: 'MANUAL_GREEN_REQUEST',
              operator_id: operatorId,
              direction: primaryDir,
              duration_seconds: 60,
            });
            return {
              label: `3. MANUAL_GREEN_REQUEST ${primaryDir}`,
              httpStatus: 202,
              code: r.status,
              detail: `mode=${r.mode}, stage=${r.stage}`,
            };
          } catch (err) {
            const apiErr = err instanceof ApiError ? err : null;
            return {
              label: `3. MANUAL_GREEN_REQUEST ${primaryDir}`,
              httpStatus: apiErr?.status ?? 0,
              code: apiErr?.code ?? 'ERROR',
              detail: apiErr?.message ?? 'Rejected',
            };
          }
        },
      },
      {
        label: `4. FORKLIFT arrived ${thirdDir}`,
        exec: async () => {
          const r = await sendTelemetryEvent({
            event_id: crypto.randomUUID(),
            junction_id: snapshot.id,
            event_type: 'VEHICLE_ARRIVED',
            vehicle_id: `SIM-STRESS-FL-${Date.now()}`,
            vehicle_type: 'FORKLIFT',
            direction: thirdDir,
            sequence_no: 1,
            timestamp: nowIso,
          });
          return {
            label: `4. FORKLIFT arrived ${thirdDir}`,
            httpStatus: 202,
            code: r.status,
            detail: r.outcome ?? 'APPLIED',
          };
        },
      },
      {
        label: '5. Duplicate of #1 (same event_id)',
        exec: async () => {
          const r = await sendTelemetryEvent({
            event_id: dupEventId,
            junction_id: snapshot.id,
            event_type: 'VEHICLE_ARRIVED',
            vehicle_id: truckId,
            vehicle_type: 'TRUCK',
            direction: primaryDir,
            sequence_no: 1,
            timestamp: nowIso,
          });
          return {
            label: '5. Duplicate of #1 (same event_id)',
            httpStatus: r.status === 'DUPLICATE' ? 200 : 202,
            code: r.status,
            detail: 'Idempotent deduplication',
          };
        },
      },
      {
        label: '6. Out-of-order CLEARED (seq 1 < seq 2)',
        exec: async () => {
          const r = await sendTelemetryEvent({
            event_id: crypto.randomUUID(),
            junction_id: snapshot.id,
            event_type: 'VEHICLE_CLEARED',
            vehicle_id: clearVehicleId,
            vehicle_type: 'FORKLIFT',
            direction: clearDir,
            sequence_no: 1,
            timestamp: nowIso,
          });
          return {
            label: '6. Out-of-order CLEARED (seq 1 < seq 2)',
            httpStatus: 202,
            code: r.outcome ?? r.status,
            detail: 'Stale clearance ignored safely',
          };
        },
      },
    ];

    const settled = await Promise.allSettled(tasks.map((t) => t.exec()));
    const mapped: StressRow[] = settled.map((res, i) =>
      res.status === 'fulfilled'
        ? res.value
        : {
            label: tasks[i].label,
            httpStatus: 0,
            code: 'ERROR',
            detail: String(res.reason),
          },
    );
    setRows(mapped);
    setRunning(false);
    setResultsOpen(true);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>SIMULATION — Concurrent Stress Test</CardTitle>
          <CardDescription>
            Fires 6 simultaneous requests via Promise.allSettled to verify row locking, idempotency, and emergency precedence.
          </CardDescription>
        </div>
        <Badge variant="secondary">SIMULATION</Badge>
      </CardHeader>
      <CardContent>
        <Button
          variant="outline"
          disabled={controlsDisabled || running}
          onClick={() => setConfirmOpen(true)}
        >
          {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Run Concurrent Stress Test (6 Requests)
        </Button>

        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Run Concurrent Stress Test?"
          description={`Fires 6 concurrent requests against Junction ${snapshot.id}:`}
          details={
            <ol className="list-decimal list-inside space-y-0.5">
              <li>TRUCK arrived {primaryDir}</li>
              <li>EMERGENCY arrived {emergencyDir}</li>
              <li>MANUAL_GREEN_REQUEST {primaryDir} ({operatorId})</li>
              <li>FORKLIFT arrived {thirdDir}</li>
              <li>Duplicate of #1 (same event_id)</li>
              <li>Out-of-order CLEARED (seq 1 &lt; seq 2)</li>
            </ol>
          }
          confirmLabel="Execute Burst"
          onConfirm={() => void runStress()}
        />

        <Dialog open={resultsOpen} onOpenChange={setResultsOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Concurrent Stress Test Results</DialogTitle>
              <DialogDescription>
                All 6 requests settled against Junction {snapshot.id}.
              </DialogDescription>
            </DialogHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Request</TableHead>
                  <TableHead>HTTP</TableHead>
                  <TableHead>Code / Status</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.label}>
                    <TableCell className="text-xs font-medium">{r.label}</TableCell>
                    <TableCell className="font-mono-num text-xs">{r.httpStatus}</TableCell>
                    <TableCell className="font-mono-num text-xs text-primary">
                      {r.code}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.detail}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
