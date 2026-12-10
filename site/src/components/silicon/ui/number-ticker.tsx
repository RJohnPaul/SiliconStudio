'use client';

import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { useEffect, useRef } from 'react';

const fmt = new Intl.NumberFormat('en-US');

/** Counts up to a value when it scrolls into view. Adapted from Magic UI's NumberTicker (MIT). */
export function NumberTicker({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const motionValue = useMotionValue(reduce ? value : 0);
  const spring = useSpring(motionValue, { damping: 22, stiffness: 90, restDelta: 0.01 });
  const inView = useInView(ref, { once: true, margin: '0px 0px -80px 0px' });

  useEffect(() => {
    if (inView) {
      motionValue.set(value);
    }
  }, [inView, motionValue, value]);

  useEffect(
    () =>
      spring.on('change', (v) => {
        if (ref.current) {
          ref.current.textContent = fmt.format(Math.round(v));
        }
      }),
    [spring]
  );

  return (
    <span ref={ref} className={className} aria-label={fmt.format(value)}>
      {reduce ? fmt.format(value) : '0'}
    </span>
  );
}
