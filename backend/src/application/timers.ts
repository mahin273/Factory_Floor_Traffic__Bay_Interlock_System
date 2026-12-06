import { Clock, systemClock } from '../infra/clock.js';
import { logger } from '../infra/logger.js';

export type TickHandler = (junctionId: string) => Promise<void> | void;

export class TimerRuntime {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private sweepTimer: NodeJS.Timeout | null = null;
  private onTick: TickHandler | null = null;
  private stopped = false;

  constructor(private readonly clock: Clock = systemClock) {}

  start(
    onTick: TickHandler,
    getJunctionIds: () => string[],
    sweepIntervalMs = 1000,
  ): void {
    this.stopped = false;
    this.onTick = onTick;
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
    }
    this.sweepTimer = setInterval(() => {
      if (this.stopped) return;
      for (const id of getJunctionIds()) {
        Promise.resolve(onTick(id)).catch((err) => {
          logger.error({ err, junctionId: id }, 'Timer sweep tick failed');
        });
      }
    }, sweepIntervalMs);
    this.sweepTimer.unref();
  }

  arm(junctionId: string, at: number): void {
    if (this.stopped || !this.onTick) return;
    const prev = this.timers.get(junctionId);
    if (prev) {
      clearTimeout(prev);
      this.timers.delete(junctionId);
    }

    const delayMs = Math.min(2_147_483_647, Math.max(0, at - this.clock.now()));
    const handler = this.onTick;
    const timer = setTimeout(() => {
      this.timers.delete(junctionId);
      if (this.stopped) return;
      Promise.resolve(handler(junctionId)).catch((err) => {
        logger.error({ err, junctionId }, 'Armed timer tick failed');
      });
    }, delayMs);
    timer.unref();
    this.timers.set(junctionId, timer);
  }

  stop(): void {
    this.stopped = true;
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
