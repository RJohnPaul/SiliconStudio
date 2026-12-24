import RevealAnimation from '@/src/components/animation/reveal-animation';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr';
import { TactileLink } from './ui/tactile-button';
import Link from 'next/link';
import Image from 'next/image';
import { HeroBeam } from './hero-beam';

/** Numbers measured with the bundled OpenROAD on an Apple M2 Max (SILICON_STUDIO.md). */
const proof = [
  { value: '~10 s', label: 'from Verilog to GDSII' },
  { value: '0', label: 'DRC violations after routing, with equivalence proven' },
  { value: '443 MHz', label: 'signoff fmax, with +7.74 ns of slack' },
];

export function Hero() {
  return (
    <section
      id="top"
      className="relative overflow-hidden bg-[radial-gradient(90%_60%_at_50%_0%,rgb(45_212_191/0.13)_0%,transparent_60%)] pt-32 pb-16 md:pt-40 lg:bg-none lg:pb-24"
    >
      {/* A die-grid backdrop, after Magic UI's GridPattern: 32 px cells faded out from the top centre. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 [background-image:linear-gradient(rgb(255_255_255/0.045)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.045)_1px,transparent_1px)] [mask-image:radial-gradient(60%_45%_at_50%_10%,#000_20%,transparent_100%)] [background-size:32px_32px]"
      />
      <div className="main-container relative space-y-14 lg:space-y-19">
        <div className="relative z-10 space-y-3 text-center lg:max-w-[44rem] lg:text-left">
          <div className="mb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 lg:justify-start">
            <a href="https://github.com/RJohnPaul/SiliconStudio/releases/latest"
              className="font-ibm-plex-mono text-accent rounded-full border border-teal-300/25 bg-teal-300/5 px-3 py-1 text-xs hover:bg-teal-300/10">
              Latest · v1.141.6 ↗
            </a>
            <Link href="/docs/rust-study" className="group inline-flex items-center gap-2 text-sm text-white/75 hover:text-white">
              <Image src="/images/silicon/rust.svg" alt="" width={23} height={23}
                className="invert motion-safe:transition-transform motion-safe:group-hover:rotate-45" />
              Timing engine built with Rust
              <span className="font-ibm-plex-mono text-xs text-white/60">since v1.141.5</span>
            </Link>
          </div>
          <RevealAnimation delay={0.1}>
            <h1 className="text-manrope-heading-3 md:text-manrope-heading-2 lg:text-manrope-heading-1 font-medium text-white/95">
              RTL to GDSII,{' '}
              <span className="font-instrument-serif text-is-heading-3 md:text-is-heading-2 lg:text-is-heading-1 pb-1 leading-[1.1] font-normal text-white/55 italic lg:block">
                on Mac and Windows.
              </span>
            </h1>
          </RevealAnimation>

          <RevealAnimation delay={0.2}>
            <p className="text-tagline-1 mx-auto max-w-[34rem] text-white/60 lg:mx-0">
              Write Verilog, inspect waveforms and route a chip in one IDE. Run natively on Apple
              Silicon or use the bundled Linux tools through WSL 2 on Windows.
            </p>
          </RevealAnimation>

          <RevealAnimation delay={0.3}>
            <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row md:mt-12 lg:justify-start">
              <TactileLink href="#get">
                Get Silicon Studio
                <ArrowRightIcon
                  aria-hidden
                  size={16}
                  weight="bold"
                  className="transition-transform duration-300 group-hover/tactile:translate-x-0.5"
                />
              </TactileLink>
              <TactileLink href="#explore" tone="graphite">
                Explore in 3D
              </TactileLink>
            </div>
          </RevealAnimation>
        </div>

        <RevealAnimation delay={0.4}>
          <HeroBeam>
            <Image
              src="/images/silicon/editor.png"
              alt="Silicon Studio with a Verilog file, the flow cockpit and Flip in the side bar"
              width={1600}
              height={1000}
              className="size-full"
              sizes="(max-width: 1290px) 100vw, 1180px"
              priority
            />
          </HeroBeam>
        </RevealAnimation>

        <div className="mx-auto max-w-[1180px]">
          <p className="font-ibm-plex-mono text-accent mb-4 text-xs tracking-widest uppercase">
            Measured on Apple M2 Max · PWM · Nangate45
          </p>
          <dl className="mx-auto grid max-w-[1180px] grid-cols-1 border-t border-white/10 sm:grid-cols-3">
            {proof.map((item, i) => (
              <RevealAnimation key={item.value} delay={0.1 + i * 0.1}>
                <div className="space-y-1.5 border-white/10 py-6 max-sm:border-b sm:px-6 sm:py-8 sm:not-first:border-l">
                  <dt className="font-manrope text-manrope-heading-4 font-medium text-white/92">
                    {item.value}
                  </dt>
                  <dd className="text-tagline-2 text-white/50">{item.label}</dd>
                </div>
              </RevealAnimation>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
