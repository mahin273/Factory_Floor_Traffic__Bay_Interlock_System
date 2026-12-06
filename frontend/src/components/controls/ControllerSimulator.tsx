import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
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
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useCommandTracker } from '@/hooks/useCommandTracker';
import { useConnection } from '@/hooks/useConnection';
import { setControllerBehavior } from '@/services/controller';
import { ControllerBehavior, JunctionSnapshot } from '@/types/api';

export function ControllerSimulator({ snapshot }: { snapshot: JunctionSnapshot }) {
  const { controlsDisabled } = useConnection();
  const { submitControllerAck } = useCommandTracker();

  const [behavior, setBehavior] = useState<ControllerBehavior>('NORMAL');
  const [delayMs, setDelayMs] = useState('1500');
  const [confirmBehaviorOffline, setConfirmBehaviorOffline] = useState(false);
  const [confirmAckAction, setConfirmAckAction] = useState<'NACK' | 'OFFLINE' | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const pending = snapshot.pending_command;

  const applyBehavior = async (next: ControllerBehavior) => {
    setBusy(true);
    try {
      await setControllerBehavior(
        snapshot.id,
        next,
        next === 'DELAY' ? Number(delayMs) || 1500 : undefined,
      );
      toast.success(`Controller simulator set to ${next}`);
    } finally {
      setBusy(false);
    }
  };

  const sendPendingResponse = async (status: 'ACK' | 'NACK' | 'OFFLINE') => {
    if (!pending) return;
    setBusy(true);
    try {
      await submitControllerAck(`Controller ${status} (${pending.stage})`, {
        junction_id: snapshot.id,
        command_id: pending.command_id,
        status,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle>SIMULATION — PLC Controller Behavior & ACK</CardTitle>
          <CardDescription>
            Control how the simulated field controller responds to desired signal commands.
          </CardDescription>
        </div>
        <Badge variant="secondary">SIMULATION</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1.5">
            <Label>Future Command Behavior</Label>
            <Select
              value={behavior}
              onValueChange={(v) => setBehavior(v as ControllerBehavior)}
            >
              <SelectTrigger className="font-mono-num">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NORMAL">NORMAL (150-250ms auto-ACK)</SelectItem>
                <SelectItem value="HOLD">HOLD (manual ACK required)</SelectItem>
                <SelectItem value="DELAY">DELAY (custom ms)</SelectItem>
                <SelectItem value="NACK_NEXT">NACK_NEXT (reject next command)</SelectItem>
                <SelectItem value="OFFLINE">OFFLINE (fail connectivity)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Delay (ms, for DELAY)</Label>
            <Input
              type="number"
              min={0}
              max={60000}
              disabled={behavior !== 'DELAY'}
              value={delayMs}
              onChange={(e) => setDelayMs(e.target.value)}
              className="font-mono-num"
            />
          </div>

          <Button
            variant={behavior === 'OFFLINE' ? 'destructive' : 'outline'}
            disabled={controlsDisabled || busy}
            onClick={() => {
              if (behavior === 'OFFLINE') {
                setConfirmBehaviorOffline(true);
              } else {
                void applyBehavior(behavior);
              }
            }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Apply Controller Behavior
          </Button>
        </div>

        <Separator />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
            <span className="text-muted-foreground">Pending Command:</span>
            <span>
              {pending
                ? `${pending.command_id} (${pending.stage})`
                : 'None (controller idle)'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button
                      size="sm"
                      disabled={controlsDisabled || !pending || busy}
                      onClick={() => void sendPendingResponse('ACK')}
                    >
                      Send ACK
                    </Button>
                  </span>
                </TooltipTrigger>
                {!pending && <TooltipContent>No pending controller command</TooltipContent>}
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={controlsDisabled || !pending || busy}
                      onClick={() => setConfirmAckAction('NACK')}
                    >
                      Send NACK
                    </Button>
                  </span>
                </TooltipTrigger>
                {!pending && <TooltipContent>No pending controller command</TooltipContent>}
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0}>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={controlsDisabled || !pending || busy}
                      onClick={() => setConfirmAckAction('OFFLINE')}
                    >
                      Report OFFLINE
                    </Button>
                  </span>
                </TooltipTrigger>
                {!pending && <TooltipContent>No pending controller command</TooltipContent>}
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>

        <ConfirmDialog
          open={confirmBehaviorOffline}
          onOpenChange={setConfirmBehaviorOffline}
          title="Set Simulated Controller OFFLINE?"
          description="Subsequent signal commands will fail with OFFLINE and place the junction into DEGRADED fail-safe mode."
          details={<div>Junction: {snapshot.id}</div>}
          confirmLabel="Set OFFLINE"
          destructive
          onConfirm={() => void applyBehavior('OFFLINE')}
        />

        <ConfirmDialog
          open={confirmAckAction !== null}
          onOpenChange={(o) => {
            if (!o) setConfirmAckAction(null);
          }}
          title={`Confirm Controller ${confirmAckAction ?? ''}`}
          description="Forces the junction into DEGRADED / FAIL-SAFE mode immediately."
          details={
            pending && (
              <>
                <div>Junction: {snapshot.id}</div>
                <div>Command ID: {pending.command_id}</div>
                <div>Status: {confirmAckAction}</div>
              </>
            )
          }
          confirmLabel={`Send ${confirmAckAction ?? ''}`}
          destructive
          onConfirm={() => {
            if (confirmAckAction) {
              void sendPendingResponse(confirmAckAction);
            }
          }}
        />
      </CardContent>
    </Card>
  );
}
