'use client';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowCounterClockwiseIcon,
  PlayIcon,
  PauseIcon,
  MinusIcon,
  PlusIcon,
  CrosshairIcon,
  WaveformIcon,
  PathIcon,
} from '@phosphor-icons/react';
import { Copy } from '../lab';
import { add, binary, stops, type Snapshot } from './operation';
import { createAtlas } from './camera';
import type { Action } from './atlas';
import './pathway.css';

const names = [
  'Die floorplan',
  'Processor core',
  'Register file',
  'Arithmetic logic unit',
  'Full adder',
  'AND cell',
  'CMOS NAND',
  'Arithmetic logic unit',
  'Processor core',
];
const tips = [
  'Tap the core to zoom in',
  'Inspect the registers or ALU',
  'Tap R1 or R2 bits to toggle them',
  'Tap a full adder to inspect it',
  'Tap the highlighted AND gate',
  'Tap NAND to inspect its switches',
  'Tap a switch to toggle its input',
  'Tap a lane to revisit its gates',
  'Tap CLK to capture the sum',
];
const rtl = `module add4 (
    input wire clk, write_enable,
    input wire [3:0] r1, r2,
    output reg [3:0] r3,
    output wire carry
);
    wire [3:0] sum;
    assign {carry, sum} = {1'b0, r1} + {1'b0, r2};

    always @(posedge clk)
        if (write_enable)
            r3 <= sum;
endmodule`;

function readout(s: Snapshot) {
  const { a, b, bit, lanes, value, carry, stored } = s;
  const { x, y, p, g, sum, cin, carry: out } = lanes[bit];
  return [
    `ADD R3, R1, R2   ·   ${a} + ${b}`,
    'src R1, R2   →   ADD   →   R3',
    `A ${binary(a)}   B ${binary(b)}`,
    `${a} + ${b} = ${a + b}   ·   C = ${carry}`,
    `${x} + ${y} + ${cin} = ${sum} + 2×${out}   ·   P = ${p}`,
    `NAND ${1 - g}   →   AND ${g}`,
    `A${bit} = ${x}   B${bit} = ${y}   Y = ${1 - g}`,
    `${carry} | ${binary(value)}   =   ${carry}×16 + ${value}`,
    `Sum ${binary(value)}   R3 ${binary(stored)}`,
  ][s.step];
}
function MapViewer({
  snapshot,
  signals,
  action,
  pause,
  toggle,
}: {
  snapshot: Snapshot;
  signals: boolean;
  action: (action: Action) => void;
  pause: () => void;
  toggle: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    scale = useRef<HTMLSpanElement>(null);
  const viewer = useRef<ReturnType<typeof createAtlas> | null>(null);
  const onAction = useEffectEvent(action),
    onExplore = useEffectEvent(pause);
  const current = useEffectEvent(() => snapshot);
  useEffect(() => {
    const atlas = createAtlas(canvas.current!, scale.current!, current(), onAction, onExplore);
    viewer.current = atlas;
    return () => {
      atlas.dispose();
      viewer.current = null;
    };
  }, []);
  useEffect(() => {
    viewer.current?.update(snapshot, signals);
  }, [snapshot, signals]);
  return (
    <div className="mapboard">
      <div className="map-hud">
        <span>
          <CrosshairIcon />
          {names[snapshot.step]}
        </span>
        <span ref={scale}>1.0×</span>
      </div>
      <canvas
        tabIndex={0}
        ref={canvas}
        aria-label={
          names[snapshot.step] +
          '. Use left and right arrows to move between steps. Plus and minus zoom this view.'
        }
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') viewer.current?.zoom(1.4);
          if (e.key === '-') viewer.current?.zoom(1 / 1.4);
          if (e.key === '0') viewer.current?.reset();
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            action({
              step: Math.max(0, Math.min(8, snapshot.step + (e.key === 'ArrowRight' ? 1 : -1))),
            });
          }
        }}
      />
      <div className="map-foot">
        <span>{tips[snapshot.step]}</span>
        <div>
          <button
            title="Toggle signal motion"
            aria-label="Signal motion"
            aria-pressed={signals}
            onClick={toggle}
          >
            <WaveformIcon />
          </button>
          <button
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => viewer.current?.zoom(1 / 1.4)}
          >
            <MinusIcon />
          </button>
          <button title="Zoom in" aria-label="Zoom in" onClick={() => viewer.current?.zoom(1.4)}>
            <PlusIcon />
          </button>
          <button title="Recenter" aria-label="Recenter" onClick={() => viewer.current?.reset()}>
            <CrosshairIcon />
          </button>
        </div>
      </div>
    </div>
  );
}

function Bits({
  name,
  value,
  bit,
  change,
}: {
  name: string;
  value: number;
  bit: number;
  change: (i: number) => void;
}) {
  return (
    <div className="bit-row">
      <span>{name}</span>
      {[3, 2, 1, 0].map((i) => (
        <button
          key={i}
          className={bit === i ? 'traced' : ''}
          aria-pressed={!!((value >> i) & 1)}
          aria-label={name + ' bit ' + i}
          onClick={() => change(i)}
        >
          {(value >> i) & 1}
        </button>
      ))}
      <span>{value}</span>
    </div>
  );
}

export function Pathway() {
  const [step, setStep] = useState(0),
    [bit, setBit] = useState(1);
  const [a, setA] = useState(7),
    [b, setB] = useState(3);
  const [stored, setStored] = useState(0),
    [captured, setCaptured] = useState(false);
  const [playing, setPlaying] = useState(false),
    [signals, setSignals] = useState(true);
  const [visible, setVisible] = useState(true);
  const stage = useRef<HTMLDivElement>(null);
  const snapshot = useMemo(
    () => ({ ...add(a, b), step, bit, stored, captured }),
    [a, b, step, bit, stored, captured]
  );
  const stop = stops[step];

  function go(n: number, auto = false) {
    if (!auto) setPlaying(false);
    setStep(n);
    history.replaceState(history.state, '', '#step-' + n);
  }
  function action(event: Action) {
    setPlaying(false);
    if ('clock' in event) {
      clock();
      return;
    }
    if ('step' in event) {
      if (event.lane !== undefined) setBit(event.lane);
      go(event.step);
    } else {
      const flip = (v: number) => v ^ (1 << event.bit);
      if (event.input === 'a') setA(flip);
      else setB(flip);
      setCaptured(false);
    }
  }
  function clock() {
    setStored(snapshot.value);
    setCaptured(true);
    setPlaying(false);
  }
  const advance = useEffectEvent(() => {
    if (step === 8) clock();
    else go(step + 1, true);
  });
  useEffect(() => {
    const fromHash = () => {
      const match = /^#step-([0-8])$/.exec(location.hash);
      setPlaying(false);
      setStep(match ? Number(match[1]) : 0);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(stage.current!);
    const background = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener('visibilitychange', background);
    return () => {
      window.removeEventListener('hashchange', fromHash);
      document.removeEventListener('visibilitychange', background);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const timer = setTimeout(advance, step === 8 ? 3500 : 8500);
    return () => clearTimeout(timer);
  }, [playing, step, visible]);
  function play() {
    if (playing) {
      setPlaying(false);
      setSignals(false);
      return;
    }
    if (step === 8) {
      go(0);
      setStored(0);
      setCaptured(false);
    }
    setSignals(true);
    setPlaying(true);
  }
  return (
    <main className="pathway">
      <div className="tour-title">
        <div>
          <Link href="/docs">
            <ArrowLeftIcon /> All guides
          </Link>
          <span>/</span>
          <span>
            <PathIcon /> Pathway
          </span>
        </div>
        <h1>How a chip adds</h1>
      </div>
      <div className="journey" ref={stage}>
        <div className="journey-stops" role="group" aria-label="Pathway steps">
          {stops.map((item, i) => (
            <button
              key={item.short}
              title={item.title}
              aria-label={`Step ${i + 1} ${item.short}`}
              aria-current={i === step ? 'step' : undefined}
              onClick={() => go(i)}
            >
              <span>{'0' + (i + 1)}</span>
              <b>{item.short}</b>
            </button>
          ))}
        </div>
        <MapViewer
          snapshot={snapshot}
          signals={signals}
          action={action}
          pause={() => setPlaying(false)}
          toggle={() => setSignals(!signals)}
        />
        <div className="guide-panel">
          <div key={step} className="brief" aria-live="polite">
            <div className="stop-label">
              {'0' + (step + 1)} / 09 &nbsp; · &nbsp; {stop.short}
            </div>
            <h2>{stop.title}</h2>
            <p>{stop.body}</p>
          </div>
          <div className="live-values">
            <output aria-live="polite">{readout(snapshot)}</output>
            {step >= 3 && step <= 7 ? (
              <div className="bit-row choose">
                <span>Bit</span>
                {[3, 2, 1, 0].map((i) => (
                  <button
                    key={i}
                    aria-label={'Trace bit ' + i}
                    aria-pressed={bit === i}
                    onClick={() => {
                      setBit(i);
                      setPlaying(false);
                    }}
                  >
                    {i}
                  </button>
                ))}
                <span></span>
              </div>
            ) : null}
            <Bits
              name="R1"
              value={a}
              bit={step >= 3 && step <= 7 ? bit : -1}
              change={(bit) => action({ input: 'a', bit })}
            />
            <Bits
              name="R2"
              value={b}
              bit={step >= 3 && step <= 7 ? bit : -1}
              change={(bit) => action({ input: 'b', bit })}
            />
            {step === 8 ? (
              <button className="clock-it" onClick={clock}>
                <WaveformIcon />
                {captured ? 'Captured in R3' : 'Clock ↑  Write R3'}
              </button>
            ) : (
              <small>Tap a bit to change its value.</small>
            )}
          </div>
        </div>
        <div className="tour-buttons">
          <button className="play" onClick={play}>
            {playing ? (
              <PauseIcon weight="fill" />
            ) : step === 8 ? (
              <ArrowCounterClockwiseIcon />
            ) : (
              <PlayIcon weight="fill" />
            )}
            {playing ? 'Pause' : step === 8 ? 'Replay' : 'Play tour'}
          </button>
          <div>
            <button disabled={!step} aria-label="Previous step" onClick={() => go(step - 1)}>
              <ArrowLeftIcon />
            </button>
            <button className="forward" onClick={() => go((step + 1) % 9)}>
              {step === 8 ? 'Start over' : `Next · ${stops[step + 1].short}`}
              <ArrowRightIcon />
            </button>
          </div>
        </div>
      </div>
      <div className="reading">
        <div>
          <h2>Closer look</h2>
          <p>{stop.detail}</p>
        </div>
        <div>
          <h2>Try it</h2>
          <p>
            {
              [
                'Start the tour or tap the CPU core. Follow the change in scale as the map zooms into each circuit. The drawing is conceptual and the pulses show signal paths at a slowed pace.',
                'Compare the register addresses in the instruction with the live values. Toggle a bit in R1. The operand changes while the ADD instruction stays the same.',
                'Set R1 to 0101 and R2 to 0011. The decimal readouts should show 5 and 3. Predict the sum before opening the ALU.',
                'Select bit 0 to see why there is no incoming carry. Then select bit 1 and compare its inputs.',
                'Make the selected input bits different. P becomes one. Now the incoming carry determines whether this lane passes a carry onward.',
                'Set both selected bits high. NAND produces zero. Follow it through the inverter to see G change to one.',
                'Set the two selected bits to one. Both lower switches close and the output falls to zero. Turn either bit off to break that path and connect the output to VDD.',
                'Set R1 to 1111 and R2 to 0001. Check that every lane produces a carry, with four zero bits left in the sum.',
                'Write the value to R3. Flip a bit of R1 and compare Sum with R3. Clock again to store the new sum.',
              ][step]
            }
          </p>
        </div>
      </div>
      <details className="source">
        <summary>
          See the equivalent Verilog datapath <small>add4.v</small>
        </summary>
        <p>
          This example starts with R1 and R2 as inputs. It models the arithmetic and writeback,
          leaving out instruction decoding. Run a write before reading R3 in simulation.
        </p>
        <div className="code">
          <Copy text={rtl} />
          <pre>{rtl}</pre>
        </div>
      </details>
      <Link className="next" href="/docs/clock-tree">
        <span>Related model</span>Clock distribution <ArrowRightIcon />
      </Link>
    </main>
  );
}
