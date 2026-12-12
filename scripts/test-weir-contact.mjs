// Run with node scripts/test-weir-contact.mjs
import assert from 'node:assert/strict';
import { createStream } from '../site/experimental/src/v2/weirStream.js';
import { CENTRE, RX, RY, RZ, stoneRadius, stoneRoll } from '../site/experimental/src/v2/weirStone.js';
import { createWeirSplashSystem } from '../site/experimental/src/v2/weirSplashPhysics.js';

const stream = createStream();
const pos = stream.mesh.attributes.position;
function clearance(x, velocity) {
  const c = Math.cos(stoneRoll(velocity)),
    s = Math.sin(stoneRoll(velocity));
  let gap = Infinity;
  for (let k = 0; k < pos.count; k++) {
    const dx = pos.getX(k) - x,
      dy = pos.getY(k) - CENTRE;
    const a = (dx * c + dy * s) / RX,
      b = (dy * c - dx * s) / RY,
      d = pos.getZ(k) / RZ;
    const r = Math.sqrt(a * a + b * b + d * d);
    gap = Math.min(gap, r - stoneRadius(a / r, d / r));
  }
  return gap;
}

function inspect(x, velocity, time) {
  let hit = 0,
    sum = 0;
  stream.solve(
    x,
    velocity,
    time,
    -0.021,
    (p, v, share, contact) => {
      assert.ok(p.y <= -0.021, 'every lane reaches the pool');
      assert.ok(Math.abs(p.z) < 0.076 && Math.abs(p.x) < 0.515, 'land inside the channel');
      assert.ok(v.y < 0 && Number.isFinite(v.length()));
      sum += share;
      if (contact) hit += share;
    },
    true
  );
  assert.ok(Math.abs(1 - sum) < 1e-12, 'every lane accounts for its share of inflow');
  assert.ok(clearance(x, velocity) >= -1e-5, 'sheet penetrated the rolled stone');
  return hit;
}

assert.equal(inspect(0, 0, 1), 0);
const free = stream.impacts.clone();
assert.ok(inspect(-0.44, 0, 1) > 0.99);
assert.ok(stream.impacts.y < -0.028 && stream.impacts.w > 0.028, 'opposite flanks receive the runoff');
assert.ok(stream.impacts.x > free.x + 0.01);
const grazing = inspect(-0.36, 0, 1);
assert.ok(grazing > 0 && grazing < 1, 'grazing contact leaves part of the stream uninterrupted');
for (const speed of [-4, -0.5, 0, 0.5, 4]) {
  for (let mm = -440; mm <= -330; mm++) inspect(mm / 1000, speed, mm * 0.017);
}
assert.equal(inspect(0, 0, 1), 0);
assert.deepEqual(stream.impacts, free);
assert.ok(stream.film.texture.image.data.some(Boolean), 'stone carries wetness away');
stream.film.update(12);
assert.ok(!stream.film.texture.image.data.some(Boolean), 'film dries');

// Small pulsations must not flip a sheet from one side to the other.
let previous;
for (let i = 0; i < 300; i++) {
  const lanes = [];
  stream.solve(-0.42, 0, i / 60, -0.021, (p) => lanes.push(p.z), false);
  if (previous) assert.ok(lanes.every((z,k) => Math.abs(z - previous[k]) < 0.03));
  previous = lanes;
}

function rest(fps) {
  let seed = 101;
  const system = createWeirSplashSystem(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  let peak = 0;
  for (let i = 0; i < fps * 3; ++i) {
    system.step(1 / fps, -0.44);
    const v = system.getVolumes();
    peak = Math.max(peak, v.airborne);
    assert.ok(Math.abs(v.basin + v.airborne + v.spilled + v.drained - v.initial - v.incoming) < 1e-11);
    assert.equal(v.spilled, 0);
  }
  assert.ok(peak > 0, 'deflection throws small beads');
  return system.getVolumes();
}
function trail(fps) {
  const system = createWeirSplashSystem();
  system.step(1 / 60, -0.44, 0, 0, 0, 0, true);
  for (let i = 1; i <= fps; i++) system.step(1 / fps, -0.44 + (0.88 * i) / fps, 0.88, 0, 0, 0, true);
  return system.runoff.image.data.filter(Boolean).length;
}
assert.equal(trail(30), trail(60), 'moving contact is sampled at the fixed physics rate');
const slow = rest(30),
  fast = rest(60);
assert.ok(Math.abs(slow.basin - fast.basin) < 1e-10);
console.log('PASS direct, partial and cleared flow, roll, wet trail, rim, bead volume and frame rate');
