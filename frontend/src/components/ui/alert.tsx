import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const alertVariants = cva(
  'relative w-full rounded-md border px-3.5 py-2.5 text-[13px] flex items-start gap-2.5',
  {
    variants: {
      variant: {
        default: 'border-border bg-secondary text-foreground',
        warning: 'border-[var(--status-caution)]/50 bg-[var(--status-caution)]/10 text-foreground',
        destructive: 'border-destructive/60 bg-destructive/15 text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export function Alert({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

export function AlertTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h5 className={cn('font-semibold leading-tight text-[13px]', className)} {...props} />;
}

export function AlertDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <div className={cn('text-xs text-muted-foreground mt-0.5', className)} {...props} />;
}
