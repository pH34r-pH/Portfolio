// Run with node scripts/test-sanctuary-textiles.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createHandkerchief } from '../site/experimental/src/v2/handkerchief.js';
import { NUM_FRAMES } from '../site/experimental/src/v2/handkerchiefDynamics.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';
import { addKotatsuQuilt } from '../site/experimental/src/v2/kotatsuQuilt.js';
import { createZabutonMesh } from '../site/experimental/src/v2/zabuton.js';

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
for (let i = 0; i <= NUM_FRAMES - 1; i += 0.5) {
  cloth.setDetail(i / (NUM_FRAMES - 1));
  cloth.seek(i / (NUM_FRAMES - 1));
  verifyPose(cloth.mesh.geometry, i);
  assert.ok(binding.geometry.attributes.position.array.every(Number.isFinite));
}
assert.ok(
  cloth.mesh.geometry.attributes.moistureFold.array.some((x, i) => i % 4 >= 2 && x > 0.15),
  'Fold shelter missing from settled cloth'
);

// Check the rendered surface rather than the coarser collision cage.
const linen = cloth.mesh.geometry.attributes.position;
const gaps = Array.from({ length: linen.count }, (_, i) => linen.getY(i) - 0.42);
assert.ok(Math.min(...gaps) > 0 && Math.max(...gaps) < 0.04, 'Cotton should sit low on the slab');
assert.ok(gaps.filter((y) => y < 0.003).length > 0.3 * gaps.length, 'Hem is floating');

// Slide the pencil beneath a folded section, then move it completely away.
const axis = new THREE.Vector2(Math.cos(0.31), -Math.sin(0.31));
const pencil = { position: new THREE.Vector3(0.6, 0.4255, -0.51), userData: { kind: 'pencil', axis } };
cloth.setProps({}, [pencil]);
pencil.position.x = 0.18;
cloth.update(1 / 30);
verifyPose(cloth.mesh.geometry, 'pencil');
const probe = new THREE.Raycaster();
probe.ray.direction.set(0, 1, 0);
for (let t = -0.07; t <= 0.07; t += 0.005) {
  probe.ray.origin.set(pencil.position.x + axis.x * t, 0.42, pencil.position.z + axis.y * t);
  const hit = probe.intersectObject(cloth.mesh, false)[0];
  if (hit) assert.ok(hit.point.y >= 0.431, 'Pencil cuts through the folded cloth');
}
assert.ok(gaps.some((h, i) => linen.getY(i) > h + 0.429), 'Pencil should lift the sheet');
pencil.position.x = 0.6;
cloth.update(1 / 30);
assert.ok(gaps.every((h, i) => Math.abs(linen.getY(i) - h - 0.42) < 1e-6), 'Stale pencil ridge');

// Catch mid-flight, drag into and out of the near-desk compression zone,
// and check that the glyph only advances again after an explicit seek.
cloth.seek(0.37);
const middle = (linen.count - 1) / 2;
const held = new THREE.Vector3().fromBufferAttribute(linen, middle);
assert.ok(cloth.grab(held, new THREE.Vector2(0.5, 0.5)));
const eye = new THREE.Vector3(0.04, 0.88, 0.33);
for (const y of [0.487, 0.435, 0.764]) {
  ray.set(eye, direction.copy(held).setY(y).sub(eye).normalize());
  cloth.drag(ray);
  for (let i = 0; i < 20; i++) cloth.update(1 / 30);
  assert.ok(Math.abs(linen.getY(middle) - y) < 0.008, 'Grip moved away from the finger');
}
cloth.release();
cloth.update(1 / 30);
assert.equal(cloth.progress, 0.37);
cloth.seek(0.37);
cloth.resume();
assert.ok(cloth.update(1 / 30) > 0.37);

const linenMat = new THREE.MeshPhysicalMaterial();
const room = new THREE.Group();
const lounge = addKotatsuQuilt(room, { hemp: { map: null, normalMap: null, roughnessMap: null } }, linenMat);
const cover = lounge.getObjectByName('Kotatsu / hanging cover');
const seats = lounge.children.filter((obj) => obj.name === 'Hand-tufted zabuton');
room.updateMatrixWorld();
verifyPose(cover.geometry, 'quilt');
verifyPose(seats[0].geometry, 'lounge');
verifyPose(createZabutonMesh(0.56, 0.075, 0.52, linenMat).geometry, 'desk');
probe.ray.direction.set(0, -1, 0);
const { position, margin } = cover.geometry.attributes;
let closest = Infinity;
for (let i = 0; i < position.count; i++) {
  if (margin.getX(i) >= 0) continue;
  contact.fromBufferAttribute(position, i).applyMatrix4(cover.matrixWorld);
  probe.ray.origin.copy(contact).setY(1);
  const seat = probe.intersectObjects(seats, false)[0];
  if (seat) closest = Math.min(closest, contact.y - seat.point.y);
}
assert.ok(closest >= 0 && closest < 0.004, 'Quilt should rest on cushions without clipping');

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
  'Linen cut-through checks passed at all ' + (NUM_FRAMES * 2 - 1) + ' samples. Plume particles',
  low.live,
  high.live
);
