import { create } from 'zustand';
import {
  AuditRecord,
  JunctionConfig,
  JunctionSnapshot,
} from '@/types/api';

export type ConnectionState = 'LIVE' | 'POLLING' | 'RECONNECTING' | 'OFFLINE';

export type CommandLifecycleStatus =
  | 'SUBMITTING'
  | 'ACCEPTED'
  | 'CONTROLLER_ACK_RECEIVED'
  | 'REJECTED'
  | 'ACK_TIMEOUT';

export interface TrackedCommand {
  id: string;
  junctionId: string;
  label: string;
  kind: 'TELEMETRY' | 'COMMAND' | 'CONTROLLER';
  status: CommandLifecycleStatus;
  httpStatus?: number;
  code?: string;
  message: string;
  createdAt: number;
  updatedAt: number;
}

const OPERATOR_STORAGE_KEY = 'bay_interlock_operator_id';
const JUNCTION_STORAGE_KEY = 'bay_interlock_selected_junction';

function readLocalStorage(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeLocalStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / SSR errors
  }
}

interface AppState {
  selectedJunctionId: string | null;
  operatorId: string;
  snapshots: Record<string, JunctionSnapshot>;
  configs: Record<string, JunctionConfig>;
  connection: ConnectionState;
  lastSyncAt: number | null;
  serverOffsetMs: number;
  recentAuditByJunction: Record<string, AuditRecord[]>;
  pendingHistoryNewCount: Record<string, number>;
  trackedCommands: TrackedCommand[];
  autoClearOnGreen: boolean;

  setSelectedJunctionId: (id: string) => void;
  setOperatorId: (id: string) => void;
  setAutoClearOnGreen: (enabled: boolean) => void;
  setConnection: (connection: ConnectionState) => void;
  markHeartbeat: (serverTime?: number) => void;
  upsertJunctionDetail: (config: JunctionConfig, snapshot: JunctionSnapshot) => void;
  applyStreamSnapshot: (snapshot: JunctionSnapshot) => void;
  pushAuditEvent: (record: AuditRecord) => void;
  setInitialAuditEvents: (junctionId: string, records: AuditRecord[]) => void;
  clearPendingHistoryCount: (junctionId: string) => void;
  addTrackedCommand: (cmd: TrackedCommand) => void;
  updateTrackedCommand: (id: string, patch: Partial<TrackedCommand>) => void;
}

export const useAppStore = create<AppState>((set) => ({
  selectedJunctionId:
    typeof window !== 'undefined'
      ? readLocalStorage(JUNCTION_STORAGE_KEY, '') || null
      : null,
  operatorId:
    typeof window !== 'undefined'
      ? readLocalStorage(OPERATOR_STORAGE_KEY, 'op-1')
      : 'op-1',
  snapshots: {},
  configs: {},
  connection: 'RECONNECTING',
  lastSyncAt: null,
  serverOffsetMs: 0,
  recentAuditByJunction: {},
  pendingHistoryNewCount: {},
  trackedCommands: [],
  autoClearOnGreen: false,

  setSelectedJunctionId: (id) => {
    writeLocalStorage(JUNCTION_STORAGE_KEY, id);
    set({ selectedJunctionId: id });
  },

  setOperatorId: (id) => {
    const trimmed = id.trim() || 'op-1';
    writeLocalStorage(OPERATOR_STORAGE_KEY, trimmed);
    set({ operatorId: trimmed });
  },

  setAutoClearOnGreen: (enabled) => set({ autoClearOnGreen: enabled }),

  setConnection: (connection) => set({ connection }),

  markHeartbeat: (serverTime) => {
    const now = Date.now();
    set((s) => ({
      lastSyncAt: now,
      serverOffsetMs:
        serverTime !== undefined ? serverTime - now : s.serverOffsetMs,
    }));
  },

  upsertJunctionDetail: (config, snapshot) => {
    const now = Date.now();
    set((s) => ({
      configs: { ...s.configs, [config.id]: config },
      snapshots: { ...s.snapshots, [snapshot.id]: snapshot },
      lastSyncAt: now,
      serverOffsetMs: snapshot.server_time - now,
    }));
  },

  applyStreamSnapshot: (snapshot) => {
    const now = Date.now();
    set((s) => {
      const existing = s.snapshots[snapshot.id];
      if (existing && snapshot.version < existing.version) {
        return s;
      }
      return {
        snapshots: { ...s.snapshots, [snapshot.id]: snapshot },
        lastSyncAt: now,
        serverOffsetMs: snapshot.server_time - now,
      };
    });
  },

  pushAuditEvent: (record) => {
    set((s) => {
      const list = s.recentAuditByJunction[record.junction_id] ?? [];
      if (list.some((item) => item.id === record.id)) {
        return s;
      }
      const nextList = [record, ...list].slice(0, 10);

      // Update tracked commands when controller ACK or ACK_TIMEOUT arrives
      let nextTracked = s.trackedCommands;
      if (record.event_type === 'CONTROLLER_ACK' && record.cause_id) {
        const actualSignals =
          record.payload && 'actual' in record.payload
            ? JSON.stringify(record.payload.actual)
            : '';
        nextTracked = s.trackedCommands.map((cmd) =>
          cmd.id === record.cause_id
            ? {
                ...cmd,
                status: 'CONTROLLER_ACK_RECEIVED',
                message: `Controller acknowledged; reported actual state = ${actualSignals || record.result}`,
                updatedAt: Date.now(),
              }
            : cmd,
        );
      } else if (record.event_type === 'ACK_TIMEOUT' && record.cause_id) {
        nextTracked = s.trackedCommands.map((cmd) =>
          cmd.id === record.cause_id
            ? {
                ...cmd,
                status: 'ACK_TIMEOUT',
                code: 'ACK_TIMEOUT',
                message: 'ACK TIMEOUT (junction entered DEGRADED)',
                updatedAt: Date.now(),
              }
            : cmd,
        );
      }

      return {
        recentAuditByJunction: {
          ...s.recentAuditByJunction,
          [record.junction_id]: nextList,
        },
        pendingHistoryNewCount: {
          ...s.pendingHistoryNewCount,
          [record.junction_id]:
            (s.pendingHistoryNewCount[record.junction_id] ?? 0) + 1,
        },
        trackedCommands: nextTracked,
      };
    });
  },

  setInitialAuditEvents: (junctionId, records) =>
    set((s) => ({
      recentAuditByJunction: {
        ...s.recentAuditByJunction,
        [junctionId]: records.slice(0, 10),
      },
    })),

  clearPendingHistoryCount: (junctionId) =>
    set((s) => ({
      pendingHistoryNewCount: {
        ...s.pendingHistoryNewCount,
        [junctionId]: 0,
      },
    })),

  addTrackedCommand: (cmd) =>
    set((s) => ({
      trackedCommands: [cmd, ...s.trackedCommands].slice(0, 10),
    })),

  updateTrackedCommand: (id, patch) =>
    set((s) => ({
      trackedCommands: s.trackedCommands.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c,
      ),
    })),
}));
