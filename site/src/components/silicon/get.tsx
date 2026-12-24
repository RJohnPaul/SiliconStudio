'use client';

import RevealAnimation from '@/src/components/animation/reveal-animation';
import FaultyTerminal from '@/src/components/reactbits/FaultyTerminal';
import Stepper, { Step } from '@/src/components/reactbits/Stepper';
import { useDesktop } from '@/src/hooks/use-desktop';
import {
  AppleLogoIcon,
  WindowsLogoIcon,
  CheckIcon,
  CopyIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import Image from 'next/image';
import { type CSSProperties, useState } from 'react';
import { DynamicButton } from './ui/dynamic-button';

const latest = 'https://github.com/RJohnPaul/SiliconStudio/releases/latest/download';

const platforms = [
  {
    name: 'Mac',
    icon: AppleLogoIcon,
    target: 'Apple Silicon · macOS 14+',
    file: 'Silicon-Studio-arm64.dmg',
    label: 'Download Mac DMG',
    note: 'OpenROAD runs natively on Apple Silicon. The PWM example reached GDSII in about 10 seconds on an M2 Max. Drag the app into Applications, then use Set Up Tools with Homebrew.',
  },
  {
    name: 'Windows',
    icon: WindowsLogoIcon,
    target: 'Windows 11 x64 · AVX2 · WSL 2 preview',
    file: 'Silicon-Studio-Setup-x64.exe',
    label: 'Download Windows EXE',
    note: 'The Windows editor runs the built-in flow through WSL 2. Setup imports the tools and tests a PWM design through GDSII. Enable virtualization and allow a restart if requested. Flip setup downloads Ollama (2.1 GB) if missing.',
  },
];

function Downloads() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {platforms.map(({ name, icon: Icon, file, target, note, label }, i) => (
        <RevealAnimation key={name} delay={0.1 + i * 0.1}>
          <div className="bg-background-5 flex h-full flex-col gap-5 rounded-[20px] border border-white/10 p-6 sm:p-8">
            <div className="flex items-center gap-4">
              <Icon size={40} weight="fill" aria-hidden className="text-accent shrink-0" />
              <div>
                <h3 className="font-manrope text-xl font-medium">Silicon Studio for {name}</h3>
                <p className="font-ibm-plex-mono mt-1 text-xs text-white/60">v1.141.6 · {target}</p>
              </div>
            </div>
            <p className="text-tagline-2 flex-1 text-white/65">{note}</p>
            <div className="flex flex-wrap items-center gap-5">
              <a
                href={`${latest}/${file}`}
                className="font-manrope bg-accent rounded-full px-5 py-3 font-semibold text-black hover:brightness-110 active:scale-[.98]"
              >
                {label}
              </a>
              <a
                href={`${latest}/${file}.sha256`}
                aria-label={`SHA-256 checksum for ${name}`}
                className="font-ibm-plex-mono text-xs text-white/65 hover:text-white"
              >
                SHA-256 ↗
              </a>
            </div>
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
            Get Silicon Studio.{' '}
            <span className="font-instrument-serif text-white/50 italic">
              Choose your platform.
            </span>
          </h2>
        </RevealAnimation>
        <Downloads />
        <p className="text-tagline-3 text-center text-white/45">
          The Mac build is ad-hoc signed. The unsigned Windows preview awaits native Windows
          validation.
        </p>
        <a
          className="mx-auto flex w-fit items-center gap-3 text-white/75 hover:text-white"
          href="https://github.com/RJohnPaul/SiliconStudio/releases/download/v1.141.1/Gamify-Studio-1.141.1-arm64.dmg"
        >
          <Image src="/images/silicon/gamify-icon.png" alt="" width={32} height={32} />
          Download Gamify Studio for Apple Silicon ↗
        </a>
      </div>
      <div className="main-container grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-4 lg:col-span-5">
          <RevealAnimation delay={0.1}>
            <h2 className="font-manrope text-manrope-heading-4 md:text-manrope-heading-3 font-medium text-white/92">
              Or build for Mac{' '}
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
              and click Install Flip&apos;s Model to load the bundled Tapeout weights.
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
