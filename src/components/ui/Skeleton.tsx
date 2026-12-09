import React from 'react';
import { cn } from '@/src/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-slate-200/75 dark:bg-zinc-800/80',
        className
      )}
    />
  );
}
