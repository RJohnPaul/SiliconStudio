'use client';
import { useState } from 'react';
import Link from 'next/link';
import tasks from './tasks.json';

const guides = ['/docs/counter', '/docs/pathway', '/docs/metal-stack', '/docs/clock-tree'];
const prompts = [
  'Ask Flip to explain the selected assignments with /explain. Check each output against your own truth table.',
  'Predict the next register value before simulating. Compare the trace with Flip’s explanation of the clocked block.',
  'Use /status to inspect the latest synthesis result. Compare the reported cells with the schematic.',
  'Run /slack after routing. Locate the same path in Timing Explorer and check the sign of its slack.',
];
export default function Course() {
  const [index, select] = useState(0);
  const task = tasks[index];
  return (
    <div className="grid items-start gap-7 md:grid-cols-[2fr_3fr] md:gap-16">
      <div className="hidden md:block">
        {Array.from(new Set(tasks.map((t) => t.chapterTitle))).map((title, i) => (
          <section key={title} className="mb-5">
            <h2 className="border-t border-black/20 py-3 font-bold">{title}</h2>
            {tasks.map(
              (t, j) =>
                t.chapter === i + 1 && (
                  <button
                    type="button"
                    key={t.id}
                    aria-current={index === j ? 'step' : undefined}
                    onClick={() => select(j)}
                    className="flex w-full cursor-pointer items-center gap-4 rounded px-3 py-2 text-left text-sm hover:bg-black/5 aria-[current=step]:bg-[#dbe8dd]"
                  >
                    <span className="font-ibm-plex-mono text-xs">{t.id.slice(0, 2)}</span>
                    {t.title}
                    {index === j && <span className="ml-auto">→</span>}
                  </button>
                )
            )}
          </section>
        ))}
      </div>
      <select
        aria-label="Choose a task"
        className="w-full rounded border border-black/25 p-3 md:hidden"
        value={index}
        onChange={(e) => select(Number(e.target.value))}
      >
        {tasks.map((t, i) => (
          <option value={i} key={t.id}>
            {t.id.slice(0, 2)} · {t.title}
          </option>
        ))}
      </select>
      <div className="md:sticky md:top-6">
        <article
          aria-live="polite"
          className="rounded-lg border border-black/15 bg-white p-6 md:p-9"
        >
          <div className="font-ibm-plex-mono flex items-center justify-between text-xs text-[#41614f]">
            <span>{task.chapterTitle}</span>
            <span>{task.id.slice(0, 2)} / 12</span>
          </div>
          <h2 className="mt-6 text-3xl font-semibold tracking-tight">{task.title}</h2>
          <p className="my-4 text-lg">{task.objective}</p>
          <p className="leading-7 text-[#48534c]">{task.brief}</p>
          <div className="my-6 space-y-3 border-y border-black/10 py-5 text-sm">
            <p>
              <strong>Source</strong> &nbsp; <code>{task.rtl}</code>
            </p>
            <p>
              <strong>Pass when</strong> &nbsp; {task.goalText}
            </p>
          </div>
          <h3 className="font-semibold">Try it with Flip</h3>
          <p className="mt-2 text-sm leading-6">{prompts[task.chapter - 1]}</p>
          <div className="mt-8 flex justify-between">
            <button
              className="cursor-pointer disabled:opacity-35"
              disabled={index === 0}
              onClick={() => select(index - 1)}
            >
              ← Previous
            </button>
            {index < tasks.length - 1 ? (
              <button
                className="cursor-pointer rounded bg-[#204b39] px-4 py-2 text-white"
                onClick={() => select(index + 1)}
              >
                Next task →
              </button>
            ) : (
              <Link href="/docs/research">Research library →</Link>
            )}
          </div>
        </article>
        <p className="my-5 text-sm leading-6">
          In Silicon Studio 1.141.7 for Mac, open the Studio sidebar and choose{' '}
          <strong>{task.title}</strong> under Silicon Learn. Passing every task in a chapter earns
          its badge. Progress stays in your Studio profile.
        </p>
        <Link className="text-sm underline underline-offset-4" href={guides[task.chapter - 1]}>
          Explore a related lab ↗
        </Link>
      </div>
    </div>
  );
}
