import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dx-brand)] focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--dx-brand)] text-white hover:bg-[var(--dx-brand-hover)] border border-transparent',
        outline:
          'border border-[var(--dx-border)] bg-[var(--dx-surface)] text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]',
        outlineBrand:
          'border border-[var(--dx-brand)] bg-[var(--dx-surface)] text-[var(--dx-brand)] hover:bg-[var(--dx-brand-soft)]',
        ghost:
          'text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] border border-transparent',
        danger:
          'bg-[var(--dx-danger)] text-white hover:opacity-90 border border-transparent',
        link: 'text-[var(--dx-brand)] hover:underline p-0 h-auto',
      },
      size: {
        sm: 'h-8 px-2.5 text-[12px]',
        md: 'h-9 px-3.5',
        lg: 'h-10 px-4 text-[14px]',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
