'use client';

import Strands from '@/src/components/reactbits/Strands';
import { useDesktop } from '@/src/hooks/use-desktop';

/** Teal ramp for React Bits Strands, so the orb keeps the page's one accent. */
const TEAL = ['#0f766e', '#14b8a6', '#2dd4bf', '#e7fffb', '#99f6e4', '#2dd4bf', '#115e59'];

/**
 * Flip's voice: a glass orb whose light moves as if it is answering. Tilts toward the cursor.
 * Phones and reduced motion get a static gradient orb instead of the WebGL one.
 */
export function FlipOrb({ className = '' }: { className?: string }) {
  const desktop = useDesktop();
  return (
    <div aria-hidden className={className}>
      {desktop ? (
        <Strands colors={TEAL} listening energy={0.5} glassSize={0.95} intensity={1.1} />
      ) : (
        <div className="mx-auto aspect-square h-full max-w-full rounded-full bg-[radial-gradient(circle_at_35%_30%,#e7fffb_0%,#2dd4bf_28%,#0f766e_62%,transparent_72%)] opacity-80" />
      )}
    </div>
  );
}
