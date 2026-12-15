import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function Alert({ className, variant = 'default', ...props }: ComponentProps<'div'> & { variant?: 'default' | 'destructive' }) {
  return <div role="alert" data-slot="alert" className={cn('flex flex-col gap-1 rounded-md border p-3 text-sm',
    variant === 'destructive' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-border bg-card text-card-foreground', className)} {...props} />;
}

function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={cn('font-medium', className)} {...props} />;
}

function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={cn('text-xs leading-relaxed', className)} {...props} />;
}

export { Alert, AlertTitle, AlertDescription };
