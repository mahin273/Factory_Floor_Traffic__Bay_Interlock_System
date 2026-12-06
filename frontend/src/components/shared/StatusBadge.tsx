import { Badge } from '@/components/ui/badge';
import {
  getControllerVisual,
  getModeVisual,
  getSignalVisual,
  getStageVisual,
  SignalShape,
} from '@/lib/status';
import { cn } from '@/lib/utils';
import { ControllerStatus, Mode, SignalView, Stage } from '@/types/api';

function ShapeGlyph({ shape, color }: { shape: SignalShape; color: string }) {
  switch (shape) {
    case 'circle':
      return (
        <svg className="h-2.5 w-2.5 shrink-0" viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="6" cy="6" r="4.5" fill={color} />
        </svg>
      );
    case 'triangle':
      return (
        <svg className="h-2.5 w-2.5 shrink-0" viewBox="0 0 12 12" aria-hidden="true">
          <polygon points="6,1.5 11,10.5 1,10.5" fill={color} />
        </svg>
      );
    case 'square':
      return (
        <svg className="h-2.5 w-2.5 shrink-0" viewBox="0 0 12 12" aria-hidden="true">
          <rect x="2" y="2" width="8" height="8" fill={color} />
        </svg>
      );
    case 'diamond':
      return (
        <svg className="h-2.5 w-2.5 shrink-0" viewBox="0 0 12 12" aria-hidden="true">
          <polygon
            points="6,1.5 10.5,6 6,10.5 1.5,6"
            fill="none"
            stroke={color}
            strokeWidth="1.5"
          />
        </svg>
      );
  }
}

export function SignalBadge({
  signal,
  className,
}: {
  signal: SignalView | null | undefined;
  className?: string;
}) {
  const vis = getSignalVisual(signal ?? 'UNKNOWN');
  return (
    <Badge
      className={cn(
        'font-mono-num min-w-[82px] justify-center gap-1.5',
        vis.badgeClass,
        className,
      )}
    >
      <ShapeGlyph shape={vis.shape} color={vis.cssVar} />
      <span>{vis.label}</span>
    </Badge>
  );
}

export function ModeBadge({ mode, className }: { mode: Mode; className?: string }) {
  const vis = getModeVisual(mode);
  return (
    <Badge className={cn('min-w-[92px] justify-center', vis.badgeClass, className)}>
      {vis.label}
    </Badge>
  );
}

export function ControllerBadge({
  status,
  className,
}: {
  status: ControllerStatus;
  className?: string;
}) {
  const vis = getControllerVisual(status);
  return (
    <Badge className={cn('min-w-[76px] justify-center', vis.badgeClass, className)}>
      {vis.label}
    </Badge>
  );
}

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const vis = getStageVisual(stage);
  return (
    <Badge
      className={cn('font-mono-num min-w-[78px] justify-center', vis.badgeClass, className)}
    >
      {vis.label}
    </Badge>
  );
}
