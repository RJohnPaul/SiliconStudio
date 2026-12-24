'use client';
import { useState } from 'react';
import data from '../../../public/research/timing.json';
import './sweep.css';

export function BenchChart() {
  const [index, setIndex] = useState(1);
  const { median } = data.cases[index];
  const max = Math.max(...Object.values(median));
  return (
    <figure className="sweep">
      <div className="sw-top">
        <span>02 / Endpoints</span>
        <div role="group" aria-label="Endpoint count">
          {data.cases.map(({ endpoints }, i) => (
            <button key={i} onClick={() => setIndex(i)} aria-pressed={index === i}>
              {endpoints.toLocaleString('en-US')}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-6 p-6" aria-live="polite">
        {(['original', 'revised', 'studio', 'rust'] as const).map((key, i) => (
          <div key={key}>
            <div className="mb-2 flex justify-between gap-2">
              <span>
                {
                  [
                    'TypeScript v1',
                    'TypeScript fallback',
                    'Studio 1.141.5',
                    'Native Rust prototype',
                  ][i]
                }
              </span>
              <span className="font-ibm-plex-mono">{median[key].toFixed(2)} µs</span>
            </div>
            <div className="sw-track" aria-hidden="true">
              <i
                style={{
                  width: (100 * median[key]) / max + '%',
                  background: ['#8b99a9', '#b0c2d0', '#61e2cc', '#9eaaff'][i],
                }}
              />
            </div>
          </div>
        ))}
      </div>
      <figcaption>
        {index ? 'Synthetic' : 'PWM route'} · Median time per chart · Lower is faster
        <a download href="/research/timing.json">
          Samples ↓
        </a>
      </figcaption>
    </figure>
  );
}
