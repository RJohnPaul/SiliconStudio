import { atlas, focusIndex } from '../src/components/docs/pathway/atlas.ts';
import assert from 'node:assert/strict';
import { add, binary, stops } from '../src/components/docs/pathway/operation.ts';
for (let a = 0; a < 16; a++)
  for (let b = 0; b < 16; b++) {
    const { lanes, value, carry } = add(a, b);
    assert.equal(value + 16 * carry, a + b);
    assert.equal(binary(value).length, 4);
    lanes.forEach((lane, i) => {
      const { x, y, cin, p, g, sum, carry } = lane;
      assert.equal(x + y + cin, sum + 2 * carry);
      assert.equal(cin, lanes[i - 1]?.carry ?? 0);
      assert.equal(p, Number(x !== y));
      assert.equal(g, Number(x === 1 && y === 1));
      assert.equal(1 - g, Number(x === 0 || y === 0));
    });
  }
console.log('All 256 input pairs and 1,024 full-adder states passed.');

assert.equal(stops.length, focusIndex.length);
for (let bit = 0; bit < 4; bit++) {
  const frames = atlas(bit);
  for (const i of focusIndex) assert.ok(frames[i]);
  for (const [i, parent] of [
    [1, 0],
    [2, 1],
    [3, 1],
    [4, 3],
    [5, 4],
    [6, 5],
  ]) {
    const f = frames[i],
      p = frames[parent];
    assert.ok(f.x >= p.x && f.y >= p.y);
    assert.ok(f.x + f.width <= p.x + p.width);
    assert.ok(f.y + f.width * 0.64 <= p.y + p.width * 0.64);
  }
}
console.log('All four lanes fit within their parent diagrams.');
