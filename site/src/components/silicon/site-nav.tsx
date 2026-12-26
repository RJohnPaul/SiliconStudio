'use client';

import { TactileLink } from './ui/tactile-button';
import { GithubLogoIcon } from '@phosphor-icons/react';
import { useLenis } from 'lenis/react';
import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { cn } from '@/src/utils/cn';

const links = [
  { href: '#explore', label: '3D Lab' },
  { href: '#examples', label: 'Examples' },
  { href: '#flow', label: 'Flow' },
  { href: '#flip', label: 'Flip' },
  { href: '/learn', label: 'Learn' },

  { href: '/docs', label: 'Docs' },
  { href: '/research', label: 'Research' },
];

const REPO = 'https://github.com/RJohnPaul/SiliconStudio';

/** A floating glass pill: logo left, links centre with the current section marked, GitHub and download right. */
const SiteNav = () => {
  const lenis = useLenis();
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState('');

  // In-page links scroll with Lenis; the click may land on a child of the anchor.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const id = (e.target as Element).closest?.('a[href^="#"]')?.getAttribute('href');
      if (!id || !lenis) {
        return;
      }
      e.preventDefault();
      lenis.scrollTo(id === '#top' ? 0 : id, { offset: -88 });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [lenis]);

  // Solid after the first scroll; the section crossing the upper third of the screen is the current one.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setCurrent(`#${e.target.id}`)),
      { rootMargin: '-30% 0px -65% 0px' }
    );
    document.querySelectorAll('section[id]').forEach((s) => io.observe(s));
    return () => {
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
    };
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 md:pt-4">
      <nav
        aria-label="Main"
        className={cn(
          'mx-auto flex h-14 max-w-[1080px] items-center justify-between gap-1 sm:gap-4 rounded-full border py-2 pr-2 pl-3 backdrop-blur-xl backdrop-saturate-150 transition-[background-color,border-color,box-shadow] duration-500',
          scrolled
            ? 'border-white/10 bg-[#0a0b0f]/80 shadow-[0_12px_40px_-12px_rgb(0_0_0/0.8),inset_0_1px_0_rgb(255_255_255/0.06)]'
            : 'border-white/6 bg-white/[0.03] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]'
        )}
      >
        <a href="#top" className="flex items-center gap-2.5">
          <Image
            src="/images/silicon/icon.png"
            alt=""
            width={32}
            height={32}
            className="size-8 rounded-full"
            priority
          />
          <span className="font-manrope hidden min-[420px]:inline text-tagline-2 font-semibold whitespace-nowrap text-white">
            Silicon Studio
          </span>
        </a>

        <ul className="hidden items-center gap-0.5 rounded-full bg-white/[0.03] p-1 ring-1 ring-white/6 lg:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                aria-current={current === link.href ? 'location' : undefined}
                className={cn(
                  'font-manrope text-tagline-3 block rounded-full px-3.5 py-1.5 font-medium transition-colors duration-300',
                  current === link.href
                    ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]'
                    : 'text-white/55 hover:text-white'
                )}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-1.5">
          <Link className="px-1 text-sm font-medium text-white lg:hidden" href="/learn">Learn</Link>
          <Link className="hidden px-2 text-sm font-medium text-white min-[480px]:block lg:hidden" href="/docs">Docs</Link>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            aria-label="Silicon Studio on GitHub"
            className="hidden size-9 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/8 hover:text-white sm:flex"
          >
            <GithubLogoIcon size={18} weight="fill" aria-hidden />
          </a>
          <TactileLink href="#get" size="sm" className="-mt-[3px] [--t-depth:3px]">
            Download
          </TactileLink>
        </div>
      </nav>
    </header>
  );
};

export default SiteNav;
