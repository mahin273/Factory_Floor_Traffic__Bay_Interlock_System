import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { ControllerBadge, ModeBadge, StageBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatPhasesSummary } from '@/lib/format';
import { useAppStore } from '@/store/useAppStore';
import { JunctionSummary } from '@/types/api';

export function JunctionTable({ junctions }: { junctions: JunctionSummary[] }) {
  const selectedId = useAppStore((s) => s.selectedJunctionId);
  const setSelectedJunctionId = useAppStore((s) => s.setSelectedJunctionId);
  const [inspecting, setInspecting] = useState<JunctionSummary | null>(null);

  return (
    <>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Phases</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Controller</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {junctions.map((j) => {
                const isSelected = j.id === selectedId;
                return (
                  <TableRow key={j.id}>
                    <TableCell className="font-mono-num font-semibold">
                      {j.id}
                      {isSelected && (
                        <span className="ml-2 text-[10px] text-primary uppercase">
                          selected
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-medium">{j.name}</TableCell>
                    <TableCell className="font-mono-num text-xs text-muted-foreground">
                      {formatPhasesSummary(j.phases)}
                    </TableCell>
                    <TableCell>
                      <ModeBadge mode={j.mode} />
                    </TableCell>
                    <TableCell>
                      <StageBadge stage={j.stage} />
                    </TableCell>
                    <TableCell>
                      <ControllerBadge status={j.controller} />
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`Actions for ${j.id}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setSelectedJunctionId(j.id)}>
                            Select junction
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setInspecting(j)}>
                            View config
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={inspecting !== null} onOpenChange={(o) => !o && setInspecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Configuration — {inspecting?.id} ({inspecting?.name})
            </DialogTitle>
            <DialogDescription>
              Configured phases and safety floor timings.
            </DialogDescription>
          </DialogHeader>
          {inspecting && (
            <pre className="rounded-md border border-border bg-background p-3 font-mono-num text-xs overflow-auto max-h-80">
              {JSON.stringify(
                { phases: inspecting.phases, timings: inspecting.timings },
                null,
                2,
              )}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
