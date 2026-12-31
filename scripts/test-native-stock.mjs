// Run with node scripts/test-native-stock.mjs. No DOM or GPU required.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readingStack } from '../site/experimental/src/v2/readingStack.js';
import { stockGeometry, DESK_STOCK } from '../site/experimental/src/v2/stockSurface.js';
import { stockWGSL } from '../site/experimental/src/v2/nativeStock.js';
import { withFibres } from '../site/experimental/src/v2/textileFinish.js';
import { linenWGSL } from '../site/experimental/src/v2/nativeLinen.js';

const page = new THREE.PlaneGeometry(.15, .196, 6, 20);
stockGeometry(page, DESK_STOCK.page, 3);
const { binding, uv, position } = page.attributes;
for (let i = 0; i < position.count; ++i) {
  position.setZ(i, .014 * Math.sin(i));
  assert.ok(Math.abs(binding.getX(i) - 150 * uv.getX(i)) < .00001);
  assert.ok(Math.abs(binding.getY(i) - 196 * uv.getY(i)) < .00001);
  assert.equal(binding.getZ(i), 3);
  assert.equal(binding.getW(i), DESK_STOCK.page);
}

const stack = readingStack({ books: {}, cushion: { normalMap: null, roughnessMap: null } });
const kinds = [];
stack.traverse((mesh) => {
  if (!mesh.isMesh) return;
  const { binding, trim, position } = mesh.geometry.attributes;
  assert.equal(binding.count, position.count);
  assert.ok(binding.array.every(Number.isFinite));
  assert.equal(trim, undefined, 'Reading stack must not request the shelf atlas');
  kinds.push(binding.getW(0));
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vDeskStock=binding/);
  assert.match(shader.fragmentShader, /deskFinish\(vDeskStock\)/);
  assert.match(shader.fragmentShader, /stockNormal\(normal,-vViewPosition,sheet.z\)/);
  assert.match(shader.fragmentShader, /#include <normal_fragment_maps>/);
});
assert.equal(kinds.filter((v) => v === DESK_STOCK.leaves).length, 2);
assert.equal(kinds.filter((v) => v === DESK_STOCK.cloth).length, 7);
// Verify the actual drawn triangles, including the return under both
// end caps. The desk previously drew the +Z face of a hollow box.
for (const book of stack.children) {
  const [bottom, top, paper, spine] = book.children;
  const bounds = mesh => {
    mesh.geometry.computeBoundingBox();
    return mesh.geometry.boundingBox.clone().translate(mesh.position);
  };
  const edge = bounds(bottom).max.z;
  for (const z of [bounds(top).max.z, bounds(paper).max.z, bounds(spine).min.z]) {
    assert.ok(Math.abs(z - edge) < 1e-6);
  }
  const { position } = spine.geometry.attributes;
  const index = spine.geometry.index;
  const area = [0, 0, 0];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + j)));
    const normal = b.sub(a).cross(c.sub(a));
    if (Math.abs(normal.x) > .999 * normal.length()) area[Number(normal.x > 0)] += Math.abs(normal.x);
    if (-normal.z > .999 * normal.length()) area[2] -= normal.z;
  }
  assert.ok(area.every(value => value > 1e-5), 'two cloth caps and folded returns');
  assert.equal(spine.geometry.drawRange.count, Infinity);
}
assert.match(stockWGSL, /fn deskFinish\(bindingPoint:vec4f\)->vec3f/);
assert.match(stockWGSL, /fn stockNormal\(n:vec3f, metres:vec3f, heightMM:f32\)->vec3f/);
assert.doesNotMatch(stockWGSL, /\b(?:float|vec[234]|dFdx|dFdy)\b/);
assert.match(stockWGSL, /stockNormal\(n,v.world,sheet.z\)/);

for (const handkerchief of [true, false]) {
  const fabric = withFibres(THREE.ShaderLib.physical.fragmentShader, 'vMapUv', '', handkerchief);
  assert.match(fabric, /plySpan = 3.3 \* footprint \+ .42 \* footprint.yx/);
  assert.equal(fabric.includes('uLinenDetail'), handkerchief);
}
assert.match(linenWGSL, /plySpan=3.3\*span\+.42\*span.yx/);
console.log('Stock coordinates, finish shader hooks and yarn filtering passed.');
