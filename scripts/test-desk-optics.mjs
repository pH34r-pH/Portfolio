// Run with Node 22+. Browser shader compilation is checked separately.
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createDeskOptics } from '../site/experimental/src/v2/deskOptics.js';
import { CUT_NAMES, createCut } from '../site/experimental/src/v2/gemCuts.js';

const vectorAt = (attribute, i) => new THREE.Vector3().fromBufferAttribute(attribute, i);
const vertexKey = (p) =>
  p
    .toArray()
    .map((x) => Math.round(x * 1e6))
    .join(',');

// A single missing or inverted plane invalidates internal refraction. Check
// the packed GPU planes as well as the mesh, including the opposed-bar keel.
assert.deepEqual(CUT_NAMES, ['Crystal rod', 'Princess', 'Pixel', 'Round', 'Oval', 'Emerald']);
for (const [index, name] of CUT_NAMES.entries()) {
  const { geometry, packed, batches } = createCut(index);
  const { position, normal, aPolish } = geometry.attributes;
  const seams = new Map();
  const edges = new Map();
  const facets = new Set();
  for (let j = 0; j < position.count; j += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vectorAt(position, j + k));
    const geometric = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    facets.add(vertexKey(vectorAt(normal, j)));
    assert(geometric.dot(vectorAt(normal, j)) > 0.9999, name + ' winding');
    // Every physical junction has exactly two faces and one shared bevel.
    const edge = [vertexKey(b), vertexKey(c)].sort().join('|');
    const bevel = vectorAt(aPolish, j);
    assert(aPolish.getW(j) > 0 && !aPolish.getW(j + 1) && !aPolish.getW(j + 2));
    if (seams.has(edge)) {
      assert(seams.get(edge).distanceTo(bevel) < 1e-6, name + ' bevel mismatch');
      seams.delete(edge);
    } else seams.set(edge, bevel);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = [vertexKey(p), vertexKey(q)].sort().join('|');
      edges.set(key, (edges.get(key) || 0) + 1);
      let boundary = -Infinity;
      for (let k = 0; k < batches * 4; k++) {
        const o = (k >> 2) * 16 + (k % 4);
        const distance = packed[o] * p.x + packed[o + 4] * p.y + packed[o + 8] * p.z - packed[o + 12];
        boundary = Math.max(boundary, distance);
      }
      assert(Math.abs(boundary) < 1e-6, name + ' optical boundary');
    }
  }
  assert.equal(facets.size, [18, 37, 37, 89, 89, 65][index], name + ' missing facets');
  assert.equal(seams.size, 0, name + ' incomplete seam');
  assert(
    [...edges.values()].every((n) => n === 2),
    name + ' unclosed surface'
  );
}

// A visible grid must come from opposed-bar returns. Trace one parallel
// ray per cell through the packed planes, independently of the renderer.
function crossing(planes, p, d, inside) {
  let t = inside ? Infinity : -Infinity;
  let normal;
  for (const plane of planes) {
    const cosine = plane.normal.dot(d);
    if (inside ? cosine <= 1e-6 : cosine >= -1e-6) continue;
    const path = (plane.distance - plane.normal.dot(p)) / cosine;
    if (inside ? path < t : path > t) {
      t = path;
      normal = plane.normal;
    }
  }
  p.addScaledVector(d, t);
  return normal;
}

function transmit(ray, normal, eta) {
  const c = ray.dot(normal);
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null;
  return ray.clone().multiplyScalar(eta).addScaledVector(normal, -eta * c - Math.sqrt(k));
}

function barReturn(planes, x, y, index, tilt) {
  const p = new THREE.Vector3(x, y, 0.12);
  let d = new THREE.Vector3(tilt, 0, -1).normalize();
  const crown = crossing(planes, p, d, false);
  d = transmit(d, crown, 1 / index);
  const right = crossing(planes, p, d, true);
  if (transmit(d, right.clone().negate(), index)) return null;
  d.reflect(right);
  const left = crossing(planes, p, d, true);
  if (right.x * left.x >= 0 || transmit(d, left.clone().negate(), index)) return null;
  d.reflect(left);
  const exit = crossing(planes, p, d, true);
  return exit.z > 0.6 ? transmit(d, exit.clone().negate(), index) : null;
}

const pixel = createCut(CUT_NAMES.indexOf('Pixel'));
const planes = Array.from({ length: pixel.batches * 4 }, (_, i) => {
  const k = (i >> 2) * 16 + (i % 4);
  const f = pixel.packed;
  return { normal: new THREE.Vector3(f[k], f[k + 4], f[k + 8]), distance: f[k + 12] };
});
function distinctReturns(index, tilt) {
  const directions = new Set();
  for (let col = -3.5; col <= 3.5; col++) {
    for (let row = -4; row <= 4; row++) {
      const d = barReturn(planes, col * 0.268 / 8, row * 0.384 / 9, index, tilt);
      if (d) directions.add(d.toArray().map((v) => Math.round(v * 100)).join(','));
    }
  }
  return directions.size;
}
// Cells at the ends can leak through the pavilion or turn into side
// reflections. Most grid cells should still see distinct parts of the room.
assert(distinctReturns(1.762, 0) >= 60, 'sapphire pixel pattern');
assert(distinctReturns(1.762, 0.09) >= 54, 'tilted pixel pattern');
assert(distinctReturns(1.544, 0) >= 44, 'quartz pixel pattern');
assert(distinctReturns(2.648, 0) >= 40, 'moissanite pixel pattern');

const center = new THREE.Vector3(0, 0.72, -0.63);
const hero = createDeskOptics(center, null, new THREE.Vector2(720, 1440));
const camera = new THREE.PerspectiveCamera(72, 0.5, 0.05, 420);
camera.position.set(0, 0.98, 1.45);
camera.lookAt(center);
hero.ferroMesh.visible = true;
hero.prismGroup.visible = true;
const ink = hero.ferroUniforms;
const crystal = hero.prismUniforms;
for (let i = 0; i < 900; i++) {
  const dt = [1 / 30, 1 / 60, 1 / 120][i % 3];
  const phase = (i % 91) / 90;
  ink.uFlux.value = phase;
  ink.uTime.value += dt;
  ink.uMagnetStrength.value = (i % 100) / 99;
  ink.uMagnetWorld.value.set(Math.cos(i * 0.25) * 0.2, 0.8 + Math.sin(i * 0.19) * 0.15, -0.62);
  crystal.uDispersion.value = phase;
  hero.optics.setCut(i % CUT_NAMES.length);
  hero.optics.step(dt, camera, 1);
  assert(
    ink.uMotion.value.every((p) => p.length() < 0.11),
    'unstable peak'
  );
  assert(ink.uPoolRadius.value > 0.11, 'unstable volume correction');
  assert(
    crystal.uIndex.value.toArray().every((v) => v > 1.5 && v < 2.8),
    'invalid IOR'
  );
}
assert.equal(hero.optics.gemNames.length, 10);
const { data, width, height, depth } = crystal.uInclusions.value.image;
assert.equal(depth, hero.optics.gemNames.length * 2);
const stride = width * height * 2;
for (const [i, name] of hero.optics.gemNames.entries()) {
  crystal.uDispersion.value = i / 9;
  hero.optics.step(0, camera, 1);
  assert.equal(crystal.uSpecimen.value, i, name + ' inclusion registration');
  if ([2, 4, 5, 6].includes(i)) assert(crystal.uBirefringence.value < 0, name + ' negative optic sign');
  if ([3, 8].includes(i)) assert(crystal.uBirefringence.value > 0, name + ' positive optic sign');
  for (const layer of [2 * i, 2 * i + 1]) {
    const mask = data.subarray(layer * stride, (layer + 1) * stride);
    const coverage = mask.reduce((n, v) => n + v, 0) / (stride * 255);
    assert.equal(coverage > 0, name !== 'Moissanite', name + ' inclusion content');
    assert(coverage < 0.04, name + ' clarity');
  }
  if (i === 0 || i === 9) {
    assert.equal(crystal.uSpan.value, i === 0 ? 0.104 : 0.044);
    assert.equal(crystal.uBirefringence.value, i === 0 ? 0.043 : 0);
  }
}
crystal.uDispersion.value = 4.5 / 9;
hero.optics.step(0, camera, 1);
assert.equal(crystal.uSpecimen.value, 4.5, 'continuous sapphire to emerald blend');
hero.prismGroup.scale.setScalar(0.13);
hero.optics.step(1 / 60, camera, 1);
assert.equal(crystal.uProjectionGain.value, 0, 'stowed gem must not project through the cabinet');
// Keep simulation state continuous as the projected size and performance
// budget change. A distant object cannot force the macro geometry to load.
hero.prismGroup.scale.setScalar(1);
hero.optics.setDetail(1);
hero.optics.step(0, camera, 1);
const coarse = hero.ferroMesh.geometry;
const poses = ink.uMotion.value.map((v) => v.clone());
camera.position.set(0, 0.82, -0.13);
camera.lookAt(center);
hero.optics.step(0, camera, 1);
const dense = hero.ferroMesh.geometry;
assert(dense.index.count > coarse.index.count * 2);
assert(dense.index.array.every((i) => i < dense.attributes.position.count));
assert(dense.attributes.aSites.array.every((i) => i < ink.uSite.value.length));
assert.equal(hero.prismGroup.children[1].geometry.instanceCount, 3, 'spectral caustics');
hero.optics.setDetail(0);
hero.optics.step(0, camera, 1);
assert.equal(hero.ferroMesh.geometry, coarse, 'reuse the low-cost shell');
assert.equal(hero.prismGroup.children[1].geometry.instanceCount, 1);
assert(
  poses.every((v, i) => v.equals(ink.uMotion.value[i])),
  'resizing disturbed the pool'
);
console.log('Six watertight cuts, ten inclusion profiles, dispersion, 900 optical and magnetic steps passed.');
