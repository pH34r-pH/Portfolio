import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBotanicalDetail } from '../site/experimental/src/v2/roomNavigation.js';

// Exercise the actual model and baked illumination and view transition without a GPU or network.
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 100);
const light = new THREE.DirectionalLight(0xffffff, 2.8275);
const lamp = new THREE.SpotLight(0xffffff, 2.66);
const update = createBotanicalDetail(
  scene,
  { granite: { map: null, normalMap: null }, bark: {} },
  light,
  lamp
);
const center = new THREE.Vector3(-1.32, 0.57, -0.78);

function pose(z, fov, detail, away = false) {
  camera.position.copy(center);
  camera.position.z += z;
  camera.fov = fov;
  camera.lookAt(away ? new THREE.Vector3(-1.32, 0.57, 2) : center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return update(camera, 1, 0, 0, 1, detail);
}
async function assemble() {
  const fetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (src) => {
    const url = new URL(src);
    assert.equal(url.protocol, 'file:');
    requests.push(url.pathname.split('/').at(-1));
    return new Response(await readFile(url));
  };
  try {
    pose(2, 45, 1);
    pose(0.94, 45, 1, true);
    await delay(25);
    assert.equal(requests.length, 0, 'distant and backward views request no geometry');
    pose(1.4, 45, 1);
    for (let tries = 0; !scene.children.length && tries < 150; tries++) await delay(20);
    assert.deepEqual(requests.sort(), ['domoto-visibility.bin']);
    const group = scene.getObjectByName('Redwood | near field');
    assert.ok(group, 'the streamed grove was assembled');
    pose(0.82, 50, 1);
    await delay(2);
    pose(0.82, 50, 1);
    return group;
  } finally {
    globalThis.fetch = fetch;
  }
}

const grove = await assemble();
assert.ok(grove.getObjectByName('Redwood | moss sporophytes').geometry.index.count > 0);
const batches = [];
grove.traverse((mesh) => {
  if (!mesh.isMesh) return;
  const { attributes, index } = mesh.geometry;
  const count = attributes.position.count;
  assert.equal(attributes.normal.count, count);
  if (attributes.aBlade) assert.equal(attributes.aBlade.count, count);
  assert.ok(attributes.normal.array.every(Number.isFinite));
  assert.ok(index.array.every((id) => id < count));
  assert.ok(attributes.position.array.every(Number.isFinite));
  if (!mesh.isInstancedMesh) {
    assert.ok(
      attributes.color.array.every((v) => Number.isFinite(v) && v >= 0),
      mesh.name
    );
    return;
  }
  const { uniforms } = mesh.material;
  assert.equal(uniforms.uGroveEnergy.value.x, 0.5);
  assert.equal(uniforms.uGroveEnergy.value.y, 0.5);
  batches.push(mesh);
});
const totals = () =>
  batches.reduce(
    (sum, m) => {
      if (m.visible) {
        sum.triangles += (m.count * m.geometry.index.count) / 3;
        sum.instances += m.count;
      }
      return sum;
    },
    { triangles: 0, instances: 0 }
  );

// Every needle cluster has a matching socket in the wood mesh. Check the
// maximum radial separation from the vertices of the surrounding bark ring.
function checkShoots() {
  const bark = grove.getObjectByName('Redwood | trunks, roots and boughs').geometry.attributes.position
    .array;
  const rows = new Map();
  for (let i = 0; i < bark.length; i += 3) {
    const key = Math.floor(100 * bark[i + 1]);
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(i);
  }
  function attached(x, y, z) {
    const key = Math.floor(100 * y);
    for (let j = key - 1; j <= key + 1; j++) {
      for (const k of rows.get(j) ?? []) {
        const distance = (x - bark[k]) ** 2 + (y - bark[k + 1]) ** 2 + (z - bark[k + 2]) ** 2;
        if (distance < 0.0036 ** 2) return true;
      }
    }
    return false;
  }
  for (const mesh of batches) {
    if (!mesh.geometry.attributes.aBlade) continue;
    const m = mesh.instanceMatrix.array;
    for (let i = 12; i < 16 * mesh.count; i += 16)
      assert.ok(attached(m[i], m[i + 1], m[i + 2]), 'disconnected sprig');
  }
}
checkShoots();

// Check the subject in its photographic frame, independently from the
// source control points. A stale nine-tree layout or missing turn fails.
function checkPortrait() {
  function extents(name) {
    const mesh = grove.getObjectByName(name);
    const box = new THREE.Box3();
    const p = new THREE.Vector3(),
      axis = new THREE.Vector3(0, 1, 0);
    const { position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i)
        .add(new THREE.Vector3(1.32, 0, 0.78))
        .applyAxisAngle(axis, -0.51);
      box.expandByPoint(p);
    }
    return box;
  }
  const slab = extents('Domoto | slate');
  const pot = extents('Domoto | stoneware');
  assert.ok(Math.abs(slab.min.y - 0.282) < 0.0001, 'slate rests on the stand');
  assert.ok(Math.abs(slab.max.y - pot.min.y) < 0.0003, 'feet contact the slate');
  assert.ok(pot.max.x > 0.17 && pot.max.x < 0.18 && pot.max.z < 0.13);
  const stem = extents('Redwood | trunks, roots and boughs');
  assert.ok(stem.max.y > 0.97 && stem.max.y < 0.99);
  assert.ok(stem.min.x < -0.17 && stem.max.x > 0.17);
  const low = new THREE.Vector3();
  let pendant = 0,
    bare = 0;
  for (const mesh of batches) {
    if (!mesh.geometry.attributes.aBlade) continue;
    for (let i = 0; i < mesh.count; i++) {
      low.fromArray(mesh.instanceMatrix.array, 16 * i + 12);
      if (low.y < 0.45) bare++;
      if (low.y < 0.51 && low.x < -1.36) pendant++;
    }
  }
  assert.equal(bare, 0, 'bare lower leader');
  assert.ok(pendant > 45, 'drooping branch on the left');
}
checkPortrait();

// The offline light field stays registered to plant sockets as the
// camera switches between folded and solid meshes and changes its crop.
function lightSamples() {
  const rows = [];
  for (const mesh of batches) {
    const { aLightBase, aLightTip, aBlade } = mesh.geometry.attributes;
    assert.equal(Boolean(aLightTip), Boolean(aBlade));
    assert.equal(aLightBase.count, mesh.instanceMatrix.count);
    for (let i = 0; i < mesh.count; i++) {
      const transform = mesh.instanceMatrix.array.subarray(16 * i, 16 * i + 15);
      rows.push([transform.join(','), aLightBase.getX(i), aLightTip?.getX(i)]);
    }
  }
  return rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
const referenceLights = lightSamples();
const changing = referenceLights.filter(([, code]) => (code & 15) !== ((code >> 12) & 15));
assert.ok(changing.length > 1500, 'morning and afternoon cast different shadows');
const partial = referenceLights.filter(([, base, tip]) => tip !== undefined && base !== tip);
assert.ok(partial.length > 1200, 'sprig bases and tips have independent sun and lamp access');
const full = totals();
assert.equal(full.instances, 4049 + 3530);
const versions = batches.map((m) => m.instanceMatrix.version);
pose(0.82, 50, 1);
assert.deepEqual(
  versions,
  batches.map((m) => m.instanceMatrix.version),
  'stationary view skips uploads'
);
pose(0.82, 50, 0);
const low = totals();
assert.deepEqual(lightSamples(), referenceLights);
assert.equal(low.instances, full.instances);
assert.ok(low.triangles < full.triangles * 0.83);
pose(0.54, 14, 1);
const macro = totals();
assert.ok(macro.instances > 10 && macro.instances < full.instances * 0.5);
pose(0.88, 50, 1, true);
assert.equal(grove.visible, false);
console.log('PASS grove streaming, topology, budget, light response and frustum culling', {
  full,
  low,
  macro,
});
