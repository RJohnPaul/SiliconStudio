import Link from 'next/link';
import { papers, tracks, type Paper } from './papers';
import { guides, url } from './guides';

const routes = [
  ['Flip', 'bolt-core', 'testbench-audit', 'context-cost'],
  ['Students', 'noise-margin', 'setup-hold', 'alu-enumeration'],
  ['Educators', 'active-learning', 'free-lab', 'assessment'],
  ['Developers', 'execution', 'snapshots', 'flip-evidence'],
];
export function ReadingPaths() {
  return (
    <div className="reading-paths">
      <div className="eyebrow">
        {papers.length} articles · {tracks.length} collections
      </div>
      <h2>Choose a reading path</h2>
      {routes.map(([label, ...slugs]) => (
        <div className="reading-row" key={label}>
          <strong>{label}</strong>
          <ol>
            {slugs.map((slug, i) => {
              const article = papers.find((p) => p.slug === 'research/' + slug)!;
              return (
                <li key={slug}>
                  <Link href={url(article.slug)}>
                    {i + 1}. {article.title}
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      <div className="reading-links">
        <Link href="/research">Datasets and benchmarks ↗</Link>
        <a href="/research/rtl-labs.zip" download>
          Four RTL experiments ↓
        </a>
      </div>
      <details>
        <summary>How to run the experiments</summary>
        <p>
          Extract the ZIP. With Icarus Verilog and VVP installed, run <code>sh run.sh</code> from
          the extracted folder on Mac or in WSL. Compare the output with results.txt. The four
          benches each declare a module named lab, so compile one pair at a time. Run times in the
          logs are simulated time.
        </p>
      </details>
      <div className="track-links">
        {tracks.map((track, i) => (
          <a key={track} href={'#step-' + i}>
            {track}
          </a>
        ))}
      </div>
    </div>
  );
}
export function Collection({ track }: { track: string }) {
  return (
    <div>
      {papers
        .filter((p) => p.track === track)
        .map((p) => (
          <Link key={p.slug} className="paper-card" href={url(p.slug)}>
            <small>
              {p.kind} · {p.topics.length} sections
            </small>
            <strong>
              {p.title} <span aria-hidden>↗</span>
            </strong>
            <span>{p.summary}</span>
          </Link>
        ))}
    </div>
  );
}
export function StudyNotes({ paper }: { paper: Paper }) {
  const practice = guides.find((g) => g.slug === paper.practice)!;
  return (
    <>
      <section className="knowledge">
        <h2>Check your understanding</h2>
        <p>{paper.question}</p>
        <details>
          <summary>Reveal the reasoning</summary>
          <p>{paper.answer}</p>
        </details>
        <Link href={url(practice.slug)}>Try the guide · {practice.title} →</Link>
      </section>
      <section id="references">
        <h2>Sources and materials</h2>
        {paper.references.map(([label, href]) => (
          <a key={href} className="paper-ref" href={href}>
            {label} {href.endsWith('.zip') ? '↓' : '↗'}
          </a>
        ))}
      </section>
    </>
  );
}
