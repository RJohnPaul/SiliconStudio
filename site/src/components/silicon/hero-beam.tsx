'use client';

import LaserFlow from '@/src/components/reactbits/LaserFlow';
import { useDesktop } from '@/src/hooks/use-desktop';
import { type CSSProperties, type ReactNode, useRef } from 'react';

/** Soft sides and bottom, so the full-width canvas never shows an edge; the top is the page top, under the nav. */
const EDGE_FADE: CSSProperties = {
  maskImage:
    'linear-gradient(to bottom, #000 calc(100% - 220px), transparent), linear-gradient(to right, transparent, #000 6%, #000 94%, transparent)',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
};

/**
 * React Bits LaserFlow, as in its demo: a beam falls from the top of the page, right of the left-aligned headline,
 * lands near the screenshot's right corner and pours over it. The layer spans the viewport width and starts at the
 * top of the hero (the section clips it). Desktop only: no WebGL on phones or with reduced motion.
 */
export function HeroBeam({ children }: { children: ReactNode }) {
  const surface = useRef<HTMLElement>(null);
  const desktop = useDesktop();
  return (
    <div className="relative">
      {desktop && (
        <div
          aria-hidden
          className="pointer-events-none absolute -top-[620px] bottom-[42%] left-1/2 w-screen -translate-x-1/2"
          style={EDGE_FADE}
        >
          <LaserFlow
            surfaceRef={surface}
            beamPosition={0.7}
            color="#2dd4bf"
            intensity={1.5}
            flare={1.4}
            spread={1.4}
            spill={1}
            fog={0.22}
            dust={1.4}
            dpr={1.5}
            revealImage="/images/silicon/timing.png"
            revealRadius={200}
            revealOpacity={0.35}
          />
        </div>
      )}
      <figure
        ref={surface}
        className="relative mx-auto max-w-[1180px] overflow-hidden rounded-[18px] bg-[#0b0b0d] shadow-[0_40px_120px_-40px_rgb(45_212_191/0.35)] ring-1 ring-white/10"
      >
        {children}
      </figure>
    </div>
  );
}
