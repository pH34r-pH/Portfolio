import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createDeskOptics } from '../site/experimental/src/v2/deskOptics.js';
import { createDesktopTransmission } from '../site/experimental/src/v2/desktopTransmission.js';
import { createLinenSurface } from '../site/experimental/src/v2/handkerchiefSurface.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';

const hero = createDeskOptics(new THREE.Vector3(0, 0.72, -0.63), null, new THREE.Vector2(960, 540));
const smoke = makeSmoke();
hero.incense = { group: new THREE.Group() };
hero.incense.group.add(smoke.points);
const cloth = createLinenSurface({ map: null, roughnessMap: null, normalMap: null }, 0.424);
const drawer = new THREE.Group();
drawer.add(cloth.mesh, hero.prismGroup, hero.incense.group);
const scene = new THREE.Scene();
const update = createDesktopTransmission(scene, hero, cloth);
const [sheet, gem, plume] = scene.children;
const camera = new THREE.PerspectiveCamera();

function check(source, proxy) {
  assert.ok(proxy.visible);
  assert.equal(proxy.geometry, source.geometry);
  assert.ok(proxy.matrixWorld.equals(source.matrixWorld));
  assert.equal(proxy.material.blending, THREE.CustomBlending);
  assert.equal(proxy.material.blendSrc, THREE.ZeroFactor);
  assert.equal(proxy.material.blendDst, THREE.SrcColorFactor);
  assert.equal(proxy.material.blendEquationAlpha, THREE.MinEquation);
  assert.equal(proxy.material.depthWrite, false);
}

drawer.visible = false;
update();
assert(scene.children.every((caster) => !caster.visible));
drawer.visible = true;
drawer.position.set(0.027, 0.05, -0.1);
cloth.finish(0);
hero.incense.group.visible = false;
update();
scene.updateMatrixWorld();
check(cloth.mesh, sheet);
assert(!gem.visible && !plume.visible);
assert.equal(sheet.material.uniforms.uDye.value, cloth.mesh.material.color);
assert.equal(sheet.material.side, THREE.DoubleSide);
assert(sheet.material.forceSinglePass);
cloth.finish(3);
update();
assert.equal(sheet.material.uniforms.uMetal.value, 0.78);

// The new caster must follow both the changing cut geometry and the active
// specimen's absorption coefficients without retaining stale uniform values.
cloth.mesh.visible = false;
hero.prismGroup.visible = true;
hero.ferroMesh.visible = false;
for (let i = 0; i < hero.optics.cutNames.length; i++) {
  hero.optics.setCut(i);
  hero.prismGroup.rotation.y += 0.28;
  hero.prismUniforms.uDispersion.value = i / hero.optics.cutNames.length;
  hero.optics.step(1 / 60, camera, 0);
  update();
  scene.updateMatrixWorld();
  assert(!sheet.visible && !plume.visible);
  check(hero.prismGroup.children[0], gem);
  assert.equal(gem.geometry, hero.optics.cutGeometry(i));
  assert.equal(gem.material.uniforms.uOpticalDepth, hero.prismUniforms.uOpticalDepth);
  assert.equal(gem.material.uniforms.uPlanes, hero.prismUniforms.uPlanes);
}

hero.prismGroup.visible = false;
hero.incense.group.visible = true;
hero.incense.group.scale.setScalar(0.75);
smoke.advance(1 / 30, 0, new THREE.Vector3(0, 0.2, 0), true, 0, 1, camera.position);
update();
scene.updateMatrixWorld();
check(smoke.points, plume);
assert(plume.isPoints && plume.geometry.drawRange.count > 0);
assert(!sheet.visible && !gem.visible);
plume.onBeforeRender({ getCurrentViewport: (v) => v.set(64, 0, 384, 256) });
assert.equal(plume.material.uniforms.uHeight.value, 256);
smoke.reset();
update();
assert(!plume.visible);
console.log('Desk light filters track live geometry, cuts, dyes, viewport and smoke lifetime.');
