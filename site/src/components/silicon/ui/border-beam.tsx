'use client';

import { motion, useReducedMotion } from 'motion/react';

/**
 * A short light that travels around a card's border. Adapted from Magic UI's BorderBeam (MIT).
 * Place inside a `relative` element with rounded corners.
 */
export function BorderBeam({ size = 120, duration = 8, delay = 0 }: { size?: number; duration?: number; delay?: number }) {
  const reduce = useReducedMotion();
  if (reduce) {
    return null;
  }
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]"
    >
      <motion.div
        className="absolute aspect-square bg-gradient-to-l from-[#2dd4bf] via-[#2dd4bf]/50 to-transparent"
        style={{ width: size, offsetPath: `rect(0 auto auto 0 round ${size}px)` }}
        initial={{ offsetDistance: '0%' }}
        animate={{ offsetDistance: '100%' }}
        transition={{ repeat: Infinity, ease: 'linear', duration, delay: -delay }}
      />
    </div>
  );
}
