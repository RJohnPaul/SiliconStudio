import Link from 'next/link';
import Course from './course';
export const metadata = { title: 'Silicon Learn · Digital design lab' };
export default function Learn() {
  return (
    <main className="font-manrope min-h-screen bg-[#f7f6f1] text-[#202d29]">
      <div className="mx-auto max-w-6xl px-5 pb-20 md:px-12">
        <nav className="flex items-center justify-between border-b border-black/15 py-6 text-sm font-semibold">
          <Link href="/">← Silicon Studio</Link>
          <Link href="/docs">Field guides ↗</Link>
        </nav>
        <header className="py-10 md:py-14">
          <div className="font-ibm-plex-mono text-xs tracking-widest text-[#426453] uppercase">
            Digital design · 4 chapters · 12 tasks
          </div>
          <h1 className="my-4 text-5xl tracking-tight md:text-7xl">Silicon Learn</h1>
          <p className="max-w-xl text-lg">
            Start with four logic gates. Finish with a routed chip layout. Preview a task here, then
            solve it in Silicon Studio.
          </p>
        </header>
        <Course />
      </div>
    </main>
  );
}
