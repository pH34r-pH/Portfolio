// node scripts/test-native-desk-bounce.mjs [--gpu]
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { deskChanges, deskGrid, deskSequence } from '../site/experimental/src/v2/deskBounce.js';
import { createDeskSources, MAX_PATCHES, PATCH_WORDS } from '../site/experimental/src/v2/deskSurfaces.js';

function setup(T) {
  T=T??window.T;
  const group=new T.Group();
  const geometry=new T.PlaneGeometry(.46,.46,48,48).rotateX(-Math.PI/2);
  geometry.setAttribute('moistureFold',new T.BufferAttribute(new Float32Array(49*49*4),4));
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0xe51b11}));
  mesh.material.ink={uPrinted:{value:false},uHandPrint:{value:null}};
  mesh.position.set(0,.57,-.6);
  group.add(mesh);
  group.updateMatrixWorld();
  const desk={group:new T.Group(),weirStone:{visible:false}};
  const hero={group:{visible:false}};
  const scene={desk,hero,cloth:{group,mesh},plan:{mobile:false}};
  if(typeof window!=='undefined'){window.testDesk=scene;return;}
  return scene;
}

function checkPatches(mobile) {
  const options=setup(THREE);
  options.plan.mobile=mobile;
  const {desk,cloth,hero}=options;
  const sample=createDeskSources(options);
  const active=sample(false);
  const patches=active.count, moved=deskChanges(), lights=new Float32Array(184);
  assert.equal(patches,mobile?36:64);
  assert.ok(moved(active,lights));
  lights[80]=.56;
  assert.ok(!moved(sample(false),lights),'Fixed ring off, moving camera');
  const area=active.words[3]*patches;
  assert.ok(Math.abs(area-.46**2)<1e-6);
  assert.ok(active.words[8]>active.words[10]);
  cloth.mesh.position.y+=.1;
  cloth.mesh.scale.setScalar(.5);
  cloth.group.updateMatrixWorld();
  assert.ok(moved(sample(false),lights));
  assert.ok(Math.abs(active.words[3]*patches-area/4)<1e-6);
  assert.ok(Math.abs(active.words[1]-.67)<1e-5);
  const print={version:3};
  cloth.mesh.material.ink.uHandPrint.value=print;
  cloth.mesh.material.ink.uPrinted.value=true;
  assert.ok(moved(sample(false),lights));
  assert.equal(active.words[11],2);
  assert.ok(!moved(sample(false),lights));
  print.version++;
  assert.ok(moved(sample(false),lights),'Ink change at rest');
  cloth.group.visible=false;
  assert.ok(moved(sample(false),lights),'Flush volume on stow');
  assert.equal(active.count,0);
  assert.ok(!moved(sample(false),lights));
  for(let i=0;i<4;i++){
    const tray=new THREE.Group(),proxy=new THREE.Group();
    proxy.userData.kind='drawer';
    tray.add(proxy);
    tray.position.z=-.15;
    desk.group.add(tray);
  }
  desk.group.updateMatrixWorld();
  assert.ok(sample(false).count>0,'Exposed drawers');
  hero.group.visible=true;
  hero.ferroMesh=new THREE.Mesh();
  hero.prismGroup=new THREE.Group();
  hero.prismUniforms={uOpticalDepth:{value:new THREE.Vector3(.03,2,2)}};
  hero.incense={group:new THREE.Group()};
  cloth.group.visible=true;
  desk.weirStone=new THREE.Mesh();
  assert.ok(sample(true).count<=MAX_PATCHES,'Worst case including every toy and all trays');
  for(const f of active.words.subarray(0,active.count*PATCH_WORDS))assert.ok(Number.isFinite(f));
  lights[95]=.5;
  assert.ok(moved(active,lights));
  lights[94]=.8;
  assert.ok(moved(active,lights),'Moving ring light');
}
function checkSparse(mobile) {
  const options=setup(THREE);
  options.plan.mobile=mobile;
  const update=deskSequence(options,true),frame=new Float32Array(184);
  const positions=new Set();
  for(let i=0;i<4;i++){
    const {index,data}=update(frame);
    assert.equal(index,i);
    assert.equal(data.count,mobile?9:16);
    assert.ok(Math.abs(data.words[3]*data.count-.46**2)<1e-6);
    positions.add([data.words[0],data.words[2]].join());
  }
  assert.equal(positions.size,4);
  assert.equal(update(frame),null,'stop computing once the field settles');
  frame[87]=1;
  assert.equal(update(frame).index,0,'light switch');
  options.cloth.mesh.position.y+=.1;
  options.cloth.group.updateMatrixWorld();
  assert.equal(update(frame).index,0,'discard stale illumination');
  options.cloth.group.visible=false;
  assert.equal(update(frame).data.count,0,'clear field when stowed');
  assert.equal(update(frame),null);
  const sparse=deskGrid(mobile,true);
  assert.ok(sparse.cells<deskGrid(mobile).cells/6);
  assert.equal(sparse.header[0]*sparse.header[1]*sparse.header[2],sparse.cells);
}
for(const mobile of [false,true]){checkPatches(mobile);checkSparse(mobile);}
assert.ok(deskGrid(true).cells<deskGrid(false).cells);
assert.ok(deskGrid(false).cells*16<300000);

// Invoke the actual two compute passes and the room's tetrahedral lookup.
// Use a 1-texel print so a change of ink at the same pose is measurable.
async function measure(sparse) {
  history.replaceState(null,'',sparse?'?deskGI=sparse':'?deskGI=reference');
  const {deskBounce,deskBounceWGSL}=await import('/experimental/src/v2/deskBounce.js');
  const d=await(await navigator.gpu.requestAdapter()).requestDevice();
  d.pushErrorScope('validation');
  const words=new Float32Array(184);
  words[101]=1;
  const uniform=d.createBuffer({size:words.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  d.queue.writeBuffer(uniform,0,words);
  const test=window.testDesk;
  const usage=GPUTextureUsage.TEXTURE_BINDING;
  const depth=d.createTexture({size:[4,4,3],format:'depth32float',usage});
  const dye=d.createTexture({size:[1,1],format:'rgba8unorm-srgb',usage:usage|GPUTextureUsage.COPY_DST});
  d.queue.writeTexture({texture:dye},new Uint8Array([15,32,224,255]),{},[1,1]);
  const image=dye.createView();
  const gi=await deskBounce(d,test,uniform,()=>image);
  const module=d.createShaderModule({code:deskBounceWGSL.replace('@group(2) @binding(11)','@group(0) @binding(0)')+`
    @group(0) @binding(1) var<storage,read_write> probe:array<vec4f>;
    @compute @workgroup_size(1) fn result() {
      let p=vec3f(0.,.42,-.6);
      let n=vec3f(0.,1.,0.);
      probe[0]=vec4f(deskIrradiance(p,n,vec3f(0.)),1.);
      probe[1]=vec4f(deskIrradiance(p,-n,vec3f(0.)),1.);
      probe[2]=vec4f(deskIrradiance(vec3f(1.,1.,1.),n,vec3f(.5)),1.);
    }`});
  const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'result'}});
  const output=d.createBuffer({size:48,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const copy=d.createBuffer({size:48,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const group=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[gi.buffer,output].map((buffer,binding)=>({binding,resource:{buffer}}))});
  async function sample(){
    await new Promise(resolve=>setTimeout(resolve,34));
    const encoder=d.createCommandEncoder();
    gi.update(encoder,depth,words);
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(output,0,copy,0,48);
    d.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const values=Array.from(new Float32Array(copy.getMappedRange()));
    copy.unmap();
    return values;
  }
  const red=await sample();
  if(sparse)for(let phase=1;phase<4;phase++)await sample();
  test.cloth.mesh.material.ink.uPrinted.value=true;
  test.cloth.mesh.material.ink.uHandPrint.value={version:1};
  const blue=await sample();
  test.cloth.group.visible=false;
  const stowed=await sample();
  const error=await d.popErrorScope();
  d.destroy();
  return {red,blue,stowed,error:error?.message};
}

async function deskFixture(page) {
  const {installRoutes,parseQaFlags}=await import('./qa_sanctuary.mjs');
  const address='https://test.invalid/desk.html';
  const imports={three:'/assets/vendor/three@0.186.1/three.module.js'};
  const body='<script type="importmap">'+JSON.stringify({imports})+'</script>';
  await installRoutes(page,parseQaFlags([]),new Map());
  await page.route(address,route=>route.fulfill({contentType:'text/html',body}));
  await page.goto(address);
  await page.evaluate(async()=>{window.T=await import('three');});
}

async function gpu() {
  const {launchBrowser}=await import('./sanctuary-gpu-browser.mjs');
  const browser=await launchBrowser();
  try{
    const page=await browser.newPage();
    await deskFixture(page);
    for(const sparse of [false,true]){
      await page.evaluate(setup);
      const {red,blue,stowed,error}=await page.evaluate(measure,sparse);
      assert.equal(error,undefined);
      assert.ok(red[0]>.001 && red[0]>10*red[2] && red[0]>red[4],String(red));
      assert.ok(blue[2]>.001 && blue[2]>10*blue[0] && blue[2]>blue[6],String(blue));
      assert.deepEqual(stowed.slice(0,3),[0,0,0]);
      assert.deepEqual(red.slice(8,11),[.5,.5,.5]);
      console.log(sparse?'Sparse':'Reference','red and blue probe',red[0],blue[2]);
    }
  }finally{await browser.close();}
}
if(process.argv.includes('--gpu'))await gpu();
console.log('Desk bounce coverage, patch geometry, activity and ink invalidation passed.');
