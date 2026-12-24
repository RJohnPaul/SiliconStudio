import Link from 'next/link';
import { Journal } from '../../components/silicon/journal';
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
      <Journal index />
      <div className="main-container pb-20">
        <h2 className="mb-5 text-3xl">Experiment files</h2>
        {[
          ['rtl-labs.zip','Four RTL experiments, testbenches and results'],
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
