// Run with node scripts/test-weir-joinery.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_MIN_X, WEIR_MAX_X, WEIR_Z } from '../site/experimental/src/v2/deskBuilder.js';
import { FEED_X, weirMount, graduationPins } from '../site/experimental/src/v2/weirJoinery.js';
import { createSlab, createWeirLid } from '../site/experimental/src/v2/stoneSlab.js';
import { brushedFinish } from '../site/experimental/src/v2/surfaceWear.js';
import { createWeirSplashSystem } from '../site/experimental/src/v2/weirSplashPhysics.js';
import { TROUGH_W, TROUGH_D } from '../site/experimental/src/v2/weirHydraulics.js';
import { LIP, HEIGHT, WIDTH } from '../site/experimental/src/v2/weirStream.js';
import { waterMaterial } from '../site/experimental/src/v2/nativeWater.js';
import { weirBed } from '../site/experimental/src/v2/weirBed.js';

const v = (...xyz) => new THREE.Vector3(...xyz);
function near(actual, expected, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} differs from ${expected}`);
}
function hit(root, start, dir) {
  root.updateMatrixWorld();
  return new THREE.Raycaster(start, dir).intersectObject(root)[0]?.point;
}

const titanium = brushedFinish('titanium');
const brass = brushedFinish('brass');
assert.equal(brass.userData.turningOxide, 1);
assert.ok(titanium.userData.turningOxide < .1);
const mount = weirMount(titanium, brass);
const pins = graduationPins(brass, WEIR_MIN_X, WEIR_MAX_X);
const slab = new THREE.Mesh(createSlab());
const lid = new THREE.Mesh(createWeirLid());
const down = v(0, -1, 0);
const rim = mount.getObjectByName('Weir mounting / titanium');
const wet = v(0, -.015, 0);
for (const side of [-1, 1]) {
  near(hit(rim, wet, v(side, 0, 0)).x, side * TROUGH_W / 2);
  near(hit(rim, wet, v(0, 0, side)).z, side * TROUGH_D / 2);
  near(hit(rim, v(.21, .1, side * .081), down).y, .005);
  near(hit(mount, v(.21, .1, side * .0854), down).y, .00043, .0003);
}
const lidBounds = new THREE.Box3().setFromObject(lid);
near(lidBounds.min.y + .009, new THREE.Box3().setFromObject(rim).max.y);
assert.ok(FEED_X + .02625 < lidBounds.min.x, 'square base clears closed lid');
assert.ok(!hit(slab, v(FEED_X, .1, .285), down), 'through bore penetrates slab');
near(hit(slab, v(FEED_X, 0, .285), v(1, 0, 0)).x - FEED_X, .017, .0002);
near(hit(mount, v(FEED_X + .03, -.015, 0), v(-1, 0, 0)).x - FEED_X, .0095);
assert.ok(new THREE.Box3().setFromObject(pins).min.z > lidBounds.max.z);
for (const layer of pins.children) {
  assert.equal(layer.count, 51);
  for (const index of [0, 25, 50]) {
    const matrix = new THREE.Matrix4();
    layer.getMatrixAt(index, matrix);
    near(matrix.elements[12], THREE.MathUtils.lerp(WEIR_MIN_X, WEIR_MAX_X, index / 50));
  }
}

const circuit = createWeirSplashSystem(Math.random, brass.roughnessMap);
const hardware = circuit.group.getObjectByName('Weir plumbing');
circuit.group.updateMatrixWorld();
assert.equal(hardware.children.length, 2, 'one draw per finish');
for (const root of [hardware, mount, pins]) {
  root.traverse(part => {
    if (!part.isMesh) return;
    assert.ok(part.castShadow && part.receiveShadow);
    for (const attribute of Object.values(part.geometry.attributes)) {
      assert.ok(attribute.array.every(Number.isFinite));
    }
  });
}
// Kohler 1124070-2A-E, centre spout and recessed flow straightener.
const chrome = mount.getObjectByName('Weir mounting / chrome');
const bounds = new THREE.Box3().setFromObject(chrome);
near(bounds.max.y,.206,.00002);
near(bounds.max.z-bounds.min.z,.0525);
near(LIP-FEED_X,.098);
near(HEIGHT,.131);
near(hit(chrome,v(FEED_X,.08,.04),v(0,0,-1)).z,.03175/2);
const upJet=v(-1,1,0).normalize();
const edge=v(1,1,0).normalize();
for (const offset of [-.49, 0, .49]) {
  const outlet=v(LIP, HEIGHT, WIDTH*offset);
  const start=outlet.clone().addScaledVector(upJet,-.01);
  const face=hit(mount,start,upJet);
  near(face.distanceTo(outlet),.00055,.0001);
  const rimHit=hit(chrome,start.addScaledVector(edge,.0038),upJet);
  near(rimHit.distanceTo(outlet),.0038,.00007);
}
near(hit(mount,v(FEED_X+.018,-.09,0),v(0,1,0)).y,-.0504);
near(hit(mount,v(FEED_X+.011,-.09,0),v(0,1,0)).y,-.059);

const uniforms = {
  uWaveTex: { value: circuit.waveTex }, uLandings: { value: circuit.impacts },
  uBedTex: { value: weirBed() }, uWaterPhase: { value: 0 }, uDetail: { value: 1 },
  uLamp: {}, uHasRefract: {}, uResolution: {}, uDayFactor: {},
};
circuit.shareOptics(uniforms);
const fall = circuit.group.getObjectByName('Spillway');
assert.equal(waterMaterial(fall.material).textures[0], circuit.waveTex);
assert.equal(waterMaterial(circuit.group.getObjectByName('Weir_SplashDroplets').material).params[0], 2);
circuit.step(1/60, 0, 0, 0, 0, 1);
const basin = waterMaterial({ uniforms });
assert.equal(basin.params.length, 28);
assert.ok(basin.params.every(Number.isFinite));
const atlas = basin.textures[1];
assert.equal(atlas.image.data, uniforms.uHull.value.image.data, 'distance atlas shares storage');
assert.equal(atlas, waterMaterial({ uniforms }).textures[1], 'no per-frame atlas allocation');
assert.equal(atlas.image.height, 29 * 121);
console.log('PASS Loure profile, bore, under-counter fasteners, rim, seal, graduations, lid clearance, outlet and native water bindings');
