import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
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
import { CommandLifecycleStatus, useAppStore } from '@/store/useAppStore';

const STATUS_CLASS: Record<CommandLifecycleStatus, string> = {
  SUBMITTING: 'border-[#5799D0]/45 bg-[#5799D0]/15 text-[#5799D0]',
  ACCEPTED: 'border-[#D6A84B]/45 bg-[#D6A84B]/15 text-[#D6A84B]',
  CONTROLLER_ACK_RECEIVED: 'border-[#35B879]/45 bg-[#35B879]/15 text-[#35B879]',
  REJECTED: 'border-[#E05252]/45 bg-[#E05252]/15 text-[#E05252]',
  ACK_TIMEOUT: 'border-[#D68B42]/45 bg-[#D68B42]/15 text-[#D68B42]',
};

const STATUS_LABEL: Record<CommandLifecycleStatus, string> = {
  SUBMITTING: 'SUBMITTING',
  ACCEPTED: 'ACCEPTED (202)',
  CONTROLLER_ACK_RECEIVED: 'CONTROLLER ACK RECEIVED',
  REJECTED: 'REJECTED',
  ACK_TIMEOUT: 'ACK TIMEOUT',
};

export function CommandTracker() {
  const tracked = useAppStore((s) => s.trackedCommands);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Command Lifecycle Tracker</CardTitle>
        <span className="font-mono-num text-[11px] text-muted-foreground">
          Last {tracked.length} submissions
        </span>
      </CardHeader>
      <CardContent className="p-0">
        {tracked.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No commands submitted yet"
              description="Submitted commands, telemetry events, and controller ACKs appear here with live status updates."
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>ID</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Lifecycle</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tracked.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono-num text-xs text-muted-foreground whitespace-nowrap">
                    {formatTimestamp(c.updatedAt)}
                  </TableCell>
                  <TableCell className="font-mono-num text-xs max-w-[140px] truncate">
                    {c.id}
                  </TableCell>
                  <TableCell className="text-xs font-medium">{c.label}</TableCell>
                  <TableCell>
                    <Badge className={STATUS_CLASS[c.status]}>
                      {STATUS_LABEL[c.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {c.message}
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
