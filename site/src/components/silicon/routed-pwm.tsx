'use client';

import Image from 'next/image';
import { useState } from 'react';

const layouts = [
  {
    id: 'nangate45',
    name: 'Nangate45',
    width: '24.065',
    wire: 456,
    vias: 464,
    slack: '7.744',
    checks: 'DRC clean',
  },
  {
    id: 'sky130hd',
    name: 'Sky130 HD',
    width: '47.030',
    wire: 834,
    vias: 434,
    slack: '6.750',
    checks: 'DRC and LVS clean',
  },
];
const stages = [
  ['place', 'Placement'],
  ['cts', 'Clock tree'],
  ['route', 'Routing'],
];

export function RoutedPwm() {
  const [stage, setStage] = useState('route');
  return (
    <section className="main-container space-y-7 py-16" aria-label="PWM layout comparison">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl space-y-4">
          <p className="font-ibm-plex-mono text-accent text-xs tracking-widest uppercase">
            PWM · 100 MHz target
          </p>
          <h2 className="font-manrope text-4xl tracking-tight md:text-5xl">
            One design, <em className="font-instrument-serif text-white/60">two layouts.</em>
          </h2>
          <p className="text-white/65">
            Compare the same RTL on two cell libraries. These OpenROAD images come from the x64
            Linux environment bundled with the Windows installer, tested under emulation. The
            numbers below show final routing and timing results.
          </p>
        </div>
        <div
          role="group"
          aria-label="Layout stage"
          className="inline-flex rounded-full border border-white/15 p-1"
        >
          {stages.map(([id, label]) => (
            <button
              key={id}
              aria-pressed={stage === id}
              onClick={() => setStage(id)}
              className="aria-pressed:bg-accent cursor-pointer rounded-full px-3 py-2.5 text-sm text-white/70 active:brightness-110 aria-pressed:text-black sm:px-5"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {layouts.map((l) => {
          const src = `/images/silicon/pwm/${l.id}-${stage}.png`;
          return (
            <article
              key={l.id}
              className="rounded-2xl border border-white/10 bg-[#0b1218] p-5 sm:p-7"
            >
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-xl font-medium">{l.name}</h3>
                <span className="font-ibm-plex-mono text-accent text-xs">{l.checks} ✓</span>
              </div>
              <a
                href={src}
                target="_blank"
                rel="noopener"
                className="block rounded-lg bg-black"
                aria-label={`Open full-size ${l.name} ${stage} image`}
              >
                <Image
                  src={src}
                  alt={`PWM ${stage} on ${l.name}`}
                  width={1600}
                  height={1600}
                  className="mx-auto aspect-square h-auto w-full max-w-[440px] object-contain"
                  sizes="(min-width: 768px) 440px, 88vw"
                />
              </a>
              <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  ['Die width', l.width + ' µm'],
                  ['Wire length', l.wire + ' µm'],
                  ['Vias', l.vias],
                  ['Setup slack', '+' + l.slack + ' ns'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-white/55">{k}</dt>
                    <dd className="font-ibm-plex-mono mt-1 text-sm">{v}</dd>
                  </div>
                ))}
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
}
