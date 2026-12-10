'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 1024px) and (prefers-reduced-motion: no-preference)';

const subscribe = (onChange: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
};

/**
 * True on a large screen without reduced motion. WebGL effects mount only then, so phones never create a
 * context or compile a shader (hiding them with CSS alone still does both). False during SSR.
 */
export const useDesktop = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
