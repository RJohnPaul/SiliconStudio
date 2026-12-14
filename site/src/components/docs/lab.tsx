'use client';
import { useState } from 'react';
import {
  DownloadSimpleIcon,
  LinkIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CopyIcon,
} from '@phosphor-icons/react';
import { project, trace, widths, clocks } from './counter';

export function Copy({ text, label = 'Copy' }: { text: string | (() => string); label?: string }) {
  const [status, setStatus] = useState('');
  return (
    <button
      className="tool"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === 'string' ? text : text());
          setStatus('Copied');
        } catch {
          setStatus('Copy blocked');
        }
        setTimeout(() => setStatus(''), 1800);
      }}
    >
      {label === 'Copy' ? <CopyIcon /> : <LinkIcon />}
      {status || label}
    </button>
  );
}

export function Lab({
  initial,
}: {
  initial: { bits: number; mhz: number; fault: boolean; cycle: number };
}) {
  const [bits, setBits] = useState(initial.bits),
    [mhz, setMhz] = useState(initial.mhz),
    [fault, setFault] = useState(initial.fault),
    [cycle, setCycle] = useState(initial.cycle);
  const [file, setFile] = useState<keyof ReturnType<typeof project>>('rtl/johnson_counter.v');
  const files = project(bits, mhz, fault),
    states = trace(bits, fault),
    expected = trace(bits, false);
  const period = 1000 / mhz;
  const dx = 640 / states.length;
  const height = bits * 34 + 52;
  async function download() {
    const { zipSync, strToU8 } = await import('fflate');
    const archive = zipSync(
      Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)]))
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([new Uint8Array(archive)], { type: 'application/zip' })
    );
    link.download = `johnson-${bits}bit-${mhz}MHz${fault ? '-fault' : ''}.zip`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  return (
    <>
      <div className="scope">
        <div className="controls">
          <label>
            Width
            <select
              value={bits}
              onChange={(e) => {
                setBits(+e.target.value);
                setCycle(Math.min(cycle, 2 * +e.target.value));
              }}
            >
              {widths.map((v) => (
                <option value={v} key={v}>
                  {v} bits
                </option>
              ))}
            </select>
          </label>
          <label>
            Clock
            <select value={mhz} onChange={(e) => setMhz(+e.target.value)}>
              {clocks.map((v) => (
                <option value={v} key={v}>
                  {v} MHz
                </option>
              ))}
            </select>
          </label>
          <button
            className="switch"
            role="switch"
            aria-checked={fault}
            onClick={() => setFault(!fault)}
          >
            <span />
            Feedback fault
          </button>
        </div>
        <div className="trace">
          <svg
            viewBox={`0 0 718 ${height}`}
            role="img"
            aria-label={`Johnson counter waveform over ${bits * 2} cycles`}
          >
            {states.map((s, i) => (
              <g key={i}>
                <path d={`M${64 + i * dx} 7V${height - 27}`} stroke="#ffffff19" />
                <text
                  x={64 + (i + 0.5) * dx}
                  y={height - 8}
                  textAnchor="middle"
                  fill={i === cycle ? '#feba80' : '#89979c'}
                >
                  {i}
                </text>
              </g>
            ))}
            <rect x={64 + cycle * dx} y="5" width={dx} height={height - 31} fill="#ffb37014" />
            {Array.from({ length: bits }, (_, row) => {
              const y = 17 + row * 34;
              return (
                <g key={row}>
                  <text x="12" y={y + 13} fill="#bdd2d1">
                    q[{bits - row - 1}]
                  </text>
                  <path
                    stroke={fault ? '#fb957d' : '#49dec4'}
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                    fill="none"
                    d={states
                      .map(
                        (v, i) =>
                          (i ? 'V' : 'M64 ') +
                          (y + (v[row] === '1' ? 0 : 18)) +
                          'H' +
                          (64 + (i + 1) * dx)
                      )
                      .join(' ')}
                  />
                  <circle
                    cx={64 + (cycle + 0.5) * dx}
                    cy={y + (states[cycle][row] === '1' ? 0 : 18)}
                    r="4"
                    fill="#ffc28c"
                  />
                </g>
              );
            })}
            <path
              d={`M${64 + (cycle + 0.5) * dx} 4V${height - 27}`}
              stroke="#ffb477"
              strokeDasharray="3 3"
            />
            {states.map((s, i) => (
              <rect
                key={i}
                x={64 + i * dx}
                y="0"
                width={dx}
                height={height}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onClick={() => setCycle(i)}
              />
            ))}
          </svg>
        </div>
        <div className="readout">
          <div className="step">
            <button
              aria-label="Previous cycle"
              disabled={!cycle}
              onClick={() => setCycle(cycle - 1)}
            >
              <CaretLeftIcon />
            </button>
            Cycle {cycle}
            <button
              aria-label="Next cycle"
              disabled={cycle === bits * 2}
              onClick={() => setCycle(cycle + 1)}
            >
              <CaretRightIcon />
            </button>
          </div>
          <span>{cycle * period} ns</span>
          <strong aria-live="polite">q = {states[cycle]}</strong>
          <span className={fault ? 'bad' : 'good'}>
            {fault ? 'Fails at cycle 1' : `${bits * 2} states`}
          </span>
        </div>
      </div>
      {fault && (
        <p className="warning">
          The faulty ZIP omits the inverter. At cycle {cycle}, the expected output is{' '}
          {expected[cycle]}. Turn off the fault to export the working design.
        </p>
      )}
      <div className="export">
        <button className="primary" onClick={download}>
          <DownloadSimpleIcon size={18} weight="bold" />
          Download {fault ? 'faulty ' : ''}project
        </button>
        <Copy
          label="Share setup"
          text={() => {
            const share = new URL('/docs/counter', location.origin);
            share.search = new URLSearchParams({
              bits: String(bits),
              mhz: String(mhz),
              fault: fault ? '1' : '0',
              cycle: String(cycle),
            }).toString();
            return share.href;
          }}
        />
      </div>
      <details className="source">
        <summary>
          Preview project files <small>4 files</small>
        </summary>
        <div className="tabs">
          {(Object.keys(files) as (keyof typeof files)[]).map((k) => (
            <button key={k} aria-pressed={k === file} onClick={() => setFile(k)}>
              {k.split('/').pop()}
            </button>
          ))}
        </div>
        <div className="code">
          <Copy text={files[file]} />
          <pre>{files[file]}</pre>
        </div>
      </details>
    </>
  );
}
