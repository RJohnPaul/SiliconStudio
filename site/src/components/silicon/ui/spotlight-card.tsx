'use client';

import { cn } from '@/src/utils/cn';
import { type MouseEvent, type ReactNode, useRef } from 'react';

/**
 * A card with a soft light that follows the pointer. Adapted from React Bits' SpotlightCard (MIT); the
 * position is written to CSS variables, so moving the pointer never re-renders React.
 */
export function SpotlightCard({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const r = el.getBoundingClientRect();
    el.style.setProperty('--x', `${e.clientX - r.left}px`);
    el.style.setProperty('--y', `${e.clientY - r.top}px`);
  };
  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      className={cn(
        'group/spot relative overflow-hidden',
        'before:pointer-events-none before:absolute before:inset-0 before:opacity-0 before:transition-opacity before:duration-500 hover:before:opacity-100',
        'before:bg-[radial-gradient(360px_circle_at_var(--x)_var(--y),rgb(45_212_191/0.12),transparent_70%)]',
        className
      )}
    >
      {children}
    </div>
  );
}
