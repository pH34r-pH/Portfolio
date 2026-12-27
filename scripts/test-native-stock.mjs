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
