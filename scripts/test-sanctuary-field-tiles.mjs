import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pitch, fieldCache, selectTiles, visibleTiles } from '../site/experimental/src/v2/fieldTiles.js';
import { soilMaterial } from '../site/experimental/src/v2/domotoSoil.js';
import { fieldView } from '../site/experimental/src/v2/soilField.js';

function fallbackTexture() {
  const material = new THREE.MeshStandardMaterial();
  const shader = {...THREE.ShaderLib.standard,uniforms:{}};
  soilMaterial({material});
  material.onBeforeCompile(shader);
  const map = shader.uniforms.soilFines.value;
  assert.equal(map.image.data.byteLength,256*256*4);
  assert.equal(map.wrapS,THREE.RepeatWrapping);
  assert.equal(map.wrapT,THREE.RepeatWrapping);
  assert.ok(map.generateMipmaps);
  assert.match(shader.fragmentShader,/texture2D\(soilFines/);
  assert.match(shader.vertexShader,/soilElevation=position.y/);
  let disposed = false;
  map.addEventListener('dispose',()=>{disposed=true;});
  material.dispose();
  assert.ok(disposed);
  return map.image.data;
}
assert.deepEqual(fallbackTexture(),fallbackTexture(),'The fallback should be stable across visits');
assert.equal(pitch(9),.0001);
assert.equal(pitch(0),.0512);
for (let k=0; k<10; k++) {
  const plan=selectTiles(t=>t.level<k?2:1,256);
  assert.equal(Math.max(...Array.from(plan.values(),t=>t.level)),k);
  assert.ok(plan.size<=256);
}

// Loading a single sibling or changing the plan mid-batch must not orphan
// the root, reuse a pinned slot or publish a partial cut.
const cache=fieldCache(5);
const first=selectTiles(t=>t.level===0?2:1,5);
cache.select(first);
const loaded = new Set();
function write(slot,t) {
  assert.ok(Number.isInteger(slot) && slot>=0 && slot<5);
  loaded.add(t.id);
}
cache.store(cache.pending.slice(0,3),write);
assert.deepEqual(cache.visible().map(t=>t.id),[1]);
cache.store(cache.pending,write);
assert.deepEqual(cache.visible().map(t=>t.id),[4,5,6,7]);
const next=selectTiles(t=>t.level===0 || (t.x>=0 && t.z>=0)?4:0,5);
cache.select(next);
const old=cache.pending;
cache.select(first);
cache.store(old,write);
assert.equal(cache.pending.length,0);
assert.equal(loaded.size,5);
cache.select(next);
cache.store(cache.pending,write);
assert.equal(cache.slots.get(1),0);
assert.equal(new Set(cache.slots.values()).size,cache.slots.size);
assert.equal(cache.pending.length,0);
assert.ok(cache.visible().every(t=>next.has(t.id)));

const lens=new THREE.PerspectiveCamera(6.696,9/16,.05,3000);
lens.position.set(-.774075,.696664,-.255);
lens.lookAt(-1.272,.357,-.709);
lens.updateMatrixWorld();
for (const h of [1177,1471,1730,3840]) {
  const plan=selectTiles(fieldView(lens,h),768);
  assert.ok(plan.size<=768);
  const leaves=visibleTiles(plan,plan);
  const fine=leaves.filter(t=>t.step===.0001);
  assert.ok(fine.length>24,'The focal region must reach the last level even at 4K');
  for (const t of leaves) {
    for (let up=t.id>>2; up; up>>=2) assert.ok(plan.has(up));
  }
}
lens.rotateY(Math.PI);
lens.updateMatrixWorld();
assert.equal(selectTiles(fieldView(lens,1471),768).size,0);
console.log('Field tile pitch, coverage, eviction and portrait focal detail passed.');
