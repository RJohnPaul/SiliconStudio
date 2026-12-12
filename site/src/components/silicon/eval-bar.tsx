import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';
import { SpotlightCard } from './ui/spotlight-card';

/** The automatic checks in flip-model/eval/eval.js. */
const checks = [
  { title: 'Numbers match the report', text: 'Every slack, period and count in an answer must appear in the attached STA facts.' },
  { title: 'Verdicts match the slack', text: 'Met is met and violated is violated, on setup and hold separately.' },
  { title: 'Fixes only when it fails', text: 'And never a set_false_path or set_multicycle_path to hide a real violation.' },
  { title: 'Properties must prove', text: '/assert output runs through Yosys, must prove, and must catch a mutant of the design.' },
  { title: 'Edits are complete', text: 'An edited file must lint, and no line that should stay may go missing.' },
  { title: 'No run, no numbers', text: 'Before synthesis has run, it says so instead of inventing a report.' },
];

export function EvalBar() {
  return (
    <section id="eval" className="bg-background-6 py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-10 md:space-y-14">
        <SectionHeading
          title="It ships when it beats"
          accent="a model twice its size."
          text="Tapeout goes into the app only if it scores at least as well as qwen3:4b-instruct on held-out designs and never contradicts a computed fact. Each answer is graded by a program, not by eye."
        />

        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-white/8 bg-white/8 sm:grid-cols-2 lg:grid-cols-3">
          {checks.map((c, i) => (
            <RevealAnimation key={c.title} delay={0.1 + (i % 3) * 0.08}>
              <SpotlightCard className="bg-background-5 h-full space-y-2 p-6 md:p-8">
                <h3 className="font-manrope text-tagline-1 relative flex items-center gap-2.5 font-medium text-white/90">
                  <span className="bg-accent size-1.5 rounded-full" aria-hidden />
                  {c.title}
                </h3>
                <p className="relative text-tagline-2 text-white/55">{c.text}</p>
              </SpotlightCard>
            </RevealAnimation>
          ))}
        </div>

        <RevealAnimation delay={0.2}>
          <p className="text-tagline-3 text-center text-white/45">
            On 121 held-out cases Tapeout passed 104 (86 %); qwen3:4b-instruct passed 76 (63 %) in the previous run. Median answer: 2.4 s against 4.8 s.
          </p>
        </RevealAnimation>
      </div>
    </section>
  );
}
