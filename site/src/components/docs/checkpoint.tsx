'use client';
import { useState } from 'react';

const checks = [
  {
    question:
      'Two SRAM banks move closer together. What should you check before keeping the smaller floorplan?',
    options: [
      'Only the RTL line count',
      'Routing congestion and path slack',
      'The testbench module name',
    ],
    answer: 1,
    why: 'A narrow channel can force longer wiring even if the blocks are closer.',
  },
  {
    question: 'Metal 1 crosses Metal 2 without a via. What happens at that crossing?',
    options: [
      'The two wires stay electrically separate',
      'Both wires carry the same signal',
      'The crossing acts as a buffer',
    ],
    answer: 0,
    why: 'Insulation keeps the conductors apart. A via creates the vertical connection.',
  },
  {
    question:
      'One sink sees a clock at 120 ps and another at 165 ps. What is the magnitude of skew?',
    options: ['285 ps', '120 ps', '45 ps'],
    answer: 2,
    why: 'Skew measures the arrival-time difference. Here 165 ps − 120 ps = 45 ps.',
  },
  {
    question:
      'Eight independent lanes terminate once on each die. How many signal contacts are needed across both dies?',
    options: ['8', '16', '32'],
    answer: 1,
    why: 'Each lane needs two endpoints, one on each die. This count excludes power and return paths.',
  },
];

export function Checkpoint({ view }: { view: number }) {
  const [choice, setChoice] = useState<number>();
  const test = checks[view];
  return (
    <fieldset className="checkpoint">
      <legend>Check your understanding</legend>
      <h3>{test.question}</h3>
      {test.options.map((option, i) => (
        <button key={option} aria-pressed={choice === i} onClick={() => setChoice(i)}>
          <span>{'ABC'[i]}</span>
          {option}
        </button>
      ))}
      <div role="status">
        {choice !== undefined &&
          (choice === test.answer ? (
            <p>
              <strong className="good">Correct. </strong>
              {test.why}
            </p>
          ) : (
            <p>
              <strong className="bad">Try again. </strong>
              {
                [
                  'Focus on what changes physically.',
                  'Look for a copper post between the layers.',
                  'Subtract the earlier arrival from the later one.',
                  'Count both ends of each trace.',
                ][view]
              }
            </p>
          ))}
      </div>
    </fieldset>
  );
}
