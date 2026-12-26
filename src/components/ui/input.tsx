import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-9 w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-3 py-1.5 text-[13px] text-[var(--dx-navy)] placeholder:text-[var(--dx-text-muted)] transition-colors focus-visible:outline-none focus-visible:border-[var(--dx-brand)] focus-visible:ring-1 focus-visible:ring-[var(--dx-brand)] disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn('text-[12px] font-medium text-[var(--dx-text-secondary)]', className)}
    {...props}
  />
));
Label.displayName = 'Label';

export const SelectNative = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-9 w-full rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-2.5 py-1.5 text-[13px] text-[var(--dx-navy)] focus-visible:outline-none focus-visible:border-[var(--dx-brand)] focus-visible:ring-1 focus-visible:ring-[var(--dx-brand)] disabled:cursor-not-allowed disabled:opacity-60',
      className,
    )}
    {...props}
  />
));
SelectNative.displayName = 'SelectNative';
