import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { furniture, constrainCamera } from '../site/experimental/src/v2/roomNavigation.js';
import { AV_SPECS, flightX, routeLimit } from '../site/experimental/src/v2/cityBuilder.js';

const drawers = [{ group: { position: new Vector3(0.53, 0.268, 0.15) } }];
const boxes = [...furniture, [0.346, 0.714, -0.33, 0.2, 0.331, 0.205]];
function move(start, desired, walk = true) {
  const eye = constrainCamera(start, desired, walk, drawers, new Vector3());
  assert.ok(Math.abs(eye.x) <= 1.65 && eye.z >= -1.54 && eye.z <= 1.63);
  const r = (walk ? 0.145 : 0.095) - 1e-7;
  for (const [x0, x1, z0, z1, y1, y0] of boxes) {
    const clear =
      eye.x <= x0 - r ||
      eye.x >= x1 + r ||
      eye.z <= z0 - r ||
      eye.z >= z1 + r ||
      eye.y <= y0 - r ||
      (!walk && eye.y >= y1 + r);
    assert.ok(clear, JSON.stringify({ start, desired, eye, walk, box: [x0, x1, z0, z1, y1, y0] }));
  }
  return eye;
}
const center = new Vector3(0, 0.98, 1.445);
const shelf = move(new Vector3(1, 1, -1.3), new Vector3(3, 1, -1.3));
assert.ok(Math.abs(shelf.x - 1.365) < 1e-7);
const drawer = move(new Vector3(0.53, 0.8, 0.55), new Vector3(0.53, 0.8, -1));
assert.ok(Math.abs(drawer.z - 0.345) < 1e-7);
let eye = center;
for (const x of [1, -1])
  for (const z of [-1, 1]) {
    eye = move(eye, new Vector3(2 * x, 1.35, 2 * z));
    eye = move(eye, center);
  }
let seed = 123456;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const walk of [true, false]) {
  eye = center;
  for (let i = 0; i < 3500; i++) {
    const target = new Vector3(4 * rand() - 2, 0.24 + rand() * 2.5, 4 * rand() - 2);
    eye = move(eye, target, walk);
  }
}
// Test transitions into Walk when orbiting above furniture.
for (const [x0, x1, z0, z1, top] of furniture) {
  const above = new Vector3((x0 + x1) * 0.5, top + 0.18, (z0 + z1) * 0.5);
  move(above, above);
}

function assertWrapHidden(endpoint, z) {
  for (const cx of [-1.65, 1.65])
    for (const cz of [-1.54, 1.63]) {
      // Project the innermost tail/wing extent onto the window plane.
      const a = (-1.825 - cz) / (z - 2 - cz);
      const intercept = cx + (endpoint - Math.sign(endpoint) * 6 - cx) * a;
      assert.ok(Math.abs(intercept) > 1.83, 'visible wrap');
    }
}

for (const { x, z, speed } of AV_SPECS) {
  const bound = routeLimit(z);
  let p = x,
    wraps = 0;
  for (let i = 0; i < 28000; i++) {
    const dt = i % 29 === 0 ? 0.18 : 1 / 30;
    const q = flightX(p, speed, dt, bound);
    if (Math.abs(q - p) > bound) {
      wraps++;
      assertWrapHidden(p, z);
      assertWrapHidden(q, z);
      assert.ok(Math.abs(q - p + Math.sign(speed) * bound * 2 - speed * dt) < 1e-10);
    } else assert.ok(Math.abs(q - p - speed * dt) < 1e-10);
    p = q;
  }
  assert.ok(wraps >= 2);
}
console.log('Camera clearance, open drawers, corner sweeps and flight continuity passed.');
