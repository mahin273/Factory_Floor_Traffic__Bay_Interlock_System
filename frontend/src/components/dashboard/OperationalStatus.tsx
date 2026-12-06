import {
  ControllerBadge,
  ModeBadge,
  StageBadge,
} from '@/components/shared/StatusBadge';
import { Separator } from '@/components/ui/separator';
import { formatClockTime } from '@/lib/time';
import { JunctionSnapshot } from '@/types/api';

export function OperationalStatus({ snapshot }: { snapshot: JunctionSnapshot }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Junction
          </span>
          <div className="font-mono-num text-sm font-semibold text-foreground">
            {snapshot.id} · {snapshot.name}
          </div>
        </div>

        <Separator orientation="vertical" className="h-7" />

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Mode</span>
          <ModeBadge mode={snapshot.mode} />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Stage</span>
          <StageBadge stage={snapshot.stage} />
          {!snapshot.stage_confirmed && (
            <span className="font-mono-num text-[11px] text-[#E5B34B]">
              awaiting controller ACK
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Controller</span>
          <ControllerBadge status={snapshot.controller} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs font-mono-num">
        <div>
          <span className="text-muted-foreground">Priority phase: </span>
          <span className="font-semibold text-primary">
            {snapshot.active_phase}
          </span>
          {snapshot.target_phase && (
            <span className="text-muted-foreground">
              {' '}→ <span className="text-foreground">{snapshot.target_phase}</span>
            </span>
          )}
        </div>
        <div className="text-muted-foreground">
          Updated {formatClockTime(snapshot.server_time)}
        </div>
      </div>
    </div>
  );
}
