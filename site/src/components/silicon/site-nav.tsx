'use client';

import { TactileLink } from './ui/tactile-button';
import { useLenis } from 'lenis/react';
import Image from 'next/image';
import { useEffect } from 'react';

const links = [
  { href: '#flow', label: 'Flow' },
  { href: '#flip', label: 'Flip' },
  { href: '#gamify', label: 'Gamify' },
  { href: '#model', label: 'Model' },
  { href: '#faq', label: 'FAQ' },
];

/** A plain fixed top bar: logo left, links centre, download right. */
const SiteNav = () => {
  const lenis = useLenis();

  // In-page links scroll with Lenis; the click may land on a child of the anchor.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const id = (e.target as Element).closest?.('a[href^="#"]')?.getAttribute('href');
      if (!id || !lenis) {
        return;
      }
      e.preventDefault();
      lenis.scrollTo(id === '#top' ? 0 : id, { offset: -72 });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [lenis]);

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/8 bg-[#07080b]/85 backdrop-blur-xl">
      <nav aria-label="Main" className="main-container flex h-16 items-center justify-between gap-6">
        <a href="#top" className="flex items-center gap-2.5">
          <Image src="/images/silicon/icon.png" alt="" width={32} height={32} className="size-8 rounded-full" priority />
          <span className="font-manrope text-tagline-2 font-semibold whitespace-nowrap text-white">Silicon Studio</span>
        </a>

        <ul className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="font-manrope text-tagline-3 block rounded-full px-3 py-1.5 font-medium text-white/60 transition-colors hover:text-white"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <TactileLink href="#get" size="sm" className="[--t-depth:3px] -mt-[3px]">
          Download
        </TactileLink>
      </nav>
    </header>
  );
};

export default SiteNav;
