import Link from 'next/link';
import { Journal } from '../../components/silicon/journal';
import { papers } from '../../components/docs/papers';
export const metadata = {
  title: 'Research · Silicon Studio',
  description: 'Reproducible chip design experiments and performance studies from Silicon Studio.',
};
export default function Research() {
  return (
    <main className="bg-background-6 min-h-screen text-white">
      <nav className="main-container flex justify-between pt-8">
        <Link href="/">← Silicon Studio</Link>
        <Link href="/docs/research">Research library →</Link>
      </nav>
      <section className="main-container py-16">
        <h1 className="mb-10 text-5xl">Research publications</h1>
        {papers.slice(0, 6).map((p) => (
          <Link
            className="grid gap-3 border-t border-white/20 py-6 md:grid-cols-[1fr_2fr_2fr]"
            key={p.slug}
            href={'/docs/' + p.slug}
          >
            <span className="text-accent">{p.kind}</span>
            <h2 className="text-xl">{p.title} ↗</h2>
            <p className="text-white/70">{p.summary}</p>
          </Link>
        ))}
      </section>
      <Journal index />
      <div className="main-container pb-20">
        <h2 className="mb-5 text-3xl">Experiment files</h2>
        {[
          ['tapeout-pair.json', 'Bolt and Core benchmark responses'],
          ['core-probes.json', 'Studio transfer probes'],
          ['flip-experiments.zip', 'Flip context and Rust routing scripts'],
          ['tapeout-summary.json', 'Tapeout evaluation summary'],
          ['testbench-audit.json', 'Testbench failure stages'],
          ['flip-context.json', 'Prompt replay results'],
          ['router.json', 'Report selector benchmark'],
          ['rtl-labs.zip', 'Four RTL experiments, testbenches and results'],
          ['pwm.json', 'PWM synthesis and routing results'],
          ['timing.json', 'Timing histogram samples'],
          ['benchmark.zip', 'Benchmark source and instructions'],
        ].map(([f, label]) => (
          <a
            key={f}
            download
            href={'/research/' + f}
            className="hover:text-accent flex justify-between gap-3 border-t border-white/15 py-4"
          >
            {label}
            <span className="font-ibm-plex-mono text-accent text-sm">{f} ↓</span>
          </a>
        ))}
      </div>
    </main>
  );
}
