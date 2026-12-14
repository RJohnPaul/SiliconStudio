'use client';
import { useState } from 'react';

const metrics = {
  setup_ws_ns: 'Worst setup (ns)',
  hold_ws_ns: 'Worst hold (ns)',
  setup_tns_ns: 'Setup TNS (ns)',
  hold_tns_ns: 'Hold TNS (ns)',
  fmax_mhz: 'Estimated fmax (MHz)',
};
type Key = keyof typeof metrics;
const keys = Object.keys(metrics) as Key[];
type Report = { name: string; clock: string; values: Partial<Record<Key, number>> };
const labels = ['Post-synthesis', 'Signoff'];
// Recorded ring_counter-005, 5 ns clock. Only headline numbers are bundled.
const samples: Report[] = [
  {
    name: 'Ring counter · sample',
    clock: 'clk 5 ns',
    values: {
      setup_ws_ns: 3.613894619,
      hold_ws_ns: 0.4346730598,
      setup_tns_ns: 0,
      hold_tns_ns: 0,
      fmax_mhz: 721.4458309,
    },
  },
  {
    name: 'Ring counter · sample',
    clock: 'clk 5 ns',
    values: {
      setup_ws_ns: 2.964172103,
      hold_ws_ns: 0.4949949479,
      setup_tns_ns: 0,
      hold_tns_ns: 0,
      fmax_mhz: 491.2006438,
    },
  },
];
function format(n?: number) {
  if (n === undefined) return '—';
  return n !== 0 && Math.abs(n) < 0.0005 ? n.toExponential(2) : n.toFixed(3);
}

function FileInput({
  label,
  report,
  change,
}: {
  label: string;
  report?: Report;
  change: (r?: Report) => void;
}) {
  const [error, setError] = useState('');
  return (
    <label>
      {label}
      <input
        type="file"
        accept=".json,application/json"
        onChange={async (e) => {
          const input = e.currentTarget,
            file = input.files?.[0];
          if (!file) return;
          input.disabled = true;
          try {
            if (file.size > 32 * 1024 * 1024) throw new Error('Choose a report under 32 MB.');
            const data = JSON.parse(await file.text());
            if (!input.isConnected) return;
            const values: Report['values'] = {};
            for (const key of keys) {
              const number = data?.metrics?.[key];
              if (Number.isFinite(number)) values[key] = number;
            }
            if (!Object.keys(values).length) throw new Error();
            const clock = Array.isArray(data.clocks)
              ? data.clocks
                  .filter((c: { period_ns?: number }) => Number.isFinite(c?.period_ns))
                  .map(
                    (c: { name: string; period_ns: number }) => c.name + ' ' + c.period_ns + ' ns'
                  )
                  .join(', ')
              : '';
            change({ name: file.name, clock, values });
            setError('');
          } catch {
            if (!input.isConnected) return;
            change();
            setError(
              file.size > 32 * 1024 * 1024
                ? 'Choose a report under 32 MB.'
                : 'Use timing_paths.json with numeric timing metrics.'
            );
          } finally {
            input.value = '';
            input.disabled = false;
          }
        }}
      />
      <small className={error ? 'bad' : ''}>
        {error ||
          (report
            ? report.name + ' · ' + (report.clock || 'Unknown clock')
            : 'Choose timing_paths.json')}
      </small>
    </label>
  );
}

export function Compare() {
  const [reports, setReports] = useState<(Report | undefined)[]>(samples);
  const [version, setVersion] = useState(0);
  function reset(pair: Report[]) {
    setReports(pair);
    setVersion((n) => n + 1);
  }
  const [before, after] = reports;
  return (
    <div className="compare">
      <div className="export">
        <button className="tool" onClick={() => reset([])}>
          Clear reports
        </button>
        <button className="tool" onClick={() => reset(samples)}>
          Load sample pair
        </button>
      </div>
      <div className="uploads">
        {labels.map((label, i) => (
          <FileInput
            key={label + version}
            label={label}
            report={reports[i]}
            change={(report) =>
              setReports((old) => {
                const pair = old === samples ? [] : [...old];
                pair[i] = report;
                return pair;
              })
            }
          />
        ))}
      </div>
      {before && after && (!before.clock || before.clock !== after.clock) && (
        <p className="warning">
          Clock settings differ or are missing. Check constraints before comparing these values.
        </p>
      )}
      <div className="scope">
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th>Synth</th>
              <th>Signoff</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const a = before?.values[k],
                b = after?.values[k],
                delta = a === undefined || b === undefined ? undefined : b - a;
              return (
                <tr key={k}>
                  <th>{metrics[k]}</th>
                  <td className={a !== undefined && a < 0 ? 'bad' : ''}>{format(a)}</td>
                  <td className={b !== undefined && b < 0 ? 'bad' : ''}>{format(b)}</td>
                  <td className={delta ? (delta > 0 ? 'good' : 'bad') : ''}>
                    {delta && delta > 0 ? '+' : ''}
                    {format(delta)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>Change = signoff − synthesis. A decrease in positive slack still leaves margin.</small>
    </div>
  );
}
