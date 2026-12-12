// Run with node scripts/test-handkerchief-contact.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CENTER_Z,
  COUNT,
  DS,
  H,
  MID,
  N,
  createClothSolver,
} from '../site/experimental/src/v2/handkerchiefDynamics.js';

const floor = 0.424;

// Put two faces of a fold under a small normal load. Give them equal and
// opposite motion along the fold, then measure slip far from its hinge.
function slide(gap, speed, moisture = 0) {
  const { p, prev, water, step } = createClothSolver(floor);
  const mid = (N - 1) / 2;
  water.fill(moisture);
  for (let i = 0; i < COUNT; i++) {
    const row = Math.floor(i / N) - mid;
    const side = Math.sign(row);
    p[3 * i] = ((i % N) - mid) * DS;
    p[3 * i + 1] = 0.8 + (side * gap * DS) / 2;
    p[3 * i + 2] = CENTER_Z + (Math.abs(row) - mid / 2) * DS;
    prev[3 * i] = p[3 * i] - H * speed * side;
    prev[3 * i + 1] = p[3 * i + 1];
    prev[3 * i + 2] = p[3 * i + 2];
  }
  step();
  const a = 3 * (mid + N * 3);
  const b = 3 * (mid + N * (N - 4));
  return (p[b] - p[a]) / (2 * H * speed);
}

const free = slide(1.25, 0.04);
const loaded = slide(1.02, 0.04);
const damp = slide(1.02, 0.04, 1);
const sliding = slide(1.02, 0.12);
assert.ok(free > 0.96, 'Air gap should free both layers');
assert.ok(loaded >= 0 && loaded < 0.7 * free, 'Slow folds need friction');
assert.ok(damp >= 0 && damp < loaded, 'Damp yarn should grip more');
assert.ok(sliding > loaded && sliding < free, 'Fast motion should overcome static grip');

const recording = await readFile(new URL('../site/experimental/assets/handkerchief.bin', import.meta.url));
function lift(grab, moisture) {
  const { p, prev, water, step, target, catchAt, release } = createClothSolver(floor);
  const offset = recording.length - p.length * 2;
  for (let i = 0; i < p.length; i++) p[i] = recording.readInt16LE(offset + i * 2) / 8000;
  prev.set(p);
  water.fill(moisture);
  catchAt(grab);
  target.set([-0.16, 1.03, -0.632]);
  let peak = 0,
    squared = 0,
    samples = 0;

  function measure(i, j) {
    const length = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
    const strain = length / DS - 1;
    peak = Math.max(peak, strain);
    squared += strain * strain;
    samples++;
  }

  for (let frame = 0; frame < Math.round(2.5 / H); frame++) {
    if (frame === Math.round(0.75 / H)) {
      assert.ok(Math.abs(p[3 * grab + 1] - target[1]) < 0.002, 'Grip should track the finger');
      release();
    }
    step();
    for (let i = 0; i < COUNT; i++) {
      if (i % N) measure(3 * i, 3 * (i - 1));
      if (i >= N) measure(3 * i, 3 * (i - N));
      assert.ok(p[3 * i + 1] >= floor - 1e-6);
      assert.ok(p[3 * i] > -0.545, 'Cloth reached the books');
    }
  }
  const rms = Math.sqrt(squared / samples);
  assert.ok(peak < 0.3 && rms < 0.045, 'Excess seam stretch during lift and drop');
  assert.ok(p.every((v, i) => i % 3 !== 1 || v < floor + 0.12), 'Cloth did not settle');
  console.log('Cloth lift', grab, 'moisture', moisture, 'RMS strain', rms.toFixed(4));
}

lift(MID, 0);
lift(0, 0);
lift(COUNT - 1, 0.8);
