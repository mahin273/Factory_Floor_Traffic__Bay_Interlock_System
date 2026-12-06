import { ArrowDownUp, Filter, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Direction, Mode } from '@/types/api';

const AUDIT_EVENT_TYPES = [
  'TELEMETRY_ACCEPTED',
  'TELEMETRY_DUPLICATE',
  'STAGE_CHANGED',
  'MODE_CHANGED',
  'COMMAND_ACCEPTED',
  'COMMAND_REJECTED',
  'MANUAL_PREEMPTED',
  'MANUAL_EXPIRED',
  'CONTROLLER_COMMAND_SENT',
  'CONTROLLER_ACK',
  'CONTROLLER_NACK',
  'CONTROLLER_OFFLINE',
  'ACK_TIMEOUT',
  'LATE_ACK',
  'STALE_ACK',
  'DEGRADED_ENTERED',
  'DEGRADED_EXITED',
  'SYSTEM_RECOVERED',
  'JUNCTION_CREATED',
];

export function AuditFilters({
  selectedTypes,
  onTypesChange,
  direction,
  onDirectionChange,
  mode,
  onModeChange,
  searchInput,
  onSearchInputChange,
  order,
  onToggleOrder,
  onReset,
}: {
  selectedTypes: string[];
  onTypesChange: (next: string[]) => void;
  direction: Direction | 'ALL';
  onDirectionChange: (next: Direction | 'ALL') => void;
  mode: Mode | 'ALL';
  onModeChange: (next: Mode | 'ALL') => void;
  searchInput: string;
  onSearchInputChange: (next: string) => void;
  order: 'asc' | 'desc';
  onToggleOrder: () => void;
  onReset: () => void;
}) {
  const toggleType = (t: string) => {
    if (selectedTypes.includes(t)) {
      onTypesChange(selectedTypes.filter((x) => x !== t));
    } else {
      onTypesChange([...selectedTypes, t]);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-card p-3">
      <Input
        value={searchInput}
        onChange={(e) => onSearchInputChange(e.target.value)}
        placeholder="Search ref / event / command ID prefix…"
        className="w-64 font-mono-num text-xs"
      />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1.5">
            <Filter className="h-3.5 w-3.5" />
            <span>
              Event Types{selectedTypes.length > 0 ? ` (${selectedTypes.length})` : ''}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-72 overflow-y-auto w-60">
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Filter Event Types
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="my-1 h-px bg-border" />
          {AUDIT_EVENT_TYPES.map((t) => (
            <DropdownMenuCheckboxItem
              key={t}
              checked={selectedTypes.includes(t)}
              onCheckedChange={() => toggleType(t)}
              className="font-mono-num text-[11px]"
            >
              {t}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Select
        value={direction}
        onValueChange={(v) => onDirectionChange(v as Direction | 'ALL')}
      >
        <SelectTrigger className="w-36 font-mono-num text-xs">
          <SelectValue placeholder="Direction" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">All Directions</SelectItem>
          <SelectItem value="NORTH">NORTH</SelectItem>
          <SelectItem value="SOUTH">SOUTH</SelectItem>
          <SelectItem value="EAST">EAST</SelectItem>
          <SelectItem value="WEST">WEST</SelectItem>
        </SelectContent>
      </Select>

      <Select value={mode} onValueChange={(v) => onModeChange(v as Mode | 'ALL')}>
        <SelectTrigger className="w-36 font-mono-num text-xs">
          <SelectValue placeholder="Mode" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">All Modes</SelectItem>
          <SelectItem value="AUTOMATIC">AUTOMATIC</SelectItem>
          <SelectItem value="MANUAL">MANUAL</SelectItem>
          <SelectItem value="EMERGENCY">EMERGENCY</SelectItem>
          <SelectItem value="DEGRADED">DEGRADED</SelectItem>
        </SelectContent>
      </Select>

      <Button
        variant="outline"
        size="sm"
        onClick={onToggleOrder}
        className="font-mono-num gap-1.5"
      >
        <ArrowDownUp className="h-3.5 w-3.5" />
        <span>{order === 'desc' ? 'Newest first' : 'Oldest first'}</span>
      </Button>

      <Button variant="ghost" size="sm" onClick={onReset} className="gap-1.5">
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Reset</span>
      </Button>
    </div>
  );
}
