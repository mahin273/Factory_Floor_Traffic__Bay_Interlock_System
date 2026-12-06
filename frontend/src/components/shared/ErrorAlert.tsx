import { AlertTriangle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function ErrorAlert({
  title,
  code,
  message,
  onRetry,
  variant = 'destructive',
}: {
  title: string;
  code?: string;
  message: string;
  onRetry?: () => void;
  variant?: 'destructive' | 'warning';
}) {
  return (
    <Alert variant={variant} className="justify-between">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-current" />
        <div>
          <AlertTitle className="flex items-center gap-2">
            <span>{title}</span>
            {code && (
              <span className="font-mono-num rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
                {code}
              </span>
            )}
          </AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </div>
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </Alert>
  );
}
