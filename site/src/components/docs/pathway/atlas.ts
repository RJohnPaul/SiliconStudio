// Every level is drawn in the same 1000 × 640 coordinate system. A child occupies
// an actual rectangle in its parent so labels, picking and camera targets agree.
export type Frame = { x: number; y: number; width: number };
const child = (parent: Frame, x: number, y: number, width: number) => ({
  x: parent.x + (x * parent.width) / 1000,
  y: parent.y + (y * parent.width) / 1000,
  width: (width * parent.width) / 1000,
});
export function atlas(bit: number) {
  const die = { x: 0, y: 0, width: 1000 };
  const core = child(die, 236, 145, 510);
  const registers = child(core, 48, 236, 333);
  const alu = child(core, 522, 206, 430);
  const adder = child(alu, 54 + 230 * bit, 236, 202);
  const gate = child(adder, 208, 416, 190);
  const cmos = child(gate, 92, 189, 430);
  return [die, core, registers, alu, adder, gate, cmos];
}
export const focusIndex = [0, 1, 2, 3, 4, 5, 6, 3, 1];
export const center = (f: Frame) => ({
  x: f.x + f.width * 0.5,
  y: f.y + f.width * 0.32,
  width: f.width,
});
export type Action =
  | { clock: true }
  | { step: number; lane?: number }
  | { input: 'a' | 'b'; bit: number };
export type Hit = { x: number; y: number; w: number; h: number; action: Action };
