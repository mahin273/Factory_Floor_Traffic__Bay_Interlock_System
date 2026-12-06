import { Response } from 'express';
import { AuditRow } from './repos/auditRepo.js';

export class SseHub {
  private readonly clients = new Map<string, Set<Response>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  startHeartbeat(intervalMs = 5000): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      const payload = `event: heartbeat\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`;
      for (const set of this.clients.values()) {
        for (const res of set) {
          if (!res.writableEnded) {
            res.write(payload);
          }
        }
      }
    }, intervalMs);
    this.heartbeatTimer.unref();
  }

  subscribe(junctionId: string, res: Response, initialSnapshot?: unknown): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let set = this.clients.get(junctionId);
    if (!set) {
      set = new Set();
      this.clients.set(junctionId, set);
    }
    set.add(res);

    res.write(`event: heartbeat\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`);
    if (initialSnapshot !== undefined) {
      res.write(`event: snapshot\ndata: ${JSON.stringify(initialSnapshot)}\n\n`);
    }

    res.on('close', () => {
      set?.delete(res);
      if (set && set.size === 0) {
        this.clients.delete(junctionId);
      }
    });
  }

  publishSnapshot(junctionId: string, snapshot: unknown): void {
    const set = this.clients.get(junctionId);
    if (!set || set.size === 0) return;
    const msg = `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`;
    for (const res of set) {
      if (!res.writableEnded) {
        res.write(msg);
      }
    }
  }

  publishAudit(junctionId: string, rows: AuditRow[]): void {
    if (rows.length === 0) return;
    const set = this.clients.get(junctionId);
    if (!set || set.size === 0) return;
    for (const row of rows) {
      const msg = `event: audit\ndata: ${JSON.stringify(row)}\n\n`;
      for (const res of set) {
        if (!res.writableEnded) {
          res.write(msg);
        }
      }
    }
  }

  clientCount(): number {
    let count = 0;
    for (const set of this.clients.values()) {
      count += set.size;
    }
    return count;
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const set of this.clients.values()) {
      for (const res of set) {
        if (!res.writableEnded) {
          res.end();
        }
      }
    }
    this.clients.clear();
  }
}
