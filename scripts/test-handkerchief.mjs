// node scripts/test-handkerchief.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createHandkerchief } from '../site/experimental/src/v2/handkerchief.js';
import { createWeirSplashSystem } from '../site/experimental/src/v2/weirSplashPhysics.js';
import { MOUNT } from '../site/experimental/src/v2/instrumentLayout.js';
import { DESK_Y } from '../site/experimental/src/v2/deskBuilder.js';

const weir = createWeirSplashSystem();
const textures = { hemp: { map: null, normalMap: null, roughnessMap: null } };
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await readFile(url));
const cloth = createHandkerchief(textures, weir);
globalThis.fetch = originalFetch;
assert(await cloth.ready, 'baked release is present');
const position = cloth.mesh.geometry.attributes.position;
const deck = new THREE.Vector3(-0.53, 0.228, 0.031);
const clock = new THREE.Group(),
  barometer = new THREE.Group(),
  pencil = new THREE.Group();
clock.position.set(MOUNT.x, DESK_Y + MOUNT.axisHeight, MOUNT.z);
barometer.position.set(-MOUNT.x, DESK_Y + MOUNT.axisHeight, MOUNT.z);
pencil.userData.kind = 'pencil';
pencil.position.set(0.601, 0.425, -0.491);
cloth.setProps({ clockGroup: clock, baroGroup: barometer }, [pencil]);

function advance(seconds, rate = 60) {
  for (let i = 0; i < Math.round(seconds * rate); i++) cloth.update(1 / rate);
  assert(position.array.every(Number.isFinite));
  for (let i = 0; i < position.count; i++) assert(position.getY(i) > DESK_Y);
}
function width() {
  cloth.mesh.geometry.computeBoundingBox();
  return cloth.mesh.geometry.boundingBox.getSize(new THREE.Vector3()).x;
}

// The material must clear the drawer face, sides and slab before translating.
for (let t = 0; t <= 100; t++) {
  cloth.setLift(t / 100, deck);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    assert(y > 0.3415 || z < 0.137);
    assert(y > 0.3265 || Math.abs(x + 0.53) < 0.166);
    assert(y > 0.425 || z > -0.16);
  }
}

cloth.reset();
const hangingWidth = width();
advance(0.25);
assert.equal(cloth.progress, 0);
cloth.seek(0.24);
assert(width() > hangingWidth * 1.8);
const puff = position.array.slice();
advance(0.25);
assert.equal(cloth.progress, 0.24);
const mid = (position.count - 1) / 2;
const grabbed = new THREE.Vector3().fromBufferAttribute(position, mid);
cloth.grab(grabbed, new THREE.Vector2(0.5, 0.5));
const eye = new THREE.Vector3(0, 0.94, 1.28);
const lift = grabbed.clone().add(new THREE.Vector3(-0.14, 0.34, 0));
cloth.drag(new THREE.Ray(eye, lift.sub(eye).normalize()));
advance(0.55);
assert(position.getY(mid) > grabbed.y + 0.18);
cloth.release();
advance(0.12);
cloth.grab(new THREE.Vector3().fromBufferAttribute(position, mid));
advance(0.2);
assert(position.getY(mid) > DESK_Y + 0.15);
cloth.release();
advance(2.5, 30);
assert.equal(cloth.progress, 0.24, 'moving the cloth leaves the stone in place');
assert(cloth.center.y < 0.54);

// Seeking must discard all live motion without rewinding the desk.
cloth.seek(0.24);
assert.deepEqual(position.array, puff);
cloth.resume();
advance(1.5, 30);
assert.equal(cloth.progress, 1);
const contact = position.array.findIndex((y, i) => i % 3 === 1 && y < 0.426);
assert(contact > 0);
const x = position.array[contact - 1],
  z = position.array[contact + 1];
weir.addSplash(x, z, 0.053, 0.82);
const initialWetness = weir.sampleWetness(x, z);
advance(0.45);
assert(weir.sampleWetness(x, z) < initialWetness);
assert(weir.getVolumes().absorbed > 0);
assert(cloth.mesh.geometry.attributes.moistureFold.getX((contact - 1) / 3) > 0);
const settled = position.array.slice();
cloth.setLift(1, deck);
assert.deepEqual(position.array, settled, 'return begins on the displayed pose');
console.log('PASS drawer clearances, puff, catch, lift, recatch, settle, seek, wipe and return');
