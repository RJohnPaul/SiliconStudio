'use client';

import RevealAnimation from '@/src/components/animation/reveal-animation';
import { useTypewriter } from '@/src/hooks/use-typewriter';
import Image from 'next/image';
import { useRef } from 'react';
import { SectionHeading } from './section-heading';

/** What Flip attaches to a question (src/ai/gather.ts and context.ts in the extension). */
const context = [
  'The active file or selection',
  'silicon.json and the SDC',
  'Problems from lint and synthesis',
  'The latest runs and their reports',
];

const commands = ['/review', '/testplan', '/explain', '/fix', '/tb', '/assert', '/sdc', '/timing', '/lint', '/synth'];

export function Flip() {
  const prompt = useRef<HTMLParagraphElement>(null);
  useTypewriter(prompt, { duration: 2 });

  return (
    <section id="flip" className="py-16 md:py-24 lg:py-32">
      <div className="main-container grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-8 lg:col-span-5">
          <SectionHeading
            align="left"
            title="Flip reads the report"
            accent="alongside your RTL."
            text="Ask Flip about congestion or wire length to bring in the latest physical run. Use /review and /testplan for worked examples on the four new designs. Edited RTL goes to your configured Ollama model."
          />
          <RevealAnimation delay={0.4}>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {context.map((item) => (
                <li
                  key={item}
                  className="text-tagline-2 rounded-[4px] border border-white/8 bg-white/3 px-4 py-3 text-white/70"
                >
                  {item}
                </li>
              ))}
            </ul>
          </RevealAnimation>
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_220px] lg:col-span-7 lg:col-start-7">
          <RevealAnimation delay={0.2}>
            <div className="bg-background-4 flex flex-col justify-between gap-10 overflow-hidden rounded-xl border border-white/8 p-6 md:p-8">
              <div className="flex items-center gap-3">
                <Image src="/images/silicon/flip.svg" alt="" width={44} height={44} className="size-11" />
                <div>
                  <p className="font-manrope text-tagline-1 font-medium text-white/90">Flip</p>
                  <p className="font-ibm-plex-mono text-tagline-4 text-white/40">Cmd+L in any project</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-md border border-white/10 bg-white/5 p-4">
                  <p ref={prompt} className="font-ibm-plex-mono text-tagline-2 text-white/80">
                    /timing why does the clock path fail at 500 MHz?
                  </p>
                </div>
                <ul className="flex flex-wrap gap-2" aria-label="Slash commands">
                  {commands.map((c) => (
                    <li
                      key={c}
                      className="font-ibm-plex-mono text-tagline-3 rounded-[4px] border border-white/10 px-2 py-1 text-white/60"
                    >
                      {c}
                    </li>
                  ))}
                </ul>
                <p className="text-tagline-3 text-white/45">
                  Edit with Flip (Cmd+I) rewrites a selection and shows a diff to accept or reject.
                </p>
              </div>
            </div>
          </RevealAnimation>

          <RevealAnimation delay={0.3}>
            <figure className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-white/10">
                <Image
                  src="/images/silicon/flip-before.png"
                  alt="A general 4B model reporting a hold violation on a design that meets timing"
                  width={292}
                  height={933}
                  className="h-[300px] w-full object-cover object-top"
                />
              </div>
              <figcaption className="text-tagline-3 text-white/50">
                A general 4B model on a design that meets timing: it reports a hold violation and
                invents a create_path command. That is why Flip gets its own model.
              </figcaption>
            </figure>
          </RevealAnimation>
        </div>
      </div>
    </section>
  );
}
