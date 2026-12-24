import type { ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { PathIcon, ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr';
import { Search } from '@/src/components/docs/search';
import './docs.css';

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="docs">
      <header>
        <div className="bar">
          <Link className="brand" href="/">
            <Image src="/images/silicon/icon.png" alt="" width={32} height={32} />
            Silicon Studio
          </Link>
          <Link className="docHome" href="/docs">
            Docs
          </Link>
          <Link href="/docs/pathway" className="path-link">
            <PathIcon />
            Pathway
          </Link>
          <Link href="/docs/research" className="path-link">Research</Link>
          <Search />
          <Link className="get" href="/#get">
            Download <ArrowUpRightIcon />
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}
