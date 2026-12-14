import { atlas, center, focusIndex, type Action, type Frame } from './atlas';
import { animateCircuit, paint, type Diagram, type Route } from './drawing';
import type { Snapshot } from './operation';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const smooth = (t: number) => t * t * t * (10 + t * (-15 + 6 * t));
const ease = (t: number) => t * t * (3 - 2 * t);

// Exponential zoom gives each octave of detail the same amount of screen time.
// Interpolate position in proportion to the viewport width so the target never
// drifts out of the frame during large zooms.
function interpolate(from: Frame, to: Frame, t: number) {
  const width = from.width * (to.width / from.width) ** t;
  const k =
    Math.abs(from.width - to.width) < 1e-6 ? t : (width - from.width) / (to.width - from.width);
  return { width, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}
function flight(from: Frame, to: Frame) {
  const dx = Math.abs(from.x - to.x),
    dy = Math.abs(from.y - to.y) / 0.64;
  const large = Math.max(from.width, to.width);
  const span = Math.max(dx, dy);
  const via =
    span > large * 0.54
      ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, width: span + large }
      : null;
  const octaves = Math.abs(Math.log2(from.width / to.width));
  const duration = via ? 1280 : Math.min(1950, 580 + octaves * 155);
  return {
    start: performance.now(),
    duration,
    at: (t: number) =>
      via
        ? t < 0.5
          ? interpolate(from, via, ease(t * 2))
          : interpolate(via, to, ease(t * 2 - 1))
        : interpolate(from, to, smooth(t)),
  };
}

function pulse(c: CanvasRenderingContext2D, route: Route, time: number) {
  const { points, color, delay } = route;
  const t = (time + 1 - delay) % 1;
  if (t > 0.78) return;
  let length = 0;
  for (let i = 1; i < points.length; i++)
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  let d = (length * t) / 0.78;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      dx = points[i][0] - x,
      dy = points[i][1] - y;
    const size = Math.hypot(dx, dy);
    if (size && d <= size) {
      const px = x + (dx * d) / size,
        py = y + (dy * d) / size;
      c.save();
      c.globalAlpha *= ease(clamp(Math.min(t, 0.78 - t) / 0.09, 0, 1));
      c.beginPath();
      c.arc(px, py, 10, 0, Math.PI * 2);
      c.fillStyle = color + '4a';
      c.fill();
      c.beginPath();
      c.arc(px, py, 4.6, 0, Math.PI * 2);
      c.fillStyle = '#f2ffff';
      c.fill();
      c.restore();
      return;
    }
    d -= size;
  }
}

export function createAtlas(
  canvas: HTMLCanvasElement,
  readout: HTMLElement,
  initial: Snapshot,
  onAction: (action: Action) => void,
  onExplore: () => void
) {
  const c = canvas.getContext('2d')!;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state = initial,
    previous = initial,
    changedAt = 0,
    fromLevel = focusIndex[initial.step],
    frames = atlas(initial.bit),
    level = focusIndex[initial.step];
  let camera = center(frames[level]);
  let move: ReturnType<typeof flight> | null = null;
  let width = 0,
    height = 0,
    unit = 1,
    dpr = 1,
    raf = 0,
    visible = false,
    running = true;
  let elapsed = 0,
    last = 0,
    lastPulse = 0;
  // Cache only visible levels, and redraw the moving signal markers separately.
  const layers = new Map<number, Diagram & { image: HTMLCanvasElement }>();
  function layer(i: number) {
    const prior = layers.get(i);
    if (prior) return prior;
    const image = document.createElement('canvas');
    image.width = 1800;
    image.height = 1152;
    const ctx = image.getContext('2d')!;
    ctx.scale(1.8, 1.8);
    const art = { image, ...paint(ctx, i, state) };
    layers.set(i, art);
    return art;
  }
  function request() {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(render);
  }
  function render(now: number) {
    raf = 0;
    if (!visible || document.hidden || !width || !height) return;
    const animate = running && !reduced.matches;
    if (animate && last) elapsed += Math.min(60, now - last);
    last = now;
    if (move) {
      const t = reduced.matches ? 1 : clamp((now - move.start) / move.duration, 0, 1);
      camera = move.at(t);
      if (t === 1) {
        move = null;
        fromLevel = level;
      }
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, width, height);
    const scale = unit / camera.width;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i],
        ratio = f.width / camera.width;
      const left = width / 2 + (f.x - camera.x) * scale,
        top = height / 2 + (f.y - camera.y) * scale;
      const w = f.width * scale;
      if (
        i > Math.max(fromLevel, level) ||
        (i === 2 && fromLevel !== 2 && level !== 2) ||
        ratio < 0.56 ||
        ratio > 9 ||
        left > width ||
        left + w < 0 ||
        top > height ||
        top + w * 0.64 < 0
      ) {
        layers.delete(i);
        continue;
      }
      const art = layer(i);
      c.save();
      c.translate(left, top);
      c.scale(w / 1000, w / 1000);
      // Fade parent detail only as its child becomes readable. Adjacent panels
      // should stay lit during the pan from the register file to the ALU.
      c.globalAlpha = ease(clamp((ratio - 0.56) / 0.39, 0, 1));
      if (i !== level || fromLevel !== level) {
        const child = i === 1 && (level === 2 || fromLevel === 2) ? 2 : i === 1 ? 3 : i + 1;
        const fraction = (frames[child]?.width ?? 0) / camera.width;
        if (i !== 2) c.globalAlpha *= 1 - 0.85 * ease(clamp((fraction - 0.48) / 0.51, 0, 1));
      }
      c.drawImage(art.image, 0, 0, 1000, 640);
      if (i === level || art.switches.length) {
        animateCircuit(
          c,
          art,
          state,
          previous,
          Math.max(0, now - changedAt),
          elapsed,
          animate && i === level
        );
      }
      if (ratio < 2.8 && !reduced.matches && i === level) {
        for (const route of art.routes) pulse(c, route, elapsed / 2850);
      }
      c.restore();
    }
    const label = (1000 / camera.width).toFixed(1) + '×';
    if (readout.textContent !== label) readout.textContent = label;
    lastPulse = now;
    if (move || animate) raf = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    // 30 fps for the tiny travelling signals, full display rate for the camera.
    if (!move && now - changedAt > 700 && now - lastPulse < 31) {
      raf = requestAnimationFrame(tick);
      return;
    }
    render(now);
  }
  function go(to: Frame, manual = false) {
    move = flight(camera, to);
    if (manual) move.duration = 270;
    request();
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    dpr = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    unit = Math.min(width * 0.965, height / 0.665);
    request();
  }
  function constrain(f: Frame) {
    const home = center(frames[level]);
    const width = clamp(f.width, home.width / 3, home.width);
    const dx = (home.width - width) / 2;
    return {
      width,
      x: clamp(f.x, home.x - dx, home.x + dx),
      y: clamp(f.y, home.y - dx * 0.64, home.y + dx * 0.64),
    };
  }
  function zoom(factor: number) {
    onExplore();
    const start = move ? move.at(1) : camera;
    go(constrain({ ...start, width: start.width / factor }), true);
  }
  function hit(px: number, py: number) {
    const f = frames[level],
      scale = unit / camera.width;
    const x = (((px - width / 2) / scale + camera.x - f.x) * 1000) / f.width;
    const y = (((py - height / 2) / scale + camera.y - f.y) * 1000) / f.width;
    return layer(level).hits.find((r) => x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h);
  }
  const pointers = new Map<number, { x: number; y: number }>();
  let dragged = false;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || pointers.size >= 2) return;
    if (!pointers.size) dragged = false;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size > 1) {
      dragged = true;
      onExplore();
    }
  };
  canvas.onpointermove = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      canvas.style.cursor = hit(e.offsetX, e.offsetY)
        ? 'pointer'
        : camera.width < frames[level].width
          ? 'grab'
          : 'default';
      return;
    }
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    if (!dragged) onExplore();
    dragged = true;
    move = null;
    fromLevel = level;
    const other = [...pointers.values()].find((q) => q !== p);
    if (other) {
      const previous = Math.hypot(other.x - p.x, other.y - p.y);
      const current = Math.hypot(other.x - e.clientX, other.y - e.clientY);
      if (previous > 0 && current > 0)
        camera = constrain({ ...camera, width: (camera.width * previous) / current });
    } else
      camera = constrain({
        ...camera,
        x: camera.x - (dx * camera.width) / unit,
        y: camera.y - (dy * camera.width) / unit,
      });
    p.x = e.clientX;
    p.y = e.clientY;
    request();
  };
  canvas.onpointerup = (e) => {
    if (!pointers.delete(e.pointerId) || dragged) return;
    const action = hit(e.offsetX, e.offsetY)?.action;
    if (action) onAction(action);
  };
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
  };
  function refresh() {
    last = 0;
    request();
  }
  const observer = new ResizeObserver(resize);
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  });
  observer.observe(canvas);
  intersection.observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  reduced.addEventListener('change', refresh);
  resize();
  return {
    update(next: Snapshot, signals: boolean) {
      const travel = next.step !== state.step || next.bit !== state.bit;
      const targetLevel = focusIndex[next.step];
      const newFrames = atlas(next.bit);
      if (travel) {
        // A new bit has its own gates at a different position on the die.
        // Keep an open gate or transistor view aligned while comparing lanes.
        if (next.bit !== state.bit && level >= 4 && targetLevel === level) {
          const shift = newFrames[level].x - frames[level].x;
          const nearLane = clamp(
            (frames[3].width - camera.width) / (frames[3].width - frames[4].width),
            0,
            1
          );
          camera.x += shift * nearLane;
        }
        // Retain the source hierarchy on rapid reversals until the new camera settles.
        fromLevel = move ? Math.max(fromLevel, level) : level;
      }
      if (next !== state) {
        previous = state;
        changedAt = performance.now();
        if (next.step !== state.step) elapsed = 0;
      }
      state = next;
      frames = newFrames;
      level = targetLevel;
      running = signals;
      layers.clear();
      if (travel) go(center(frames[level]));
      request();
    },
    zoom,
    reset: () => go(center(frames[level]), true),
    dispose() {
      cancelAnimationFrame(raf);
      intersection.disconnect();
      observer.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      reduced.removeEventListener('change', refresh);
      canvas.onpointerdown =
        canvas.onpointerup =
        canvas.onpointermove =
        canvas.onpointercancel =
          null;
      layers.clear();
    },
  };
}
