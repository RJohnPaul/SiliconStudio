import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  WaveformIcon,
  PathIcon,
  CaretDownIcon,
} from '@phosphor-icons/react/dist/ssr';
import { guides, url } from '@/src/components/docs/guides';
import { BenchChart } from '@/src/components/docs/bench-chart';
import { Sweep } from '@/src/components/docs/sweep';
import { Checkpoint } from '@/src/components/docs/checkpoint';
import { Explorer } from '@/src/components/docs/explorer';
import { models } from '@/src/components/docs/models';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr';
import { Compare } from '@/src/components/docs/compare';
import { Lab, Copy } from '@/src/components/docs/lab';
import { clocks, widths } from '@/src/components/docs/counter';

type Props = {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
async function getGuide(params: Props['params']) {
  const slug = (await params).slug?.join('/') ?? '';
  return guides.find((g) => g.slug === slug) ?? notFound();
}
export async function generateMetadata({ params }: Props) {
  const guide = await getGuide(params);
  return { title: guide.title + ' · Silicon Studio Docs', description: guide.summary };
}

export default async function Docs({ params, searchParams }: Props) {
  const guide = await getGuide(params),
    index = guides.indexOf(guide);
  const q = await searchParams;
  const bits = widths.find((n) => String(n) === q.bits) ?? 4;
  const mhz = clocks.find((n) => String(n) === q.mhz) ?? 100;
  const cycle =
    Array.from({ length: 2 * bits + 1 }, (_, i) => i).find((n) => String(n) === q.cycle) ?? 3;
  if (!guide.slug && ['bits', 'mhz', 'fault', 'cycle'].some((k) => q[k] !== undefined)) {
    redirect(
      '/docs/counter?' +
        new URLSearchParams({
          bits: String(bits),
          mhz: String(mhz),
          cycle: String(cycle),
          fault: q.fault === '1' ? '1' : '0',
        })
    );
  }
  const view = models.findIndex((m) => m.slug === guide.slug);
  const menu = (
    <nav aria-label="Documentation">
      {[...new Set(guides.map((g) => g.group))].map((group) => (
        <div key={group}>
          <h2>{group}</h2>
          {guides
            .filter((g) => g.group === group)
            .map((g) => (
              <a key={g.slug} href={url(g.slug)} aria-current={guide === g ? 'page' : undefined}>
                {g.slug === 'pathway' ? (
                  <PathIcon />
                ) : g.group === '3D explorations' ? (
                  <CubeIcon />
                ) : g.slug === 'counter' || g.slug === 'compare' ? (
                  <WaveformIcon />
                ) : (
                  <BookOpenIcon />
                )}
                {g.title}
              </a>
            ))}
        </div>
      ))}
    </nav>
  );
  const next = guides[(index + 1) % guides.length];
  return (
    <div className="frame">
      <aside>{menu}</aside>
      <main>
        <details className="mobile">
          <summary>
            Browse guides <CaretDownIcon />
          </summary>
          {menu}
        </details>
        <div className="eyebrow">
          {guide.group} <span>/</span>{' '}
          {view >= 0
            ? 'Interactive model'
            : guide.slug === 'counter' || guide.slug === 'compare'
              ? 'Interactive lab'
              : 'Guide ' + String(index).padStart(2, '0')}
        </div>
        <h1>{guide.title}</h1>
        <p className="intro">{guide.summary}</p>
        {guide.slug === 'pwm-study' && <Sweep />}
        {guide.slug === 'rust-study' && <BenchChart />}
        {guide.group === 'Research' && (
          <Link className="start-pathway" href="/research">
            Research archive and datasets <ArrowRightIcon />
          </Link>
        )}
        {view === 0 && (
          <Link href="/research" className="start-pathway">
            Read the research articles <ArrowRightIcon />
          </Link>
        )}
        {view === 0 && (
          <Link className="start-pathway" href="/docs/pathway">
            <PathIcon /> <span>Follow one ADD instruction from core to transistor</span>{' '}
            <ArrowRightIcon />
          </Link>
        )}
        {view >= 0 && <Explorer view={view} />}
        {guide.slug === 'counter' && <Lab initial={{ bits, mhz, cycle, fault: q.fault === '1' }} />}
        {guide.slug === 'compare' && <Compare />}
        {guide.topics.map((t, i) => (
          <section id={'step-' + i} key={t.title}>
            <h2>
              <a href={'#step-' + i}>{t.title}</a>
            </h2>
            <p>{t.body}</p>
            {t.code && (
              <div className="code">
                <Copy text={t.code} />
                <pre>{t.code}</pre>
              </div>
            )}
          </section>
        ))}
        {view >= 0 && <Checkpoint view={view} />}
        <a className="next" href={url(next.slug)}>
          <span>Next guide</span>
          {next.title}
          <ArrowRightIcon />
        </a>
      </main>
      <aside className="onpage">
        <h2>On this page</h2>
        {guide.topics.map((t, i) => (
          <a key={i} href={'#step-' + i}>
            {t.title}
          </a>
        ))}
        <a className="repo" href="https://github.com/RJohnPaul/SiliconStudio">
          GitHub <ArrowUpRightIcon />
        </a>
      </aside>
    </div>
  );
}
