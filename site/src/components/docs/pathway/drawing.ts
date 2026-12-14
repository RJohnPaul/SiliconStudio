import { binary, type Snapshot } from './operation';
import type { Hit } from './atlas';

type XY = [number, number];
const mint = '#65efd2',
  sky = '#71bdff',
  gold = '#ffc282',
  purple = '#b9a2ff',
  white = '#edf8fa',
  muted = '#9aaec2',
  low = '#53677a';
const laneColors = [sky, mint, purple, gold];
export type Route = { points: XY[]; color: string; delay: number };
type Switch = { cx: number; cy: number; on: boolean; input: 'a' | 'b' };
export type Diagram = { routes: Route[]; hits: Hit[]; switches: Switch[] };

// Draw the stationary engineering artwork once per input change. Only signal
// markers move during idle playback. Coordinates are local to this diagram.
export function paint(c: CanvasRenderingContext2D, index: number, state: Snapshot): Diagram {
  const { a, b, bit, lanes, value, step, carry, stored, captured } = state;
  const lane = lanes[bit],
    { x, y, p, g, sum, cin } = lane;
  const switches: Switch[] = [];
  const routes: Route[] = [],
    hits: Hit[] = [];
  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    r = 0,
    stroke = '',
    line = 1
  ) => {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = line;
      c.stroke();
    }
  };
  function text(
    t: string,
    x: number,
    y: number,
    size = 22,
    color = white,
    align: CanvasTextAlign = 'center',
    bold = false
  ) {
    c.font = `${bold ? 650 : 500} ${size}px ${bold ? 'Arial, sans-serif' : '"IBM Plex Mono", ui-monospace, Menlo, monospace'}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(t, x, y);
  }
  function dot(x: number, y: number, r: number, color: string) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  }
  function wire(points: XY[], color: string, width = 3, delay?: number) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.lineJoin = 'round';
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
    if (delay !== undefined && color !== low) routes.push({ points, color, delay });
  }
  function bus(points: XY[], color: string, width = 4, delay = 0) {
    wire(points, '#06101a', width + 8);
    wire(points, color, width, delay);
    for (const [x, y] of [points[0], points[points.length - 1]]) dot(x, y, width + 1, color);
  }
  function pill(t: string, x: number, y: number, color: string, size = 22) {
    const w = t.length * size * 0.63 + 30;
    rect(x - w / 2, y - size * 0.91, w, size * 1.82, '#08121ef5', 7, color + '88', 1.5);
    text(t, x, y + 1, size, color);
  }
  function block(x: number, y: number, w: number, h: number, color: string, seed = 0) {
    rect(x + 2, y + 5, w, h, '#000712', 7);
    rect(x, y, w, h, '#0b1620', 6, color + 'cc', 2);
    const grad = c.createLinearGradient(x, y, x + w * 0.45, y + h);
    grad.addColorStop(0, color + '5b');
    grad.addColorStop(1, color + '0e');
    c.fillStyle = grad;
    c.fillRect(x + 3, y + 3, w - 6, h - 6);
    for (let row = 0; row < Math.floor((h - 14) / 8); row++) {
      for (let dx = 8; dx < w - 12; ) {
        const span = Math.min(w - dx - 7, 5 + ((dx * 17 + row * 31 + seed * 43) % 29));
        c.fillStyle = color + ['29', '52', '15', '77', '44'][(row + dx + seed) % 5];
        c.fillRect(x + dx, y + 8 + row * 8, span, 5);
        dx += span + 3;
      }
    }
    for (let dx = 24; dx < w; dx += 60) rect(x + dx, y + 3, 2, h - 6, '#050c1670');
  }
  function target(x: number, y: number, w: number, h: number, color = mint) {
    const d = 14;
    for (const [cx, cy, dx, dy] of [
      [x, y, d, d],
      [x + w, y, -d, d],
      [x, y + h, d, -d],
      [x + w, y + h, -d, -d],
    ]) {
      wire(
        [
          [cx + dx, cy],
          [cx, cy],
          [cx, cy + dy],
        ],
        color,
        4
      );
    }
  }
  function panel(title: string, tag: string, color: string) {
    rect(3, 3, 994, 634, '#0b1520', 14, color + '99', 3);
    for (let x = 18; x < 994; x += 24) for (let y = 92; y < 630; y += 24) dot(x, y, 1.4, '#263544');
    rect(6, 6, 988, 66, '#101f2e', 10);
    rect(6, 70, 988, 2, color + '70');
    text(title, 34, 40, 28, white, 'left', true);
    text(tag, 963, 40, 22, color, 'right');
  }
  function memory(x: number, y: number, w: number, h: number, color: string) {
    rect(x, y, w, h, '#171b30', 5, color + '99', 2);
    for (let i = 0; i < 4; i++) {
      const left = x + 6 + (i * (w - 8)) / 4;
      rect(left, y + 6, (w - 8) / 4 - 4, h - 12, color + '3d', 1);
      for (let j = 0; j < (h - 16) / 5; j++)
        rect(left + 2, y + 8 + j * 5, (w - 8) / 4 - 8, 2, color + '76');
    }
  }
  if (index === 0) {
    // Pad ring, clock distribution, peripheral blocks and a routed digital core.
    const gradient = c.createLinearGradient(0, 0, 1000, 640);
    gradient.addColorStop(0, '#36495c');
    gradient.addColorStop(0.48, '#15283a');
    gradient.addColorStop(1, '#3a5260');
    rect(15, 8, 970, 624, '#060e19', 17, '#81a1ac', 2);
    c.fillStyle = gradient;
    c.fillRect(23, 16, 954, 608);
    rect(32, 25, 936, 590, '#0b1421', 6, '#c6d7d5aa', 2);
    for (let i = 0; i < 7; i++)
      rect(
        51 + i * 3,
        43 + i * 3,
        898 - i * 6,
        554 - i * 6,
        '',
        2,
        i % 2 ? '#9b793f' : '#303e53',
        1.5
      );
    const pad = (x: number, y: number, w: number, h: number) => {
      rect(x, y, w, h, '#edb76d', 1);
      rect(x + 1.5, y + 1.5, w - 3, h - 3, '#926438');
      rect(x + 3, y + 3, w - 6, h - 6, '#e9b96d');
      rect(x + 3, y + 3, w - 6, 3, '#ffe6ad');
    };
    for (let i = 0; i < 48; i++) for (const y of [26, 583]) pad(47 + i * 19, y, 13, 31);
    for (let i = 0; i < 27; i++) for (const x of [34, 937]) pad(x, 67 + i * 19, 29, 13);
    for (let i = 0; i < 5; i++) {
      const dx = i * 5;
      wire(
        [
          [81 + dx, 68],
          [81 + dx, 572 - dx],
          [923 - dx, 572 - dx],
          [923 - dx, 68],
        ],
        '#416a8e',
        1.8
      );
      wire(
        [
          [209 + dx, 78],
          [209 + dx, 524],
          [769 - dx, 524],
          [769 - dx, 78],
        ],
        '#47839b',
        2
      );
      wire(
        [
          [95, 126 + dx * 0.7],
          [915, 126 + dx * 0.7],
        ],
        '#486d99',
        2
      );
      wire(
        [
          [95, 480 + dx * 0.7],
          [915, 480 + dx * 0.7],
        ],
        '#867453',
        2
      );
    }
    memory(103, 72, 367, 48, purple);
    memory(510, 72, 386, 48, purple);
    block(109, 149, 91, 130, gold);
    block(109, 295, 91, 175, sky, 24);
    memory(780, 148, 113, 150, purple);
    memory(780, 310, 113, 160, purple);
    for (let i = 0; i < 5; i++) block(109 + i * 159, 502, 150, 46, i % 2 ? mint : sky, i * 9);
    block(236, 145, 510, 326, mint);
    block(251, 160, 136, 118, sky);
    block(399, 160, 181, 118, mint);
    block(592, 160, 137, 118, sky);
    for (let i = 0; i < 4; i++)
      block(251 + i * 121, 300, 112, 155, i % 2 ? '#37b299' : '#65efd2', i);
    for (let i = 0; i < 5; i++)
      wire(
        [
          [245, 282 + i * 3],
          [738, 282 + i * 3],
        ],
        '#478b98',
        1.6
      );
    bus(
      [
        [320, 108],
        [320, 134],
        [489, 134],
        [489, 210],
      ],
      mint,
      4
    );
    bus(
      [
        [143, 277],
        [143, 289],
        [220, 289],
        [220, 351],
        [357, 351],
      ],
      gold,
      3,
      0.45
    );
    bus(
      [
        [637, 354],
        [760, 354],
        [760, 385],
        [839, 385],
      ],
      purple,
      3,
      0.73
    );
    target(231, 140, 520, 336);
    pill('Instruction SRAM', 287, 96, purple, 22);
    pill('Data SRAM', 707, 96, purple, 22);
    pill('CLK', 154, 214, gold);
    pill('I/O', 154, 383, sky);
    pill('RAM', 837, 224, purple);
    rect(339, 260, 305, 94, '#041815f5', 10, mint, 2);
    text('CPU core', 492, 292, 38, white, 'center', true);
    text('Tap to enter  +', 492, 330, 21, mint);
    hits.push({ x: 232, y: 141, w: 518, h: 335, action: { step: 1 } });
  } else if (index === 1) {
    panel('Processor core', step === 8 ? 'WRITEBACK' : 'INSTRUCTION', mint);
    block(48, 98, 165, 85, sky);
    pill('PC', 130, 140, sky, 25);
    block(290, 98, 234, 85, purple);
    pill('ADD R3,R1,R2', 407, 140, purple, 23);
    block(618, 98, 334, 85, gold);
    pill('Decoder', 785, 140, gold, 25);
    bus(
      [
        [213, 140],
        [290, 140],
      ],
      sky,
      5
    );
    bus(
      [
        [524, 140],
        [618, 140],
      ],
      purple,
      5,
      0.27
    );
    bus(
      [
        [664, 183],
        [664, 195],
        [267, 195],
        [267, 236],
      ],
      gold,
      3,
      0.5
    );
    bus(
      [
        [785, 183],
        [785, 217],
      ],
      gold,
      3,
      0.75
    );
    block(48, 236, 333, 213, mint);
    for (let i = 0; i < 4; i++)
      block(62, 247 + i * 48, 303, 41, i === 3 && step === 8 ? gold : mint, i);
    block(522, 206, 430, 275, sky);
    for (let i = 0; i < 4; i++) block(535 + 102 * i, 219, 95, 249, laneColors[i], i * 2);
    bus(
      [
        [381, 286],
        [522, 286],
      ],
      mint,
      5,
      0.2
    );
    bus(
      [
        [381, 396],
        [522, 396],
      ],
      sky,
      5,
      0.45
    );
    pill(binary(a), 450, 283, mint, 25);
    pill(binary(b), 450, 394, sky, 25);
    pill('Register file', 215, 343, mint, 27);
    pill('ALU', 737, 344, sky, 36);
    if (step === 8) routes.length = 0;
    const result = step === 8 ? gold : '#69809b';
    bus(
      [
        [738, 481],
        [738, 549],
        [215, 549],
        [215, 449],
      ],
      result,
      6,
      0.66
    );
    pill('Sum  ' + binary(value), 496, 549, result, 25);
    pill('R3  ' + binary(stored), 215, 413, step === 8 ? gold : white, 22);
    if (step !== 8) {
      routes.pop(); // Decode precedes the return of the sum.
      target(43, 231, 343, 223, mint);
    } else {
      target(61, 383, 307, 64, captured ? mint : gold);
      hits.push({ x: 792, y: 496, w: 168, h: 128, action: { clock: true } });
      const points: XY[] = [
        [823, 578],
        [846, 578],
        [846, 523],
        [887, 523],
        [887, 578],
        [920, 578],
      ];
      wire(points, captured ? mint : gold, 4);
      text('CLK', 870, 604, 21);
      bus(
        [
          [846, 523],
          [846, 504],
          [311, 504],
          [311, 448],
        ],
        captured ? mint : gold,
        3
      );
    }
    hits.push(
      { x: 45, y: 225, w: 338, h: 235, action: { step: 2 } },
      { x: 514, y: 203, w: 445, h: 287, action: { step: 3 } }
    );
  } else if (index === 2) {
    panel('Register file', 'TWO READ PORTS', mint);
    const vals = [0, a, b, stored];
    for (let i = 0; i < 4; i++) {
      const row = 176 + i * 120,
        color = [muted, mint, sky, gold][i];
      rect(44, row - 49, 613, 97, '#122232', 9, color + '77', 2);
      text('R' + i, 111, row, 34, color, 'center', true);
      for (let j = 0; j < 4; j++) {
        const v = (vals[i] >> (3 - j)) & 1,
          cx = 236 + j * 117;
        if (i === 0) text(String(3 - j), cx, 104, 22, muted);
        rect(cx - 49, row - 36, 98, 72, v ? color : '#081522', 7, color + '99', 2);
        text(String(v), cx, row, 38, v ? '#061a27' : color, 'center', true);
        if (i === 1 || i === 2)
          hits.push({
            x: cx - 50,
            y: row - 40,
            w: 100,
            h: 80,
            action: { input: i === 1 ? 'a' : 'b', bit: 3 - j },
          });
      }
      if (i === 1 || i === 2) {
        bus(
          [
            [657, row],
            [895, row],
          ],
          color,
          5,
          0.2 * i
        );
        pill((i === 1 ? 'A' : 'B') + ' = ' + vals[i], 806, row, color, 28);
        wire(
          [
            [885, row - 10],
            [898, row],
            [885, row + 10],
          ],
          color,
          4
        );
      } else text(i ? 'Destination' : 'Unused', 808, row, 24, muted);
    }
  } else if (index === 3) {
    panel('Arithmetic logic unit', step === 7 ? 'CARRY  /  0 → 3' : 'ADD  /  4 BITS', sky);
    const values = [a, b];
    for (let i = 0; i < 4; i++) {
      const left = 54 + 230 * i,
        center = left + 101,
        unit = lanes[i],
        color = laneColors[i];
      for (let j = 0; j < 2; j++) {
        const px = center - 47 + j * 94,
          tint = j ? sky : mint;
        bus(
          [
            [px, 178],
            [px, 236],
          ],
          tint,
          3,
          0.25 * j
        );
        pill((j ? 'B' : 'A') + i, px, 117, tint, 22);
        text(String((values[j] >> i) & 1), px, 161, 32, white, 'center', true);
      }
      block(left, 236, 202, 129, color, i);
      pill('FA ' + i, center, 300, color, 29);
      if (bit === i) target(left - 6, 230, 214, 141, color);
      bus(
        [
          [center, 365],
          [center, 463],
        ],
        gold,
        4,
        0.14 * i + 0.33
      );
      pill('S' + i + ' ' + unit.sum, center, 471, gold, 26);
      hits.push({ x: left, y: 217, w: 202, h: 164, action: { step: 4, lane: i } });
      const start = left + 202,
        end = i < 3 ? left + 230 : 972;
      const c = unit.carry ? mint : muted;
      wire(
        [
          [start, 300],
          [end, 300],
        ],
        c,
        5,
        i * 0.22
      );
      text(String(unit.carry), start + 15, 274, 23, c);
      wire(
        [
          [end - 9, 293],
          [end, 300],
          [end - 9, 307],
        ],
        c,
        3
      );
    }
    wire(
      [
        [16, 300],
        [54, 300],
      ],
      muted,
      5
    );
    if (step === 7) routes.length = 0;
    text('0', 32, 274, 23, muted);
    text('Carry in = 0', 55, 563, 24, muted, 'left');
    text('Sum  ' + binary(value), 500, 563, 32, gold);
    text('Carry out = ' + carry, 945, 563, 24, carry ? mint : muted, 'right');
  } else if (index === 4) {
    panel('Full adder  /  bit ' + bit, 'SUM + CARRY', purple);
    const logic = (v: number) => (v ? mint : '#8192a8');
    const line = (points: XY[], v: number, delay: number) =>
      wire(points, logic(v), 4, v ? delay : undefined);
    line(
      [
        [94, 207],
        [139, 207],
        [139, 440],
        [208, 440],
      ],
      x,
      0
    );
    line(
      [
        [139, 207],
        [208, 207],
      ],
      x,
      0
    );
    line(
      [
        [94, 272],
        [173, 272],
        [173, 513],
        [208, 513],
      ],
      y,
      0.15
    );
    line(
      [
        [173, 272],
        [208, 272],
      ],
      y,
      0.15
    );
    dot(139, 207, 6, logic(x));
    dot(173, 272, 6, logic(y));
    pill('A ' + x, 70, 207, mint, 22);
    pill('B ' + y, 70, 272, sky, 22);
    line(
      [
        [398, 239],
        [445, 239],
        [445, 151],
        [542, 151],
      ],
      p,
      0.35
    );
    line(
      [
        [445, 239],
        [445, 312],
        [542, 312],
      ],
      p,
      0.35
    );
    dot(445, 239, 6, logic(p));
    line(
      [
        [334, 106],
        [497, 106],
        [497, 198],
        [542, 198],
      ],
      cin,
      0.16
    );
    line(
      [
        [497, 198],
        [497, 363],
        [542, 363],
      ],
      cin,
      0.16
    );
    dot(497, 198, 6, logic(cin));
    pill('Cin ' + cin, 294, 106, gold, 21);
    line(
      [
        [706, 172],
        [892, 172],
      ],
      sum,
      0.55
    );
    line(
      [
        [706, 335],
        [748, 335],
        [748, 421],
        [780, 421],
      ],
      p & cin,
      0.56
    );
    line(
      [
        [398, 477],
        [780, 477],
      ],
      g,
      0.58
    );
    line(
      [
        [890, 449],
        [942, 449],
        [942, 548],
        [835, 548],
      ],
      lane.carry,
      0.74
    );
    function cell(
      name: string,
      v: number,
      x: number,
      y: number,
      w: number,
      h: number,
      color: string
    ) {
      rect(x, y, w, h, '#142332', 9, color, 2);
      text(name, x + w / 2, y + h * 0.32, 24, color, 'center', true);
      text(String(v), x + w / 2, y + h * 0.73, 32, white);
    }
    cell('XOR', p, 208, 179, 190, 120, sky);
    cell('AND', g, 208, 416, 190, 122, mint);
    target(200, 408, 206, 138);
    cell('XOR', sum, 542, 125, 164, 96, sky);
    cell('AND', p & cin, 542, 287, 164, 96, mint);
    cell('OR', lane.carry, 780, 398, 110, 102, purple);
    pill('Sum ' + sum, 883, 172, gold, 26);
    pill('Cout ' + lane.carry, 795, 548, gold, 24);
    text('P', 425, 208, 23, sky);
    text('G', 427, 451, 23, mint);
    hits.push({ x: 200, y: 402, w: 211, h: 150, action: { step: 5 } });
  } else if (index === 5) {
    panel('Generate carry', 'G = A AND B', mint);
    bus(
      [
        [50, 253],
        [92, 253],
      ],
      x ? mint : low
    );
    bus(
      [
        [50, 398],
        [92, 398],
      ],
      y ? sky : low
    );
    text('A ' + x, 48, 220, 24, mint);
    text('B ' + y, 48, 365, 24, sky);
    block(92, 189, 430, 275, purple);
    target(84, 181, 446, 291, purple);
    pill('NAND', 307, 326, purple, 40);
    bus(
      [
        [522, 326],
        [708, 326],
      ],
      g ? low : mint,
      5,
      0.25
    );
    pill(String(1 - g), 613, 326, g ? muted : mint, 30);
    wire(
      [
        [708, 248],
        [708, 404],
        [824, 326],
        [708, 248],
      ],
      sky,
      5
    );
    dot(837, 326, 13, sky);
    dot(837, 326, 8, '#0b1520');
    bus(
      [
        [850, 326],
        [959, 326],
      ],
      g ? mint : low,
      5,
      0.56
    );
    text('G ' + g, 912, 289, 27, mint);
    text('Inverter', 767, 451, 25, sky);
    text('NAND = ' + (1 - g) + '     →     AND = ' + g, 500, 552, 32, white);
    hits.push({ x: 84, y: 181, w: 446, h: 291, action: { step: 6 } });
  } else {
    panel('CMOS NAND', '4 SWITCHES', purple);
    function transistor(cx: number, cy: number, high: boolean, on: boolean, label: string) {
      const color = on ? mint : muted;
      rect(cx - 55, cy - 35, 110, 70, on ? '#143d39' : '#1c2532', 9, color, 2);
      text(label, cx - 78, cy, 24, white, 'right');
      text(on ? 'ON' : 'OFF', cx + 78, cy, 22, color, 'left');
      dot(cx, cy - 23, 5, color);
      dot(cx, cy + 23, 5, color);
      const input = label[0] === 'A' ? 'a' : 'b';
      switches.push({ cx, cy, on, input });
      hits.push({ x: cx - 124, y: cy - 46, w: 260, h: 92, action: { input, bit } });
      text(high ? 'P' : 'N', cx - 30, cy, 19, color);
    }
    wire(
      [
        [199, 122],
        [805, 122],
      ],
      gold,
      5
    );
    text('VDD', 124, 122, 26, gold);
    wire(
      [
        [202, 579],
        [808, 579],
      ],
      sky,
      5
    );
    text('GND', 124, 579, 26, sky);
    for (let j = 0; j < 2; j++) {
      const cx = j ? 693 : 307,
        v = j ? y : x;
      wire(
        [
          [cx, 122],
          [cx, 296],
          [500, 296],
        ],
        v ? low : mint,
        5,
        v ? undefined : 0
      );
      transistor(cx, 210, true, !v, (j ? 'B' : 'A') + ' ' + v);
    }
    wire(
      [
        [500, 296],
        [500, 579],
      ],
      g ? mint : low,
      5,
      g ? 0.1 : undefined
    );
    transistor(500, 376, false, !!x, 'A ' + x);
    transistor(500, 490, false, !!y, 'B ' + y);
    bus(
      [
        [500, 296],
        [882, 296],
      ],
      mint,
      4,
      0.5
    );
    dot(500, 296, 9, mint);
    pill('Y = ' + (1 - g), 879, 296, mint, 26);
  }
  return { routes, hits, switches };
}

// Keep schematic feedback tied to the selected inputs even with all motion off.
export function animateCircuit(
  c: CanvasRenderingContext2D,
  diagram: Diagram,
  s: Snapshot,
  previous: Snapshot,
  age: number,
  elapsed: number,
  motion: boolean
) {
  const settle = motion ? Math.min(1, age / 190) : 1;
  for (const { cx, cy, on, input } of diagram.switches) {
    const changed =
      previous.step === s.step &&
      s.bit === previous.bit &&
      ((s[input] ^ previous[input]) >> s.bit) & 1;
    const opened = changed ? (on ? (1 - settle) ** 3 : 1 - (1 - settle) ** 3) : Number(!on);
    c.beginPath();
    c.moveTo(cx, cy + 23);
    c.lineTo(cx + 28 * opened, cy - 23);
    c.strokeStyle = on ? mint : muted;
    c.lineWidth = 5;
    c.stroke();
  }
  if (!motion) return;
  function highlight(x: number, y: number, w: number, h: number, color: string, t: number) {
    if (t < 0 || t > 1) return;
    c.save();
    const strength = Math.sin(Math.PI * t) ** 2;
    c.globalAlpha *= strength;
    c.strokeStyle = color;
    c.fillStyle = color + '24';
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(x, y, w, h, 9);
    c.stroke();
    c.fill();
    c.restore();
  }
  if (s.step === 7) {
    // Show which full adder consumes the preceding lane's carry.
    const phase = (elapsed % 4800) / 1000;
    for (let i = 0; i < 4; i++) {
      const t = phase - i,
        left = 54 + i * 230;
      highlight(left, 236, 202, 129, laneColors[i], t / 1.2);
      highlight(left + 38, 442, 126, 58, gold, (t - 0.46) / 0.65);
      if (t > 0.65 && t < 1.05) {
        c.beginPath();
        c.arc(left + 202 + (t - 0.65) * 70, 300, 6, 0, Math.PI * 2);
        c.fillStyle = white;
        c.fill();
      }
    }
  }
  if (s.step === 8 && s.captured) {
    highlight(810, 514, 120, 80, mint, age / 430);
    highlight(58, 383, 313, 65, mint, (age - 110) / 570);
  }
}
