// Run with node scripts/test-weir-carvings.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createBasalt, createJadeBoat } from '../site/experimental/src/v2/weirCarvings.js';
import { BASALT_X, BASALT_Y, BASALT_Z, basaltRadius, boatBeam, boatWidth, boatCanopy }
  from '../site/experimental/src/v2/weirProfiles.js';
import { tipBounds } from '../site/experimental/src/v2/weirFaucet.js';
import { CENTRE, stoneRoll } from '../site/experimental/src/v2/weirStone.js';

const boat = createJadeBoat();
const basalt = createBasalt();

function inspect(mesh) {
  const { geometry, material } = mesh;
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  assert.ok(mesh.isMesh && !Array.isArray(material) && !mesh.children.length);
  assert.ok(geometry.index.count / 3 < 20000, 'single indexed draw within mobile budget');
  const { position, normal } = geometry.attributes;
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.abs(p.fromBufferAttribute(normal,i).length() - 1) < .0001);
    p.fromBufferAttribute(position,i);
    assert.ok(Math.abs(p.z) < .076, 'side wall clearance');
    for (const speed of [-4, 0, 4]) {
      const angle = stoneRoll(speed);
      const x = p.x * Math.cos(angle) - p.y * Math.sin(angle);
      const y = p.y * Math.cos(angle) + p.x * Math.sin(angle) + CENTRE;
      assert.ok(Math.abs(x) + .44 < .515, 'channel end clearance');
      if (x - .44 <= tipBounds.right) assert.ok(y < tipBounds.bottom, 'chrome lip clearance');
    }
  }
  assert.ok(Math.abs(geometry.boundingBox.min.y + CENTRE + .04) < .0002, 'rests on the gravel');
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uRunoff, material.userData.runoff);
  assert.ok(shader.uniforms.uMineral.value.isData3DTexture);
  return shader;
}

function checkBilge({position, aCarve}) {
  let submerged = 0, roof = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (y < -.002 && aCarve.getY(i) < .4) {
      assert.ok(Math.abs(Math.abs(z) - boatWidth(x,y)) < .0001, 'hull matches displaced fluid');
      submerged++;
    }
    if (aCarve.getZ(i) === 1) {
      assert.ok(Math.abs(boatCanopy(x,z) - y) < .00001, 'spray follows the arch');
      roof++;
    }
  }
  assert.ok(submerged > 500 && roof > 200);
  assert.ok(boatBeam(-.05) > 2 * boatBeam(.05), 'the bow points to the right');
}

function checkPores({ position }) {
  let pits = 0;
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i) / BASALT_X;
    const v = position.getY(i) / BASALT_Y;
    const w = position.getZ(i) / BASALT_Z;
    const r = Math.hypot(u,v,w);
    const depth = basaltRadius(u/r,w/r) - r;
    assert.ok(depth >= -.00001 && depth < .055, 'pitting stays within the collision envelope');
    if (depth > .015) pits++;
  }
  assert.ok(pits > 100, 'larger vesicles cut into the geometry');
}

const jadeShader = inspect(boat);
const basaltShader = inspect(basalt);
assert.notEqual(boat.material.customProgramCacheKey(), basalt.material.customProgramCacheKey());
assert.match(jadeShader.fragmentShader, /#define RE_Direct scatterJade/);
assert.ok(basaltShader.uniforms.uVesicles.value.isDataTexture);
checkBilge(boat.geometry.attributes);
checkPores(basalt.geometry.attributes);
console.log('PASS weir carving geometry, profiles, wetness and channel clearance');
