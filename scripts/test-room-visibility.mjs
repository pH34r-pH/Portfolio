// Local fixture with real raster and GPU readback. No dependency on the city,
// soil, or texture packs. Use --require-gpu to fail on missing hardware.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { solid } from '../site/experimental/src/v2/roomVisibilityGeometry.js';

for (const material of [new THREE.ShaderMaterial(), new THREE.MeshStandardMaterial({alphaTest:.5}),
  new THREE.MeshBasicMaterial({transparent:true}), new THREE.MeshPhysicalMaterial({transmission:.7}),
  new THREE.MeshStandardMaterial({displacementMap:new THREE.Texture()})]) assert.equal(solid(material),false);
assert.ok(solid(new THREE.MeshStandardMaterial()));

async function scene() {
  const T=await import('three');
  const {createRoomVisibility}=await import('/roomVisibility.js');
  const adapter=await navigator.gpu?.requestAdapter();
  if (!adapter || adapter.info?.isFallbackAdapter) return;
  const device=await adapter.requestDevice();
  device.pushErrorScope('validation');
  const root=new T.Group();
  const camera=new T.PerspectiveCamera(60,1,.1,100);
  const matte=()=>new T.MeshBasicMaterial();
  const plane=(w,z,m=matte())=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(w,w),m);
    mesh.position.z=z;
    root.add(mesh);
    return mesh;
  };
  const wall=plane(1.3,-2), hidden=plane(.11,-4);
  hidden.castShadow=true;
  plane(.5,-1,new T.MeshBasicMaterial({transparent:true}));
  plane(.5,-.7,new T.ShaderMaterial());
  plane(.5,-.6).layers.set(2);
  plane(.5,-.5).visible=false;
  const outside=plane(.5,-.4);
  outside.position.x=13;
  const stats={},renderer={shadowMap:{autoUpdate:false}};
  const visibility=createRoomVisibility(device,[root],stats,{mobile:true,renderer});
  const buffer=device.createBuffer({size:256,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const module=device.createShaderModule({code:`
    @group(0) @binding(0) var depth:texture_depth_2d;
    @group(0) @binding(1) var<storage,read_write> samples:array<f32>;
    @compute @workgroup_size(1) fn sample() {
      let mid=vec2i(textureDimensions(depth))/2;
      samples[0]=textureLoad(depth,mid,0);
    }`});
  const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'sample'}});
  const output=device.createBuffer({size:256,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  async function draw(size=256) {
    root.updateMatrixWorld();
    camera.updateMatrixWorld();
    const encoder=device.createCommandEncoder();
    const depth=visibility.render(encoder,camera,size,size);
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:[{binding:0,resource:depth},{binding:1,resource:{buffer:output}}]});
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(output,0,buffer,0,4);
    device.queue.submit([encoder.finish()]);
    visibility.submitted();
    await visibility.drain();
    await buffer.mapAsync(GPUMapMode.READ);
    const z=new Float32Array(buffer.getMappedRange())[0];
    buffer.unmap();
    return +(camera.near*camera.far/(camera.far-z*(camera.far-camera.near))).toFixed(3);
  }
  Object.assign(globalThis,{T,device,root,camera,stats,renderer,draw,wall,hidden,visibility,matte});
  return true;
}

async function inspect() {
  const {stats,draw,wall,hidden,renderer,visibility,camera}=globalThis;
  const mask=()=>visibility.withCulling(camera,()=>hidden.layers.mask);
  const depths=[await draw(),await draw()];
  const initial={...stats};
  const masks=[mask()];
  try { visibility.withCulling(camera,()=>{throw new Error('cancel');}); }
  catch(e) {if(e.message!=='cancel') throw e;}
  masks.push(hidden.layers.mask);
  renderer.shadowMap.autoUpdate=true;
  masks.push(mask());
  renderer.shadowMap.autoUpdate=false;
  camera.position.x=1;
  camera.updateMatrixWorld();
  masks.push(mask());
  camera.position.x=0;
  camera.updateMatrixWorld();
  hidden.position.x=1;
  masks.push(mask());
  hidden.position.x=0;
  hidden.position.z=-1;
  const partial=[await draw()];
  hidden.position.x=.3;
  partial.push(await draw());
  const repairs=stats.depthPartial;
  hidden.position.set(0,0,-4);
  const before=stats.queries;
  for (const x of [.25,.15,0]) {
    camera.position.x=x;
    await draw();
  }
  const movingQueries=stats.queries-before;
  wall.position.x=2;
  masks.push(mask());
  depths.push(await draw(),await draw(384));
  wall.position.x=0;
  wall.scale.x=-1;
  depths.push(await draw());
  wall.material.side=globalThis.T.BackSide;
  depths.push(await draw());
  wall.material.side=globalThis.T.DoubleSide;
  const positions=wall.geometry.attributes.position;
  for(let i=0;i<positions.count;i++) positions.setZ(i,.5);
  positions.needsUpdate=true;
  depths.push(await draw());
  wall.geometry.setDrawRange(0,0);
  depths.push(await draw());
  visibility.release();
  depths.push(await draw());
  return {initial,masks,depths,partial,repairs,movingQueries};
}

async function instances() {
  const {T,root,device,visibility,matte,draw}=globalThis;
  const g=new T.PlaneGeometry(.22,.22).toNonIndexed();
  g.addGroup(0,3,0);
  g.addGroup(3,3,1);
  const m=new T.InstancedMesh(g,[matte(),matte()],2);
  const matrix=new T.Matrix4();
  m.setMatrixAt(0,matrix.makeTranslation(.7,0,-2));
  m.setMatrixAt(1,matrix.makeTranslation(0,0,-1.25));
  root.add(m);
  const z=[await draw()];
  m.count=1;
  z.push(await draw());
  m.setMatrixAt(0,matrix.makeTranslation(0,0,-1));
  m.instanceMatrix.needsUpdate=true;
  z.push(await draw());
  m.material[0].visible=m.material[1].visible=false;
  z.push(await draw());
  const error=await device.popErrorScope();
  visibility.dispose();
  device.destroy();
  return {z,error:error?.message};
}

const installed='C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || (existsSync(installed)?installed:undefined)});
try {
  const page=await browser.newPage();
  await page.route('**/*',route=>{
    const file=new URL(route.request().url()).pathname;
    if (file==='/') return route.fulfill({contentType:'text/html',
      body:'<!doctype html><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>'});
    if (/^\/three\.(core|module)\.js$/.test(file)) return route.fulfill({path:'site/assets/vendor/three@0.186.1'+file});
    if (/^\/roomVisibility(Geometry|Query)?\.js$/.test(file)) return route.fulfill({path:'site/experimental/src/v2'+file});
    return route.abort();
  });
  await page.goto('https://test.invalid/');
  if(await page.evaluate(scene)) {
    const {initial,masks,depths,partial,repairs,movingQueries}=await page.evaluate(inspect);
    const {z,error}=await page.evaluate(instances);
    assert.equal(error,undefined);
    assert.equal(initial.meshes,2);
    assert.equal(initial.rejected,1);
    assert.equal(movingQueries,0);
    assert.equal(repairs,2);
    assert.deepEqual(partial,[1,2]);
    assert.equal(initial.depthReuse,1);
    assert.deepEqual(masks,[0,1,1,1,1,1]);
    assert.deepEqual(depths,[2,2,4,4,2,4,1.5,4,4]);
    assert.deepEqual(z,[1.25,4,1,4]);
    console.log('Hardware room visibility passed: depth, layers, stale masks, shadows, edits, groups and instancing');
  } else {
    assert.ok(!process.argv.includes('--require-gpu'),'No hardware WebGPU adapter');
    console.log('Opaque material filter passed. No hardware WebGPU adapter for depth checks.');
  }
} finally {
  await browser.close();
}
