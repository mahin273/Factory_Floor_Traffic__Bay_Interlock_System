import { Badge } from '@/components/ui/badge';
import { useConnection } from '@/hooks/useConnection';
import { cn } from '@/lib/utils';

const CONN_STYLES = {
  LIVE: {
    label: 'LIVE',
    dot: 'bg-[#35B879]',
    badge: 'border-[#35B879]/45 bg-[#35B879]/15 text-[#35B879]',
  },
  POLLING: {
    label: 'POLLING',
    dot: 'bg-[#E5B34B]',
    badge: 'border-[#E5B34B]/45 bg-[#E5B34B]/15 text-[#E5B34B]',
  },
  RECONNECTING: {
    label: 'RECONNECTING',
    dot: 'bg-[#D68B42]',
    badge: 'border-[#D68B42]/45 bg-[#D68B42]/15 text-[#D68B42]',
  },
  OFFLINE: {
    label: 'OFFLINE',
    dot: 'bg-[#E05252]',
    badge: 'border-[#E05252]/45 bg-[#E05252]/15 text-[#E05252]',
  },
};

export function ConnectionIndicator({ compact = false }: { compact?: boolean }) {
  const { connection, isStale } = useConnection();
  const cfg = CONN_STYLES[connection];

  return (
    <div className="flex items-center gap-1.5">
      <Badge className={cn('gap-1.5 font-mono-num', cfg.badge)}>
        <span className={cn('h-1.5 w-1.5 rounded-full', cfg.dot)} />
        {!compact && <span>{cfg.label}</span>}
      </Badge>
      {isStale && !compact && (
        <Badge className="border-[#E5B34B]/50 bg-[#E5B34B]/15 text-[#E5B34B] font-mono-num">
          STALE
        </Badge>
      )}
    </div>
  );
}
