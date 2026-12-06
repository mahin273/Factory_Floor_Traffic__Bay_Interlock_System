import { ControllerCommand, SignalMap } from '../domain/types.js';
import { logger } from './logger.js';

export type ControllerBehavior =
  | 'NORMAL'
  | 'HOLD'
  | 'NACK_NEXT'
  | 'OFFLINE'
  | 'DELAY';

export interface ControllerBehaviorConfig {
  behavior: ControllerBehavior;
  delayMs?: number;
}

export interface ControllerResponse {
  commandId: string;
  status: 'ACK' | 'NACK' | 'OFFLINE';
  actualSignals?: SignalMap;
}

export type ControllerResponseHandler = (
  junctionId: string,
  response: ControllerResponse,
) => Promise<void> | void;

export class ControllerAdapter {
  private readonly behaviors = new Map<string, ControllerBehaviorConfig>();
  private readonly pendingTimers = new Map<string, NodeJS.Timeout>();
  private handler: ControllerResponseHandler | null = null;
  private closed = false;

  onResponse(handler: ControllerResponseHandler): void {
    this.handler = handler;
  }

  setBehavior(
    junctionId: string,
    behavior: ControllerBehavior,
    delayMs?: number,
  ): void {
    this.behaviors.set(junctionId, { behavior, delayMs });
  }

  getBehavior(junctionId: string): ControllerBehaviorConfig {
    return this.behaviors.get(junctionId) ?? { behavior: 'NORMAL' };
  }

  sendCommand(junctionId: string, command: ControllerCommand): void {
    if (this.closed) return;
    const prevTimer = this.pendingTimers.get(junctionId);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.pendingTimers.delete(junctionId);
    }

    const cfg = this.getBehavior(junctionId);
    if (cfg.behavior === 'HOLD') {
      return;
    }

    let delay = 150 + Math.floor(Math.random() * 100);
    let response: ControllerResponse = {
      commandId: command.commandId,
      status: 'ACK',
      actualSignals: command.signals,
    };

    if (cfg.behavior === 'DELAY') {
      delay = Math.max(0, cfg.delayMs ?? 1500);
    } else if (cfg.behavior === 'NACK_NEXT') {
      delay = 50;
      response = { commandId: command.commandId, status: 'NACK' };
      this.behaviors.set(junctionId, { behavior: 'NORMAL' });
    } else if (cfg.behavior === 'OFFLINE') {
      delay = 50;
      response = { commandId: command.commandId, status: 'OFFLINE' };
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(junctionId);
      if (this.closed || !this.handler) return;
      Promise.resolve(this.handler(junctionId, response)).catch((err) => {
        logger.error({ err, junctionId }, 'ControllerAdapter response handler error');
      });
    }, delay);
    timer.unref();
    this.pendingTimers.set(junctionId, timer);
  }

  close(): void {
    this.closed = true;
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }
}
