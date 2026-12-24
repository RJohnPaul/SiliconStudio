'use client';

import { useState } from 'react';
import { SectionHeading } from './section-heading';

const samples = [0, 8, 12, 4, 6, 3, 1, 0];
const bits = (n: number) => n.toString(2).padStart(4, '0');
const grant = (n: number) => n & -n;
const lanes = [3, 2, 1, 0];

export function DesignLab() {
  const [request, setRequest] = useState(11);
  const [history, setHistory] = useState(samples);
  const winner = grant(request);
  return (
    <section
      id="examples"
      className="main-container grid items-center gap-10 py-16 lg:grid-cols-[2fr_3fr] lg:gap-16"
    >
      <div className="space-y-6">
        <SectionHeading
          align="left"
          badge="Six starter projects"
          title="Who gets the bus?"
          accent="You decide."
          text="Try the priority arbiter. Toggle the request lines, then clock the circuit. The lowest numbered active lane wins for that cycle."
        />
        <p className="text-tagline-2 text-white/65">
          In Studio, set the width from 2 to 32, choose the clock period and target Nangate45 or
          Sky130 HD. The arbiter, FIFO, ALU and serializer include self-checking testbenches. Also
          try PWM and the Johnson counter.
        </p>
        <p className="font-ibm-plex-mono text-accent text-sm">Flip → /testplan arbiter</p>
      </div>
      <div className="rounded-3xl border border-white/12 bg-[#0b1218] p-5 shadow-2xl sm:p-8">
        <div className="font-ibm-plex-mono flex items-center justify-between text-xs tracking-widest text-white/65 uppercase">
          <span>Request [3:0]</span>
          <button
            className="cursor-pointer p-2 text-white/80 hover:text-white"
            onClick={() => {
              setRequest(0);
              setHistory(samples.map(() => 0));
            }}
          >
            Reset
          </button>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2 sm:gap-4">
          {lanes.map((i) => {
            const on = Boolean(request & (1 << i));
            return (
              <button
                key={i}
                aria-label={`Request lane ${i}`}
                aria-pressed={on}
                onClick={() => setRequest((v) => v ^ (1 << i))}
                className={`font-ibm-plex-mono flex cursor-pointer flex-col items-center gap-1 rounded-xl border py-3 active:brightness-125 motion-safe:transition-colors ${on ? 'border-accent/60 bg-accent/10 text-accent' : 'border-white/12 bg-white/3 text-white/60'}`}
              >
                <span className="text-xs">REQ {i}</span>
                <span className="text-2xl">{Number(on)}</span>
              </button>
            );
          })}
        </div>
        <svg viewBox="0 0 480 88" aria-hidden className="w-full">
          {lanes.map((i, idx) => (
            <path
              key={i}
              d={`M${60 + idx * 120} 0v15l${(1.5 - idx) * 34} 34v10`}
              fill="none"
              stroke={winner === 1 << i ? '#2dd4bf' : '#33414e'}
              strokeWidth="2"
            />
          ))}
          <rect
            x="78"
            y="56"
            width="324"
            height="31"
            rx="8"
            fill="#122c30"
            stroke="#2dd4bf"
            strokeOpacity=".55"
          />
          <text
            x="240"
            y="77"
            fill="#82e8db"
            textAnchor="middle"
            fontFamily="monospace"
            fontSize="15"
            letterSpacing="2"
          >
            PRIORITY ARBITER
          </text>
        </svg>
        <div className="my-6 flex flex-wrap items-center justify-between gap-4">
          <output className="font-ibm-plex-mono text-sm text-white/75">
            Next grant <strong className="text-accent">{bits(winner)}</strong>
          </output>
          <button
            onClick={() => setHistory((h) => [...h.slice(1), request])}
            className="bg-accent cursor-pointer rounded-full px-5 py-3 text-sm font-semibold text-black active:scale-[.97] motion-safe:transition-transform"
          >
            Clock ↑
          </button>
        </div>
        <svg
          viewBox="0 0 480 160"
          className="w-full"
          role="img"
          aria-label="Grant waveforms for the last eight clock edges"
        >
          {history.map((_, n) => (
            <path key={n} d={`M${80 + n * 50} 0v160`} stroke="#ffffff22" strokeDasharray="3 5" />
          ))}
          {lanes.map((i, row) => (
            <g key={i} transform={`translate(0 ${row * 40})`}>
              <text y="25" fontSize="15" fontFamily="monospace" fill="#aabcc6">
                GNT {i}
              </text>
              <path
                d={history
                  .map((n, j) => `${j ? 'V' : 'M80 '}${grant(n) === 1 << i ? 9 : 31}h50`)
                  .join(' ')}
                stroke="#2dd4bf"
                fill="none"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </svg>
        <p className="font-ibm-plex-mono mt-4 text-sm text-white/70" aria-live="polite">
          Latched grant {bits(grant(history[7]))} ·{' '}
          {history[7] ? `Lane ${Math.log2(grant(history[7]))} wins` : 'Idle'}
        </p>
      </div>
    </section>
  );
}
