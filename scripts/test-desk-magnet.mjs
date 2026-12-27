// Run with node scripts/test-desk-magnet.mjs.
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createMagnetPointer } from '../site/experimental/src/v2/magnetPointer.js';
import { createMagneticSurface } from '../site/experimental/src/v2/magneticSurface.js';

const center = new THREE.Vector3(0, 0.67, -0.63);
const height = 932;
const camera = new THREE.PerspectiveCamera(72, 430 / height, 0.05, 420);
camera.position.set(0, 0.92, 1.45);
camera.lookAt(center);
camera.updateMatrixWorld();
const raycaster = new THREE.Raycaster();
const magnet = createMagnetPointer(camera, center);

function rayAt(distance) {
  const p = center.clone().add(new THREE.Vector3(distance, 0, 0));
  raycaster.setFromCamera(p.project(camera), camera);
  return raycaster.ray;
}

const pole = center.clone();
const grab = (distance, pointer) => magnet.pick(rayAt(distance), pointer, height);
assert.ok(grab(0, 'mouse').point.distanceTo(center) < 1e-6);
assert.ok(grab(0.34, 'mouse'));
assert.ok(grab(0.4, 'touch'), 'approach outside the old target sphere');
assert.equal(grab(0.4, 'mouse'), null, 'preserve orbit space with a precise pointer');
assert.equal(grab(0.48, 'touch'), null, 'distant touches still orbit');
for (const d of [0, 0.13, 0.37]) {
  const down = grab(d, 'touch').point.clone();
  magnet.move(rayAt(d), 'touch', height, pole);
  assert.ok(pole.equals(down), 'stationary finger moved the magnet');
}

// Measure the response of the actual lattice at low flux. A lifted cursor
// alone is not enough if the deformation still hides behind a fingertip.
const uniforms = {
  uTime: { value: 0 },
  uFlux: { value: 0 },
  uMagnetWorld: { value: pole },
  uMagnetStrength: { value: 0 },
};
const pool = createMagneticSurface(uniforms);
const mesh = { position: center };
function settle() {
  for (let i = 0; i < 40; i++) pool.update(1 / 60, camera, mesh);
}
settle();
const motion = uniforms.uMotion.value;
const idle = motion.map((v) => v.clone());
function response(d) {
  magnet.move(rayAt(d), 'touch', height, pole);
  settle();
  return motion.map((p, i) => p.distanceTo(idle[i]));
}

uniforms.uMagnetStrength.value = 1;
assert.ok(response(0.4).filter((d) => d > 0.012).length > 5, 'weak distant field');
const delta = response(0);
const peak = delta.indexOf(Math.max(...delta));
const tip = uniforms.uSite.value[peak].clone().multiplyScalar(uniforms.uPoolRadius.value);
tip.add(motion[peak]).add(center).project(camera);
assert.ok((tip.y * height) / 2 > 29, 'strongest response hidden by fingertip');
assert.ok(Math.max(...response(1.2)) < 0.002, 'moving away should release the peaks');

camera.position.set(0.55, 0.95, 0.12);
camera.lookAt(center);
camera.updateMatrixWorld();
const p = grab(0, 'touch').point.clone().project(camera);
assert.ok(Math.abs(p.x) < 1e-6 && Math.abs(p.y * height / 2 - 40) < 0.01, 'zoom and orbit changed lift');
console.log('Touch reach, visible peak displacement, withdrawal and mouse precision passed.');
