import {
  Activity,
  GitFork,
  HeartPulse,
  History,
  LayoutDashboard,
  SlidersHorizontal,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { ConnectionIndicator } from '@/components/shared/ConnectionIndicator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

export const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/monitor', label: 'Junction Monitor', icon: Activity },
  { to: '/controls', label: 'Operator Controls', icon: SlidersHorizontal },
  { to: '/history', label: 'Event History', icon: History },
  { to: '/junctions', label: 'Junction Management', icon: GitFork },
  { to: '/health', label: 'System Health', icon: HeartPulse },
];

export function SidebarNavList({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] font-medium transition-colors border-l-2',
              isActive
                ? 'border-primary bg-accent text-foreground'
                : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground',
              collapsed && 'justify-center px-2',
            )
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span className={cn(collapsed ? 'hidden lg:inline' : 'inline')}>
            {label}
          </span>
        </NavLink>
      ))}
    </>
  );
}

export function AppSidebar() {
  return (
    <Sidebar className="hidden md:flex md:w-14 lg:w-56 shrink-0 h-screen sticky top-0">
      <SidebarHeader className="px-3 lg:px-4">
        <div className="flex items-center justify-center lg:justify-between">
          <div className="hidden lg:block">
            <div className="text-sm font-semibold tracking-tight text-foreground">
              Bay Interlock
            </div>
            <div className="font-mono-num text-[11px] text-muted-foreground">
              FLT-INTERLOCK · SYS-01
            </div>
          </div>
          <span className="font-mono-num text-xs font-bold text-primary lg:hidden">
            BI
          </span>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarNavList />
      </SidebarContent>

      <SidebarFooter className="px-2 lg:px-4 space-y-2">
        <div className="hidden lg:block">
          <ConnectionIndicator />
        </div>
        <div className="flex justify-center lg:hidden">
          <ConnectionIndicator compact />
        </div>
        <div className="hidden lg:flex items-center justify-between text-[11px] font-mono-num text-muted-foreground">
          <span>Console</span>
          <span>v0.1.0</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
