'use client';
import { useState } from 'react';
import Image from 'next/image';
import runs from '../../../public/research/pwm.json';
import './sweep.css';

export function Sweep() {
  const [current, select] = useState(1);
  const run = runs[current],
    base = runs[runs.length - 1];
  const saved = 100 * (1 - run.area / base.area);
  return (
    <figure className="sweep">
      <div className="sw-top">
        <span>01 / PWM width</span>
        <div role="group" aria-label="PWM width">
          {runs.map(({ bits }, i) => (
            <button key={bits} aria-pressed={current === i} onClick={() => select(i)}>
              {bits} bit
            </button>
          ))}
        </div>
      </div>
      <div className="sw-body">
        <div className="sw-map">
          <Image
            key={run.bits}
            width={1600}
            height={1600}
            src={`/research/pwm-${run.bits}.png`}
            alt={`OpenROAD routing of the ${run.bits}-bit PWM on Nangate45`}
            sizes="(max-width:600px) 80vw, 360px"
          />
        </div>
        <div className="sw-info" aria-live="polite">
          <div className="sw-label">Mapped area vs 8 bit</div>
          <strong>{saved ? '−' + saved.toFixed(1) + '%' : 'Baseline'}</strong>
          <div className="sw-track" aria-hidden="true">
            <i style={{ width: (run.sequential / base.area) * 100 + '%' }} />
            <i style={{ width: ((run.area - run.sequential) / base.area) * 100 + '%' }} />
          </div>
          <div className="sw-key">
            <span>Sequential</span>
            <span>Other logic</span>
          </div>
          <dl>
            {[
              ['Duty settings', 2 ** run.bits],
              ['Mapped cells', run.cells],
              ['Cell area', run.area.toFixed(3) + ' µm²'],
              ['Setup slack', '+' + run.setup.toFixed(3) + ' ns'],
              ['Hold slack', '+' + run.hold.toFixed(3) + ' ns'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <figcaption>
        Nangate45 · 100 MHz · Layouts fit to frame{' '}
        <a href="/research/pwm.json" download>
          Data ↓
        </a>
      </figcaption>
    </figure>
  );
}
