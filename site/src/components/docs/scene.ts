import {
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { models } from './models';

type Point = [number, number, number];
type Block = { pos: Point; size: Point; color: string; part: number };

function geometry(view: number, changed: boolean) {
  const blocks: Block[] = [],
    anchors: Point[] = [];
  const box = (
    part: number,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) => blocks.push({ part, color, pos: [x, y, z], size: [w, h, d] });
  const mint = '#36ceaf',
    violet = '#9982ed',
    sky = '#5299ec',
    gold = '#ffaf60';
  const base = (w: number, d: number) => {
    box(-1, '#20384d', 0, -0.32, 0, w, 0.49, d);
    box(-1, '#527288', 0, -0.085, 0, w + 0.03, 0.06, d + 0.03);
    box(-1, '#0e2233', 0, -0.025, 0, w, 0.06, d);
    for (let i = -8; i <= 8; i++) {
      box(-1, '#243e51', (i * w) / 18, 0.01, 0, 0.012, 0.01, d - 0.2);
      box(-1, '#243e51', 0, 0.01, (i * d) / 18, w - 0.2, 0.01, 0.012);
    }
  };
  if (view === 0) {
    base(9, 7);
    const y = changed ? 1 : 0;
    for (const sign of [-1, 1]) {
      for (let n = -15; n <= 15; n++)
        box(3, gold, n * 0.267, 0.065, sign * 3.21, 0.174, 0.12, 0.37);
      for (let n = -10; n <= 10; n++)
        box(3, gold, sign * 4.21, 0.065, n * 0.267, 0.36, 0.12, 0.174);
      for (const z of [-1.4, 1.4]) {
        const x = sign * 2.91;
        box(1, '#443975', x, y + 0.24, z, 1.69, 0.45, 2.48);
        for (let i = 0; i < 12; i++)
          for (const a of [-1, 1])
            box(
              1,
              i % 3 === 0 ? '#beadff' : violet,
              x + a * 0.38,
              y + 0.49,
              z - 1.05 + i * 0.19,
              0.69,
              0.065,
              0.142
            );
        box(1, '#7666c5', x, y + 0.49, z, 0.035, 0.08, 2.3);
      }
      for (let i = 0; i < 5; i++) {
        box(2, sky, sign * (1.54 + i * 0.093), 0.083, 0, 0.057, 0.13, 5.5);
        box(2, sky, 0, 0.249, sign * (0.1 + i * 0.09), 2.98, 0.1, 0.06);
        for (const a of [-1, 1])
          box(2, sky, sign * 1.73, 0.194, a * (1.28 + i * 0.1), 0.71, 0.107, 0.06);
      }
    }
    for (const sign of [-1, 1])
      for (let row = 0; row < 10; row++) {
        let x = -1.37;
        for (let i = 0; x < 1.32; i++) {
          const w = Math.min(1.39 - x, 0.18 + 0.084 * ((row * 19 + i * 7) % 6));
          box(
            0,
            [mint, '#187c77', '#67e2b9', '#2eaaa6'][(i + row * 3) % 4],
            x + w / 2,
            y + 0.174,
            sign * (0.72 + row * 0.217),
            w - 0.026,
            0.31,
            0.167
          );
          x += w;
        }
      }
    anchors.push(
      [0, y + 0.4, 1.54],
      [-2.92, y + 0.56, -1.45],
      [1.75, 0.2, -0.75],
      [3.51, 0.18, 3.21]
    );
  } else if (view === 1) {
    base(8, 5.6);
    const gap = changed ? 0.48 : 1.55;
    for (let j = -2; j <= 2; j++) {
      box(0, mint, 0, 0.28, j * 0.97, 7.46, 0.27, 0.36);
      box(1, violet, j * 1.42, 0.28 + gap, 0, 0.39, 0.27, 5.22);
      box(2, sky, 0, 0.28 + 2 * gap, j * 0.97, 7.46, 0.27, 0.36);
      for (let i = -2; i <= 2; i++)
        if ((i + j) % 3 === 0) {
          const upper = (j + 2) % 2;
          box(3, gold, i * 1.42, 0.28 + gap * (0.5 + upper), j * 0.97, 0.29, gap - 0.26, 0.29);
        }
    }
    anchors.push(
      [-2, 0.45, 1.94],
      [-2.84, 0.42 + gap, 0.48],
      [1.72, 0.42 + gap * 2, -0.97],
      [2.84, 0.28 + gap * 1.5, 0.97]
    );
  } else if (view === 3) {
    base(9, 6);
    const lift = changed ? 1.65 : 0;
    box(2, '#335b88', 0, 0.16, 0, 8.1, 0.28, 4.9);
    for (let i = 0; i < 8; i++) {
      const z = (i - 3.5) * 0.41;
      box(3, gold, 0, 0.34, z, 2.7, 0.08, 0.11);
      for (const x of [-1.25, 1.25]) box(3, '#ffcf8f', x, 0.45, z, 0.23, 0.2, 0.23);
    }
    box(0, mint, -2.25, 0.84 + lift, 0, 2.9, 0.58, 3.8);
    for (let i = 0; i < 6; i++)
      box(
        0,
        '#238874',
        -2.25 + ((i % 2) - 0.5) * 1.3,
        1.15 + lift,
        (Math.floor(i / 2) - 1) * 1.18,
        1.18,
        0.06,
        1.06
      );
    for (let i = 0; i < 4; i++)
      box(1, i === 3 ? violet : '#7164bd', 2.25, 0.68 + lift + i * 0.32, 0, 2.9, 0.26, 3.8);
    anchors.push([-2.25, 1.2 + lift, 0], [2.25, 1.8 + lift, 0], [0, 0.34, 2.15], [0, 0.45, -0.62]);
  } else {
    base(9, 6.6);
    const wire = (x: number, z: number, w: number, d: number, color = sky) =>
      box(2, color, x, 0.18, z, w, 0.16, d);
    wire(0, 0, 4.4, 0.14);
    box(0, mint, 0, 0.4, 0, 0.88, 0.8, 0.88);
    box(0, '#99ffe5', 0, 0.86, 0, 0.65, 0.1, 0.65);
    for (const side of [-1, 1]) {
      const x = side * 2.2;
      wire(x, 0, 0.14, 3.22);
      for (const sign of [-1, 1]) {
        const z = sign * 1.55;
        if (side === 1 && sign === 1) {
          // Keep matching segments in both poses so the branch can unfold in place.
          const dz = changed ? 1.39 : 0,
            dx = changed ? 1.94 : 1.1;
          const color = changed ? '#ff7240' : sky;
          wire(x - 0.27, z, 1.66, 0.14);
          wire(x + 0.56, z + dz / 2, 0.16, dz + 0.15, color);
          wire(x + (0.56 + dx) / 2, z + dz, dx - 0.56, 0.15, color);
          wire(x + dx, z + dz / 2, 0.16, dz + 0.15, color);
          wire(x + (dx + 1.1) / 2, z, dx - 1.1 + 0.08, 0.15, color);
        } else wire(x, z, 2.2, 0.14);
        box(1, violet, x, 0.35, z, 0.64, 0.68, 0.64);
        box(1, '#d7c6ff', x, 0.702, z, 0.41, 0.04, 0.41);
        for (const a of [-1, 1]) {
          const end = x + a * 1.1;
          wire(end, z, 0.14, 1.55);
          for (const b of [-1, 1]) {
            box(3, gold, end, 0.25, z + b * 0.775, 0.44, 0.48, 0.44);
            box(3, '#ffe5a4', end, 0.51, z + b * 0.775, 0.27, 0.06, 0.27);
          }
        }
      }
    }
    anchors.push([0, 1, 0], [-2.2, 0.75, -1.55], [2.2, 0.34, -0.35], [-3.3, 0.58, 2.325]);
  }
  return { blocks, anchors };
}

export function createScene(
  canvas: HTMLCanvasElement,
  markers: HTMLElement[],
  view: number,
  onPick: (n: number) => void
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new Scene(),
    camera = new OrthographicCamera(-7, 7, 5, -5, 0.1, 80);
  const normal = geometry(view, false),
    alternate = geometry(view, true);
  const root = new Group();
  const cube = new BoxGeometry();
  const meshes: InstancedMesh<BoxGeometry, MeshStandardMaterial>[] = [];
  const groups = Array.from({ length: 5 }, (_, i) => {
    const indices = normal.blocks.flatMap((block, k) => (block.part === i - 1 ? [k] : []));
    const mesh = new InstancedMesh(
      cube,
      new MeshStandardMaterial({ metalness: 0.19, roughness: 0.47 }),
      indices.length
    );
    mesh.material.emissiveIntensity = 0;
    mesh.userData.part = i - 1;
    root.add(mesh);
    meshes.push(mesh);
    return indices;
  });
  const positions = normal.anchors.map(() => new Vector3());
  const matrix = new Matrix4(),
    pos = new Vector3(),
    size = new Vector3(),
    temp = new Vector3(),
    color = new Color(),
    target = new Color();
  let amount = 0,
    animation = 0;
  function pose(t: number) {
    amount = t;
    root.position.y = view === 1 ? -1.45 + t * 0.95 : view === 3 ? -0.55 - t * 0.65 : -0.15;
    positions.forEach((v, i) =>
      v.set(...normal.anchors[i]).lerp(temp.set(...alternate.anchors[i]), t)
    );
    meshes.forEach((mesh, i) => {
      groups[i].forEach((k, j) => {
        const a = normal.blocks[k],
          b = alternate.blocks[k];
        pos.set(...a.pos).lerp(temp.set(...b.pos), t);
        size.set(...a.size).lerp(temp.set(...b.size), t);
        mesh.setMatrixAt(j, matrix.makeScale(size.x, size.y, size.z).setPosition(pos));
        mesh.setColorAt(j, color.set(a.color).lerp(target.set(b.color), t));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }
  pose(0);
  const sun = new DirectionalLight(0xfff8ed, 2.09),
    rim = new DirectionalLight(0x8cbcff, 1.8);
  sun.position.set(-4, 10, 5);
  rim.position.set(6, 3, -6);
  scene.add(root, sun, rim, new HemisphereLight(0xe2f5ff, 0x7193ad, 1.45));
  const initial = { yaw: -0.58, pitch: view === 1 ? 0.4 : 0.72 };
  const angle = { ...initial },
    goal = { ...initial };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let selectedPart = -1,
    lastTime = 0;
  let frame = 0;
  function render(now: number) {
    frame = 0;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    // Frame-rate independent damping lets a second gesture redirect a move in flight.
    const dt = Math.min(40, Math.max(0, now - lastTime));
    lastTime = now;
    let moving = false;
    function approach(value: number, destination: number, tau: number) {
      if (reduced.matches || Math.abs(destination - value) < 0.0005) return destination;
      moving = true;
      return destination + (value - destination) * Math.exp(-dt / tau);
    }
    angle.yaw = approach(angle.yaw, goal.yaw, drag ? 24 : 78);
    angle.pitch = approach(angle.pitch, goal.pitch, drag ? 24 : 78);
    meshes.forEach((mesh, i) => {
      const selected = selectedPart >= 0 && i === selectedPart + 1;
      const light = mesh.material;
      if (selected) light.emissive.set(models[view].parts[selectedPart].color);
      light.emissiveIntensity = approach(light.emissiveIntensity, selected ? 0.21 : 0, 54);
      light.color.setScalar(
        approach(light.color.r, selectedPart < 0 || selected || !i ? 1 : 0.42, 62)
      );
    });
    if (moving) draw();
    const dpr = Math.min(window.devicePixelRatio, 2);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    }
    camera.position.set(0, Math.sin(angle.pitch) * 20, Math.cos(angle.pitch) * 20);
    camera.lookAt(0, 0, 0);
    root.rotation.y = angle.yaw;
    const bounds = view === 3 ? [9, 4.5, 6] : view === 1 ? [8, 4.8, 5.6] : [9, 2.2, 7];
    const extent =
      Math.abs(Math.sin(angle.yaw)) * bounds[0] + Math.abs(Math.cos(angle.yaw)) * bounds[2];
    const half = Math.max(
      (6.35 * h) / w,
      (extent * Math.sin(angle.pitch) + bounds[1] * Math.cos(angle.pitch)) * 0.55
    );
    camera.top = half;
    camera.bottom = -half;
    camera.left = (-half * w) / h;
    camera.right = (half * w) / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    positions.forEach((p, i) => {
      const v = root.localToWorld(p.clone()).project(camera);
      markers[i].style.transform =
        `translate3d(${((v.x + 1) * w) / 2}px,${((1 - v.y) * h) / 2}px,0) translate(-50%,-50%)`;
      markers[i].style.visibility = 'visible';
    });
  }
  function draw() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function rotate(yaw: number, pitch: number) {
    goal.yaw += yaw;
    goal.pitch = Math.max(0.25, Math.min(1.43, goal.pitch + pitch));
    draw();
  }
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  const ray = new Raycaster();
  let drag: { x: number; y: number; id: number; moved: boolean } | undefined;
  canvas.onpointerdown = (e) => {
    if (drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(x, y) < 4) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: true };
    rotate(x * 0.011, y * 0.008);
  };
  canvas.onpointercancel = () => {
    drag = undefined;
  };
  canvas.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved) {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new Vector2(
          (2 * (e.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.top)) / rect.height
        ),
        camera
      );
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit && hit.object.userData.part >= 0) onPick(hit.object.userData.part);
    }
    drag = undefined;
  };
  render(performance.now());
  return {
    rotate,
    change(expanded: boolean) {
      cancelAnimationFrame(animation);
      const start = performance.now(),
        from = amount,
        to = Number(expanded);
      if (from === to) return;
      const instant = reduced.matches;
      function step(now: number) {
        const t = instant ? 1 : Math.max(0, Math.min(1, (now - start) / 540));
        pose(from + (to - from) * t ** 3 * (t * (6 * t - 15) + 10));
        draw();
        if (t < 1) animation = requestAnimationFrame(step);
      }
      animation = requestAnimationFrame(step);
    },
    reset() {
      goal.yaw = initial.yaw + Math.round((angle.yaw - initial.yaw) / (2 * Math.PI)) * 2 * Math.PI;
      goal.pitch = initial.pitch;
      draw();
    },
    select(n: number) {
      selectedPart = n;
      draw();
    },
    dispose() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(animation);
      observer.disconnect();
      canvas.onpointerdown =
        canvas.onpointerup =
        canvas.onpointermove =
        canvas.onpointercancel =
          null;
      meshes.forEach((m) => {
        m.dispose();
        m.material.dispose();
      });
      cube.dispose();
      renderer.dispose();
    },
  };
}
