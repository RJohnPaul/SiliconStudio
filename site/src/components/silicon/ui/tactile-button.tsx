import { cn } from '@/src/utils/cn';
import type { ComponentPropsWithoutRef } from 'react';

type Tone = 'accent' | 'graphite';

const tones: Record<Tone, string> = {
  accent:
    '[--t-base:#0f6f63] [--t-face:#2dd4bf] [--t-hi:rgb(255_255_255/0.45)] [--t-text:#062a26]',
  graphite:
    '[--t-base:#0b0d12] [--t-face:#262a35] [--t-hi:rgb(255_255_255/0.14)] [--t-text:rgb(255_255_255/0.9)]',
};

interface TactileLinkProps extends ComponentPropsWithoutRef<'a'> {
  tone?: Tone;
  size?: 'sm' | 'md';
}

/**
 * A physical button: a darker base sits a few pixels below the face. Hover lifts the face, press pushes it
 * down onto the base. Same layering idea as dqnamo's Tactile Button lab study, written from scratch here.
 */
export function TactileLink({ tone = 'accent', size = 'md', className, children, ...rest }: TactileLinkProps) {
  return (
    <a
      {...rest}
      className={cn(
        'group/tactile relative inline-grid shrink-0 cursor-pointer pb-[var(--t-depth)] select-none [--t-depth:4px]',
        'focus-visible:outline-accent rounded-full focus-visible:outline-2 focus-visible:outline-offset-4',
        tones[tone],
        className
      )}
    >
      <span
        aria-hidden
        className="absolute inset-x-0 top-[var(--t-depth)] bottom-0 rounded-full bg-[var(--t-base)]"
      />
      <span
        className={cn(
          'font-manrope relative flex items-center justify-center gap-2 rounded-full bg-[var(--t-face)] font-semibold whitespace-nowrap text-[var(--t-text)]',
          'shadow-[inset_0_1px_0_var(--t-hi)] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
          '[@media(hover:hover)]:group-hover/tactile:-translate-y-px group-active/tactile:translate-y-[var(--t-depth)]',
          size === 'md' ? 'text-tagline-2 h-12 px-6' : 'text-tagline-3 h-9 px-4'
        )}
      >
        {children}
      </span>
    </a>
  );
}
