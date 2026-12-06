import { toast } from 'sonner';
import { sendJunctionCommand } from '@/services/commands';
import { sendControllerAck } from '@/services/controller';
import { ApiError } from '@/services/http';
import { sendTelemetryEvent } from '@/services/telemetry';
import { useAppStore } from '@/store/useAppStore';
import {
  ControllerAckRequest,
  JunctionCommandRequest,
  TelemetryEventRequest,
} from '@/types/api';

export function useCommandTracker() {
  const addTrackedCommand = useAppStore((s) => s.addTrackedCommand);
  const updateTrackedCommand = useAppStore((s) => s.updateTrackedCommand);

  async function submitTelemetry(
    label: string,
    payload: TelemetryEventRequest,
  ) {
    addTrackedCommand({
      id: payload.event_id,
      junctionId: payload.junction_id,
      label,
      kind: 'TELEMETRY',
      status: 'SUBMITTING',
      message: 'Submitting telemetry event…',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    try {
      const res = await sendTelemetryEvent(payload);
      updateTrackedCommand(payload.event_id, {
        status: 'ACCEPTED',
        httpStatus: res.status === 'DUPLICATE' ? 200 : 202,
        message:
          res.status === 'DUPLICATE'
            ? 'Duplicate event_id ignored (HTTP 200)'
            : `Accepted by backend (${res.outcome ?? 'APPLIED'})`,
      });
      toast.success(`${label}: ${res.status}`);
      return res;
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const code = apiErr?.code ?? 'ERROR';
      const message = apiErr?.message ?? 'Request failed';
      updateTrackedCommand(payload.event_id, {
        status: 'REJECTED',
        httpStatus: apiErr?.status,
        code,
        message: `${code}: ${message}`,
      });
      toast.error(`${code}: ${message}`);
      throw err;
    }
  }

  async function submitCommand(
    junctionId: string,
    label: string,
    payload: JunctionCommandRequest,
  ) {
    addTrackedCommand({
      id: payload.command_id,
      junctionId,
      label,
      kind: 'COMMAND',
      status: 'SUBMITTING',
      message: 'Submitting operator command…',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    try {
      const res = await sendJunctionCommand(junctionId, payload);
      updateTrackedCommand(payload.command_id, {
        status: 'ACCEPTED',
        httpStatus: res.status === 'NO_OP' ? 200 : 202,
        message:
          res.status === 'NO_OP'
            ? 'Already in AUTOMATIC (HTTP 200 no-op)'
            : `Accepted by backend (HTTP 202, stage=${res.stage})`,
      });
      toast.success(`${label}: ${res.status}`);
      return res;
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const code = apiErr?.code ?? 'ERROR';
      const message = apiErr?.message ?? 'Command rejected';
      updateTrackedCommand(payload.command_id, {
        status: 'REJECTED',
        httpStatus: apiErr?.status,
        code,
        message: `${code}: ${message}`,
      });
      throw err;
    }
  }

  async function submitControllerAck(
    label: string,
    payload: ControllerAckRequest,
  ) {
    const trackId = `ack-${payload.command_id}-${Date.now()}`;
    addTrackedCommand({
      id: trackId,
      junctionId: payload.junction_id,
      label,
      kind: 'CONTROLLER',
      status: 'SUBMITTING',
      message: `Sending controller ${payload.status}…`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    try {
      const res = await sendControllerAck(payload);
      updateTrackedCommand(trackId, {
        status: 'CONTROLLER_ACK_RECEIVED',
        httpStatus: 200,
        message: `Controller acknowledged (${payload.status}); reported mode = ${res.snapshot.mode}`,
      });
      toast.success(`Controller ${payload.status} processed`);
      return res;
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const code = apiErr?.code ?? 'ERROR';
      const message = apiErr?.message ?? 'Controller response failed';
      updateTrackedCommand(trackId, {
        status: 'REJECTED',
        httpStatus: apiErr?.status,
        code,
        message: `${code}: ${message}`,
      });
      throw err;
    }
  }

  return {
    submitTelemetry,
    submitCommand,
    submitControllerAck,
  };
}
