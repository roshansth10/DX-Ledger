import React from 'react';
import { cn } from '@/lib/utils';

export function DxLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5 select-none', className)}>
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="36" height="36" rx="7" fill="#16734D" />
        <path
          d="M8.5 11H13.6C16.7 11 18.6 12.9 18.6 16.5V19.5C18.6 23.1 16.7 25 13.6 25H8.5V11ZM11.5 13.6V22.4H13.4C14.8 22.4 15.6 21.3 15.6 19.3V16.7C15.6 14.7 14.8 13.6 13.4 13.6H11.5Z"
          fill="white"
        />
        <path
          d="M20.3 11H23.6L25.4 15.1L27.2 11H30.4L27.1 17.8L30.6 25H27.3L25.4 20.6L23.5 25H20.1L23.7 17.8L20.3 11Z"
          fill="white"
        />
      </svg>
      {!compact && (
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-[16px] font-bold tracking-[-0.02em] text-[var(--dx-navy)]">
            Ledger
          </span>
          <span className="text-[10px] font-medium text-[var(--dx-text-secondary)] truncate">
            by DX Creative Studio
          </span>
        </div>
      )}
    </div>
  );
}
