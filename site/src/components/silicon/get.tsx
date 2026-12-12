'use client';

import RevealAnimation from '@/src/components/animation/reveal-animation';
import FaultyTerminal from '@/src/components/reactbits/FaultyTerminal';
import Stepper, { Step } from '@/src/components/reactbits/Stepper';
import { useDesktop } from '@/src/hooks/use-desktop';
import { AppleLogoIcon, CheckIcon, CopyIcon, WarningIcon } from '@phosphor-icons/react';
import Image from 'next/image';
import { type CSSProperties, useState } from 'react';
import { DynamicButton } from './ui/dynamic-button';

/** Built by `./scripts/silicon-studio.sh dmg` in each app and attached to the GitHub release. */
const RELEASES = 'https://github.com/RJohnPaul/SiliconStudio/releases/download';

const DMGS = [
  {
    name: 'Silicon Studio',
    icon: '/images/silicon/icon.png',
    version: '1.141.2',
    file: 'Silicon-Studio-1.141.2-arm64.dmg',
    usp: 'Verilog to GDSII on your Mac: lint, simulate, synthesize, place and route and sign off on open EDA tools, with Flip, a local assistant that reads your reports.',
  },
  {
    name: 'Gamify Studio',
    icon: '/images/silicon/gamify-icon.png',
    version: '1.141.1',
    file: 'Gamify-Studio-1.141.1-arm64.dmg',
    usp: 'The same flow as a game for learning digital design: a 12-lesson campaign graded by the real tools, XP and levels, daily quests, streaks and 28 achievements.',
  },
];

function Downloads() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {DMGS.map((d, i) => (
        <RevealAnimation key={d.name} delay={0.1 + i * 0.1}>
          <div className="bg-background-5 flex h-full flex-col gap-5 rounded-[20px] border border-white/8 p-8">
            <div className="flex items-center gap-4">
              <Image src={d.icon} alt="" width={48} height={48} className="size-12 rounded-xl" />
              <div>
                <p className="font-manrope text-tagline-1 font-medium text-white/92">{d.name}</p>
                <p className="font-ibm-plex-mono text-tagline-4 text-white/40">
                  v{d.version} · macOS · Apple Silicon
                </p>
              </div>
            </div>
            <p className="text-tagline-2 flex-1 text-white/60">{d.usp}</p>
            <a
              href={`${RELEASES}/v${d.version}/${d.file}`}
              className="font-manrope text-tagline-2 bg-accent inline-flex w-max items-center gap-2 rounded-full px-4 py-2 font-medium text-black transition-opacity hover:opacity-85"
            >
              <AppleLogoIcon size={16} weight="fill" aria-hidden />
              Download .dmg
            </a>
          </div>
        </RevealAnimation>
      ))}
    </div>
  );
}

/** The build, from scripts/silicon-studio.sh and scripts/setup-eda-tools.sh. */
const STEPS = [
  {
    title: 'Setup',
    text: 'Install the npm packages and compile the IDE. Once per checkout.',
    cmds: ['./scripts/silicon-studio.sh setup'],
  },
  {
    title: 'Tools',
    text: 'The open EDA tool chain, from Homebrew and the bundled installers.',
    cmds: ['./scripts/setup-eda-tools.sh'],
  },
  {
    title: 'Run',
    text: 'Open the desktop app, or build a signed DMG into ../dist that bundles OpenROAD.',
    cmds: ['./scripts/silicon-studio.sh desktop', './scripts/silicon-studio.sh dmg'],
  },
];

function Command({ cmd }: { cmd: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      setState('done');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 1800);
  };
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/8 bg-black/50 py-2 pr-2 pl-3">
      <code className="font-ibm-plex-mono text-tagline-3 truncate text-white/85">
        <span className="text-accent select-none">$ </span>
        {cmd}
      </code>
      <DynamicButton
        label={state === 'done' ? 'Copied' : state === 'failed' ? 'Failed' : 'Copy'}
        icon={
          state === 'done' ? (
            <CheckIcon size={13} weight="bold" className="text-accent" aria-hidden />
          ) : state === 'failed' ? (
            <WarningIcon size={13} weight="bold" aria-hidden />
          ) : (
            <CopyIcon size={13} aria-hidden />
          )
        }
        onClick={copy}
        className="font-manrope text-tagline-4 shrink-0 cursor-pointer rounded-full border border-white/15 px-2.5 py-1 font-medium text-white/70 transition-colors hover:border-white/30 hover:text-white"
      />
    </div>
  );
}

export function Get() {
  const desktop = useDesktop();
  return (
    <section id="get" className="bg-background-6 space-y-16 py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-10">
        <RevealAnimation delay={0.1}>
          <h2 className="font-manrope text-manrope-heading-4 md:text-manrope-heading-3 text-center font-medium text-white/92">
            Two apps.{' '}
            <span className="font-instrument-serif text-white/50 italic">Pick one, or both.</span>
          </h2>
        </RevealAnimation>
        <Downloads />
        <p className="text-tagline-3 text-center text-white/45">
          Ad-hoc signed: on first launch run{' '}
          <code className="font-ibm-plex-mono text-white/70">
            xattr -dr com.apple.quarantine &quot;/Applications/&lt;App&gt;.app&quot;
          </code>
          . Both install side by side and share the EDA tools.
        </p>
      </div>
      <div className="main-container grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-4 lg:col-span-5">
          <RevealAnimation delay={0.1}>
            <h2 className="font-manrope text-manrope-heading-4 md:text-manrope-heading-3 font-medium text-white/92">
              Or build it{' '}
              <span className="font-instrument-serif text-white/50 italic">in three steps.</span>
            </h2>
          </RevealAnimation>
          <RevealAnimation delay={0.2}>
            <p className="text-tagline-1 max-w-[28rem] text-white/60">
              Apple Silicon, Node 24 and Homebrew. Each step is one script; the DMG bundles
              OpenROAD.
            </p>
          </RevealAnimation>
          <RevealAnimation delay={0.3}>
            <p className="text-tagline-2 max-w-[28rem] text-white/50">
              For Flip, install{' '}
              <a
                href="https://ollama.com"
                className="text-accent underline decoration-1 underline-offset-4"
              >
                Ollama
              </a>{' '}
              and click Install Flip&apos;s Model when Tapeout is out. Until then, pull any
              chat model, for example qwen3:4b-instruct.
            </p>
          </RevealAnimation>
        </div>

        <RevealAnimation delay={0.2}>
          <div className="relative isolate flex min-h-[460px] items-center justify-center overflow-hidden rounded-[28px] border border-white/8 bg-[#040506] p-4 sm:p-8 lg:col-span-7">
            {/* A phosphor screen behind the steps (React Bits FaultyTerminal), dimmed so it reads as texture. Desktop only. */}
            {desktop && (
              <div aria-hidden className="absolute inset-0 -z-10 opacity-70">
                <FaultyTerminal
                  tint="#2dd4bf"
                  glyphs="characters"
                  scale={1.6}
                  digitSize={1.3}
                  timeScale={0.35}
                  brightness={0.55}
                  glow={0.6}
                  curvature={0.12}
                  vignette={0.5}
                  mouseStrength={0.3}
                  clickEffect="none"
                  variation={4}
                />
              </div>
            )}
            <Stepper
              width={520}
              accentColor="#2dd4bf"
              nextButtonText="Next"
              completeButtonText="Done"
              style={{ '--stepper-frame': 'rgba(8, 9, 12, 0.72)' } as CSSProperties}
              completedContent={
                <div className="space-y-2 py-2">
                  <p className="font-manrope text-tagline-1 font-medium text-white/92">
                    That is the whole build.
                  </p>
                  <p className="text-tagline-2 text-white/55">
                    Open a folder with a silicon.json, or start from the PWM template and run the
                    flow.
                  </p>
                </div>
              }
            >
              {STEPS.map((s) => (
                <Step key={s.title} title={s.title}>
                  <div className="space-y-3">
                    <p className="text-tagline-2 text-white/60">{s.text}</p>
                    {s.cmds.map((c) => (
                      <Command key={c} cmd={c} />
                    ))}
                  </div>
                </Step>
              ))}
            </Stepper>
          </div>
        </RevealAnimation>
      </div>
    </section>
  );
}
