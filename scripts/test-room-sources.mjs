// node scripts/test-room-sources.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import sharp from 'sharp';
import * as THREE from 'three';
import { applyRoomLighting } from '../site/experimental/src/v2/roomLighting.js';
import { attachRoomSources } from '../site/experimental/src/v2/roomSources.js';

const room = new THREE.Group();
function surface(height) {
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.66, height), new THREE.MeshPhysicalMaterial());
  room.add(panel);
  return panel;
}
const floor = surface(3.66),
  leftWall = surface(2.95),
  rearWall = surface(2.95),
  ceiling = surface(3.66);
const original = globalThis.fetch;
try {
  globalThis.fetch = (url) => Promise.resolve(new Response(readFileSync(url)));
  applyRoomLighting({ floor, leftWall, rearWall, ceiling });
  await setImmediate();
} finally {
  globalThis.fetch = original;
}

// The loader may finish after the first frame. Shader uniforms must be
// shared across the three surfaces and stay valid on either side of load.
let loaded, bytes;
const planes = [floor, leftWall, rearWall];
const binding = new THREE.MeshStandardMaterial();
room.add(new THREE.Mesh(new THREE.BoxGeometry(), [binding, binding]));
attachRoomSources(room, planes, {
  load(url, ok) {
    bytes = readFileSync(new URL(url));
    loaded = ok;
    return new THREE.Texture();
  },
});

const book = { ...THREE.ShaderLib.standard, uniforms: {} };
binding.onBeforeCompile(book);
assert.equal(book.fragmentShader.split('float windowSun(').length, 2);

function compile(mesh) {
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader.split('float windowSun(').length, 2);
  assert.match(shader.fragmentShader, /directLight.color \*= windowSun\(/);
  assert.match(shader.fragmentShader, /indirectAt\(localUv,/);
  assert.equal(shader.uniforms.resolved.value, 1);
  return shader;
}
const variants = planes.map(compile);
const first = variants[0].uniforms;
assert.equal(first.roomReady.value, 0);
assert.equal(first.roomSources.value.flipY, false);
loaded();
for (const { fragmentShader, uniforms } of variants) {
  assert.equal(uniforms.roomReady.value, 1);
  assert.equal(uniforms.roomSources, first.roomSources);
  assert.match(fragmentShader, /directLight.color \*= roomLight.r/);
  assert.match(fragmentShader, /directLight.color \*= roomLight.g/);
  assert.match(fragmentShader, /directLight.color \*= roomLight.b/);
  assert.ok(fragmentShader.includes('spotLightShadow.shadowIntensity *= smoothstep('));
  assert.ok(fragmentShader.includes('getSpotLightInfo( spotLight, geometryPosition, directLight );'));
}
assert.equal(new Set(planes.map((m) => m.material.customProgramCacheKey())).size, 3);
assert.equal(compile(ceiling).uniforms.roomSources, undefined);

const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
assert.deepEqual([info.width, info.height, info.channels], [256, 1024, 3]);
function source(row, a, b) {
  const x = Math.floor((a / 3.66 + 0.5) * 256);
  const y = Math.floor((row === 0 ? b / 3.66 + 0.5 : b / 2.95) * 256);
  const base = 3 * (256 * y + x),
    stride = 3 * 256 * 256;
  const start = base + row * stride;
  return [...data.subarray(start, start + 3), data[base + 3 * stride + row]];
}
// Hall, lamp, lantern and window respond independently across the desk.
const east = source(0, 0.845, -0.83),
  west = source(0, -0.87, -0.81);
assert.ok(east[0] > 245 && east[1] < 5);
assert.ok(west[0] < 10 && west[1] > 10 && west[1] < 100);
assert.ok(source(0, 0, -1.2)[3] > source(0, 0, -0.58)[3] * 2);
// The speaker blocks the hall. The lantern cap interrupts its own
// light while leaving other illumination on the wall available.
assert.ok(source(1, 0.24, 0.685)[0] < 10);
assert.ok(source(1, 1.3, 0.41)[2] > 140);
assert.ok(source(1, 1.3, 1.21)[2] < 5);
assert.ok(source(2, -1.38, 0.38)[2] > 35 && source(2, -1.38, 0.95)[2] < 5);

const ao = floor.material.aoMap.image;
function contact(x, z) {
  const pixel = Math.floor((x / 3.66 + 0.5) * ao.width);
  const line = Math.floor((z / 3.66 + 0.5) * ao.height);
  return ao.data[(line * ao.width + pixel) * 4 + 3];
}
assert.ok(contact(-1.009, -0.675) < 150);
assert.equal(contact(-1.06, -0.58), 255);
console.log(
  'Room visibility, independent emitters, sky aperture, rotated stand contacts and shader hooks passed.'
);
