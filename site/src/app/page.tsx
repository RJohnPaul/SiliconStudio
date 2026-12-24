import SmoothScrollProvider from '../components/animation/smooth-scroll';
import SiteFooter from '../components/silicon/site-footer';
import SiteNav from '../components/silicon/site-nav';
import { Suspense } from 'react';
import { Explorer } from '../components/docs/explorer';
import Link from 'next/link';
import { DesignLab } from '../components/silicon/design-lab';
import { EvalBar } from '../components/silicon/eval-bar';
import { Example } from '../components/silicon/example';
import { Pricing } from '../components/silicon/pricing';
import { Faq } from '../components/silicon/faq';
import { Flip } from '../components/silicon/flip';
import { Flow } from '../components/silicon/flow';
import { Gamify } from '../components/silicon/gamify';
import { Get } from '../components/silicon/get';
import { Journal, Library } from '../components/silicon/journal';
import { Hero } from '../components/silicon/hero';
import { Model } from '../components/silicon/model';
import { RoutedPwm } from '../components/silicon/routed-pwm';
import { Screens } from '../components/silicon/screens';
import { Tools } from '../components/silicon/tools';
import { Training } from '../components/silicon/training';

const Landing = () => (
  <>
    <Hero />
    <section
      id="explore"
      className="main-container grid items-center gap-10 py-20 lg:grid-cols-[2fr_3fr] lg:gap-16"
    >
      <div className="space-y-6">
        <span className="font-ibm-plex-mono text-accent text-xs tracking-widest uppercase">
          Interactive 3D lab
        </span>
        <h2 className="font-manrope text-5xl leading-tight tracking-tight md:text-6xl">
          Inside the <span className="font-instrument-serif text-white/60 italic">silicon.</span>
        </h2>
        <p className="max-w-sm text-lg leading-relaxed text-white/65">
          Lift the logic blocks, follow a signal between metal layers or see how a detour changes
          the clock tree.
        </p>
        <div className="flex flex-wrap gap-6 text-sm font-semibold">
          <Link className="text-accent" href="/docs">
            Browse the guides →
          </Link>
          <Link className="text-white/80" href="/docs/counter">
            Build a counter →
          </Link>
        </div>
      </div>
      <Explorer home />
    </section>
    <DesignLab />
    <Flow />
    <RoutedPwm />
    <Journal />
    <Model />
    <Training />
    <Example />
    <EvalBar />
    <Flip />
    <Gamify />
    <Screens />
    <Tools />
    <Library />
    <Pricing />
    <Faq />
    <Get />
  </>
);

export default function Page() {
  return (
    <Suspense>
      <SmoothScrollProvider>
        <SiteNav />
        <main className="bg-background-6 text-white">
          <Landing />
        </main>
        <SiteFooter />
      </SmoothScrollProvider>
    </Suspense>
  );
}
