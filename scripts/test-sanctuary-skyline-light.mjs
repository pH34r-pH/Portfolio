import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { districtGeometry } from '../site/experimental/src/v2/shinjukuGeometry.js';
import { solarDirection, WINDOW } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { skylineVisibility, skylineFlux, sunThroughWindow } from '../site/experimental/src/v2/skylineLight.js';

// Compare the inexpensive shader model with the full exterior, including
// the surveyed blocks outside the photographic plate. Ignore the sky box.
const geometry = districtGeometry();
const district = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const ray = new THREE.Raycaster();
function open(p, dir) {
  ray.set(p, dir);
  return !ray.intersectObject(district, false).some(hit => geometry.attributes.surface.getX(hit.face.a) > 0);
}
function disk(p, dir) {
  const point = new THREE.Vector3(...p);
  const sun = new THREE.Vector3(...dir);
  const u = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
  const v = sun.clone().cross(u);
  const count = 128;
  let visible = 0;
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * (3 - Math.sqrt(5));
    const r = WINDOW.solarHalfAngle * Math.sqrt((i + .5) / count);
    const sample = sun.clone().addScaledVector(u, r * Math.cos(a)).addScaledVector(v, r * Math.sin(a));
    visible += Number(open(point, sample.normalize()));
  }
  return visible / count;
}
const desk = [0, .42, -.58];
for (const [h, expected] of [[7.5, 0], [10, 1], [13, 1], [16.5, 0], [18.4, 0]]) {
  const dir = solarDirection(h);
  assert.equal(skylineFlux(dir), expected, 'solar aperture ' + h);
  assert.equal(sunThroughWindow(desk, dir), expected, 'slab ' + h);
}
// A frame clipping the same beam still casts its own shadow at noon.
const noon = solarDirection(13);
assert.equal(sunThroughWindow([WINDOW.mullionX, 1, WINDOW.glassZ], noon), 0);
for (let i = 0; i <= 174; i++) {
  const dir = solarDirection(5.5 + i / 12);
  for (const p of [desk, [-1.7,.12,-1.81], [1.7,2.8,-1.81]]) {
    const beam = skylineVisibility(p, dir);
    if (beam > 0 && beam < 1) continue;
    assert.equal(beam, Number(open(new THREE.Vector3(...p), new THREE.Vector3(...dir))), 'district silhouette ' + i);
  }
}
for (const h of [8.16, 8.18, 8.2, 15.82, 15.86, 15.9]) {
  for (const p of [desk, [-.67,.42,-.6], [.67,.42,-.6]]) {
    const dir = solarDirection(h);
    const sampled = disk(p, dir);
    const delta = Math.abs(skylineVisibility(p, dir) - sampled);
    assert.ok(delta < (h < 9 ? .03 : .075), 'disk error ' + delta + ' at ' + h + ' on ' + p);
  }
}
assert.ok(skylineVisibility([.7,.42,-.58], solarDirection(8.18)) >
  skylineVisibility([-.7,.42,-.58], solarDirection(8.18)) + .7, 'shadow moves across the slab');
console.log('Skyline shadow agrees with district geometry and sampled solar disc.');
