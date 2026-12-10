'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

/** A button whose width follows its label as the label swaps (after dqnamo's Dynamic Button lab study). */
export function DynamicButton({
  label,
  icon,
  onClick,
  className,
}: {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      layout={!reduce}
      onClick={onClick}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
      className={className}
      aria-live="polite"
    >
      <motion.span layout="position" className="flex items-center gap-1.5 overflow-hidden">
        {icon}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={label}
            initial={reduce ? false : { y: 12, opacity: 0, filter: 'blur(2px)' }}
            animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
            exit={{ y: -12, opacity: 0, filter: 'blur(2px)' }}
            transition={{ type: 'spring', stiffness: 500, damping: 35 }}
          >
            {label}
          </motion.span>
        </AnimatePresence>
      </motion.span>
    </motion.button>
  );
}
