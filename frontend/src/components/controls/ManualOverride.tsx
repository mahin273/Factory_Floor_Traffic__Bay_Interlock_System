import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useCommandTracker } from '@/hooks/useCommandTracker';
import { useConnection } from '@/hooks/useConnection';
import { findPhaseForDirection, getConfiguredDirections } from '@/lib/format';
import { ApiError } from '@/services/http';
import { useAppStore } from '@/store/useAppStore';
import { Direction, JunctionConfig, JunctionSnapshot } from '@/types/api';

export function ManualOverride({
  config,
  snapshot,
}: {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}) {
  const operatorId = useAppStore((s) => s.operatorId);
  const { controlsDisabled, connection, isStale } = useConnection();
  const { submitCommand } = useCommandTracker();

  const dirs = getConfiguredDirections(config);
  const [direction, setDirection] = useState<Direction>(dirs[0] ?? 'NORTH');
  const [durationS, setDurationS] = useState('60');
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [confirmAutoOpen, setConfirmAutoOpen] = useState(false);
  const [submitting, setSubmitting] = useState<'manual' | 'auto' | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const manualDisabledReason = (() => {
    if (controlsDisabled) {
      return `Disabled: connection ${isStale ? 'STALE' : connection}`;
    }
    if (snapshot.mode === 'EMERGENCY') return 'Disabled: EMERGENCY mode active';
    if (snapshot.mode === 'DEGRADED') return 'Disabled: DEGRADED mode active';
    if (
      snapshot.mode === 'MANUAL' &&
      snapshot.manual &&
      snapshot.manual.operator_id !== operatorId
    ) {
      return `Disabled: Lease held by ${snapshot.manual.operator_id}`;
    }
    return null;
  })();

  const returnDisabledReason = (() => {
    if (controlsDisabled) {
      return `Disabled: connection ${isStale ? 'STALE' : connection}`;
    }
    if (snapshot.mode === 'DEGRADED' && snapshot.controller === 'OFFLINE') {
      return 'Disabled: Controller OFFLINE — restore connectivity first';
    }
    if (snapshot.mode !== 'MANUAL' && snapshot.mode !== 'DEGRADED') {
      return 'Disabled: Only available in MANUAL or DEGRADED mode';
    }
    return null;
  })();

  const selectedDir = dirs.includes(direction) ? direction : (dirs[0] ?? 'NORTH');
  const targetPhase = findPhaseForDirection(config, selectedDir) ?? '—';
  const parsedDuration = Math.min(config.timings.manualMaxS, Math.max(1, Number(durationS) || 60));

  const executeManual = async () => {
    setError(null);
    setSubmitting('manual');
    try {
      await submitCommand(snapshot.id, `MANUAL GREEN ${selectedDir}`, {
        command_id: crypto.randomUUID(),
        type: 'MANUAL_GREEN_REQUEST',
        operator_id: operatorId,
        direction: selectedDir,
        duration_seconds: parsedDuration,
      });
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      setError({
        code: apiErr?.code ?? 'ERROR',
        message: apiErr?.message ?? 'Command rejected',
      });
    } finally {
      setSubmitting(null);
    }
  };

  const executeReturnAuto = async () => {
    setError(null);
    setSubmitting('auto');
    try {
      await submitCommand(snapshot.id, 'RETURN TO AUTOMATIC', {
        command_id: crypto.randomUUID(),
        type: 'RETURN_TO_AUTOMATIC',
        operator_id: operatorId,
      });
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      setError({
        code: apiErr?.code ?? 'ERROR',
        message: apiErr?.message ?? 'Command rejected',
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>OPERATOR COMMANDS — acts on the selected junction</CardTitle>
        <CardDescription>
          Submit manual phase requests or return control to the automatic scheduler.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <ErrorAlert title="Command Rejected" code={error.code} message={error.message} />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="manual-dir">Direction</Label>
            <Select
              value={selectedDir}
              onValueChange={(v) => setDirection(v as Direction)}
            >
              <SelectTrigger id="manual-dir" className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dirs.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d} ({findPhaseForDirection(config, d)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="manual-dur">
              Lease Duration (s, max {config.timings.manualMaxS})
            </Label>
            <Input
              id="manual-dur"
              type="number"
              min={1}
              max={config.timings.manualMaxS}
              value={durationS}
              onChange={(e) => setDurationS(e.target.value)}
              className="font-mono-num"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button
                      disabled={Boolean(manualDisabledReason) || submitting !== null}
                      onClick={() => setConfirmManualOpen(true)}
                    >
                      {submitting === 'manual' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Request Manual Green
                    </Button>
                  </span>
                </TooltipTrigger>
                {manualDisabledReason && (
                  <TooltipContent>{manualDisabledReason}</TooltipContent>
                )}
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button
                      variant="outline"
                      disabled={Boolean(returnDisabledReason) || submitting !== null}
                      onClick={() => setConfirmAutoOpen(true)}
                    >
                      {submitting === 'auto' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Return to Automatic
                    </Button>
                  </span>
                </TooltipTrigger>
                {returnDisabledReason && (
                  <TooltipContent>{returnDisabledReason}</TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>

        <ConfirmDialog
          open={confirmManualOpen}
          onOpenChange={setConfirmManualOpen}
          title="Confirm Manual Green Request"
          description="Submit manual phase hold to the junction interlock engine?"
          details={
            <>
              <div>Junction: {snapshot.id} ({snapshot.name})</div>
              <div>Direction → Phase: {selectedDir} → {targetPhase}</div>
              <div>Duration: {parsedDuration} s</div>
              <div>Operator ID: {operatorId}</div>
            </>
          }
          confirmLabel="Send Manual Request"
          onConfirm={() => void executeManual()}
        />

        <ConfirmDialog
          open={confirmAutoOpen}
          onOpenChange={setConfirmAutoOpen}
          title="Confirm Return to Automatic"
          description={
            snapshot.mode === 'DEGRADED'
              ? 'Issues an ALL_RED recovery probe and restores AUTOMATIC scheduling once confirmed.'
              : 'Releases the manual lease and resumes AUTOMATIC scheduling.'
          }
          details={
            <>
              <div>Junction: {snapshot.id} ({snapshot.name})</div>
              <div>Current Mode: {snapshot.mode}</div>
              <div>Operator ID: {operatorId}</div>
            </>
          }
          confirmLabel="Return to Automatic"
          onConfirm={() => void executeReturnAuto()}
        />
      </CardContent>
    </Card>
  );
}
