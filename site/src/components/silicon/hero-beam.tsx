'use client';

import LaserFlow from '@/src/components/reactbits/LaserFlow';
import { useDesktop } from '@/src/hooks/use-desktop';
import { type ReactNode, useRef } from 'react';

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
        <div aria-hidden className="pointer-events-none absolute inset-x-[-8%] -top-[76px] bottom-[-140px]">
          <LaserFlow
            surfaceRef={surface}
            beamPosition={0.5}
            color="#2dd4bf"
            intensity={1.6}
            flare={1.4}
            spread={2.2}
            spill={1.3}
            fog={0.15}
            dust={1.2}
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
