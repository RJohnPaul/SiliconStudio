import RevealAnimation from '@/src/components/animation/reveal-animation';
import { cn } from '@/src/utils/cn';
import type { ReactNode } from 'react';

interface SectionHeadingProps {
  /** Small label above the title; use sparingly (one in three sections at most). */
  badge?: string;
  title: ReactNode;
  /** The second half of the title, set in the italic serif. */
  accent?: ReactNode;
  text?: ReactNode;
  align?: 'center' | 'left';
  className?: string;
}

/** The template's section header (badge, Manrope title with an Instrument Serif tail, tagline), on dark. */
export function SectionHeading({ badge, title, accent, text, align = 'center', className }: SectionHeadingProps) {
  return (
    <div className={cn('space-y-4', align === 'center' ? 'text-center' : 'text-left', className)}>
      {badge && (
        <RevealAnimation delay={0.1}>
          <span className="border-accent/25 bg-accent/10 text-tagline-4 text-accent inline-flex rounded-[4px] border px-1.5 py-0.5">
            {badge}
          </span>
        </RevealAnimation>
      )}
      <RevealAnimation delay={0.2}>
        <h2
          className={cn(
            'font-manrope text-manrope-heading-4 md:text-manrope-heading-3 lg:text-manrope-heading-2 font-medium text-white/92',
            align === 'center' && 'mx-auto max-w-[46rem]'
          )}
        >
          {title}
          {accent && (
            <>
              {' '}
              <span className="font-instrument-serif pb-1 leading-[1.1] text-white/50 italic">{accent}</span>
            </>
          )}
        </h2>
      </RevealAnimation>
      {text && (
        <RevealAnimation delay={0.3}>
          <p className={cn('text-tagline-1 text-white/55', align === 'center' ? 'mx-auto max-w-[38rem]' : 'max-w-[34rem]')}>
            {text}
          </p>
        </RevealAnimation>
      )}
    </div>
  );
}
