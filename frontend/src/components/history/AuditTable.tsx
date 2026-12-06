import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { ModeBadge } from '@/components/shared/StatusBadge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatVehicleType } from '@/lib/format';
import { formatTimestamp } from '@/lib/time';
import { AuditRecord } from '@/types/api';

export function AuditTable({
  items,
  isLoading,
  error,
  onRetry,
}: {
  items: AuditRecord[];
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  if (error) {
    return (
      <ErrorAlert
        title="Failed to load audit history"
        message={error.message}
        onRetry={onRetry}
      />
    );
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-4 space-y-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title="No records match the filters"
        description="Adjust the event type, direction, mode, or prefix search query."
      />
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Timestamp</TableHead>
              <TableHead>Event ID</TableHead>
              <TableHead>Event Type</TableHead>
              <TableHead>Junction</TableHead>
              <TableHead>Direction</TableHead>
              <TableHead>Vehicle Type</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead className="text-right">Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-mono-num text-xs text-muted-foreground whitespace-nowrap">
                  {formatTimestamp(row.ts)}
                </TableCell>
                <TableCell className="font-mono-num text-xs max-w-[160px] truncate">
                  {row.ref_id ?? '—'}
                </TableCell>
                <TableCell className="font-mono-num text-xs font-medium">
                  {row.event_type}
                </TableCell>
                <TableCell className="font-mono-num text-xs">
                  {row.junction_id}
                </TableCell>
                <TableCell className="font-mono-num text-xs">
                  {row.direction ?? '—'}
                </TableCell>
                <TableCell className="font-mono-num text-xs">
                  {formatVehicleType(row.vehicle_type)}
                </TableCell>
                <TableCell>
                  {row.mode_after ? <ModeBadge mode={row.mode_after} /> : '—'}
                </TableCell>
                <TableCell className="text-right font-mono-num text-xs">
                  {row.result}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
