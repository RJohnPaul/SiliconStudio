'use client';
import { useState } from 'react';

function margin(value: number) {
  return (value > 0 ? '+' : '') + value + ' ps · ' + (value < 0 ? 'violated' : 'met');
}
export function Skew() {
  const [skew, setSkew] = useState(100);
  const setup = 20 + skew,
    hold = 70 - skew;
  const x = (v: number) => ((v + 100) / 300) * 100 + '%';
  return (
    <div className="knowledge skew-model">
      <div className="eyebrow">Interactive model · 2 ns period</div>
      <label htmlFor="skew">
        Capture clock skew <strong>{skew} ps</strong>
      </label>
      <input
        id="skew"
        type="range"
        min="-100"
        max="200"
        step="5"
        value={skew}
        onChange={(e) => setSkew(Number(e.target.value))}
        aria-valuetext={skew + ' picoseconds'}
      />
      <div className="skew-axis">
        <span>−100 ps</span>
        <span>+200 ps</span>
      </div>
      <div aria-live="polite">
        {(
          [
            ['Setup', setup],
            ['Hold', hold],
          ] as const
        ).map(([label, v]) => (
          <div className="skew-line" key={label}>
            <div className="skew-axis">
              <span>{label} slack</span>
              <strong style={{ color: v < 0 ? '#ffb28b' : 'var(--mint)' }}>{margin(v)}</strong>
            </div>
            <div className="skew-rail" aria-hidden>
              <i
                style={{
                  left: label === 'Setup' ? x(-20) : 0,
                  right: label === 'Setup' ? 0 : '43.3333%',
                }}
              />
              <b style={{ left: x(skew) }} />
            </div>
          </div>
        ))}
      </div>
      <p>
        The green bands show allowed skew for each check. Move the marker until both pass. All data
        delays stay fixed.
      </p>
      <button type="button" onClick={() => setSkew(100)}>
        Reset to +100 ps ↺
      </button>
    </div>
  );
}
