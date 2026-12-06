import {
  allRedSignals,
  findPhaseForDirection,
  phaseSignals,
} from './config.js';
import {
  assertSignalsSafe,
  assertTransitionAllowed,
  signalsEqual,
} from './invariants.js';
import { findEarliestEmergency, getPhaseQueueStats } from './queues.js';
import { evaluateSwitchDecision, pickBestPhase } from './scoring.js';
import {
  AuditEntry,
  ControllerCommand,
  EngineEffect,
  EngineInput,
  EngineOutput,
  JunctionConfig,
  JunctionState,
  Mode,
  QueueSnapshot,
  Stage,
} from './types.js';

const RECOVERING_REASON = 'RECOVERING';

function cloneState(state: JunctionState): JunctionState {
  return {
    ...state,
    desired: { ...state.desired },
    actual: state.actual ? { ...state.actual } : null,
    pendingCommand: state.pendingCommand
      ? {
          ...state.pendingCommand,
          signals: { ...state.pendingCommand.signals },
        }
      : null,
    manual: state.manual ? { ...state.manual } : null,
    emergency: state.emergency ? { ...state.emergency } : null,
    lastGreenAt: { ...state.lastGreenAt },
  };
}

function makeAudit(
  state: JunctionState,
  modeBefore: Mode,
  partial: Omit<AuditEntry, 'modeBefore' | 'modeAfter' | 'stage'>,
): AuditEntry {
  return {
    ...partial,
    modeBefore,
    modeAfter: state.mode,
    stage: state.stage,
  };
}

function enterDegraded(
  cfg: JunctionConfig,
  state: JunctionState,
  audit: AuditEntry[],
  effects: EngineEffect[],
  now: number,
  reason: string,
  refId: string | null,
  causeId: string | null,
  actor: string | null,
  reachable: boolean,
): void {
  const modeBefore = state.mode;
  state.mode = 'DEGRADED';
  state.degradedReason = reason;
  state.manual = null;
  state.targetPhase = null;
  state.pendingCommand = null;

  if (modeBefore !== 'DEGRADED') {
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MODE_CHANGED',
        refId,
        causeId,
        direction: null,
        vehicleType: null,
        actor,
        result: reason,
        payload: { from: modeBefore, to: 'DEGRADED', reason },
      }),
    );
  }
  audit.push(
    makeAudit(state, modeBefore, {
      eventType: 'DEGRADED_ENTERED',
      refId,
      causeId,
      direction: null,
      vehicleType: null,
      actor,
      result: reason,
      payload: { reason },
    }),
  );

  // Move safely toward ALL_RED without skipping YELLOW if currently GREEN.
  if (state.stage === 'GREEN') {
    if (reachable) {
      issueStageCommand(cfg, state, audit, effects, now, 'YELLOW', state.activePhase, causeId, actor);
    } else {
      assertTransitionAllowed('GREEN', 'YELLOW');
      const yellowSignals = phaseSignals(cfg, state.activePhase, 'YELLOW');
      assertSignalsSafe(cfg, yellowSignals);
      state.stage = 'YELLOW';
      state.desired = yellowSignals;
      state.stageConfirmed = false;
      state.stageStartedAt = null;
      state.stageDeadlineAt = null;
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'STAGE_CHANGED',
          refId,
          causeId,
          direction: null,
          vehicleType: null,
          actor,
          result: 'YELLOW_UNREACHABLE',
          payload: { stage: 'YELLOW', activePhase: state.activePhase },
        }),
      );
    }
  } else if (state.stage === 'YELLOW' && reachable && state.stageConfirmed) {
    issueStageCommand(cfg, state, audit, effects, now, 'ALL_RED', state.activePhase, causeId, actor);
  }
}

function issueStageCommand(
  cfg: JunctionConfig,
  state: JunctionState,
  audit: AuditEntry[],
  effects: EngineEffect[],
  now: number,
  nextStage: Stage,
  phaseForSignals: string,
  causeId: string | null,
  actor: string | null,
  options?: { allowAllRedProbe?: boolean; allowYellowProbe?: boolean },
): boolean {
  const prevStage = state.stage;
  const modeBefore = state.mode;
  try {
    assertTransitionAllowed(prevStage, nextStage, options);
    const nextSignals = phaseSignals(cfg, phaseForSignals, nextStage);
    assertSignalsSafe(cfg, nextSignals);

    const command: ControllerCommand = {
      commandId: `cmd-${cfg.id}-v${state.version + 1}-${nextStage}-${now}`,
      causeId,
      stage: nextStage,
      signals: nextSignals,
      issuedAt: now,
      ackDeadlineAt: now + cfg.timings.ackTimeoutMs,
    };

    state.stage = nextStage;
    if (nextStage === 'GREEN') {
      state.activePhase = phaseForSignals;
      state.targetPhase = null;
    }
    state.stageConfirmed = false;
    state.stageStartedAt = null;
    state.stageDeadlineAt = null;
    state.desired = nextSignals;
    state.pendingCommand = command;

    if (prevStage !== nextStage) {
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'STAGE_CHANGED',
          refId: command.commandId,
          causeId,
          direction: null,
          vehicleType: null,
          actor,
          result: `${prevStage}->${nextStage}`,
          payload: {
            from: prevStage,
            to: nextStage,
            activePhase: state.activePhase,
            targetPhase: state.targetPhase,
          },
        }),
      );
    }

    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'CONTROLLER_COMMAND_SENT',
        refId: command.commandId,
        causeId,
        direction: null,
        vehicleType: null,
        actor,
        result: nextStage,
        payload: { stage: nextStage, signals: nextSignals },
      }),
    );

    effects.push({ type: 'SEND_TO_CONTROLLER', command });
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'INVARIANT_VIOLATION';
    enterDegraded(
      cfg,
      state,
      audit,
      effects,
      now,
      `INVARIANT_VIOLATION: ${message}`,
      causeId,
      causeId,
      actor,
      false,
    );
    return false;
  }
}

export function issueBootProbe(
  cfg: JunctionConfig,
  state: JunctionState,
  now: number,
  causeId: string | null = null,
): EngineOutput {
  const next = cloneState(state);
  const effects: EngineEffect[] = [];
  const audit: AuditEntry[] = [];
  issueStageCommand(cfg, next, audit, effects, now, 'ALL_RED', next.activePhase, causeId, 'system', {
    allowAllRedProbe: true,
  });
  next.version = state.version + 1;
  scheduleNextTimer(cfg, next, {}, now, effects);
  return { state: next, effects, audit };
}

function choosePhaseForAllRed(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
): string {
  if (state.mode === 'EMERGENCY') {
    const emerg = findEarliestEmergency(cfg, queues);
    if (emerg) return emerg.phaseId;
    if (state.emergency) {
      return findPhaseForDirection(cfg, state.emergency.direction) ?? cfg.phases[0].id;
    }
  }
  if (state.mode === 'MANUAL' && state.manual) {
    return state.manual.phase;
  }
  if (state.targetPhase) {
    return state.targetPhase;
  }
  const best = pickBestPhase(cfg, queues, now);
  if (best && best.totalQueue > 0) {
    return best.phaseId;
  }
  return cfg.phases[0].id;
}

function scheduleNextTimer(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
  effects: EngineEffect[],
): void {
  const candidates: number[] = [];

  if (state.pendingCommand) {
    candidates.push(state.pendingCommand.ackDeadlineAt);
  }
  if (state.stageDeadlineAt !== null) {
    candidates.push(state.stageDeadlineAt);
  }
  if (state.manual) {
    candidates.push(state.manual.expiresAt);
  }
  if (
    state.stage === 'GREEN' &&
    state.stageConfirmed &&
    state.mode === 'AUTOMATIC' &&
    state.stageStartedAt !== null
  ) {
    const minGreenAt = state.stageStartedAt + cfg.timings.minGreenS * 1000;
    if (minGreenAt > now) {
      candidates.push(minGreenAt);
    }
    for (const phase of cfg.phases) {
      if (phase.id === state.activePhase) continue;
      const stats = getPhaseQueueStats(cfg, queues, phase.id);
      if (stats.total > 0 && stats.oldestArrivedAt !== null) {
        const starvAt = Math.max(
          minGreenAt,
          stats.oldestArrivedAt + cfg.timings.starvationS * 1000,
        );
        candidates.push(starvAt);
      }
    }
  }

  if (candidates.length > 0) {
    const earliest = Math.min(...candidates);
    effects.push({ type: 'ARM_TIMER', at: Math.max(now, earliest) });
  }
}

function maybeEvaluateAutomaticSwitch(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
  audit: AuditEntry[],
  effects: EngineEffect[],
  causeId: string | null,
): void {
  if (
    state.mode !== 'AUTOMATIC' ||
    state.stage !== 'GREEN' ||
    !state.stageConfirmed ||
    state.pendingCommand !== null
  ) {
    return;
  }
  const decision = evaluateSwitchDecision(cfg, state, queues, now);
  if (decision.switch) {
    state.targetPhase = decision.targetPhase;
    issueStageCommand(
      cfg,
      state,
      audit,
      effects,
      now,
      'YELLOW',
      state.activePhase,
      causeId,
      'scheduler',
    );
  }
}

function handleTelemetryChanged(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  input: Extract<EngineInput, { type: 'TELEMETRY_CHANGED' }>,
  now: number,
  audit: AuditEntry[],
  effects: EngineEffect[],
): void {
  if (input.outcome === 'STALE') {
    return;
  }

  if (state.mode === 'DEGRADED') {
    return;
  }

  const earliestEmerg = findEarliestEmergency(cfg, queues);

  if (earliestEmerg) {
    const modeBefore = state.mode;
    if (modeBefore === 'MANUAL' && state.manual) {
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'MANUAL_PREEMPTED',
          refId: input.eventId,
          causeId: input.eventId,
          direction: earliestEmerg.direction,
          vehicleType: 'EMERGENCY',
          actor: state.manual.operatorId,
          result: 'PREEMPTED_BY_EMERGENCY',
          payload: {
            preemptedPhase: state.manual.phase,
            emergencyPhase: earliestEmerg.phaseId,
          },
        }),
      );
      state.manual = null;
    }

    state.mode = 'EMERGENCY';
    state.emergency = {
      direction: earliestEmerg.direction,
      since: earliestEmerg.since,
    };

    if (modeBefore !== 'EMERGENCY') {
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'MODE_CHANGED',
          refId: input.eventId,
          causeId: input.eventId,
          direction: earliestEmerg.direction,
          vehicleType: 'EMERGENCY',
          actor: 'system',
          result: `${modeBefore}->EMERGENCY`,
          payload: { from: modeBefore, to: 'EMERGENCY', direction: earliestEmerg.direction },
        }),
      );
    }

    if (state.stage === 'GREEN') {
      if (state.activePhase === earliestEmerg.phaseId) {
        state.targetPhase = null;
        state.stageDeadlineAt = null;
      } else {
        state.targetPhase = earliestEmerg.phaseId;
        if (state.stageConfirmed && state.pendingCommand === null) {
          issueStageCommand(
            cfg,
            state,
            audit,
            effects,
            now,
            'YELLOW',
            state.activePhase,
            input.eventId,
            'emergency',
          );
        }
      }
    } else {
      state.targetPhase = earliestEmerg.phaseId;
    }
    return;
  }

  // No emergency queued now. If we were in EMERGENCY mode, return to AUTOMATIC.
  if (state.mode === 'EMERGENCY') {
    const modeBefore = state.mode;
    state.mode = 'AUTOMATIC';
    state.emergency = null;
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MODE_CHANGED',
        refId: input.eventId,
        causeId: input.eventId,
        direction: input.direction,
        vehicleType: input.vehicleType,
        actor: 'system',
        result: 'EMERGENCY->AUTOMATIC',
        payload: { from: 'EMERGENCY', to: 'AUTOMATIC' },
      }),
    );
    if (state.stage === 'GREEN' && state.stageConfirmed) {
      state.stageStartedAt = now;
      state.stageDeadlineAt = now + cfg.timings.maxGreenS * 1000;
    }
    return;
  }

  maybeEvaluateAutomaticSwitch(cfg, state, queues, now, audit, effects, input.eventId);
}

function handleCommand(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  input: Extract<EngineInput, { type: 'COMMAND' }>,
  now: number,
  audit: AuditEntry[],
  effects: EngineEffect[],
): void {
  const modeBefore = state.mode;

  const reject = (httpStatus: number, code: string, message: string): void => {
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'COMMAND_REJECTED',
        refId: input.commandId,
        causeId: input.commandId,
        direction: input.direction ?? null,
        vehicleType: null,
        actor: input.operatorId,
        result: code,
        payload: { commandType: input.commandType, code, message },
      }),
    );
    effects.push({ type: 'REJECT', httpStatus, code, message });
  };

  if (input.commandType === 'RETURN_TO_AUTOMATIC') {
    if (state.mode === 'EMERGENCY') {
      reject(409, 'EMERGENCY_ACTIVE', 'Cannot return to automatic while emergency is active');
      return;
    }

    if (state.mode === 'DEGRADED') {
      if (state.controller === 'OFFLINE') {
        reject(
          409,
          'CONTROLLER_UNAVAILABLE',
          'Controller is OFFLINE; restore connectivity before recovering',
        );
        return;
      }

      if (state.degradedReason === RECOVERING_REASON && state.pendingCommand !== null) {
        const body = {
          status: 'ACCEPTED',
          command_id: input.commandId,
          mode: state.mode,
          stage: state.stage,
          target_phase: state.targetPhase,
        };
        effects.push({ type: 'ACCEPT', httpStatus: 202, body });
        return;
      }

      state.degradedReason = RECOVERING_REASON;
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'COMMAND_ACCEPTED',
          refId: input.commandId,
          causeId: input.commandId,
          direction: null,
          vehicleType: null,
          actor: input.operatorId,
          result: 'RECOVERY_INITIATED',
          payload: { commandType: input.commandType },
        }),
      );

      if (state.pendingCommand === null) {
        if (state.stage === 'ALL_RED') {
          issueStageCommand(
            cfg,
            state,
            audit,
            effects,
            now,
            'ALL_RED',
            state.activePhase,
            input.commandId,
            input.operatorId,
            { allowAllRedProbe: true },
          );
        } else if (state.stage === 'YELLOW') {
          if (state.stageConfirmed) {
            issueStageCommand(
              cfg,
              state,
              audit,
              effects,
              now,
              'ALL_RED',
              state.activePhase,
              input.commandId,
              input.operatorId,
            );
          } else {
            issueStageCommand(
              cfg,
              state,
              audit,
              effects,
              now,
              'YELLOW',
              state.activePhase,
              input.commandId,
              input.operatorId,
              { allowYellowProbe: true },
            );
          }
        } else if (state.stage === 'GREEN') {
          issueStageCommand(
            cfg,
            state,
            audit,
            effects,
            now,
            'YELLOW',
            state.activePhase,
            input.commandId,
            input.operatorId,
          );
        }
      }

      effects.push({
        type: 'ACCEPT',
        httpStatus: 202,
        body: {
          status: 'ACCEPTED',
          command_id: input.commandId,
          mode: state.mode,
          stage: state.stage,
          target_phase: state.targetPhase,
        },
      });
      return;
    }

    if (state.mode === 'AUTOMATIC') {
      effects.push({
        type: 'ACCEPT',
        httpStatus: 200,
        body: {
          status: 'NO_OP',
          command_id: input.commandId,
          mode: state.mode,
          stage: state.stage,
          target_phase: state.targetPhase,
        },
      });
      return;
    }

    // MANUAL -> AUTOMATIC
    if (
      state.manual &&
      state.manual.operatorId !== input.operatorId &&
      state.manual.expiresAt > now
    ) {
      reject(
        409,
        'OVERRIDE_HELD',
        `Manual override is held by operator ${state.manual.operatorId}`,
      );
      return;
    }

    state.manual = null;
    state.mode = 'AUTOMATIC';
    if (state.stage === 'GREEN' && state.stageConfirmed) {
      state.stageStartedAt = now;
      state.stageDeadlineAt = now + cfg.timings.maxGreenS * 1000;
    }
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'COMMAND_ACCEPTED',
        refId: input.commandId,
        causeId: input.commandId,
        direction: null,
        vehicleType: null,
        actor: input.operatorId,
        result: 'APPLIED',
        payload: { commandType: input.commandType },
      }),
    );
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MODE_CHANGED',
        refId: input.commandId,
        causeId: input.commandId,
        direction: null,
        vehicleType: null,
        actor: input.operatorId,
        result: 'MANUAL->AUTOMATIC',
        payload: { from: 'MANUAL', to: 'AUTOMATIC' },
      }),
    );

    effects.push({
      type: 'ACCEPT',
      httpStatus: 202,
      body: {
        status: 'ACCEPTED',
        command_id: input.commandId,
        mode: state.mode,
        stage: state.stage,
        target_phase: state.targetPhase,
      },
    });
    return;
  }

  // MANUAL_GREEN_REQUEST
  if (state.mode === 'DEGRADED') {
    reject(409, 'DEGRADED', 'Junction is in DEGRADED mode; recover first');
    return;
  }
  if (state.mode === 'EMERGENCY') {
    reject(409, 'EMERGENCY_ACTIVE', 'Emergency preemption is active');
    return;
  }

  if (!input.direction) {
    reject(400, 'INVALID_PAYLOAD', 'direction is required for MANUAL_GREEN_REQUEST');
    return;
  }

  const reqPhase = findPhaseForDirection(cfg, input.direction);
  if (!reqPhase) {
    reject(
      400,
      'INVALID_PAYLOAD',
      `Direction ${input.direction} is not configured on junction ${cfg.id}`,
    );
    return;
  }

  const durationS = input.durationSeconds ?? 60;
  if (
    !Number.isInteger(durationS) ||
    durationS < 1 ||
    durationS > cfg.timings.manualMaxS
  ) {
    reject(
      400,
      'INVALID_PAYLOAD',
      `duration_seconds must be between 1 and ${cfg.timings.manualMaxS}`,
    );
    return;
  }

  if (
    state.mode === 'MANUAL' &&
    state.manual &&
    state.manual.operatorId !== input.operatorId &&
    state.manual.expiresAt > now
  ) {
    reject(
      409,
      'OVERRIDE_HELD',
      `Manual override is held by operator ${state.manual.operatorId}`,
    );
    return;
  }

  state.mode = 'MANUAL';
  state.manual = {
    operatorId: input.operatorId,
    phase: reqPhase,
    expiresAt: now + durationS * 1000,
  };

  if (modeBefore !== 'MANUAL') {
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MODE_CHANGED',
        refId: input.commandId,
        causeId: input.commandId,
        direction: input.direction,
        vehicleType: null,
        actor: input.operatorId,
        result: `${modeBefore}->MANUAL`,
        payload: { from: modeBefore, to: 'MANUAL', phase: reqPhase, durationS },
      }),
    );
  }

  audit.push(
    makeAudit(state, modeBefore, {
      eventType: 'COMMAND_ACCEPTED',
      refId: input.commandId,
      causeId: input.commandId,
      direction: input.direction,
      vehicleType: null,
      actor: input.operatorId,
      result: 'APPLIED',
      payload: {
        commandType: input.commandType,
        phase: reqPhase,
        durationSeconds: durationS,
      },
    }),
  );

  if (state.stage === 'GREEN') {
    if (state.activePhase === reqPhase) {
      state.targetPhase = null;
      state.stageDeadlineAt = null;
    } else {
      state.targetPhase = reqPhase;
      if (state.stageConfirmed && state.pendingCommand === null) {
        issueStageCommand(
          cfg,
          state,
          audit,
          effects,
          now,
          'YELLOW',
          state.activePhase,
          input.commandId,
          input.operatorId,
        );
      }
    }
  } else {
    state.targetPhase = reqPhase;
  }

  effects.push({
    type: 'ACCEPT',
    httpStatus: 202,
    body: {
      status: 'ACCEPTED',
      command_id: input.commandId,
      mode: state.mode,
      stage: state.stage,
      target_phase: state.targetPhase,
    },
  });
}

function handleControllerAck(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  input: Extract<EngineInput, { type: 'CONTROLLER_ACK' }>,
  now: number,
  audit: AuditEntry[],
  effects: EngineEffect[],
): void {
  const modeBefore = state.mode;
  const pending = state.pendingCommand;

  if (!pending || pending.commandId !== input.commandId) {
    if (
      state.mode === 'DEGRADED' &&
      state.lastTimedOutCmdId &&
      state.lastTimedOutCmdId === input.commandId
    ) {
      if (input.status === 'ACK') {
        state.actual = input.actualSignals
          ? { ...input.actualSignals }
          : { ...state.desired };
        state.controller = 'ONLINE';
      } else if (input.status === 'OFFLINE') {
        state.controller = 'OFFLINE';
      }
      state.lastTimedOutCmdId = null;
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'LATE_ACK',
          refId: input.commandId,
          causeId: input.commandId,
          direction: null,
          vehicleType: null,
          actor: 'controller',
          result: input.status,
          payload: {
            status: input.status,
            actualSignals: state.actual,
            note: 'Late ACK after timeout; remaining DEGRADED',
          },
        }),
      );
      return;
    }

    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'STALE_ACK',
        refId: input.commandId,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: 'controller',
        result: 'IGNORED',
        payload: { receivedCommandId: input.commandId, status: input.status },
      }),
    );
    return;
  }

  const causeId = pending.causeId;

  if (input.status === 'OFFLINE') {
    state.controller = 'OFFLINE';
    state.actual = null;
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'CONTROLLER_OFFLINE',
        refId: input.commandId,
        causeId,
        direction: null,
        vehicleType: null,
        actor: 'controller',
        result: 'OFFLINE',
        payload: { commandId: input.commandId },
      }),
    );
    enterDegraded(
      cfg,
      state,
      audit,
      effects,
      now,
      'CONTROLLER_OFFLINE',
      input.commandId,
      causeId,
      'controller',
      false,
    );
    return;
  }

  if (input.status === 'NACK') {
    state.controller = 'ONLINE';
    if (input.actualSignals) {
      state.actual = { ...input.actualSignals };
    }
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'CONTROLLER_NACK',
        refId: input.commandId,
        causeId,
        direction: null,
        vehicleType: null,
        actor: 'controller',
        result: 'NACK',
        payload: { commandId: input.commandId, actualSignals: state.actual },
      }),
    );
    enterDegraded(
      cfg,
      state,
      audit,
      effects,
      now,
      'COMMAND_NACKED',
      input.commandId,
      causeId,
      'controller',
      true,
    );
    return;
  }

  // ACK
  const reportedActual = input.actualSignals
    ? { ...input.actualSignals }
    : { ...pending.signals };
  state.actual = reportedActual;
  state.controller = 'ONLINE';
  state.pendingCommand = null;

  if (!signalsEqual(cfg, reportedActual, pending.signals)) {
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'CONTROLLER_ACK',
        refId: input.commandId,
        causeId,
        direction: null,
        vehicleType: null,
        actor: 'controller',
        result: 'STATE_DIVERGENCE',
        payload: { desired: pending.signals, actual: reportedActual },
      }),
    );
    enterDegraded(
      cfg,
      state,
      audit,
      effects,
      now,
      'STATE_DIVERGENCE',
      input.commandId,
      causeId,
      'controller',
      true,
    );
    return;
  }

  state.stageConfirmed = true;
  state.stageStartedAt = now;
  if (state.stage === 'YELLOW') {
    state.stageDeadlineAt = now + cfg.timings.yellowS * 1000;
  } else if (state.stage === 'ALL_RED') {
    state.stageDeadlineAt = now + cfg.timings.allRedS * 1000;
  } else {
    state.lastGreenAt[state.activePhase] = now;
    state.stageDeadlineAt =
      state.mode === 'AUTOMATIC' ? now + cfg.timings.maxGreenS * 1000 : null;
  }

  audit.push(
    makeAudit(state, modeBefore, {
      eventType: 'CONTROLLER_ACK',
      refId: input.commandId,
      causeId,
      direction: null,
      vehicleType: null,
      actor: 'controller',
      result: 'ACK',
      payload: { stage: state.stage, actual: reportedActual },
    }),
  );

  // If DEGRADED entered before GREEN ACK arrived, start clearance now.
  if (state.mode === 'DEGRADED' && state.stage === 'GREEN') {
    issueStageCommand(
      cfg,
      state,
      audit,
      effects,
      now,
      'YELLOW',
      state.activePhase,
      causeId,
      'system',
    );
    return;
  }

  // If emergency/manual arrived while GREEN(otherPhase) was in flight, start YELLOW immediately.
  if (state.stage === 'GREEN') {
    if (state.mode === 'EMERGENCY' && state.emergency) {
      const emergPhase = findPhaseForDirection(cfg, state.emergency.direction);
      if (emergPhase && emergPhase !== state.activePhase) {
        state.targetPhase = emergPhase;
        issueStageCommand(
          cfg,
          state,
          audit,
          effects,
          now,
          'YELLOW',
          state.activePhase,
          causeId,
          'emergency',
        );
        return;
      }
    } else if (
      state.mode === 'MANUAL' &&
      state.manual &&
      state.manual.phase !== state.activePhase
    ) {
      state.targetPhase = state.manual.phase;
      issueStageCommand(
        cfg,
        state,
        audit,
        effects,
        now,
        'YELLOW',
        state.activePhase,
        causeId,
        state.manual.operatorId,
      );
      return;
    }
  }
}

function handleTick(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
  audit: AuditEntry[],
  effects: EngineEffect[],
): void {
  // 1. Check pending command ACK deadline
  if (state.pendingCommand && now >= state.pendingCommand.ackDeadlineAt) {
    const timedOut = state.pendingCommand;
    state.lastTimedOutCmdId = timedOut.commandId;
    audit.push(
      makeAudit(state, state.mode, {
        eventType: 'ACK_TIMEOUT',
        refId: timedOut.commandId,
        causeId: timedOut.causeId,
        direction: null,
        vehicleType: null,
        actor: 'timer',
        result: 'TIMEOUT',
        payload: {
          commandId: timedOut.commandId,
          stage: timedOut.stage,
          ackDeadlineAt: timedOut.ackDeadlineAt,
        },
      }),
    );
    enterDegraded(
      cfg,
      state,
      audit,
      effects,
      now,
      'ACK_TIMEOUT',
      timedOut.commandId,
      timedOut.causeId,
      'timer',
      false,
    );
    return;
  }

  // 2. Check manual lease expiry
  if (
    state.mode === 'MANUAL' &&
    state.manual &&
    now >= state.manual.expiresAt
  ) {
    const expired = state.manual;
    const modeBefore = state.mode;
    state.manual = null;
    state.mode = 'AUTOMATIC';
    if (state.stage === 'GREEN' && state.stageConfirmed) {
      state.stageStartedAt = now;
      state.stageDeadlineAt = now + cfg.timings.maxGreenS * 1000;
    }
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MANUAL_EXPIRED',
        refId: null,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: expired.operatorId,
        result: 'EXPIRED',
        payload: { operatorId: expired.operatorId, phase: expired.phase },
      }),
    );
    audit.push(
      makeAudit(state, modeBefore, {
        eventType: 'MODE_CHANGED',
        refId: null,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: 'timer',
        result: 'MANUAL->AUTOMATIC',
        payload: { from: 'MANUAL', to: 'AUTOMATIC' },
      }),
    );
  }

  if (state.pendingCommand !== null || !state.stageConfirmed) {
    return;
  }

  // 3. Stage progression
  if (
    state.stage === 'YELLOW' &&
    state.stageDeadlineAt !== null &&
    now >= state.stageDeadlineAt
  ) {
    issueStageCommand(
      cfg,
      state,
      audit,
      effects,
      now,
      'ALL_RED',
      state.activePhase,
      null,
      'timer',
    );
    return;
  }

  if (
    state.stage === 'ALL_RED' &&
    state.stageDeadlineAt !== null &&
    now >= state.stageDeadlineAt
  ) {
    if (state.mode === 'DEGRADED') {
      if (state.degradedReason !== RECOVERING_REASON) {
        return;
      }
      const modeBefore = state.mode;
      const earliestEmerg = findEarliestEmergency(cfg, queues);
      state.degradedReason = null;
      if (earliestEmerg) {
        state.mode = 'EMERGENCY';
        state.emergency = {
          direction: earliestEmerg.direction,
          since: earliestEmerg.since,
        };
      } else {
        state.mode = 'AUTOMATIC';
        state.emergency = null;
      }
      const nextPhase = choosePhaseForAllRed(cfg, state, queues, now);

      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'DEGRADED_EXITED',
          refId: null,
          causeId: null,
          direction: null,
          vehicleType: null,
          actor: 'system',
          result: 'RECOVERED',
          payload: { toMode: state.mode, targetPhase: nextPhase },
        }),
      );
      audit.push(
        makeAudit(state, modeBefore, {
          eventType: 'MODE_CHANGED',
          refId: null,
          causeId: null,
          direction: null,
          vehicleType: null,
          actor: 'system',
          result: `DEGRADED->${state.mode}`,
          payload: { from: 'DEGRADED', to: state.mode },
        }),
      );

      issueStageCommand(
        cfg,
        state,
        audit,
        effects,
        now,
        'GREEN',
        nextPhase,
        null,
        'recovery',
      );
      return;
    }

    const nextPhase = choosePhaseForAllRed(cfg, state, queues, now);
    issueStageCommand(
      cfg,
      state,
      audit,
      effects,
      now,
      'GREEN',
      nextPhase,
      null,
      'timer',
    );
    return;
  }

  if (state.stage === 'GREEN') {
    if (state.mode === 'DEGRADED') {
      if (state.controller !== 'OFFLINE') {
        issueStageCommand(
          cfg,
          state,
          audit,
          effects,
          now,
          'YELLOW',
          state.activePhase,
          null,
          'system',
        );
      }
      return;
    }
    maybeEvaluateAutomaticSwitch(cfg, state, queues, now, audit, effects, null);
  }
}

export function decide(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  input: EngineInput,
  now: number,
): EngineOutput {
  const next = cloneState(state);
  const effects: EngineEffect[] = [];
  const audit: AuditEntry[] = [];

  switch (input.type) {
    case 'TELEMETRY_CHANGED':
      handleTelemetryChanged(cfg, next, queues, input, now, audit, effects);
      break;
    case 'COMMAND':
      handleCommand(cfg, next, queues, input, now, audit, effects);
      break;
    case 'CONTROLLER_ACK':
      handleControllerAck(cfg, next, queues, input, now, audit, effects);
      break;
    case 'CONTROLLER_RECONNECTED':
      if (next.controller === 'OFFLINE') {
        next.controller = 'UNKNOWN';
      }
      break;
    case 'TICK':
      handleTick(cfg, next, queues, now, audit, effects);
      break;
  }

  // Final defensive invariant guard on desired signals
  assertSignalsSafe(cfg, next.desired);
  next.version = state.version + 1;
  scheduleNextTimer(cfg, next, queues, now, effects);

  return { state: next, effects, audit };
}

export function recoverState(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
): EngineOutput {
  // Freshly seeded junction that has never booted yet
  if (
    state.version === 0 &&
    state.stage === 'ALL_RED' &&
    state.pendingCommand === null &&
    state.actual === null
  ) {
    const boot = issueBootProbe(cfg, state, now, null);
    boot.audit.unshift(
      makeAudit(boot.state, state.mode, {
        eventType: 'SYSTEM_RECOVERED',
        refId: null,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: 'recovery',
        result: 'COLD_BOOT',
        payload: { stage: boot.state.stage, mode: boot.state.mode },
      }),
    );
    return boot;
  }

  const next = cloneState(state);
  const effects: EngineEffect[] = [];
  const audit: AuditEntry[] = [];
  const modeBefore = state.mode;

  const isCleanGreen =
    next.pendingCommand === null &&
    next.stage === 'GREEN' &&
    next.stageConfirmed &&
    signalsEqual(cfg, next.actual, next.desired) &&
    next.mode !== 'DEGRADED';

  if (!isCleanGreen) {
    next.actual = null;
    enterDegraded(
      cfg,
      next,
      audit,
      effects,
      now,
      'RECOVERY_UNKNOWN_ACTUAL',
      null,
      null,
      'recovery',
      next.controller !== 'OFFLINE',
    );
    if (next.stage === 'ALL_RED' && next.controller !== 'OFFLINE' && next.pendingCommand === null) {
      issueStageCommand(
        cfg,
        next,
        audit,
        effects,
        now,
        'ALL_RED',
        next.activePhase,
        null,
        'recovery',
        { allowAllRedProbe: true },
      );
    } else if (next.stage === 'YELLOW' && next.controller !== 'OFFLINE' && next.pendingCommand === null) {
      issueStageCommand(
        cfg,
        next,
        audit,
        effects,
        now,
        'ALL_RED',
        next.activePhase,
        null,
        'recovery',
      );
    }
    audit.unshift(
      makeAudit(next, modeBefore, {
        eventType: 'SYSTEM_RECOVERED',
        refId: null,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: 'recovery',
        result: 'DEGRADED_RECOVERY',
        payload: { previousStage: state.stage, reason: 'RECOVERY_UNKNOWN_ACTUAL' },
      }),
    );
  } else {
    // Re-derive emergency from queued emergency vehicles
    const earliestEmerg = findEarliestEmergency(cfg, queues);
    if (earliestEmerg) {
      next.mode = 'EMERGENCY';
      next.manual = null;
      next.emergency = {
        direction: earliestEmerg.direction,
        since: earliestEmerg.since,
      };
    } else if (next.mode === 'EMERGENCY') {
      next.mode = 'AUTOMATIC';
      next.emergency = null;
    }

    // Expire manual lease if it elapsed during downtime
    if (next.mode === 'MANUAL' && next.manual && now >= next.manual.expiresAt) {
      const expired = next.manual;
      next.manual = null;
      next.mode = 'AUTOMATIC';
      next.stageStartedAt = now;
      next.stageDeadlineAt = now + cfg.timings.maxGreenS * 1000;
      audit.push(
        makeAudit(next, modeBefore, {
          eventType: 'MANUAL_EXPIRED',
          refId: null,
          causeId: null,
          direction: null,
          vehicleType: null,
          actor: expired.operatorId,
          result: 'EXPIRED_DURING_DOWNTIME',
          payload: { operatorId: expired.operatorId, phase: expired.phase },
        }),
      );
    }

    audit.unshift(
      makeAudit(next, modeBefore, {
        eventType: 'SYSTEM_RECOVERED',
        refId: null,
        causeId: null,
        direction: null,
        vehicleType: null,
        actor: 'recovery',
        result: 'RESUMED_GREEN',
        payload: { activePhase: next.activePhase, mode: next.mode },
      }),
    );
  }

  assertSignalsSafe(cfg, next.desired);
  next.version = state.version + 1;
  scheduleNextTimer(cfg, next, queues, now, effects);
  return { state: next, effects, audit };
}
