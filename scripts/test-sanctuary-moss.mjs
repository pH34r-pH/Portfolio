import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeTufts } from '../site/experimental/src/v2/kyotoMoss3D.js';
import { createCanopyView } from '../site/experimental/src/v2/canopyView.js';
import { canopyMaterial } from '../site/experimental/src/v2/canopyLight.js';

const tuft = await makeTufts(new Float32Array([
  0, 0, 0, 0, 1, 0, 0.005, 0.4,
  0.01, 0, 0, 0, 1, 0, 0.003, 0.8,
  0.18, 0, 0, 0, 1, 0, 0.004, 0.6,
]), canopyMaterial({}, true));
const group = new THREE.Group();
group.add(tuft);
const update = createCanopyView(new THREE.Group(), tuft);
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
camera.position.set(0, 0, 0.75);
camera.updateMatrixWorld();
const fine = group.children.find(m => m.name.endsWith('inspection'));
function inspect(fov, detail, height = 1200, mirrorZ) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  const clip = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
  update(camera, new THREE.Frustum().setFromProjectionMatrix(clip), detail, height, mirrorZ);
  return group.children.reduce((count, m) => count + m.count, 0);
}
assert.equal(inspect(45, 1), 3);
assert.equal(fine.count, 0);
assert.equal(inspect(5, 0.34), 2);
assert.equal(fine.count, 2);
assert.deepEqual(fine.instanceMatrix.array.slice(0, 32), tuft.instanceMatrix.array.slice(0, 32));
const { index, attributes: a } = fine.geometry;
assert.equal(a.position.count, a.aPhyllid.count);
assert.ok(index.count / 3 <= 225);
for (let i = 0; i < a.normal.count; i++) {
  assert.ok(new THREE.Vector3().fromBufferAttribute(a.normal, i).length() > 0.99);
  assert.ok(Math.abs(a.aPhyllid.getX(i)) <= a.aPhyllid.getY(i));
}
// Every frond has its own age coordinate. It must remain constant per
// triangle so the per-leaf roll stays attached to the growing tip.
const ages = new Set();
for (let i = 0; i < index.count; i += 3) {
  const rank = a.color.getZ(index.getX(i));
  ages.add(rank);
  assert.ok(rank > 0 && rank <= 1);
  assert.equal(a.color.getZ(index.getX(i + 1)), rank);
  assert.equal(a.color.getZ(index.getX(i + 2)), rank);
}
assert.equal(ages.size, 14);

// Vary only the physical raster with an unchanged projection. The small
// batches keep the same sockets and release the high-detail submission.
assert.equal(inspect(5, .34, 128), 2);
assert.equal(fine.count, 0);
assert.equal(inspect(5, .34, 1177), 2);
assert.equal(fine.count, 2);
const version = fine.instanceMatrix.version;
inspect(5, .34, 1177);
assert.equal(fine.instanceMatrix.version, version);
assert.equal(inspect(45, 0.34), 3);
assert.equal(fine.visible, false);
// The third tuft is outside the close crop but appears in the glass.
// Keep the two inspection sockets intact and append it to the folded batch.
assert.equal(inspect(5,.34,1177,-1.825),3);
const folded=group.children.find(m=>m.name.endsWith('folded'));
assert.equal(fine.count,2);
assert.equal(folded.count,1);
assert.equal(folded.userData.primaryPlants,0);
assert.equal(inspect(5,.34,1177),2);
assert.equal(folded.count,0);
console.log('Moss inspection preserves tuft registration, tapered margins and portrait budget.');
