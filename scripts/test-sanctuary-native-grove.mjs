import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { quadIndices, writeInstances } from '../site/experimental/src/v2/nativeGeometry.js';
import { nativeGrove } from '../site/experimental/src/v2/nativeGrove.js';
import { particleMaterial } from '../site/experimental/src/v2/nativeParticles.js';

// A reordered point remains a complete quad. Sparse pages can
// point beyond the number of visible points in the current draw.
const order=new THREE.Uint32BufferAttribute([7,0],1);
assert.deepEqual([...quadIndices(new Uint32Array(12),order)], [28,29,30,30,29,31,0,1,2,2,1,3]);
const rays=new THREE.Points(new THREE.InstancedBufferGeometry());
rays.geometry.instanceCount=3;
const bands=new Float32Array(4*20);
assert.equal(writeInstances(bands,1,rays,8),3);
assert.deepEqual([bands[23],bands[43],bands[63]],[0,1,2]);
assert.deepEqual([bands[39],bands[59],bands[79]],[8,8,8]);

const base = new URL('../site/experimental/assets/v17_splats/', import.meta.url);
const bytes = gunzipSync(await readFile(new URL('domoto.spz',base)));
const light = await readFile(new URL('domoto-light.bin',base));
const array = buf => buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
const tree = await nativeGrove(array(bytes),array(light));
const { attributes, index } = tree.geometry;
const { surface:a, trim:b, position } = attributes;
assert.equal(particleMaterial(tree.material.uniforms,tree.material).params[0],2);
assert.equal(position.count,bytes.readUInt32LE(8));
assert.equal(index.count,position.count);
for (const attribute of Object.values(attributes)) {
  assert.equal(attribute.count,position.count);
  assert.ok(attribute.array.every(Number.isFinite));
}
// A malformed rotation or scale would generate a singular projected
// outline and holes in the needles as the camera orbits.
for (let i=0; i<position.count; i++) {
  const xx=a.getX(i),xy=a.getY(i),xz=a.getZ(i),yy=a.getW(i),yz=b.getX(i),zz=b.getY(i);
  const det = xx*(yy*zz-yz*yz)-xy*(xy*zz-yz*xz)+xz*(xy*yz-yy*xz);
  assert.ok(det>0);
}
const camera = new THREE.PerspectiveCamera();
tree.userData.sort(camera);
assert.equal(new Set(index.array).size,position.count);
let previous = -Infinity;
for (const i of index.array) {
  const z = position.getZ(i);
  assert.ok(z>=previous-.00027);
  previous = z;
}
const first = index.version;
camera.position.x += .45;
camera.updateMatrixWorld();
await new Promise(resolve=>setTimeout(resolve,90));
tree.userData.sort(camera);
assert.equal(index.version,first,'translation leaves depth ordering unchanged');
camera.rotation.y = .45;
camera.updateMatrixWorld();
tree.userData.sort(camera);
assert.equal(index.version,first+1,'turning the camera refreshes depth ordering');
console.log('Verified native redwood shape, transport and camera-aware ordering for',index.count,'Gaussians.');
