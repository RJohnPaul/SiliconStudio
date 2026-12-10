'use client';

import RevealAnimation from '@/src/components/animation/reveal-animation';
import { SectionHeading } from './section-heading';
import { cn } from '@/src/utils/cn';
import { ScrambleText } from './ui/scramble-text';
import StatusMark from '@/src/components/reactbits/StatusMark';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

/** Auto-play: each step runs, then ticks done, then the next one starts. */
const RUN_MS = 1700;
const DONE_MS = 550;
const LOOP_MS = 2600;

/** The thirteen steps and their engines, from SILICON_STUDIO.md. */
const STEPS = [
  {
    group: 'RTL',
    name: 'Lint',
    engine: 'Verilator --lint-only -Wall, then a Yosys elaboration',
    out: 'Problems with file, line and column, and lint on save',
  },
  {
    group: 'RTL',
    name: 'Simulate',
    engine: 'iverilog -g2012 and vvp',
    out: 'PASS, FAIL or inconclusive, and a VCD in the waveform viewer',
  },
  {
    group: 'RTL',
    name: 'Formal',
    engine: 'Yosys sat -tempinduct (k-induction) on the properties under `ifdef FORMAL',
    out: 'Proven, failed with a counterexample, bounded or inconclusive',
  },
  {
    group: 'Synthesis',
    name: 'Synthesize',
    engine: 'Yosys and ABC mapped to the platform cells, then OpenSTA with ideal clocks',
    out: 'netlist.v, area, schematics and post-synthesis timing',
  },
  {
    group: 'Synthesis',
    name: 'Equivalence',
    engine: 'Yosys equiv_* induction and a bounded miter from reset',
    out: 'RTL and netlist proven equivalent, or a counterexample',
  },
  {
    group: 'Physical',
    name: 'Floorplan',
    engine: 'OpenROAD initialize_floorplan, IO placement, blockages, tap cells',
    out: 'Die and core size, utilization and a floorplan image',
  },
  {
    group: 'Physical',
    name: 'Power grid',
    engine: 'Platform PDN with pdngen, then check_power_grid',
    out: 'A checked power grid',
  },
  {
    group: 'Physical',
    name: 'Placement',
    engine: 'global_placement, repair_design, detailed_placement',
    out: 'HPWL, slack, density and congestion images',
  },
  {
    group: 'Physical',
    name: 'Clock tree',
    engine: 'clock_tree_synthesis and repair_timing -setup -hold',
    out: 'Skew, clock buffers and a clock-tree image',
  },
  {
    group: 'Physical',
    name: 'Routing',
    engine: 'global_route, antenna repair, TritonRoute detailed_route',
    out: 'Wirelength, vias, overflow and the DRC count',
  },
  {
    group: 'Signoff',
    name: 'Signoff',
    engine: 'OpenRCX extraction to SPEF, STA on parasitics, power and fmax',
    out: 'Timing, power and area reports, and an HTML timing report',
  },
  {
    group: 'Signoff',
    name: 'GDSII',
    engine: 'KLayout merges the routed DEF with the cell GDS',
    out: '6_final.gds, ready for the layout viewer',
  },
  {
    group: 'Signoff',
    name: 'Export',
    engine: 'Built in',
    out: 'A zip with sources, netlist, GDS, DEF, SPEF, reports and a SHA-256 manifest',
  },
];

const GROUPS = ['RTL', 'Synthesis', 'Physical', 'Signoff'];

export function Flow() {
  const [active, setActive] = useState(0);
  const [done, setDone] = useState(false);
  const [inView, setInView] = useState(false);
  const [held, setHeld] = useState(false);
  const section = useRef<HTMLElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const step = STEPS[active];
  const playing = inView && !held;

  useEffect(() => {
    const el = section.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const last = active === STEPS.length - 1;
    const t = setTimeout(
      () => {
        if (!done) setDone(true);
        else {
          setDone(false);
          setActive(last ? 0 : active + 1);
        }
      },
      done ? (last ? LOOP_MS : DONE_MS) : RUN_MS
    );
    return () => clearTimeout(t);
  }, [playing, active, done]);

  const pick = (i: number) => {
    setDone(false);
    setActive(i);
  };

  const onKey = (e: KeyboardEvent) => {
    const d =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (!d) {
      return;
    }
    e.preventDefault();
    const next = (active + d + STEPS.length) % STEPS.length;
    pick(next);
    tabs.current[next]?.focus();
  };

  return (
    <section ref={section} id="flow" className="py-16 md:py-24 lg:py-32">
      <div className="main-container space-y-10 md:space-y-14">
        <SectionHeading
          badge="The flow"
          title="One silicon.json."
          accent="Thirteen steps."
          text="Every run snapshots its inputs and records tool versions and digests, so any result can be reproduced."
        />

        <RevealAnimation delay={0.2}>
          <div
            className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8"
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
          >
            <div
              role="tablist"
              aria-label="Flow steps"
              aria-orientation="vertical"
              onKeyDown={onKey}
              className="bg-background-5 grid grid-cols-2 gap-x-6 gap-y-8 rounded-xl border border-white/8 p-6 sm:grid-cols-4 md:p-8 lg:col-span-7"
            >
              {GROUPS.map((group) => (
                <div key={group} className="space-y-3">
                  <p className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/35">
                    {group}
                  </p>
                  <ul className="space-y-1">
                    {STEPS.map((s, i) =>
                      s.group !== group ? null : (
                        <li key={s.name}>
                          <button
                            ref={(el) => {
                              tabs.current[i] = el;
                            }}
                            type="button"
                            role="tab"
                            aria-selected={i === active}
                            tabIndex={i === active ? 0 : -1}
                            onClick={() => pick(i)}
                            className={cn(
                              'text-tagline-2 flex w-full cursor-pointer items-center gap-2.5 rounded-[4px] px-2 py-1.5 text-left transition-colors duration-300',
                              i === active
                                ? 'bg-accent text-accent-ink font-medium'
                                : i < active
                                  ? 'text-white/75 hover:bg-white/5'
                                  : 'text-white/40 hover:bg-white/5'
                            )}
                          >
                            <span aria-hidden className="flex shrink-0">
                              <StatusMark
                                status={
                                  i < active || (i === active && done)
                                    ? 'done'
                                    : i === active
                                      ? 'running'
                                      : 'pending'
                                }
                                size={14}
                                strokeWidth={2.4}
                                dashes={6}
                                color={
                                  i === active
                                    ? 'var(--color-accent-ink)'
                                    : 'rgb(255 255 255 / 0.3)'
                                }
                                doneColor={
                                  i === active ? 'var(--color-accent-ink)' : 'var(--color-accent)'
                                }
                              />
                            </span>
                            {s.name}
                          </button>
                        </li>
                      )
                    )}
                  </ul>
                </div>
              ))}
            </div>

            <div
              role="tabpanel"
              aria-live={playing ? 'off' : 'polite'}
              className="bg-background-4 relative flex min-h-[300px] flex-col justify-between overflow-hidden rounded-xl border border-white/8 p-6 md:p-8 lg:col-span-5"
            >
              <div key={step.name} className="animate-[flow-swap_400ms_ease-out] space-y-6">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="font-instrument-serif text-is-heading-4 text-white/90">
                    <ScrambleText text={step.name} />
                  </h3>
                  <span className="font-ibm-plex-mono text-tagline-3 text-white/40">
                    {String(active + 1).padStart(2, '0')} of {STEPS.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <p className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/40">
                    Engine
                  </p>
                  <p className="font-ibm-plex-mono text-tagline-2 text-white/80">{step.engine}</p>
                </div>
                <div className="space-y-1.5">
                  <p className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/40">
                    You get
                  </p>
                  <p className="text-tagline-1 text-white/80">{step.out}</p>
                </div>
              </div>
              <div className="mt-8 h-px w-full bg-white/10" aria-hidden>
                <div
                  className="bg-accent h-px transition-[width] duration-500 ease-out"
                  style={{ width: `${((active + (done ? 1 : 0.5)) / STEPS.length) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </RevealAnimation>
      </div>
    </section>
  );
}
