'use client';

import LaserFlow from '@/src/components/reactbits/LaserFlow';
import { useDesktop } from '@/src/hooks/use-desktop';
import { type CSSProperties, type ReactNode, useRef } from 'react';

/** The canvas is a rectangle; fade all four edges so the light never shows a hard border. */
const EDGE_FADE: CSSProperties = {
  maskImage:
    'linear-gradient(to bottom, transparent 0, #000 56px, #000 calc(100% - 140px), transparent), linear-gradient(to right, transparent, #000 9%, #000 91%, transparent)',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
};

/**
 * The editor screenshot with a teal beam (React Bits LaserFlow) landing in the middle of its top edge; the light
 * runs both ways and pours over the two corners as twin falls. The beam only drops through the gap under the
 * buttons, so it never crosses text. Mounted on desktop only: no WebGL on phones or with reduced motion.
 */
export function HeroBeam({ children }: { children: ReactNode }) {
  const surface = useRef<HTMLElement>(null);
  const desktop = useDesktop();
  return (
    <div className="relative">
      {desktop && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[-8%] -top-[76px] bottom-[-140px]"
          style={EDGE_FADE}
        >
          <LaserFlow
            surfaceRef={surface}
            beamPosition={0.5}
            color="#2dd4bf"
            intensity={0.75}
            flare={1}
            spread={2.2}
            spill={1.2}
            fog={0.05}
            dust={1}
            dpr={1.5}
            revealImage="/images/silicon/timing.png"
            revealRadius={200}
            revealOpacity={0.35}
          />
        </div>
      )}
      <figure
        ref={surface}
        className="relative mx-auto max-w-[1180px] overflow-hidden rounded-[18px] shadow-[0_40px_120px_-40px_rgb(45_212_191/0.35)] ring-8 ring-white/6"
      >
        {children}
      </figure>
    </div>
  );
}
