import { EmptyState } from '@/components/shared/EmptyState';
import { ModeBadge } from '@/components/shared/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatTimestamp } from '@/lib/time';
import { useAppStore } from '@/store/useAppStore';
import { AuditRecord } from '@/types/api';

const EMPTY_AUDIT: AuditRecord[] = [];

export function RecentEvents({ junctionId }: { junctionId: string }) {
  const events = useAppStore((s) => s.recentAuditByJunction[junctionId] ?? EMPTY_AUDIT);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Recent Audit Events</CardTitle>
        <span className="font-mono-num text-[11px] text-muted-foreground">
          Last {events.length} events
        </span>
      </CardHeader>
      <CardContent className="p-0">
        {events.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No audit events yet"
              description="Vehicle arrivals, phase transitions, and controller ACKs will stream here in real time."
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Event Type</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Ref ID</TableHead>
                <TableHead className="text-right">Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((ev) => (
                <TableRow key={ev.id}>
                  <TableCell className="font-mono-num text-xs text-muted-foreground whitespace-nowrap">
                    {formatTimestamp(ev.ts)}
                  </TableCell>
                  <TableCell className="font-mono-num text-xs font-medium">
                    {ev.event_type}
                  </TableCell>
                  <TableCell className="font-mono-num text-xs">
                    {ev.direction ?? '—'}
                  </TableCell>
                  <TableCell>
                    {ev.mode_after ? <ModeBadge mode={ev.mode_after} /> : '—'}
                  </TableCell>
                  <TableCell className="font-mono-num text-xs text-muted-foreground max-w-[180px] truncate">
                    {ev.ref_id ?? '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono-num text-xs">
                    {ev.result}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
