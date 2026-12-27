import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { geometry, grove } from './grove_geometry.mjs';

// Weld nothing here. Every solid blade must close at its own foot and
// tip, sharing neither an open edge nor an inverted face with the next.
function checkHull(geo) {
  const { aBlade, position } = geo.attributes;
  const edges = new Set();
  const id = (a, b) => a * position.count + b;
  const coord = (i) => new Vector3().fromBufferAttribute(position, i);
  let volume = 0;
  const index = geo.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.subarray(i, i + 3);
    if (aBlade.getY(a) < 0) continue;
    volume += coord(a).dot(coord(b).cross(coord(c))) / 6;
    for (const [x, y] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      assert(x !== y && !edges.has(id(x, y)), 'unique directed edge');
      edges.add(id(x, y));
    }
  }
  for (const k of edges) {
    assert(edges.has(id(k % position.count, Math.floor(k / position.count))), 'sealed blade');
  }
  assert(volume > 0, 'outward-facing cuticle');
}

// The two stations of each blade have a ridge, two shoulders, two
// margins and a lower rib. Inspect the actual lengths before instancing.
function inspect(geo) {
  const { position, aBlade, color } = geo.attributes;
  const folded = new Set(geo.userData.folded);
  const coord = (i) => new Vector3().fromBufferAttribute(position, i);
  let tips = 0;
  for (let i = 0; i < position.count; i++) {
    const t = aBlade.getY(i);
    if (t < 0) continue;
    if (t === 1) tips++;
    if (t === 0 || t === 1 || Math.abs(aBlade.getX(i)) === 1) {
      assert(folded.has(i), 'socket, tip and silhouette survive folding');
      continue;
    }
    if (aBlade.getX(i) || color.getY(i) < 0.9) continue;
    const thickness = coord(i).distanceTo(coord(i + 3));
    const width = coord(i + 2).distanceTo(coord(i + 4));
    assert(thickness / width > 0.14 && thickness / width < 0.6, 'flattened blade with depth');
    assert(color.getY(i + 3) < 0.6, 'abaxial wax band signal');
  }
  const bladeVertices = (index) => index.filter((i) => aBlade.getY(i) >= 0).length;
  assert.equal(bladeVertices(geo.userData.folded), tips * 6 * 3);
  assert.equal(bladeVertices(geo.index.array), tips * 24 * 3);
  return tips;
}

// Inspect the exported, deformed positions as well as the four source
// meshes. A short wavelength in the instance curl can fold an otherwise
// well-shaped needle back on itself at the last cross section.
function checkBend(mesh) {
  const { xyz, count, stride, attr } = geometry(mesh);
  const p = (j) => new Vector3().fromArray(xyz, j * 3);
  const centre = (j) => p(j).lerp(p(j + 3), 0.52);
  const angles = [];
  for (let j = 0; j < stride; j++) {
    if (attr.aBlade.getY(j) !== 0) continue;
    for (let i = 0; i < count; i++) {
      const base = j + i * stride;
      const a = centre(base + 1),
        b = centre(base + 7);
      const mid = b.clone().sub(a);
      const theta = mid.angleTo(a.sub(p(base)));
      const phi = mid.angleTo(p(base + 13).sub(b));
      angles.push((Math.max(theta, phi) * 180) / Math.PI);
    }
  }
  assert(
    angles.every((a) => a < 45),
    'abrupt kink on a bent leaf'
  );
  return angles;
}

const { needles } = await grove();
const bends = [];
let count = 0;
for (const mesh of needles.children) {
  const { geometry, count: instances } = mesh;
  bends.push(...checkBend(mesh));
  checkHull(geometry);
  count += instances * inspect(geometry);
}
assert.equal(count, 89350);
assert.equal(bends.length, count);
bends.sort((a, b) => a - b);
assert(bends[Math.floor(0.99 * count)] < 26, 'the great majority of blades form gentle arcs');
console.log(
  'Bend angles in degrees at median, p99, max',
  [0.5, 0.99, 1].map((t) => bends[Math.floor((count - 1) * t)])
);
console.log('PASS', count, 'closed redwood blades and matching folded outlines');
