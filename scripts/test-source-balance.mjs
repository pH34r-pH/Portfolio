import assert from 'node:assert/strict';
import * as THREE from 'three';
import { sourceBalance } from '../site/experimental/src/v2/sourceBalance.js';
import { createOilLamp } from '../site/experimental/src/v2/oilLamp.js';
import { shadeRecess } from '../site/experimental/src/v2/deskOpening.js';
import { readingStack } from '../site/experimental/src/v2/readingStack.js';
import { addArchitectLamp } from '../site/experimental/src/v2/architectLamp.js';

const clear = sourceBalance(1, 0, 0);
const cloudy = sourceBalance(1, 0, 0.8);
const dark = sourceBalance(0, 0, 0);
assert.equal(dark.sun, 0);
assert.equal(dark.sky, 0);
assert.ok(clear.sun / clear.lamp > 25 && cloudy.sun / cloudy.lamp < 1);
for (const light of ['hall', 'spill', 'ring', 'oil']) {
  assert.ok(Math.abs(clear[light] / clear.lamp - dark[light] / dark.lamp) < 1e-6);
}
const room = new THREE.Group(),
  bed = new THREE.Group(),
  stone = new THREE.Group();
bed.position.set(-1.18, 0, 1.04);
stone.position.set(-0.2, 0.008, 0.26);
bed.add(stone);
const oil = createOilLamp(bed, stone);
assert.ok(oil.light.position.distanceTo(new THREE.Vector3(-1.38, 0.384, 1.3)) < 1e-6);
const tick = () =>
  Array.from({ length: 90 }, (_, i) => {
    oil.update(1 / 60, i / 60, dark.oil);
    return oil.light.intensity;
  });
const samples = tick();
assert.ok(Math.max(...samples) > Math.min(...samples) * 1.12);
const wisp = stone.getObjectByName('Cooling wick');
assert.equal(wisp.visible, false);
assert.equal(oil.toggle(), false);
const trail = wisp.geometry;
for (let i = 0; i < 90; i++) {
  oil.update(1 / 60, i / 60, dark.oil);
  assert.ok(wisp.visible && trail.drawRange.count <= 48);
  for (let j = 0; j < trail.drawRange.count; j++) {
    const p = new THREE.Vector3().fromBufferAttribute(trail.attributes.position, j);
    assert.ok(p.y > .359 && (p.y < .424 || Math.hypot(p.x,p.z) > .156), 'smoke vents below the stone roof');
    assert.ok(trail.attributes.density.getX(j) > 0);
  }
}
assert.equal(oil.light.intensity, 0);
assert.equal(oil.toggle(), true);
assert.ok(tick().at(-1) > 0.06);
assert.equal(wisp.visible, false);
assert.equal(trail.drawRange.count, 0);
oil.toggle();
oil.update(.1, 1, dark.oil);
oil.toggle();
oil.update(.1, 1.1, dark.oil);
assert.ok(trail.drawRange.count < 8, 'relighting stops fresh smoke');
tick();
tick();
assert.equal(wisp.visible, false);

const board = () => new THREE.MeshPhysicalMaterial({ normalMap: new THREE.Texture() });
const woodTrimMat = board(),
  graniteMat = board(),
  panel = board(),
  pedestals = { material: board() };
const deskGroup = { getObjectByName: () => ({ material: [null, null, null, null, panel] }) };
shadeRecess({ woodTrimMat, graniteMat, deskGroup, pedestals });
for (const material of [woodTrimMat, graniteMat, panel, pedestals.material]) {
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  material.onBeforeCompile(shader);
  const code = shader.fragmentShader;
  assert.ok(code.indexOf('vec3 recess =') > 0);
  assert.equal(code.split('vec4 ridges =').length, 2);
  assert.equal(
    code.split('directLight.color *= deskAperture').length,
    code.split('RE_Direct( directLight,').length
  );
  assert.ok(code.indexOf('float access =') < code.indexOf('vec3 totalDiffuse ='));
}
const texture = new THREE.Texture();
const books = readingStack({
  books: { map: texture },
  cushion: { normalMap: texture, roughnessMap: texture },
});
const bounds = new THREE.Box3().setFromObject(books, true);
assert.ok(bounds.min.x > -0.775 && bounds.max.x < -0.535, 'keep the books clear of the barometer');
assert.ok(bounds.min.z > -0.99 && bounds.max.z < -0.753, 'clear of cup and rear lip');
assert.ok(Math.abs(bounds.min.y - 0.42) < 1e-6 && Math.abs(bounds.max.y - 0.473) < 1e-6);
const lamp = addArchitectLamp(room, { wood: { map: texture, normalMap: texture, roughnessMap: texture } });
const enamel = lamp.getObjectByName('Architect lamp / graphite').material;
const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
enamel.onBeforeCompile(shader);
assert.ok(shader.uniforms.chipPoint.value.y > 1);
console.log(
  'Independent light ratios, moving flame, extinction, aperture, book clearance and lamp finish passed.'
);
