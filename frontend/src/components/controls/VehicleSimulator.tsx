import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useCommandTracker } from '@/hooks/useCommandTracker';
import { useConnection } from '@/hooks/useConnection';
import { useQueuedVehicles } from '@/hooks/useJunctions';
import { getConfiguredDirections } from '@/lib/format';
import { useAppStore } from '@/store/useAppStore';
import { Direction, JunctionConfig, JunctionSnapshot, VehicleType } from '@/types/api';

let simCounter = 1;

export function VehicleSimulator({
  config,
  snapshot,
}: {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}) {
  const dirs = getConfiguredDirections(config);
  const { controlsDisabled } = useConnection();
  const { submitTelemetry } = useCommandTracker();
  const { data: queuedVehicles = [] } = useQueuedVehicles(snapshot.id);
  const autoClearOnGreen = useAppStore((s) => s.autoClearOnGreen);
  const setAutoClearOnGreen = useAppStore((s) => s.setAutoClearOnGreen);

  const [arrivalDir, setArrivalDir] = useState<Direction>(dirs[0] ?? 'NORTH');
  const [vehicleType, setVehicleType] = useState<Exclude<VehicleType, 'EMERGENCY'>>('TRUCK');
  const [emergencyDir, setEmergencyDir] = useState<Direction>(dirs[0] ?? 'NORTH');
  const [clearDir, setClearDir] = useState<Direction>(dirs[0] ?? 'NORTH');
  const [confirmEmergency, setConfirmEmergency] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const safeArrivalDir = dirs.includes(arrivalDir) ? arrivalDir : (dirs[0] ?? 'NORTH');
  const safeEmergencyDir = dirs.includes(emergencyDir) ? emergencyDir : (dirs[0] ?? 'NORTH');
  const safeClearDir = dirs.includes(clearDir) ? clearDir : (dirs[0] ?? 'NORTH');

  const clearCandidates = queuedVehicles.filter((v) => v.direction === safeClearDir);
  const nextClearVehicle = clearCandidates[0] ?? null;

  const triggerArrival = async (type: VehicleType, dir: Direction) => {
    setBusy(type === 'EMERGENCY' ? 'emergency' : 'arrival');
    const id = `SIM-${type === 'EMPLOYEE_VEHICLE' ? 'EMP' : type}-${simCounter++}`;
    try {
      await submitTelemetry(`${type} ARRIVED ${dir}`, {
        event_id: crypto.randomUUID(),
        junction_id: snapshot.id,
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: id,
        vehicle_type: type,
        direction: dir,
        sequence_no: 1,
        timestamp: new Date().toISOString(),
      });
    } finally {
      setBusy(null);
    }
  };

  const triggerClear = async () => {
    if (!nextClearVehicle) return;
    setBusy('clear');
    try {
      await submitTelemetry(`CLEAR ${nextClearVehicle.vehicle_id} (${safeClearDir})`, {
        event_id: crypto.randomUUID(),
        junction_id: snapshot.id,
        event_type: 'VEHICLE_CLEARED',
        vehicle_id: nextClearVehicle.vehicle_id,
        vehicle_type: nextClearVehicle.vehicle_type,
        direction: nextClearVehicle.direction,
        sequence_no: nextClearVehicle.arrived_seq + 1,
        timestamp: new Date().toISOString(),
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>SIMULATION — generates test telemetry</CardTitle>
          <CardDescription>
            Simulate vehicle arrivals, clearances, and emergency preemption events.
          </CardDescription>
        </div>
        <Badge variant="secondary">SIMULATION</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Standard Arrival */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1.5">
            <Label>Arrival Direction</Label>
            <Select
              value={safeArrivalDir}
              onValueChange={(v) => setArrivalDir(v as Direction)}
            >
              <SelectTrigger className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dirs.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Vehicle Type</Label>
            <Select
              value={vehicleType}
              onValueChange={(v) => setVehicleType(v as Exclude<VehicleType, 'EMERGENCY'>)}
            >
              <SelectTrigger className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TRUCK">TRUCK</SelectItem>
                <SelectItem value="FORKLIFT">FORKLIFT</SelectItem>
                <SelectItem value="EMPLOYEE_VEHICLE">EMPLOYEE_VEHICLE</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            disabled={controlsDisabled || busy !== null}
            onClick={() => void triggerArrival(vehicleType, safeArrivalDir)}
          >
            {busy === 'arrival' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Simulate Vehicle Arrival
          </Button>
        </div>

        <Separator />

        {/* Vehicle Cleared */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1.5">
            <Label>Clear Direction</Label>
            <Select
              value={safeClearDir}
              onValueChange={(v) => setClearDir(v as Direction)}
            >
              <SelectTrigger className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dirs.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d} ({queuedVehicles.filter((v) => v.direction === d).length} queued)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="text-xs font-mono-num text-muted-foreground pb-2">
            {nextClearVehicle
              ? `Next: ${nextClearVehicle.vehicle_id} (seq ${nextClearVehicle.arrived_seq + 1})`
              : 'No queued vehicle in direction'}
          </div>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0}>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={controlsDisabled || !nextClearVehicle || busy !== null}
                    onClick={() => void triggerClear()}
                  >
                    {busy === 'clear' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Simulate Vehicle Cleared
                  </Button>
                </span>
              </TooltipTrigger>
              {!nextClearVehicle && (
                <TooltipContent>
                  Disabled: no queued vehicles in {safeClearDir}
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        </div>

        <Separator />

        {/* Simulation Auto-Clear Toggle */}
        <div className="flex items-center justify-between gap-3 rounded-sm border border-border bg-secondary/40 px-3 py-2">
          <div>
            <div className="text-xs font-medium text-foreground">
              Auto-clear queued vehicles on GREEN (Simulation)
            </div>
            <div className="text-[11px] text-muted-foreground">
              Automatically dispatches VEHICLE_CLEARED events every 1.5 s while an approach is confirmed GREEN.
            </div>
          </div>
          <Switch
            checked={autoClearOnGreen}
            onCheckedChange={setAutoClearOnGreen}
            aria-label="Auto-clear queued vehicles on GREEN"
          />
        </div>

        <Separator />

        {/* Emergency Arrival */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1.5">
            <Label>Emergency Direction</Label>
            <Select
              value={safeEmergencyDir}
              onValueChange={(v) => setEmergencyDir(v as Direction)}
            >
              <SelectTrigger className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dirs.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="text-xs text-muted-foreground pb-2">
            Immediately preempts active phase via safe clearance sequence.
          </div>

          <Button
            variant="destructive"
            disabled={controlsDisabled || busy !== null}
            onClick={() => setConfirmEmergency(true)}
          >
            {busy === 'emergency' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Trigger Emergency Vehicle
          </Button>
        </div>

        <ConfirmDialog
          open={confirmEmergency}
          onOpenChange={setConfirmEmergency}
          title="Confirm Emergency Vehicle Dispatch"
          description="Triggers immediate EMERGENCY preemption toward the chosen approach."
          details={
            <>
              <div>Junction: {snapshot.id} ({snapshot.name})</div>
              <div>Direction: {safeEmergencyDir}</div>
            </>
          }
          confirmLabel="Dispatch Emergency"
          destructive
          onConfirm={() => void triggerArrival('EMERGENCY', safeEmergencyDir)}
        />
      </CardContent>
    </Card>
  );
}
