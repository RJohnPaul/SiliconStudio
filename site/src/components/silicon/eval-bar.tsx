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
          title="How we check"
          accent="Flip’s answers."
          text="The evaluator checks report facts, compiles code and tests properties against deliberately broken designs."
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
            Tapeout Bolt passed 104 of 121 checks, including 38 of 38 timing checks and 0 of 8 testbench checks. <a href="/docs/research/tapeout-card" className="text-accent">Read the model card →</a></p>
        </RevealAnimation>
      </div>
    </section>
  );
}
