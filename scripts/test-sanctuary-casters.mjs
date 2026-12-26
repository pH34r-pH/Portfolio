// Exercise the actual assembled meshes. Canvas paint and asset decoding
// are deliberately stubbed so this check also runs on CPU-only builders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import * as THREE from 'three';
import { buildExecutiveOfficeRoom } from '../site/experimental/src/v2/roomBuilder.js';
import { buildResoluteSittingDesk } from '../site/experimental/src/v2/deskBuilder.js';
import { buildPhysicalCameraTripod } from '../site/experimental/src/v2/cameraTripod.js';
import { buildAcousticProps } from '../site/experimental/src/v2/acousticProps.js';
import { createIncenseDemo } from '../site/experimental/src/v2/incense.js';

const textures = {};
for (const key of ['wood','granite','hemp','wall','sand','slate','frosted','carpet','cushion','resolutePanel','books']) {
  textures[key] = {map:new THREE.Texture(), normalMap:new THREE.Texture(), roughnessMap:new THREE.Texture()};
}

async function buildOffice() {
  const original = globalThis.fetch;
  const ctx = new Proxy({
    getImageData: () => ({data:new Uint8Array()}),
    createImageData: () => ({data:new Uint8Array()}),
    measureText: () => ({width:10}),
    createLinearGradient: () => ({addColorStop() {}}),
    createRadialGradient: () => ({addColorStop() {}}),
  }, {get: (target, key) => target[key] ?? (() => {})});
  globalThis.document = {
    createElement: () => ({getContext: () => ctx}),
    createElementNS: () => ({addEventListener() {}}),
  };
  globalThis.fetch = url => Promise.resolve(new Response(readFileSync(url)));
  try {
    const desk = buildResoluteSittingDesk(textures);
    const office = buildExecutiveOfficeRoom(textures, desk.cushionMat, new THREE.Texture(), new THREE.Vector2(800,600));
    await setImmediate();
    return {desk,...office};
  } finally {
    globalThis.fetch = original;
    delete globalThis.document;
  }
}

const {room,sandBed,desk} = await buildOffice();
const rig = buildPhysicalCameraTripod(new THREE.Vector3(0,.45,0));
const audio = buildAcousticProps(textures);
const incense = createIncenseDemo(textures);
// Traverse hidden variants as well as the visible head on the tripod.
// Flat prints, glass and skins backed by a solid share that solid's depth.
function check(root, sharesDepth) {
  let checked = 0;
  root.traverse(part => {
    if (!part.isMesh || !part.material.isMeshStandardMaterial) return;
    const label = part.name || part.parent.name || part.geometry.type;
    assert.ok(part.receiveShadow, label + ' ignores other objects');
    if (part.material.transparent) assert.ok(!part.castShadow, label + ' blocks light through glass');
    else if (!sharesDepth(part)) assert.ok(part.castShadow, label + ' missing from depth');
    checked++;
  });
  assert.ok(checked > 0);
}
check(room, part => part === sandBed || part.geometry.type === 'PlaneGeometry' && part.material.map?.isCanvasTexture);
for (const part of [desk.deskGroup, desk.weirStone, desk.weirTicks, desk.zabuton]) check(part, () => false);
check(rig.group, part => ['CircleGeometry','PlaneGeometry'].includes(part.geometry.type));
check(audio.group, part => part.parent.parent === audio.speakerRoot);
check(incense.group, part => part.parent.name === 'Carved walnut incense boat' &&
  (part.geometry.type === 'TubeGeometry' || part.isInstancedMesh));
console.log('Office, garden, all camera heads, speaker and incense shadow coverage passed.');
