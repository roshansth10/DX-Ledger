import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-[6px] border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral:
          'border-[var(--dx-border)] bg-[var(--dx-surface-muted)] text-[var(--dx-text-secondary)]',
        success:
          'border-[#bfe3d0] bg-[var(--dx-brand-soft)] text-[var(--dx-brand)] dark:border-[#245940]',
        warning:
          'border-[var(--dx-warn-border)] bg-[var(--dx-warn-soft)] text-[var(--dx-warn)]',
        danger:
          'border-[var(--dx-danger-border)] bg-[var(--dx-danger-soft)] text-[var(--dx-danger)]',
        info:
          'border-[var(--dx-info-border)] bg-[var(--dx-info-soft)] text-[var(--dx-info)]',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
