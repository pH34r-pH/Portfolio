// node scripts/test-room-sources.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import sharp from 'sharp';
import * as THREE from 'three';
import { finishConcrete } from '../site/experimental/src/v2/concrete.js';
import { applyRoomLighting } from '../site/experimental/src/v2/roomLighting.js';
import { attachRoomSources } from '../site/experimental/src/v2/roomSources.js';
import { MAJOR_BLOCKERS, boxPenumbra, majorShadowGLSL, solarDirection } from '../site/experimental/src/v2/roomGeometrySpec.js';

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

// The side wall, narrow pier and transom must retain one common scale
// and phase. Their finish must not shift the baked lighting coordinates.
const wall = new THREE.MeshStandardMaterial();
const pier = new THREE.Mesh(new THREE.PlaneGeometry(.16, 2.95), wall);
const transom = new THREE.Mesh(new THREE.PlaneGeometry(.96, .71), wall);
pier.position.set(1.83, 1.475, .87);
transom.position.set(1.83, 2.595, 1.35);
room.add(pier, transom);
for (const { material } of [leftWall, rearWall, pier, ceiling]) {
  material.map = new THREE.Texture();
  material.normalMap = new THREE.Texture();
}
finishConcrete({ leftWall, rearWall, right: [pier, transom], ceiling });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6);
function limits(mesh) {
  const {uv, uv1} = mesh.geometry.attributes;
  assert.equal(mesh.material.map.channel, 1);
  assert.equal(mesh.material.normalMap.channel, 1);
  assert.equal(uv.getX(0), 0);
  assert.equal(uv.getX(1), 1);
  close(uv1.getX(1) - uv1.getX(0), mesh.geometry.parameters.width);
  close(uv1.getY(0) - uv1.getY(2), mesh.geometry.parameters.height);
  return uv1;
}
close(limits(transom).getY(2), 2.24);
close(limits(pier).getX(0), 2.62);
close(limits(transom).getX(1), limits(rearWall).getX(0));
close(limits(rearWall).getX(1), limits(leftWall).getX(0));
assert.ok(limits(ceiling).getY(2) > 2.95);
assert.equal(rearWall.material.aoMap.channel, 0);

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
  assert.ok(shader.fragmentShader.includes('directLight.color *= windowSun('));
  assert.ok(shader.fragmentShader.includes('indirectAt(localUv,'));
  assert.equal(shader.uniforms.resolved.value, 1);
  return shader;
}
const variants = planes.map(compile);
for (const shader of variants.slice(1)) {
  assert.match(shader.fragmentShader, /textureGrad\(map,uv,du,dv\)/);
  assert.equal(shader.fragmentShader.split('vec4 ridges =').length, 2);
  assert.doesNotMatch(shader.fragmentShader, /texture2D\(normalMap,vNormalMapUv/);
}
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

// Check the order of the actual light hooks. The hall can turn a dark
// spot into an area source, likewise an analytic edge can reopen a PCF shadow.
const wallCode = variants[1].fragmentShader;
function ordered(...needles) {
  let previous = -1;
  for (const needle of needles) {
    previous = wallCode.indexOf(needle, previous + 1);
    assert.ok(previous !== -1, 'missing or misordered receiver hook: ' + needle);
  }
}
const dark = 'geometryNormal = normalize(mix(nonPerturbedNormal,normal,.23));';
const flux = 'if (directLight.color != vec3(0.))';
ordered(dark, 'if (pointLight.color != vec3(0.) && !roomSource(', 'behindWalnut(', 'getPointLightInfo(', flux, 'RE_Direct(');
ordered('spotLight = spotLights[ i ]', dark, 'if (spotLight.color !=', 'getSpotLightInfo(', 'hallF = hallIrradiance(',
  'spotLightShadow.shadowIntensity > 0.', flux, 'vec3 localBeam', 'RE_Direct(');
ordered('directionalLight = directionalLights[ i ]', dark, 'if (directionalLight.color !=', 'getDirectionalLightInfo(',
  'directLight.color *= windowSun(', flux, 'roomMajor = majorSunShadow(', 'roomMajor.y < 1.',
  'mix(directLight.color, roomSunOpen', flux, 'vec3 localBeam', 'RE_Direct(');

// Ascending rays just above the generated cutoff must miss every skipped
// box, including the rotated stand. The bookcase still casts from above it.
const shadow = majorShadowGLSL();
const guard = shadow.match(/if \(toSun.y < 0\. \|\| P.y <= ([\d.]+)\)/);
assert.ok(guard);
const limit = Number(guard[1]);
const low = MAJOR_BLOCKERS.filter(b => b.centre[1] + b.size[1] / 2 < limit);
assert.equal((shadow.slice(guard.index).match(/roomPenumbra\(/g) ?? []).length, low.length);
assert.equal(MAJOR_BLOCKERS.length - low.length, 1);
for (const box of low) {
  const [x, , z] = box.centre;
  for (const hour of [7, 10, 13, 16, 18]) {
    const ray = solarDirection(hour);
    if (ray[1] > 0) assert.deepEqual(boxPenumbra([x, limit, z], ray, box), [1, 0]);
  }
}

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
// The narrow wick casts a pillar silhouette between two lit openings.
assert.ok(source(1, 1.3, 0.41)[2] < 5);
for (const z of [1.13, 1.47]) assert.ok(source(1, z, 0.41)[2] > 230);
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
