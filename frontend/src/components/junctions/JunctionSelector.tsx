import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useJunctionsList } from '@/hooks/useJunctions';
import { useAppStore } from '@/store/useAppStore';

export function JunctionSelector() {
  const { data: junctions, isLoading } = useJunctionsList();
  const selectedJunctionId = useAppStore((s) => s.selectedJunctionId);
  const setSelectedJunctionId = useAppStore((s) => s.setSelectedJunctionId);

  if (isLoading) {
    return (
      <div className="h-8 w-44 rounded-md border border-border bg-secondary/50 px-3 py-1.5 text-xs text-muted-foreground">
        Loading junctions…
      </div>
    );
  }

  return (
    <Select
      value={selectedJunctionId ?? ''}
      onValueChange={(value) => setSelectedJunctionId(value)}
      disabled={!junctions || junctions.length === 0}
    >
      <SelectTrigger className="w-48 font-mono-num text-xs" aria-label="Select junction">
        <SelectValue placeholder="Select junction" />
      </SelectTrigger>
      <SelectContent>
        {(junctions ?? []).map((j) => (
          <SelectItem key={j.id} value={j.id}>
            <span className="font-mono-num font-semibold">{j.id}</span>
            <span className="ml-2 text-muted-foreground">{j.name}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
