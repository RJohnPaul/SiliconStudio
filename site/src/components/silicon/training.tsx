import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';

/** The data pipeline in flip-model/ (corpus, designs.js, capture.js, answers.js, teacher.js). */
const steps = [
  {
    title: 'Generate designs',
    text: 'Counters, dividers, LFSRs, timers and PWMs, with random widths, resets and coding styles.',
  },
  {
    title: 'Prove each one',
    text: 'An Icarus testbench must pass and Yosys k-induction must prove its properties, or the design is dropped.',
  },
  {
    title: 'Run the real flow',
    text: 'Verilator, Yosys and OpenSTA run through the extension’s own code, which records the exact prompt Flip sends.',
  },
  {
    title: 'Answer from the facts',
    text: 'Answers are generated from the computed reports and logs, so every number in them is true.',
  },
];

const kinds = ['explain', 'lint', 'synth', 'timing', 'path', 'assert', 'fix', 'edit', 'sdc', 'how-to', 'refusal'];

export function Training() {
  return (
    <section id="training" className="bg-background-6 py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-12 md:space-y-16">
        <SectionHeading
          title="Trained on designs that work,"
          accent="not on scraped answers."
          text="No answer in the data was written by a closed model. General Verilog answers come from a local Apache-2.0 model and are kept only when their code compiles."
        />

        <div className="relative">
          <div
            aria-hidden
            className="from-accent/60 absolute top-[11px] right-[12%] left-[12%] hidden h-px bg-gradient-to-r via-white/15 to-white/5 lg:block"
          />
          <ol className="relative grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {steps.map((step, i) => (
            <RevealAnimation key={step.title} delay={0.1 + i * 0.1}>
              <li className="relative space-y-4 lg:text-center">
                <span
                  aria-hidden
                  className="border-accent/50 bg-background-6 relative z-10 flex size-6 items-center justify-center rounded-full border lg:mx-auto"
                >
                  <span className="bg-accent size-2 rounded-full" />
                </span>
                <h3 className="font-instrument-serif text-is-heading-5 text-white/90">{step.title}</h3>
                <p className="text-tagline-2 text-white/55 lg:mx-auto lg:max-w-[16rem]">{step.text}</p>
              </li>
            </RevealAnimation>
          ))}
          </ol>
        </div>

        <RevealAnimation delay={0.2}>
          <div className="flex flex-col items-center gap-4">
            <p className="text-tagline-3 text-white/45">What the examples teach</p>
            <ul className="flex max-w-[44rem] flex-wrap justify-center gap-2">
              {kinds.map((k) => (
                <li
                  key={k}
                  className="font-ibm-plex-mono text-tagline-3 rounded-full border border-white/10 bg-white/3 px-3 py-1 text-white/65"
                >
                  {k}
                </li>
              ))}
            </ul>
          </div>
        </RevealAnimation>
      </div>
    </section>
  );
}
