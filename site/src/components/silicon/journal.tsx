import Link from 'next/link';
import { Sweep } from '../docs/sweep';
import { studies } from '../docs/studies';
import { guides, url } from '../docs/guides';

export function Journal({ index = false }: { index?: boolean }) {
  const Title = index ? 'h1' : 'h2';
  return (
    <section
      id="research"
      className="main-container font-manrope grid items-center gap-10 py-20 lg:grid-cols-[4fr_5fr] lg:gap-16"
    >
      <div>
        <div className="font-ibm-plex-mono text-accent mb-5 text-xs tracking-widest uppercase">
          Silicon Studio / Research
        </div>
        <Title className="mb-8 text-5xl leading-tight tracking-tight md:text-6xl">
          Inside the <em className="font-instrument-serif text-white/60">measurements.</em>
        </Title>
        {studies.map((study, i) => (
          <Link
            key={study.slug}
            href={url(study.slug)}
            className="group block border-t border-white/15 py-6"
          >
            <span className="font-ibm-plex-mono text-xs tracking-widest text-white/55 uppercase">
              0{i + 1} &nbsp; / &nbsp; {i ? 'Software performance' : 'Circuit design'}
            </span>
            <h3 className="group-hover:text-accent mt-2 flex items-center justify-between gap-4 text-2xl font-medium tracking-tight">
              {study.title}
              <span
                aria-hidden
                className="text-accent transition-transform duration-200 group-hover:translate-x-1"
              >
                →
              </span>
            </h3>
            <p className="mt-2 max-w-lg leading-relaxed text-white/65">{study.summary}</p>
          </Link>
        ))}
        {index ? (
          <Link href="/docs/research" className="text-accent">
            Explore the research library →
          </Link>
        ) : (
          <Link className="text-accent" href="/docs/research">
            Research library &amp; experiments →
          </Link>
        )}
      </div>
      <Sweep />
    </section>
  );
}
export function Library() {
  const groups = [...new Set(guides.map((g) => g.group))];
  return (
    <section id="library" className="main-container font-manrope py-16">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="font-ibm-plex-mono text-accent mb-4 text-xs tracking-widest uppercase">
            {guides.length} guides · {guides.reduce((n, g) => n + g.topics.length, 0)} topics
          </div>
          <h2 className="text-5xl tracking-tight md:text-6xl">
            The <em className="font-instrument-serif text-white/60">field guide.</em>
          </h2>
        </div>
        <Link className="text-accent" href="/docs">
          Search all documentation →
        </Link>
      </div>
      <div className="gap-x-12 lg:columns-2">
        {groups.map((group, i) => {
          const items = guides.filter((g) => g.group === group);
          return (
            <details
              key={group}
              className="group break-inside-avoid border-t border-white/15"
              open={group === 'RTL workshops'}
            >
              <summary className="hover:text-accent flex cursor-pointer list-none items-center gap-5 py-5 text-lg">
                <span className="font-ibm-plex-mono text-sm text-white/45">
                  {String(i + 1).padStart(2, '0')}
                </span>
                {group}
                <span className="ml-auto text-sm text-white/55">{items.length}</span>
                <span
                  className="text-accent transition-transform duration-200 group-open:rotate-45"
                  aria-hidden
                >
                  +
                </span>
              </summary>
              <div className="mb-5 space-y-4 pl-9 motion-safe:animate-[flow-swap_200ms_ease-out]">
                {items.map((g) => (
                  <Link
                    key={g.slug}
                    className="hover:text-accent block text-white/90"
                    href={url(g.slug)}
                  >
                    {g.title} ↗
                    <span className="mt-1 block text-sm leading-relaxed text-white/55">
                      {g.summary}
                    </span>
                  </Link>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
