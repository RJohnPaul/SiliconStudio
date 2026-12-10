import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';
import Image from 'next/image';

const tiles = [
  {
    src: '/images/silicon/timing.png',
    title: 'Timing explorer',
    text: 'Post-synthesis and signoff STA side by side, down to each pin.',
    span: 'lg:col-span-7',
  },
  {
    src: '/images/silicon/formal.png',
    title: 'Simulation and formal',
    text: 'Icarus testbenches and Yosys k-induction, with counterexamples in the waveform viewer.',
    span: 'lg:col-span-5',
  },
  {
    src: '/images/silicon/home.png',
    title: 'Home',
    text: 'Start from an example and see which tools are ready.',
    span: 'lg:col-span-5',
  },
  {
    src: '/images/silicon/light.png',
    title: 'Its own themes',
    text: 'Dark and light, tuned for long RTL sessions.',
    span: 'lg:col-span-7',
  },
];

/** Screenshot tiles in the template's layered-card style: two offset sheets behind the image. */
export function Screens() {
  return (
    <section id="screens" className="bg-background-6 py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-10 md:space-y-14">
        <SectionHeading title="Built for the parts of chip design" accent="that are not the editor." />

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          {tiles.map((tile, i) => (
            <RevealAnimation key={tile.title} delay={0.1 + (i % 2) * 0.1} className={tile.span}>
              <article
                className="relative flex h-full min-h-[420px] flex-col justify-end overflow-hidden rounded-xl border border-white/8 bg-background-4 p-6 md:min-h-[460px] md:p-8"
              >
                <div
                  aria-hidden
                  className="border-white/8 bg-white/3 absolute top-6 left-10 h-[260px] w-[120%] rounded-md border"
                />
                <div
                  aria-hidden
                  className="border-white/8 bg-white/3 absolute top-11 left-7 h-[260px] w-[120%] rounded-md border"
                />
                <figure className="absolute top-16 left-4 w-[118%] overflow-hidden rounded-md shadow-[0_24px_48px_-24px_rgba(0,0,0,0.8)] md:left-8">
                  <Image
                    src={tile.src}
                    alt={`${tile.title} in Silicon Studio`}
                    width={1600}
                    height={1000}
                    className="w-full"
                    sizes="(max-width: 1024px) 100vw, 60vw"
                  />
                </figure>
                <div className="absolute inset-x-0 bottom-0 h-56 bg-[linear-gradient(180deg,transparent_0%,var(--color-background-4)_45%)]" />
                <div className="relative z-10 max-w-[26rem] space-y-1.5">
                  <h3 className="font-instrument-serif text-is-heading-5 text-white/90">
                    {tile.title}
                  </h3>
                  <p className="text-tagline-2 text-white/55">{tile.text}</p>
                </div>
              </article>
            </RevealAnimation>
          ))}
        </div>
      </div>
    </section>
  );
}
