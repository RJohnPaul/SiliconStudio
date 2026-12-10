import RevealAnimation from '@/src/components/animation/reveal-animation';
import Image from 'next/image';
import { SectionHeading } from './section-heading';
import { BorderBeam } from './ui/border-beam';

/**
 * A real row from $FLIP_WORK/dataset/gen-test.jsonl (design ring_counter-010, kind timingq), shortened only by
 * leaving out most of the attached timing facts. The answer is the generator's text, word for word.
 */
const facts = [
  'Clock clk: period 10.000 ns, target 100 MHz.',
  'Setup: MET on all 18 endpoints, no violations, worst slack +7.902 ns.',
  'Hold path (post-synthesis): _08_/Q -> _13_/D',
  'Slack 0.077 ns (met): required 0.003 ns, arrival 0.080 ns',
  'There is no place and route run with signoff timing yet.',
];

export function Example() {
  return (
    <section className="py-16 md:py-24 lg:py-32">
      <div className="main-container grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-6 lg:col-span-5">
          <SectionHeading
            align="left"
            title="One example,"
            accent="straight from the test set."
            text="A held-out ring counter. Flip sends the question with the timing facts it gathered; the answer is what the model learns to write. Every number in it is in the facts."
          />
          <RevealAnimation delay={0.4}>
            <ul className="text-tagline-2 space-y-2 text-white/55">
              <li>Verdict first, then setup and hold with their worst slack.</li>
              <li>It says which estimate it is, and what to run next.</li>
              <li>No fixes when nothing fails, and never a timing exception.</li>
            </ul>
          </RevealAnimation>
        </div>

        <RevealAnimation delay={0.2}>
          <div className="bg-background-4 relative space-y-5 rounded-xl border border-white/8 p-5 md:p-8 lg:col-span-7">
            <BorderBeam size={120} duration={9} />
            <div className="ml-auto max-w-[85%] rounded-lg rounded-br-sm bg-white/8 px-4 py-3">
              <p className="text-tagline-2 text-white/90">Is my design meeting timing?</p>
            </div>

            <details className="group rounded-lg border border-white/8 bg-black/20">
              <summary className="font-ibm-plex-mono text-tagline-4 flex cursor-pointer items-center justify-between px-4 py-3 tracking-[1.2px] text-white/45 select-none">
                Attached: timing facts (post-synthesis)
                <span className="transition-transform group-open:rotate-180" aria-hidden>
                  ▾
                </span>
              </summary>
              <pre className="font-ibm-plex-mono text-tagline-3 overflow-x-auto px-4 pb-4 leading-[1.8] text-white/60">
                {facts.join('\n')}
              </pre>
            </details>

            <div className="flex gap-3">
              <Image src="/images/silicon/flip.svg" alt="Flip" width={28} height={28} className="size-7 shrink-0" />
              <div className="text-tagline-2 space-y-3 text-white/80">
                <p>Yes, timing is met.</p>
                <ul className="list-disc space-y-1 pl-5 marker:text-white/30">
                  <li>Setup: met on all 18 endpoints, no violations, worst slack +7.902 ns.</li>
                  <li>Hold: met, no violations, worst slack +0.077 ns.</li>
                </ul>
                <p className="text-white/60">
                  These are post-synthesis estimates: run Place &amp; Route for signoff timing.
                </p>
              </div>
            </div>
          </div>
        </RevealAnimation>
      </div>
    </section>
  );
}
