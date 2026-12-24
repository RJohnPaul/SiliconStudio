import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';
import { BorderBeam } from './ui/border-beam';
import { NumberTicker } from './ui/number-ticker';
import { FlipOrb } from './flip-orb';

/** Counts from $FLIP_WORK (designs.json, dataset/mlx/stats.json) after the data build of 2026-12-12. */
const stats = [
  { tag: 'Designs', value: '613', label: 'each proven in simulation and formal before use' },
  { tag: 'Examples', value: '7,982', label: 'built from the extension’s own prompts' },
  { tag: 'Task kinds', value: '21', label: 'from /timing and /assert to writing RTL from a spec' },
  {
    tag: 'Held out',
    value: '4',
    label: 'design families never seen in training, kept for the test',
  },
];

export function Model() {
  return (
    <section
      id="model"
      className="relative overflow-hidden bg-[radial-gradient(70%_50%_at_20%_0%,rgb(45_212_191/0.10)_0%,transparent_70%)] py-16 md:py-24 lg:py-32"
    >
      <div className="main-container space-y-10 md:space-y-14">
        <SectionHeading
          badge="Tapeout · 1.7B"
          title="A model that knows the flow,"
          accent="small enough to run locally."
          text="Tapeout is Flip’s own model, built on the Qwen3-1.7B architecture and tuned for chip design: it answers from Silicon Studio’s reports, writes RTL from a spec and instantiation templates, and runs offline through Ollama on Mac and Windows."
        />

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12 lg:gap-8">
          <RevealAnimation delay={0.1}>
            <article className="bg-background-4 relative flex flex-col justify-between gap-10 overflow-hidden rounded-xl border border-white/8 p-6 md:col-span-12 md:p-10 lg:col-span-6 lg:row-span-2">
              <FlipOrb className="pointer-events-auto absolute -top-6 -right-6 size-48 md:-top-4 md:-right-4 md:size-60" />
              <BorderBeam size={160} duration={10} />
              <div className="relative space-y-5">
                <span className="border-accent/30 text-tagline-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-white/80">
                  <span className="bg-accent size-1.5 animate-pulse rounded-full" aria-hidden />
                  Trained, 86 % on held-out tests
                </span>
                <h3 className="font-instrument-serif text-is-heading-4 max-w-[60%] text-white/92 sm:max-w-[22rem]">
                  Tapeout, fine-tuned for chip design
                </h3>
                <p className="text-tagline-1 max-w-[30rem] text-white/60">
                  A LoRA fine-tune on every layer of an Apache-2.0 base, quantized to run beside the
                  IDE without a GPU server. Small on purpose: it answers in the side bar while
                  synthesis runs.
                </p>
              </div>
              <dl className="relative grid grid-cols-2 gap-x-6 gap-y-5 border-t border-white/10 pt-6">
                {[
                  ['Architecture', 'Qwen3-1.7B'],
                  ['Licence', 'Apache-2.0'],
                  ['Runs on', 'Ollama, on-device'],
                  ['Answers from', 'your reports'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/40">
                      {k}
                    </dt>
                    <dd className="font-manrope text-tagline-1 font-medium text-white/85">{v}</dd>
                  </div>
                ))}
              </dl>
            </article>
          </RevealAnimation>

          {stats.map((s, i) => (
            <RevealAnimation key={s.value} delay={0.15 + i * 0.08}>
              <article className="bg-background-5 flex flex-col justify-between gap-10 rounded-xl border border-white/8 p-6 md:col-span-6 md:p-8 lg:col-span-3">
                <p className="font-ibm-plex-mono text-tagline-4 flex items-center gap-2 tracking-[1.2px] text-white/40 uppercase">
                  <span className="bg-accent/70 size-1.5 rounded-full" aria-hidden />
                  {s.tag}
                </p>
                <div className="space-y-2">
                  <p className="font-manrope text-manrope-heading-3 font-medium text-white/92 tabular-nums">
                    <NumberTicker value={Number(s.value.replace(/,/g, ''))} />
                  </p>
                  <p className="text-tagline-2 max-w-[17rem] text-white/55">{s.label}</p>
                </div>
              </article>
            </RevealAnimation>
          ))}
        </div>
      </div>
    </section>
  );
}
