// Run with node scripts/test-sanctuary-textiles.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createHandkerchief } from '../site/experimental/src/v2/handkerchief.js';
import { NUM_FRAMES } from '../site/experimental/src/v2/handkerchiefDynamics.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';

const direction = new THREE.Vector3(),
  contact = new THREE.Vector3(),
  ray = new THREE.Ray();

function cuts(points, face) {
  for (let i = 0; i < 3; i++) {
    const origin = points[i];
    direction.subVectors(points[(i + 1) % 3], origin);
    const lengthSquared = direction.lengthSq();
    ray.set(origin, direction.normalize());
    if (ray.intersectTriangle(...face, false, contact) && origin.distanceToSquared(contact) < lengthSquared)
      return true;
  }
  return false;
}

// Broad phase on the displayed triangles, followed by a segment/triangle
// test. Adjacencies and coplanar contacts are not through-crossings.
function verifyPose(geometry, frame) {
  const p = geometry.attributes.position,
    ix = geometry.index.array;
  const vertices = Array.from({ length: p.count }, (_, k) => new THREE.Vector3().fromBufferAttribute(p, k));
  const faces = [];
  for (let i = 0; i < ix.length; i += 3) {
    const pts = [vertices[ix[i]], vertices[ix[i + 1]], vertices[ix[i + 2]]];
    faces.push({ pts, bounds: new THREE.Box3().setFromPoints(pts) });
  }
  faces.sort((a, b) => a.bounds.min.x - b.bounds.min.x);
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i];
    for (let j = i + 1; j < faces.length && faces[j].bounds.min.x <= a.bounds.max.x; j++) {
      const b = faces[j];
      if (!a.bounds.intersectsBox(b.bounds) || a.pts.some((v) => b.pts.includes(v))) continue;
      assert.ok(!cuts(a.pts, b.pts) && !cuts(b.pts, a.pts), 'Crossing layers at frame ' + frame);
    }
  }
}

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await readFile(url));
const cloth = createHandkerchief({ hemp: { map: null, normalMap: null, roughnessMap: null } });
globalThis.fetch = nativeFetch;
assert.ok(await cloth.ready);
const binding = cloth.mesh.getObjectByName('Turned flax hem');
for (let i = 0; i < NUM_FRAMES; i++) {
  cloth.setDetail(i / (NUM_FRAMES - 1));
  cloth.seek(i / (NUM_FRAMES - 1));
  verifyPose(cloth.mesh.geometry, i);
  assert.ok(binding.geometry.attributes.position.array.every(Number.isFinite));
}
assert.ok(
  cloth.mesh.geometry.attributes.moistureFold.array.some((x, i) => i % 4 >= 2 && x > 0.15),
  'Fold shelter missing from settled cloth'
);

const source = new THREE.Vector3(0, 0.1, 0),
  wind = new THREE.Vector3(0, 0, -1);
function plume(level, fps) {
  const smoke = makeSmoke();
  smoke.setDetail(level);
  for (let i = 0; i < fps * 7; i++) smoke.advance(1 / fps, i / fps, source, true, 0.05, 0.9, wind);
  const live = smoke.points.geometry.drawRange.count;
  assert.ok(live > 0 && live <= smoke.ages.length);
  assert.ok(smoke.positions.every(Number.isFinite));
  const mass = smoke.opacity.reduce((total, n) => total + n, 0);
  for (let i = 0; i < fps * 6; i++) smoke.advance(1 / fps, 7 + i / fps, source, false, 0.05, 0.9, wind);
  assert.equal(smoke.points.geometry.drawRange.count, 0);
  assert.equal(smoke.points.visible, false);
  return { mass, live };
}
const low = plume(0, 24),
  high = plume(1, 60);
assert.ok(low.live < 0.5 * high.live);
assert.ok(Math.abs(low.mass / high.mass - 1) < 0.025, 'Quality change alters plume opacity');
console.log(
  'Linen cut-through checks passed at all ' + NUM_FRAMES + ' samples. Plume particles',
  low.live,
  high.live
);
