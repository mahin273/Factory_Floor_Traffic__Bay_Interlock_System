import { useState } from 'react';
import { Menu, User } from 'lucide-react';
import { JunctionSelector } from '@/components/junctions/JunctionSelector';
import { SidebarNavList } from '@/components/layout/AppSidebar';
import { ConnectionIndicator } from '@/components/shared/ConnectionIndicator';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useConnection } from '@/hooks/useConnection';
import { formatClockTime } from '@/lib/time';
import { useAppStore } from '@/store/useAppStore';

export function AppHeader({ title }: { title: string }) {
  const operatorId = useAppStore((s) => s.operatorId);
  const setOperatorId = useAppStore((s) => s.setOperatorId);
  const { lastSyncAt } = useConnection();
  const [draftOp, setDraftOp] = useState(operatorId);
  const [mobileOpen, setMobileOpen] = useState(false);

  const applyOperator = () => {
    setOperatorId(draftOp);
  };

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sidebar/95 px-4 py-2.5 lg:px-6">
      <div className="flex items-center gap-2.5">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="md:hidden" aria-label="Open navigation">
              <Menu className="h-4 w-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-64 bg-sidebar p-3">
            <SheetHeader>
              <SheetTitle>Bay Interlock</SheetTitle>
            </SheetHeader>
            <nav className="mt-3 space-y-1">
              <SidebarNavList onNavigate={() => setMobileOpen(false)} />
            </nav>
          </SheetContent>
        </Sheet>

        <h1 className="text-[20px] font-semibold tracking-tight text-foreground">
          {title}
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <JunctionSelector />
        <ConnectionIndicator />

        <div className="hidden sm:flex items-center gap-1.5 rounded-sm border border-border bg-secondary px-2.5 py-1 text-xs">
          <span className="text-muted-foreground">Last sync</span>
          <span className="font-mono-num text-foreground">
            {formatClockTime(lastSyncAt)}
          </span>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="font-mono-num gap-1.5">
              <User className="h-3.5 w-3.5 text-muted-foreground" />
              <span>{operatorId}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 p-2 space-y-2">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              Operator Identity
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="h-px bg-border" />
            <div className="flex items-center gap-1.5">
              <Input
                value={draftOp}
                onChange={(e) => setDraftOp(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyOperator();
                }}
                placeholder="op-1"
                className="h-7 font-mono-num text-xs"
              />
              <Button size="sm" className="h-7 px-2 text-xs" onClick={applyOperator}>
                Set
              </Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
