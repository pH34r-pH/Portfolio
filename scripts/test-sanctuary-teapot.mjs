// Validate the actual shipped USD conversion, including its contact at the slab.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { addKotatsuTop } from '../site/experimental/src/v2/kotatsu.js';
import { teapotGeometry } from '../site/experimental/src/v2/teapot.js';
import { teaSetting } from '../site/experimental/src/v2/teaSetting.js';
import { KOTATSU, majorSunShadow, solarDirection } from '../site/experimental/src/v2/roomGeometrySpec.js';

const room = new THREE.Group();
let top;
let bytes = 0;
const textures = {
  enqueue(url, filename, complete) {
    const file = readFileSync(new URL(url));
    bytes += file.length;
    assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    const texture = new THREE.Texture();
    queueMicrotask(() => complete(texture));
    return texture;
  },
};
const original = globalThis.fetch;
async function load() {
  try {
    globalThis.fetch = url => {
      const file = readFileSync(url);
      bytes += file.length;
      const unpacked = gunzipSync(file);
      assert.throws(() => teapotGeometry(unpacked.buffer.slice(0, 32)), /Invalid teapot geometry/);
      return Promise.resolve(new Response(file));
    };
    top = addKotatsuTop(room, textures);
    assert.equal(bytes, 0);
    const ready = room.userData.prepareTea();
    assert.equal(room.userData.prepareTea, undefined);
    assert(!top.material.userData.teaLoaded);
    assert(!top.getObjectByName('Kotatsu / painted teapot').visible);
    return await ready;
  } finally {
    globalThis.fetch = original;
  }
}

const pot = await load();
assert(pot.visible && pot.castShadow && pot.receiveShadow && top.material.userData.teaLoaded);
assert(bytes < 1150000);
const { material, geometry } = pot;
assert.equal(material.map.colorSpace, THREE.SRGBColorSpace);
assert.equal(material.roughnessMap, material.aoMap);
assert.equal(material.roughnessMap, material.metalnessMap);
assert.equal(material.metalness, 1);
assert.equal(material.normalMap.colorSpace, THREE.NoColorSpace);
const { position, normal, uv } = geometry.attributes;
assert(geometry.index.count <= 66000 && geometry.index.count >= 30000);
assert(geometry.index.array.every(i => i < position.count));
const normalAt = new THREE.Vector3();
let foot = 0;
for (let i = 0; i < position.count; i++) {
  assert(Math.abs(normalAt.fromBufferAttribute(normal, i).length() - 1) < .0001);
  assert(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1);
  if (position.getY(i) < .0002) {
    const radius = Math.hypot(position.getX(i), position.getZ(i));
    assert(radius >= .030 && radius <= teaSetting.foot + .0001);
    foot++;
  }
}
assert(foot >= 12);
room.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(pot, true);
top.geometry.computeBoundingBox();
const surface = top.position.y + top.geometry.boundingBox.max.y;
assert(Math.abs(surface - KOTATSU.height) < .00001);
assert(Math.abs(bounds.min.y - surface) < .00001);
for (const hour of [9, 10, 11, 12]) {
  const point = [top.position.x + pot.position.x, surface, top.position.z + pot.position.z];
  assert.deepEqual(majorSunShadow(point, solarDirection(hour)), [1, 0], 'slab must not shade its own top');
}
assert(Math.abs(bounds.max.y - bounds.min.y - teaSetting.height) < .0001);
assert(bounds.min.x > top.position.x - .33 && bounds.max.x < top.position.x + .33);
assert(bounds.min.z > top.position.z - .33 && bounds.max.z < top.position.z + .33);
console.log('Kotatsu teapot passed', bytes, 'bytes,', geometry.index.count / 3, 'triangles');
