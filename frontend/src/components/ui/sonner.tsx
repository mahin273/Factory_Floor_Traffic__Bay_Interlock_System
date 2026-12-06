import { Toaster as SonnerToaster } from 'sonner';

export function Toaster() {
  return (
    <SonnerToaster
      theme="dark"
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast: 'bg-card border border-border text-foreground text-xs',
          description: 'text-muted-foreground',
        },
      }}
    />
  );
}
