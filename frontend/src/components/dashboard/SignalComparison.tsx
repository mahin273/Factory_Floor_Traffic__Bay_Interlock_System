import { SignalBadge } from '@/components/shared/StatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getConfiguredDirections } from '@/lib/format';
import { JunctionConfig, JunctionSnapshot, SignalView } from '@/types/api';

export function SignalComparison({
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
        <CardTitle>Signal Comparison (Desired vs Actual)</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Direction</TableHead>
              <TableHead>Desired</TableHead>
              <TableHead>Actual</TableHead>
              <TableHead className="text-right">Sync</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {directions.map((dir) => {
              const desired: SignalView = snapshot.desired_signals[dir] ?? 'UNKNOWN';
              const actual: SignalView =
                snapshot.actual_signals === null
                  ? 'UNKNOWN'
                  : (snapshot.actual_signals[dir] ?? 'UNKNOWN');

              const isUnknown = actual === 'UNKNOWN';
              const inSync = !isUnknown && desired === actual;

              return (
                <TableRow key={dir}>
                  <TableCell className="font-mono-num font-medium">{dir}</TableCell>
                  <TableCell>
                    <SignalBadge signal={desired} />
                  </TableCell>
                  <TableCell>
                    <SignalBadge signal={actual} />
                  </TableCell>
                  <TableCell className="text-right font-mono-num text-xs">
                    {isUnknown ? (
                      <span className="text-muted-foreground">UNKNOWN</span>
                    ) : inSync ? (
                      <span className="text-[#35B879]">IN SYNC</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[#E5B34B] font-semibold">
                        <span className="h-2 w-2 rounded-xs bg-[#E5B34B]" />
                        MISMATCH
                      </span>
                    )}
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
