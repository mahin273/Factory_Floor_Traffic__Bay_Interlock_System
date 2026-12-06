import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatVehicleType, getConfiguredDirections } from '@/lib/format';
import { computeWaitSeconds, formatDurationSeconds } from '@/lib/time';
import { JunctionConfig, JunctionSnapshot } from '@/types/api';

export function QueueSummary({
  config,
  snapshot,
}: {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}) {
  const directions = getConfiguredDirections(config);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Approach Queues</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Direction</TableHead>
              <TableHead className="text-right">Queue</TableHead>
              <TableHead>Highest Priority</TableHead>
              <TableHead className="text-right">Oldest Wait</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {directions.map((dir) => {
              const q = snapshot.queues[dir];
              const waitS = q
                ? computeWaitSeconds(q.oldest_arrived_at, snapshot.server_time)
                : null;
              return (
                <TableRow key={dir}>
                  <TableCell className="font-mono-num font-medium">{dir}</TableCell>
                  <TableCell className="text-right font-mono-num">
                    {q ? q.total : '—'}
                  </TableCell>
                  <TableCell className="font-mono-num text-xs">
                    {q ? formatVehicleType(q.highest_priority) : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono-num text-xs text-muted-foreground">
                    {waitS !== null ? formatDurationSeconds(waitS) : '—'}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
