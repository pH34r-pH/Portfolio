// Run with node scripts/test-zen-garden.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import {
  TOOLS, STEP, WIDTH, HALF_X, HALF_Z, createSandField,
} from '../site/experimental/src/v2/zenSand.js';
import { createSandRelief } from '../site/experimental/src/v2/zenRelief.js';
import { gardenTools } from '../site/experimental/src/v2/zenTools.js';
import { rakePower, sandLighting } from '../site/experimental/src/v2/zenLight.js';

// Close-up fill only follows the editing tray, including with the oil lamp out.
const after = (hz, daylight, editing, start = 0) => {
  let power = start;
  for (let k = 0; k < hz; k++) power = rakePower(power, 1 / hz, daylight, editing);
  return power;
};
const night = after(30, 0, true);
assert(night > .1 && Math.abs(night - after(144, 0, true)) < 1e-6);
assert.equal(after(60, 0, false), 0);
assert.equal(after(60, 1, true), 0);
assert(after(60, 0, false, night) < .0001);
for (const native of [false, true]) {
  const source = sandLighting(native);
  assert.match(source, /dot\(n,beam\)/);
  assert.match(source, /max\(nearRock.*farRock/);
}

const saved = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: key => saved.get(key),
  setItem: (key, data) => saved.set(key, data),
} });
const field = createSandField();
const initial = field.samples.slice();
const bed = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
const sculpt = createSandRelief(bed, field);
sculpt();
const { position } = bed.geometry.attributes;
const first = position.version;
sculpt();
assert.equal(position.version, first, 'Stationary sand must not upload every frame');
const index = (x, z) => WIDTH * (HALF_Z + Math.round(z / STEP)) + HALF_X + Math.round(x / STEP);

function stroke(tool, x, z = -.51, target = .52) {
  field.begin(tool, { x, z }, 0);
  field.move({ x, z: target });
  field.end();
  sculpt();
}

function crossSection(x, z, half) {
  const k = index(x, z);
  return field.samples.slice(k - half, k + half + 1);
}

function valleys(row) {
  return row.reduce((count, value, k) => count + (value < 54 && row[k - 1] >= 54), 0);
}

// Even when the pointer jumps a metre in one frame, each tooth makes a
// continuous furrow across the old pattern and the saved bytes round-trip.
const x = .32;
stroke(TOOLS[0], x);
assert(position.version > first);
for (const z of [-.48, -.201, -.012, .074, .309, .47]) {
  assert.equal(valleys(crossSection(x, z, 44)), 7);
}
assert(position.array.every(Number.isFinite));
assert.deepEqual(createSandField().samples, field.samples);
const edited = field.samples.slice();
field.clear();
assert(field.samples.every(h => h === 128));
field.undo();
assert.deepEqual(field.samples, edited);
field.undo();
assert.deepEqual(field.samples, initial);
assert.equal(field.canUndo, false);
assert.deepEqual(createSandField().samples, initial);

const group = new THREE.Group();
const tools = gardenTools(group);
const rows = new Set();
for (const tool of TOOLS) {
  tools.pick(tool);
  tools.update(1 / 60, new THREE.Vector3(x, 0, .2), .04, true);
  assert.equal(tools.group.children.filter(o => o.visible && o.isGroup).length, 1);
  let batches = 0;
  tools.group.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.material.transparent) return;
    assert.ok(mesh.castShadow && mesh.receiveShadow);
    batches++;
  });
  assert.ok(batches > 0 && batches <= 7, tool.name + ' must batch repeated tool parts');
  const key = tools.shadowPose('still');
  assert.equal(tools.shadowPose(null), null);
  tools.update(1 / 60, new THREE.Vector3(x, 0, .2), .04, true);
  assert.equal(tools.shadowPose('still'), key);
  tools.update(1 / 60, new THREE.Vector3(x, 0, .21), .04, true);
  assert.notEqual(tools.shadowPose('still'), key);
  tools.group.visible = false;
  assert.equal(tools.shadowPose('still'), 'still');
  tools.group.visible = true;
  stroke(tool, x);
  const row = crossSection(x, .2, 44);
  if (tool.name === 'Comb') assert.equal(valleys(row.slice(28, 61)), 5);
  if (tool.name === 'Level') assert(row.slice(10, 77).every(h => h === 128));
  if (tool.name === 'Trowel') assert(Math.max(...row) > 221);
  rows.add(row.join(','));
  field.undo();
}
assert.equal(rows.size, TOOLS.length);

stroke(TOOLS[0], -.14);
assert(field.samples.every((h, k) => !field.blocked[k] || h === initial[k]), 'Rim and stone mask');
field.undo();
delete globalThis.localStorage;
const restricted = createSandField();
restricted.begin(TOOLS[4], { x, z: .35 }, 0);
restricted.end();
assert(restricted.canUndo);
restricted.undo();
assert.deepEqual(restricted.samples, initial);
console.log('Zen garden tools, bounds, persistent strokes, undo and relief passed.');
