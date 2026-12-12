// Run from any directory with node scripts/bake_handkerchief.mjs [--check].
// Offline high-iteration release. Store positions in millimetres / 8, signed
// little-endian to retain the pinch and tight folds, with random frame access.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import {
  N,
  MID,
  COUNT,
  H,
  DROP,
  NUM_FRAMES,
  createClothSolver,
} from '../site/experimental/src/v2/handkerchiefDynamics.js';

const file = new URL('../site/experimental/assets/handkerchief.bin', import.meta.url);
const floor = 0.424;
const { p, prev, step, catchAt, release } = createClothSolver(floor);
const clip = Buffer.alloc(NUM_FRAMES * p.length * 2);
function pulse(t, start, end) {
  const x = (t - start) / (end - start);
  return x > 0 && x < 1 ? Math.sin(Math.PI * x) ** 2 : 0;
}

// The recorded performance adds a brief pressure pulse beneath the gathered
// pocket, then a cross-draft as one edge spills air. The live solver itself
// has no scripted forces. Acceleration is applied before the constraint solve.
function gust(t) {
  const swell = pulse(t, 0.015, 0.45),
    swing = pulse(t, 0.27, 0.83),
    flip = 1.08 * pulse(t, 0.29, 0.695),
    collapse = 12 * pulse(t, 0.48, 0.87);
  for (let i = 0; i < COUNT; i++) {
    const x = ((i % N) / (N - 1)) * 2 - 1,
      z = (Math.floor(i / N) / (N - 1)) * 2 - 1;
    const rim = Math.max(Math.abs(x), Math.abs(z));
    const k = 3 * i,
      ax = p[k] - p[MID * 3],
      az = p[k + 2] - p[MID * 3 + 2];
    const mag = Math.hypot(ax, az) + 0.005,
      a = Math.atan2(z, x);
    // After the pocket vents, the trailing corners curl inward. The
    // cross-draft makes the two transverse edges fold over the centre.
    const flare = 11.8 * swell * rim - collapse * rim * (1 - 0.3 * Math.cos(a * 2 + 0.3));
    prev[k] -= H * H * ((flare * ax) / mag + 1.65 * swing);
    prev[k + 1] -=
      H *
      H *
      (12.6 * swell * (0.6 + 0.55 * rim) +
        flip * rim ** 4 * (25 + 21 * Math.sin(a * 3 + 0.2) + 15 * Math.cos(a - 0.6)));
    prev[k + 2] -= H * H * ((flare * az) / mag - 0.625 * swing);
  }
}

catchAt(MID);
for (let i = 0; i < 22; i++) step(14);
prev.set(p);
release();

let tick = 0;
for (let frame = 0; frame < NUM_FRAMES; frame++) {
  const next = Math.round((frame * DROP) / ((NUM_FRAMES - 1) * H));
  while (tick < next) {
    gust(tick++ * H);
    step(14, false);
  }
  for (let i = 0; i < p.length; i++) {
    assert(Number.isFinite(p[i]) && (i % 3 !== 1 || p[i] >= floor - 1e-6));
    clip.writeInt16LE(Math.round(p[i] * 8000), (frame * p.length + i) * 2);
  }
}

if (process.argv.includes('--check')) {
  assert(clip.equals(readFileSync(file)), 'Regenerate the committed handkerchief clip');
} else {
  writeFileSync(file, clip);
}
console.log('Handkerchief:', NUM_FRAMES, 'poses,', clip.length, 'bytes');
