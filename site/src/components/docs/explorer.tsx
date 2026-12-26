'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CubeIcon,
  HandPointingIcon,
} from '@phosphor-icons/react';
import { models } from './models';
import type { createScene } from './scene';
import './explorer.css';

function View({ view }: { view: number }) {
  const model = models[view];
  const [changed, setChanged] = useState(false);
  const [part, setPart] = useState(-1);
  const [fallback, setFallback] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const expanded = useRef(changed);
  useEffect(() => {
    expanded.current = changed;
    scene.current?.change(changed);
  }, [changed]);
  const active = useRef(part);
  useEffect(() => {
    active.current = part;
    scene.current?.select(part);
  }, [part]);
  useEffect(() => {
    let mounted = true;
    const host = area.current!;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        import('./scene')
          .then(({ createScene }) => {
            if (!mounted) return;
            scene.current = createScene(
              host.querySelector('canvas')!,
              Array.from(host.querySelectorAll<HTMLElement>('.pin')),
              view,
              setPart
            );
            scene.current.select(active.current);
            scene.current.change(expanded.current);
          })
          .catch(() => {
            if (mounted) setFallback(true);
          });
      },
      { rootMargin: '250px' }
    );
    observer.observe(host);
    return () => {
      mounted = false;
      observer.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [view]);
  const item = model.parts[part];
  return (
    <>
      <div className="sil-stage" ref={area}>
        {fallback ? (
          <div className="sil-fallback">
            3D needs WebGL. Select a part below to read its description.
          </div>
        ) : (
          <>
            <canvas
              aria-label={model.title + '. Drag to rotate or use the arrow keys.'}
              tabIndex={0}
              onKeyDown={(e) => {
                const arrows: Record<string, [number, number]> = {
                  ArrowLeft: [-0.21, 0],
                  ArrowRight: [0.21, 0],
                  ArrowUp: [0, 0.12],
                  ArrowDown: [0, -0.12],
                };
                if (Object.hasOwn(arrows, e.key)) {
                  e.preventDefault();
                  scene.current?.rotate(...arrows[e.key]);
                }
              }}
            />
            {model.parts.map((p, i) => (
              <button
                key={p.name}
                aria-label={'Inspect ' + p.name}
                aria-pressed={part === i}
                className="pin"
                style={{ '--part': p.color } as CSSProperties}
                onClick={() => setPart(i)}
              >
                {i + 1}
              </button>
            ))}
            <div className="camera">
              <button aria-label="Rotate left" onClick={() => scene.current?.rotate(-0.35, 0)}>
                <ArrowLeftIcon />
              </button>
              <button aria-label="Rotate right" onClick={() => scene.current?.rotate(0.35, 0)}>
                <ArrowRightIcon />
              </button>
              <button
                aria-label="Reset view"
                onClick={() => {
                  scene.current?.reset();
                  setPart(-1);
                  setChanged(false);
                }}
              >
                <ArrowClockwiseIcon />
              </button>
            </div>
            <button
              className="transform-model"
              aria-pressed={changed}
              onClick={() => {
                setChanged(!changed);
                setPart(-1);
              }}
            >
              <CubeIcon />
              {changed
                ? ['Lower blocks', 'Expand stack', 'Remove detour', 'Seat dies'][view]
                : model.action}
            </button>
          </>
        )}
      </div>
      <div className="sil-parts">
        {model.parts.map((p, i) => (
          <button
            key={p.name}
            style={{ '--part': p.color } as CSSProperties}
            aria-pressed={part === i}
            onClick={() => setPart(i === part ? -1 : i)}
          >
            <b>{i + 1}</b>
            {p.name}
          </button>
        ))}
      </div>
      <div className="sil-note" key={part} aria-live="polite">
        {item ? (
          <>
            <strong style={{ color: item.color }}>{item.name}</strong> {item.body}
          </>
        ) : changed ? (
          [
            'The logic and memory are lifted for inspection. In the floorplan they share the same plane. Look for narrow channels between the blocks.',
            'The metal tracks sit closer together now. Only the copper vias connect neighboring layers.',
            'The orange detour adds wire to the right branch. With equal loads, extra resistance and capacitance can delay its clock edge.',
            'Inspect the exposed pads. Each gold lane ends under both dies. The gap is an exploded view.',
          ][view]
        ) : (
          <>
            <HandPointingIcon />
            Drag to rotate. Tap a part or select its number to learn what it does.
          </>
        )}
      </div>
    </>
  );
}

export function Explorer({ view = 0, home = false }: { view?: number; home?: boolean }) {
  const [selected, setSelected] = useState(view);
  return (
    <div className="sil-explorer">
      <div className="sil-modes">
        {models.map((m, i) =>
          home ? (
            <button key={m.name} aria-pressed={selected === i} onClick={() => setSelected(i)}>
              {m.name}
            </button>
          ) : (
            <a
              key={m.name}
              aria-current={view === i ? 'page' : undefined}
              href={m.slug ? '/docs/' + m.slug : '/docs'}
            >
              {m.name}
            </a>
          )
        )}
      </div>
      <View key={selected} view={selected} />
    </div>
  );
}
