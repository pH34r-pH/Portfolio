// Run with node scripts/test-sanctuary-fluids.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { WEIR_Z } from '../site/experimental/src/v2/deskBuilder.js';
import { createWeirSplashSystem } from '../site/experimental/src/v2/weirSplashPhysics.js';
import { SurfaceFilm } from '../site/experimental/src/v2/weirSurface.js';
import { createIncenseDemo } from '../site/experimental/src/v2/incense.js';

function checkConservation(s) {
  const v = s.getVolumes();
  const error = v.initial + v.incoming - v.drained - v.spilled - v.airborne - v.basin;
  assert.ok(Math.abs(error) < 1e-11, 'Water volume drifted by ' + error + ' cubic metres');
  assert.ok(v.meanDepth >= 0 && v.meanDepth <= 0.04);
  return v;
}

function sweep(fps) {
  let seed = 187466;
  const s = createWeirSplashSystem(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const tick = (x) => s.step(1 / fps, x, 0);
  for (let i = 0; i < fps * 4; i++) tick(-0.44 + (i / fps) * 0.11);
  const rest = checkConservation(s);
  assert.ok(rest.incoming > 0 && rest.drained > 0);
  assert.equal(rest.airborne, 0);
  assert.equal(rest.spilled, 0, 'A slow, gentle sweep should not splash out of the basin');
  s.injectImpulse(0.14, WEIR_Z, 0, 0, 1);
  assert.ok(checkConservation(s).airborne > 0);
  for (let i = 0; i < fps * 4; i++) {
    tick(0.44 * Math.sin((i / fps) * Math.PI * 2));
    if (!(i % fps)) checkConservation(s);
  }
  const agitated = checkConservation(s);
  assert.ok(agitated.spilled > 0);
  assert.ok(agitated.meanDepth < rest.meanDepth - 0.001, 'Repeated fast sweeps must lower the surface');
  for (let i = 0; i < fps * 12; i++) tick(0);
  const after = checkConservation(s);
  assert.ok(after.meanDepth > agitated.meanDepth, 'The inlet must replenish the channel');
  assert.equal(after.airborne, 0);
  assert.ok(after.evaporated > 0);
  s.addSplash(0.23, -0.65, 0.025);
  const before = s.sampleWetness(0.23, -0.65);
  assert.ok(before > 0);
  assert.ok(s.wipe(0.23, -0.65, 0.035, 0.8) > 0);
  assert.ok(s.sampleWetness(0.23, -0.65) < before);
  assert.ok(s.getVolumes().absorbed > 0);
  return agitated.meanDepth;
}

// Moving away pauses the basin but a damp patch should age, leaving its
// core long enough to come back and wipe it. No stale ripples at rest.
const film = new SurfaceFilm();
film.addSplash(.1, -.62);
const initialWet = film.sampleWetness(.1, -.62);
for (let i = 0; i < 20; i++) film.evaporate(.5, true);
const damp = film.sampleWetness(.1, -.62);
assert.ok(damp > 0 && damp < initialWet);
assert.ok(film.waves.height.every(v => v === 0));
film.evaporate(100, true);
assert.equal(film.wetActive, false);

const d30 = sweep(30),
  d60 = sweep(60);
assert.ok(Math.abs(d30 - d60) < 0.001, 'Same motion should produce similar depth at 30 and 60 fps');

// A drawer changing the stone preset must not flood the desk. A tap on
// the water still works independently while the stone is moving itself.
const quiet = createWeirSplashSystem();
quiet.step(1 / 60, 0.44, 0, 0, 0, 0, true);
for (let i = 0; i < 30; i++) quiet.step(1 / 60, -0.44, 0, 0, 0, 0, true);
assert.equal(checkConservation(quiet).spilled, 0);
assert.equal(quiet.getVolumes().airborne, 0);
quiet.injectImpulse(0.22, WEIR_Z, 2, 0);
quiet.step(1 / 60, -0.44, 0, 0, 0, 0, true);
assert.ok(checkConservation(quiet).airborne > 0);

const tex = new THREE.Texture();
function plume(sign) {
  const c = createIncenseDemo({ wood: { map: tex, normalMap: tex, roughnessMap: tex } });
  const p = c.emberWorld.clone().add(new THREE.Vector3(0, 0, sign * 1.4));
  const ray = new THREE.Ray(p, new THREE.Vector3(0, 0, -sign));
  for (let i = 0; i < 30; i++) c.update(1 / 60, i / 60, 1, 0, 0, 0, p);
  c.injectRay(ray, new THREE.Vector3());
  assert.ok(c.getStatus().emberStoke > 0.95);
  for (let i = 0; i < 8; i++) c.update(1 / 60, (i + 30) / 60, 1, 0, 0, 0, p);
  // The kernel integrates to density times projected area. A raw sum of
  // peak opacities changes with dilution, particle count and emitter rate.
  const puff = c.group.getObjectByName('Sandalwood smoke').geometry;
  const {position, density, radius} = puff.attributes;
  const source = c.group.worldToLocal(c.emberWorld.clone());
  let dz = 0, mass = 0;
  for (let i = 0; i < puff.drawRange.count; i++) {
    const weight = density.getX(i) * radius.getX(i) ** 2;
    dz += (position.getZ(i) - source.z) * weight;
    mass += weight;
  }
  assert.ok(mass > 0 && dz * sign / mass < -0.03, 'Puff centroid should travel at least 30 mm away from the camera');
  return c;
}
plume(-1);
const incense = plume(1);
const camera = new THREE.Vector3(0, 1, 1);
for (let i = 0; i < 9000; i++) incense.update(0.1, i / 10, 1, 0, 0.5, 0, camera);
assert.equal(incense.getStatus().isLit, false);
assert.ok(incense.group.children.some((obj) => obj.isInstancedMesh && obj.count > 0));
incense.relight();
assert.equal(incense.getStatus().remainingSec, 900);
console.log('Water conservation, refilling, wiping, camera-directed airflow and incense burnout passed.');
