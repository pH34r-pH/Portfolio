// Exercise real room packing and both camera lists without a WebGPU device.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { materialList } from '../site/experimental/src/v2/nativeMaterials.js';
import { viewOrder } from '../site/experimental/src/v2/nativeGrove.js';

globalThis.GPUBufferUsage ??= {VERTEX:1,INDEX:2,COPY_DST:4,STORAGE:8};
globalThis.GPUTextureUsage ??= {COPY_DST:1,TEXTURE_BINDING:2,RENDER_ATTACHMENT:4};
const device={
  createTexture(){return {createView(){return {};}};},
  createSampler(){},createBindGroup(){return {};},createShaderModule(){},
  createBuffer({size}){return {size,destroy(){this.released=true;}};},
  queue:{writeTexture(){},writeBuffer(buffer,offset,data){
    if(data instanceof Uint32Array)buffer.indices=data.slice();
  }},
};
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(60,1,.01,15);
camera.position.z=1;
camera.updateMatrixWorld();
const reflected=camera.clone();
reflected.position.z=-5;
reflected.rotation.y=Math.PI;
reflected.updateMatrixWorld();
const vp=new THREE.Matrix4().multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse);
const mirror={capture:true,items:[],glass:[],previous:new Float32Array(24),eye:reflected.position,
  frustum:new THREE.Frustum().setFromProjectionMatrix(vp)};
const {list}=materialList(device,{}, {});
const unit=new THREE.BoxGeometry(.05,.05,.05);
function add(material,z,geometry=unit) {
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.z=z;
  scene.add(mesh);
  return mesh;
}
const clear=new THREE.MeshStandardMaterial({transparent:true});
add(clear,-.1);
add(clear,-.7);
add(new THREE.MeshStandardMaterial(),2.4); // Behind the camera, in the mirror
add(clear,2).name='Frosted hallway pane';
add(new THREE.MeshStandardMaterial(),-6); // Behind the virtual camera
const value=v=>({value:v});
const shader=uniforms=>new THREE.ShaderMaterial({uniforms,transparent:true});
add(shader({uIntercepted:value(0),uTime:value(0)}),1.7);
add(shader({uWetTex:value(null)}),1.8);
add(shader({uMirrorVP:value(null),uFilm:value(0),uRainAmt:value(0),uSnowAmt:value(0),
  uNightVis:value(0),uWind:value(0),uFogAmt:value(0)}),-2);
const foliage=new THREE.InstancedMesh(unit,new THREE.ShaderMaterial({uniforms:{uGroveCoverage:value(1)}}),7000);
foliage.position.z=2.5;
scene.add(foliage);
const outside=add(shader({uStorm:value(1)}),2);
outside.frustumCulled=true;
const points=new THREE.BufferGeometry().setFromPoints([-.25,.25].map(z=>new THREE.Vector3(0,0,z)));
points.computeBoundingSphere();
const sort=viewOrder(points);
points.setIndex(sort.index);
sort.update(camera,false);
const tree=new THREE.Points(points,shader({domoto:value(1)}));
scene.add(tree);
scene.updateMatrixWorld();
const {solid,glass}=list(scene,camera,false,mirror);
assert.equal(solid.length,1);
assert.equal(mirror.items.length,3);
assert.ok(mirror.items.some(draw=>draw.instances===7000 && draw.variant));
assert.ok(mirror.items.some(draw=>draw.pass==='glass'),'Frosted hall is a backdrop');
assert.deepEqual(mirror.glass.map(draw=>draw.kind),[12,6,9,0,0]);
assert.equal(mirror.glass[1].pass,'water');
assert.equal(glass.find(draw=>draw.kind===7)?.pass,'glass','Window itself only in main view');
assert.deepEqual(mirror.glass.filter(draw=>!draw.kind),glass.filter(draw=>!draw.kind).reverse());
const primary=glass.find(draw=>draw.kind===9).mesh;
const secondary=mirror.glass.find(draw=>draw.kind===9).mesh;
assert.equal(primary.vertex,secondary.vertex);
assert.notEqual(primary.index,secondary.index);
assert.equal(primary.index.indices[0],0);
assert.equal(secondary.index.indices[0],4);
assert.deepEqual([...points.index.array],[0,1]);
mirror.capture=false;
mirror.items.length=mirror.glass.length=0;
outside.visible=false;
list(scene,camera,false,mirror);
assert.equal(mirror.items.length+mirror.glass.length,0);
points.dispose();
assert.ok(secondary.index.released);
console.log('Verified reflected culling, foliage, transparent ordering and shared Gaussian vertex data.');
