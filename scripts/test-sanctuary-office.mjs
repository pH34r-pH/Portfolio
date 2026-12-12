import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import * as THREE from 'three';
import { installDeskReceivers } from '../site/experimental/src/v2/deskVisibility.js';
import { createIndirectLight } from '../site/experimental/src/v2/indirectLight.js';
import { makeSlabWear } from '../site/experimental/src/v2/surfaceWear.js';

// Exercise the shader hooks against the installed Three chunks, including
// the mobile spotlight path and a shared material used by multiple meshes.
function shaderOf(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
}

async function localLighting() {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => new Response(readFileSync(url));
    const lighting = createIndirectLight();
    await setImmediate();
    return lighting;
  } finally {
    globalThis.fetch = original;
  }
}

const light = await localLighting();
const graniteMat = new THREE.MeshPhysicalMaterial();
const group = new THREE.Group();
const brass = new THREE.MeshStandardMaterial({ metalness: 0.9 });
const wood = new THREE.MeshStandardMaterial();
brass.onBeforeCompile = (shader) => {
  shader.uniforms.wetFilm = { value: true };
};
const windowMap = new THREE.Texture();
const pencil = new THREE.Vector3(0.6, 0.4255, -0.491);
graniteMat.userData.contacts = { pencilBase: { value: pencil } };
light.attachDesk(graniteMat, windowMap);
for (const mat of [graniteMat, brass, wood, brass]) group.add(new THREE.Mesh(undefined, mat));
light.attachWorkspace({ group, graniteMat });

const worktopAtlas = { value: new THREE.Texture() };
installDeskReceivers({ worktopAtlas }, { group, graniteMat }, { mesh: new THREE.Group() },
  { incense: { group: new THREE.Group() } });
const slate = shaderOf(graniteMat);
assert.equal(slate.uniforms.worktopAtlas, worktopAtlas);
assert.ok(slate.fragmentShader.includes('windowSun(worktopPoint,worktopSun) * throughDesk(worktopPoint,0)'));
assert.ok(slate.fragmentShader.includes('directLight.color *= throughDesk(worktopPoint,1)'));
assert.ok(slate.fragmentShader.includes('directLight.color *= worktopLED;'));
assert.ok(!slate.fragmentShader.includes('uniform highp sampler3D officeVolume'));
assert.equal(slate.uniforms.pencilBase.value, pencil);
const desktopSlate = new THREE.MeshPhysicalMaterial();
light.attachDesk(desktopSlate, windowMap);
assert.ok(!shaderOf(desktopSlate).fragmentShader.includes('worktopAtlas'));
assert.notEqual(graniteMat.customProgramCacheKey(), desktopSlate.customProgramCacheKey());

const metal = shaderOf(brass);
assert.equal(metal.fragmentShader.split('uniform highp sampler3D officeVolume').length, 2);
assert.ok(metal.fragmentShader.includes('#define OFFICE_REFLECTION'));
assert.ok(!shaderOf(wood).fragmentShader.includes('#define OFFICE_REFLECTION'));
assert.equal(metal.uniforms.uWindowMap.value, windowMap);
assert.equal(metal.uniforms.wetFilm.value, true);
assert.equal(metal.uniforms.probeReady.value, 1);
assert.equal(light.uniforms.resolved.value, 1);
light.update(0.55, 0.8, 3.6, 0.3);
assert.equal(metal.uniforms.power.value, light.uniforms.power.value);
assert.equal(metal.uniforms.power.value.z, 1.2);
assert.equal(metal.uniforms.dusk.value, 0.3);
const volume = metal.uniforms.officeVolume.value;
assert.equal(volume, shaderOf(wood).uniforms.officeVolume.value);
assert.equal(volume.minFilter, THREE.LinearFilter);
const { data, width, height, depth } = volume.image;
assert.deepEqual([width, height, depth, data.length], [64, 13, 16, 53248]);

function coefficient(x, y, z, channel, band = 0) {
  const raw = data[4 * ((z * height + y) * width + x + 16 * band) + channel];
  return (band ? (raw - 128) / 127 : raw / 255) / [8, 1, 16, 4][channel];
}
// The window fills front-facing surfaces, the hall faces +X, and the
// lower hemisphere at barometer height sees warm bounce from the slate.
assert.ok(coefficient(8, 2, 4, 1, 3) < -0.15);
assert.ok(coefficient(14, 8, 8, 3, 1) > 0.1);
assert.ok(coefficient(5, 2, 4, 2, 2) < 0);
assert.ok(coefficient(5, 2, 4, 2) > coefficient(8, 7, 14, 2));
assert.ok(coefficient(8, 2, 4, 1) > coefficient(8, 7, 14, 1));
assert.ok(coefficient(8, 7, 14, 0) > 0);

// Check the ring in the same local coordinates as the polished slab UVs.
const wear = makeSlabWear().image;
function cupRing(x, z) {
  let contacts = 0;
  for (let i = 0; i < 128; i++) {
    const angle = (i * Math.PI) / 64;
    const u = Math.round(1024 + ((x + 0.027 * Math.cos(angle)) * 2048) / 1.68);
    const v = Math.round(512 - ((z + 0.027 * Math.sin(angle)) * 2048) / 1.68);
    if (wear.data[v * wear.width + u] < 120) contacts++;
  }
  return contacts;
}
assert.ok(cupRing(-0.64, -0.12) > 36);
assert.equal(cupRing(-0.29, 0), 0);
console.log('Office probe orientation, mobile spotlight isolation, weather uniforms and finish passed.');
