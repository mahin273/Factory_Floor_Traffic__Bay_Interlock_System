import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { ConnectionIndicator } from '@/components/shared/ConnectionIndicator';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { ControllerBadge, ModeBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConnection } from '@/hooks/useConnection';
import { formatClockTime, formatDurationSeconds } from '@/lib/time';
import { fetchHealth } from '@/services/health';

export function HealthPage() {
  const { connection, isStale, lastSyncAt } = useConnection();
  const query = useQuery({
    queryKey: ['system-health'],
    queryFn: fetchHealth,
    refetchInterval: 5000,
  });

  const data = query.data;

  return (
    <PageContainer title="System Health">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-xs">
            <span className="text-muted-foreground">Client Stream:</span>
            <ConnectionIndicator />
            <span className="font-mono-num text-muted-foreground">
              Last sync {formatClockTime(lastSyncAt)} · Stale: {isStale ? 'YES' : 'NO'} ({connection})
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        {query.error ? (
          <ErrorAlert
            title="Health endpoint unreachable"
            message={
              query.error instanceof Error ? query.error.message : 'Unable to fetch /health'
            }
            onRetry={() => void query.refetch()}
          />
        ) : query.isLoading || !data ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Backend Diagnostics</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableBody>
                    <TableRow>
                      <TableCell className="text-muted-foreground">API Status</TableCell>
                      <TableCell>
                        <Badge
                          className={
                            data.status === 'ok'
                              ? 'border-[#35B879]/45 bg-[#35B879]/15 text-[#35B879]'
                              : 'border-[#E05252]/45 bg-[#E05252]/15 text-[#E05252]'
                          }
                        >
                          {data.status.toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">Version</TableCell>
                      <TableCell className="font-mono-num">{data.version}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="text-muted-foreground">PostgreSQL</TableCell>
                      <TableCell className="font-mono-num">
                        {data.db.ok ? 'OK' : 'DOWN'} ({data.db.latency_ms} ms)
                      </TableCell>
                      <TableCell className="text-muted-foreground">Uptime</TableCell>
                      <TableCell className="font-mono-num">
                        {formatDurationSeconds(data.uptime_s)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="text-muted-foreground">SSE Clients</TableCell>
                      <TableCell className="font-mono-num">{data.sse_clients}</TableCell>
                      <TableCell className="text-muted-foreground">Server Time</TableCell>
                      <TableCell className="font-mono-num">
                        {formatClockTime(data.time)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Registered Junction Actors</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Junction ID</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Controller</TableHead>
                      <TableHead className="text-right">Last Tick</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.junctions.map((j) => (
                      <TableRow key={j.id}>
                        <TableCell className="font-mono-num font-semibold">{j.id}</TableCell>
                        <TableCell>
                          <ModeBadge mode={j.mode} />
                        </TableCell>
                        <TableCell>
                          <ControllerBadge status={j.controller} />
                        </TableCell>
                        <TableCell className="text-right font-mono-num text-xs text-muted-foreground">
                          {j.last_tick_at ? formatClockTime(j.last_tick_at) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </PageContainer>
  );
}
