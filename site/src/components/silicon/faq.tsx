import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';

const faqs = [
  {
    q: 'Which platform should I choose?',
    a: 'Apple Silicon runs OpenROAD natively and is our benchmarked configuration. Windows x64 uses WSL 2 for the same built-in flow. First setup may require administrator approval and a restart. Windows performance has not been measured.',
  },
  {
    q: 'Which model does Flip use today?',
    a: 'Any chat model you have in Ollama; it picks the first one installed until you choose with Choose Flip’s Model. The app ships Tapeout: Flip tries it first, and Install Flip’s Model sets it up in one click.',
  },
  {
    q: 'Why a 1.7B model and not a big one?',
    a: 'Flip answers from facts the IDE has already computed, so the model needs to read a report carefully, not know everything. A small model loads fast, leaves memory for OpenROAD and answers while a run is going.',
  },
  {
    q: 'Where does Flip run?',
    a: 'By default Flip connects to Ollama on your own computer. If you choose a remote endpoint, the attached code and reports are sent to that host.',
  },
  {
    q: 'What is it trained on?',
    a: 'Generated designs that pass a testbench and a formal proof, run through the real flow. The prompts come from the extension’s own code, and the answers are generated from the resulting reports. General Verilog answers come from a local Apache-2.0 model behind compile checks.',
  },
  {
    q: 'Can I trust its answers?',
    a: 'Read them as you would a colleague’s. The model is graded on never contradicting a computed fact, and formal properties from /assert are only trusted after Yosys proves them.',
  },
  {
    q: 'Which licences apply?',
    a: 'Silicon Studio is built on VS Code (MIT) and drives open-source EDA tools. Tapeout, Flip’s own model, is built on the Qwen3-1.7B architecture and ships under Apache-2.0, like its base.',
  },
];

export function Faq() {
  return (
    <section id="faq" className="py-16 md:py-24 lg:py-32">
      <div className="main-container grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-4">
          <SectionHeading align="left" title="Questions," accent="answered." />
        </div>
        <div className="divide-y divide-white/8 border-y border-white/8 lg:col-span-8">
          {faqs.map((f, i) => (
            <RevealAnimation key={f.q} delay={0.05 + i * 0.05}>
              <details className="faq group">
                <summary className="font-manrope text-tagline-1 flex cursor-pointer items-center justify-between gap-6 py-6 font-medium text-white/88 transition-colors hover:text-white">
                  {f.q}
                  <span
                    aria-hidden
                    className="faq-sign text-accent text-2xl leading-none transition-transform duration-300"
                  >
                    +
                  </span>
                </summary>
                <p className="text-tagline-2 max-w-[40rem] pb-6 text-white/55">{f.a}</p>
              </details>
            </RevealAnimation>
          ))}
        </div>
      </div>
    </section>
  );
}
