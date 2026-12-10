import RevealAnimation from '@/src/components/animation/reveal-animation';
import Image from 'next/image';
import { SectionHeading } from './section-heading';

/** From gamify-studio/README.md: the game layer on top of the full Silicon Studio flow. */
const chapters = [
  ['Combinational Logic', 'Gates, half and full adder, 4:1 mux'],
  ['Sequential Logic', 'D flip-flop, counter, Johnson counter, a 101 detector FSM'],
  ['Synthesis & Proof', 'Map to cells, prove equivalence'],
  ['Physical Design', 'Place and route to GDSII, clean DRC'],
];

const features = [
  ['XP and levels', 'Every passing run earns XP: lint 10, simulation 20, place and route 60. Ten titles, Novice Tinkerer to Tape-out Legend.'],
  ['Daily quests', 'Three a day, like "Fix a failing run". Clear all three for +50 XP.'],
  ['Streaks', 'Consecutive days played, with a growing bonus.'],
  ['28 achievements', "It's Alive!, Golden Touch, Timing Closed, Clean Silicon, Sky Walker and more."],
];

export function Gamify() {
  return (
    <section id="gamify" className="py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-12 md:space-y-16">
        <SectionHeading
          badge="Gamify Studio"
          title="Learn chip design"
          accent="by playing it."
          text="A companion app with the whole Silicon Studio flow and a game on top. The real tools grade every lesson: your simulation matches the golden output, or synthesis, equivalence and DRC pass."
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <RevealAnimation delay={0.2}>
            <div className="bg-background-5 space-y-6 rounded-[20px] border border-white/8 p-8 md:p-10 lg:col-span-5">
              <div className="flex items-center gap-4">
                <Image src="/images/silicon/gamify-icon.png" alt="" width={56} height={56} className="size-14" />
                <div>
                  <p className="font-manrope text-tagline-1 font-medium text-white/92">The campaign</p>
                  <p className="text-tagline-3 text-white/45">12 lessons in 4 chapters, unlocked in order</p>
                </div>
              </div>
              <ol className="space-y-4">
                {chapters.map(([name, text], i) => (
                  <li key={name} className="flex gap-4 border-t border-white/10 pt-4">
                    <span className="font-ibm-plex-mono text-tagline-3 text-accent">0{i + 1}</span>
                    <div>
                      <p className="font-manrope text-tagline-1 font-medium text-white/90">{name}</p>
                      <p className="text-tagline-3 text-white/45">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </RevealAnimation>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:col-span-7">
            {features.map(([name, text], i) => (
              <RevealAnimation key={name} delay={0.2 + i * 0.1}>
                <div className="bg-background-5 h-full space-y-2 rounded-[20px] border border-white/8 p-6 md:p-8">
                  <p className="font-manrope text-tagline-1 font-medium text-white/90">{name}</p>
                  <p className="text-tagline-2 text-white/55">{text}</p>
                </div>
              </RevealAnimation>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
