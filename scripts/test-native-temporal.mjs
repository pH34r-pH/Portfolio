import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { trackNativeExposure, temporalBudget } from '../site/experimental/src/v2/nativeTemporal.js';

function movement() {
  const camera=new THREE.PerspectiveCamera(53,1.6,.05,240);
  const light={width:1440,height:900};
  const info={now:0,sky:1,ring:{intensity:1}};
  const history=trackNativeExposure();
  function frame(yaw=0,mode=1,advance=1000/30) {
    camera.rotation.y+=yaw;
    camera.updateMatrixWorld();
    info.now+=advance;
    return history.update(camera,light,info,mode);
  }
  assert(!frame());
  assert(!frame(),'no full-frame pass on a tripod');
  const point=new THREE.Vector3(.1,.2,-3);
  const old=point.clone().project(camera);
  assert(frame(.003),'panning in place');
  assert.equal(history.retention,0,'first moving frame must seed fresh history');
  const reprojected=point.clone().project(camera).applyMatrix4(history.motion.transform);
  assert(reprojected.distanceTo(old)<1e-10);
  assert(frame(.003));
  assert.equal(history.retention,.5);
  assert(Math.abs(history.shutter-30/110)<1e-6);
  assert(!frame(.003,0),'feed switch');
  assert(frame(.003,0));
  assert(Math.abs(history.shutter-.5)<1e-6,'Live 30 Hz');
  assert(!frame(.003,0,250),'suspension');
  assert(!frame(.4,0),'cut');
  camera.position.z+=.03;
  assert(frame(0,0),'translation');
  camera.fov+=1;
  camera.updateProjectionMatrix();
  assert(frame(0,0),'zoom');
  light.height++;
  assert(!frame(.003,0),'resize');
  info.ring.intensity=0;
  assert(!frame(.003,0),'illumination switch');
  info.sky=.25;
  assert(!frame(.003,0),'daylight jump');
  info.inspect=true;
  assert(!frame(.003,0),'inspection transition');
  info.flash=1;
  assert(!frame(.003,0),'lightning');
  info.flash=0;
  assert(frame(.003,0));
  assert.equal(history.retention,0);
  history.reset();
  assert.equal(history.shutter,0);
  assert(!frame(.003,0),'explicit reset');
  info.now+=16;
  assert(history.update(camera,light,info,0,true),'a sliding drawer on a tripod');
  assert.equal(history.shutter,0,'no camera blur on subject motion');
  assert(!frame(0,0),'stop replay when the room settles');
}

// Optional on GPU hosts. A 16px scene with a single contrast edge separates
// real reprojection from a no-op, unconditional blur, or stale history.
async function setupTarget(samples) {
  const {nativeCamera}=await import('/experimental/src/v2/nativeCamera.js');
  const T=await import('three');
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  const device=await adapter.requestDevice();
  const options={plan:{mobile:false,temporalBytes:65536},feed:{mode:1},post:{temporal:{},uniforms:{}}};
  const resolve=await nativeCamera(device,'bgra8unorm',options,samples);
  const history=options.post.temporal.native;
  const camera=new T.PerspectiveCamera(90,1,.05,500);
  const size=[16,16],bind=GPUTextureUsage.TEXTURE_BINDING;
  const light=device.createTexture({size,format:'rgba16float',usage:bind|GPUTextureUsage.COPY_DST});
  const depth=device.createTexture({size,format:'depth32float',sampleCount:samples,usage:bind|GPUTextureUsage.RENDER_ATTACHMENT});
  const data=device.createBuffer({size:16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const cpu=device.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const module=device.createShaderModule({code:`
    @group(0) @binding(0) var image:texture_2d<f32>;
    @group(0) @binding(1) var<storage,read_write> value:vec4f;
    @compute @workgroup_size(1) fn readCentre(){value=textureLoad(image,vec2i(8),0);}`});
  const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'readCentre'}});
  const info={now:0,sky:1};
  async function frame(red,alpha=255,z=.95,subjects=[],outputSize=0) {
    const pixels=new Float32Array(16*16*4).fill(1);
    for(let i=0;i<pixels.length;i+=4){
      pixels[i]=subjects.length && i%64<32 ? .4 : red/255;
      pixels[i+3]=subjects.length?-1:1;
    }
    if(!subjects.length) {
      pixels[(16*8+7)*4]=.2;
      camera.rotation.y+=.0002;
    }
    pixels.set([red/255,1,1,alpha/255,.8],(16*8+8)*4);
    const bytes=Uint16Array.from(pixels,T.DataUtils.toHalfFloat);
    device.queue.writeTexture({texture:light},bytes,{bytesPerRow:128},size);
    camera.updateMatrixWorld();
    info.now+=16;
    const encoder=device.createCommandEncoder();
    encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{view:depth.createView(),
      depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:z}}).end();
    const stats={};
    if(outputSize){
      const words=new Float32Array(184);
      words[11]=-1;
      resolve.prepare(words,info,16,16,outputSize,outputSize,stats);
      if(!stats.reconstruction.active)throw new Error('Expected output-sized history');
    }
    const out=history.resolve(encoder,camera,info,light,depth,subjects,stats.reconstruction);
    if(out.width!==(outputSize||16))throw new Error('Unexpected history width');
    const group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[
      {binding:0,resource:out.createView()},{binding:1,resource:{buffer:data}}]});
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(data,0,cpu,0,16);
    device.queue.submit([encoder.finish()]);
    await cpu.mapAsync(GPUMapMode.READ);
    const value=new Float32Array(cpu.getMappedRange())[0];
    cpu.unmap();
    return value;
  }
  window.exposureFixture={frame,info,camera,device,T,history,resolve};
}

async function gpuSamples() {
  const {frame,info,camera,device,T,history,resolve}=window.exposureFixture;
  delete window.exposureFixture;
  const values=[await frame(102),await frame(102),await frame(128),await frame(102,0),
    await frame(128),await frame(102,255,.89)];
  info.flash=1;
  values.push(await frame(128,255,.89));
  info.flash=0;
  camera.rotation.y=0;
  // One pixel to the right per exposure. History directly under the
  // centre is 0.5. The actual corresponding material point was 0.4.
  const obj=new T.Mesh(new T.PlaneGeometry(2,2).toNonIndexed());
  obj.position.z=-1;
  const vertex=device.createBuffer({size:6*80,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
  const item={mesh:{vertex},start:0,count:6,instances:1};
  const source=obj.geometry.attributes.position;
  async function advance(drawer,z=.950095,alpha=-255) {
    if(drawer) obj.position.x+=.125;
    else obj.geometry.translate(.125,0,0);
    obj.updateMatrixWorld();
    const words=new Float32Array(6*20);
    for(let i=0;i<6;i++) words.set(source.array.subarray(i*3,i*3+3),i*20);
    device.queue.writeBuffer(vertex,0,words);
    return frame(128,alpha,z,[{drawer,item,obj}]);
  }
  history.reset();
  for(const drawer of [1,1,1,2,0,0,0]) values.push(await advance(drawer));
  obj.material.ink={uPrinted:{value:true},uHandPrint:{value:{version:1}}};
  values.push(await advance(0),await advance(0,.94),await advance(0),await advance(0,undefined,-100));
  for(const size of [24,24,32,32]){
    const value=await frame(102,255,.95,[],size);
    if(Math.abs(value-.4)>.001)throw new Error('Constant patch changed during reconstruction');
  }
  resolve.release();
  device.destroy();
  return values;
}

// Run the shipping lens code on a two-plane silhouette. Red marks the
// foreground and green is uniform to detect changes to total light.
async function lensProfiles() {
  const {lensWGSL}=await import('/experimental/src/v2/nativeLens.js');
  const {CAMERA_PROFILES}=await import('/experimental/src/sim/cameraProfiles.js');
  const lenses=Object.values(CAMERA_PROFILES).map(({lens})=>lens.dof);
  const count=120+lenses.length;
  const device=await (await navigator.gpu.requestAdapter()).requestDevice();
  const module=device.createShaderModule({code:`
    struct Lens {focus:vec4f, focal:vec4f, output:vec4f}
    var<private> f:Lens;
    var<private> axis:vec2f;
    fn metres(p:vec2f)->f32 {return select(3.,.5,dot(axis,p)<0.);}
    fn read(p:vec2f)->vec3f {return vec3f(select(0.,1.,metres(p)<1.),.4,0.);}
    ${lensWGSL}
    @group(0) @binding(0) var<storage,read_write> samples:array<vec2f,${count}>;
    @compute @workgroup_size(10)
    fn edge(@builtin(global_invocation_id) id:vec3u) {
      let row=id.x/10u;
      axis=select(vec2f(1.,0.),vec2f(.8,.6),row>=6u);
      let p=axis*(f32(id.x%10u)-4.5);
      let z=metres(p);
      // Foreground, background, then an intermediate focus where the
      // foreground has the smaller blur disk but still spans the edge.
      let power=array<f32,3>(2.,1./3.,1.5);
      f.focus=vec4f(power[row%3u],1.,.42,0.);
      f.focal.w=f32((row/3u)%2u);
      f.output.y=1080.;
      samples[id.x]=defocus(read(p),p,z,blurRadius(z)).rg;
      // Re-run the same facade at each camera profile's actual aperture
      // calibration, first from the desk, then focused outside the room.
      if(id.x<${lenses.length}u){
        let profile=array<f32,${lenses.length}>(${lenses.join(',')});
        f.focus=vec4f(1./1.92,.38,profile[id.x],0.);
        let desk=blurRadius(200.);
        f.focus.x=1./38.;
        samples[id.x+120u]=vec2f(desk,blurRadius(200.));
      }
    }`});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'edge'}});
  const size=count*8;
  const out=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const copy=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const encoder=device.createCommandEncoder();
  const pass=encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[{binding:0,resource:{buffer:out}}]}));
  pass.dispatchWorkgroups(12);
  pass.end();
  encoder.copyBufferToBuffer(out,0,copy,0,size);
  device.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const data=Array.from(new Float32Array(copy.getMappedRange()));
  copy.unmap();
  device.destroy();
  return data;
}

function checkLens(data) {
  assert(data.length>240);
  for(let i=240;i<data.length;i+=2){
    assert(data[i]>.60 && data[i]<1.1,'Desk focus should soften the skyline without miniature blur');
    assert.equal(data[i+1],0,'Street view should recover optical focus');
  }
  for(let row=0;row<12;row++){
    const strip=data.slice(row*20,row*20+20);
    assert(strip.every((v,i)=>i%2===0 || Math.abs(v-.4)<1e-5),'Constant light must remain uniform');
    const red=strip.filter((v,i)=>i%2===0);
    assert.equal(red[0],1);
    assert.equal(red[9],0);
    assert(red.every((v,i)=>i===0 || v<=red[i-1]+1e-5),'No bright fringe: '+red);
    if(row%3===2)assert(red[4]<.86 && red[5]>.14,'Partial focus must keep both layers: '+red);
    else if(row%3===0)assert.deepEqual(red.slice(4,6),[1,0],'In-focus object blocks the skyline');
    else assert(red[4]<.8 && red[5]>.2,'The blurred outline must cover both sides: '+red);
  }
}

// Move a one-pixel emitter through every phase of the quarter-size field.
// Sample the real HDR filter and sensor wing before grading or grain.
async function pointSource() {
  const {nativeScatter,scatterWGSL}=await import('/experimental/src/v2/nativeScatter.js');
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  const device=await adapter.requestDevice();
  const module=device.createShaderModule({code:`
    @group(0) @binding(0) var spread:texture_2d<f32>;
    @group(0) @binding(1) var linearSample:sampler;
    @group(0) @binding(2) var<storage,read_write> samples:array<vec2f>;
    struct Lens {focus:vec4f,display:vec4f}
    const f=Lens(vec4f(1.),vec4f(.34));
    const luma=vec3f(.2126,.7152,.0722);
    ${scatterWGSL}
    @compute @workgroup_size(16)
    fn profile(@builtin(global_invocation_id) id:vec3u) {
      let uv=vec2f((f32(id.x)+.5)/64.,.5);
      let broad=textureSampleLevel(spread,linearSample,uv,0.).r;
      samples[id.x]=vec2f(broad,scattered(uv,vec3f(0.)).r);
    }`});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'profile'}});
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  const filter=await nativeScatter(device);
  const size=64*8;
  const results=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const staging=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const input=device.createTexture({size:[64,4],format:'rgba16float',
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
  async function read(at) {
    const pixels=new Uint16Array(64*4*4).fill(0x4200);
    // 11 on a background of 3 keeps the anamorphic wing fully active.
    for (let x=0;x<64;x++) if(at<0 || x===at){
      for(let y=0;y<4;y++)pixels.fill(0x4980,256*y+4*x,256*y+4*x+3);
    }
    device.queue.writeTexture({texture:input},pixels,{bytesPerRow:512},[64,4]);
    const encoder=device.createCommandEncoder();
    const field=filter.reduce(encoder,input);
    const entries=[field.createView(),sampler,{buffer:results}].map((resource,binding)=>({binding,resource}));
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries}));
    pass.dispatchWorkgroups(4);
    pass.end();
    encoder.copyBufferToBuffer(results,0,staging,0,size);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const row=Array.from(new Float32Array(staging.getMappedRange()));
    staging.unmap();
    return row;
  }
  const rows=[await read(-1)];
  for(let x=28;x<36;x++)rows.push(await read(x));
  filter.release();
  device.destroy();
  return rows;
}

function checkSource([wall,...rows]) {
  assert(wall.every(v=>Math.abs(v-11)<.01),'A uniform bright wall must not glow brighter');
  for(const [index,row] of rows.entries()) {
    assert(row.some((v,i)=>i%2 && Math.abs(v-row[i-1])>.002),'Anamorphic wing must spread the filament');
    for(const channel of [0,1]) {
      const y=row.filter((_,i)=>i%2===channel).map(v=>v-3);
      const sum=y.reduce((a,b)=>a+b,0);
      const centroid=y.reduce((a,b,i)=>a+b*i,0)/sum;
      assert(Math.abs(sum-8)<.08,'Integrated light '+sum);
      assert(Math.abs(centroid-index-28)<.08,'Optical centre '+centroid);
      const peak=y.indexOf(Math.max(...y));
      assert(y.every((v,i)=>!i || (i<=peak ? v>=y[i-1]-.001 : v<=y[i-1]+.001)), 'Secondary image '+y);
    }
  }
}

async function gpu() {
  const {launchBrowser}=await import('./sanctuary-gpu-browser.mjs');
  const {installRoutes,parseQaFlags}=await import('./qa_sanctuary.mjs');
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage();
    await installRoutes(page,parseQaFlags([]),new Map());
    const body='<script type="importmap">{"imports":{"three":"/assets/vendor/three@0.186.1/three.module.js"}}</script>';
    await page.route('https://test.invalid/index.html',route=>route.fulfill({contentType:'text/html',body}));
    await page.goto('https://test.invalid/index.html');
    checkSource(await page.evaluate(pointSource));
    checkLens(await page.evaluate(lensProfiles));
    for (const samples of [1,4]) {
      await page.evaluate(setupTarget,samples);
      const actual=await page.evaluate(gpuSamples);
      const expected=[.4,.4,.45,.4,.5,.4,.5, .5,.5,.453,.5,.5,.5,.453, .5,.5,.5,.5];
      assert(actual.every((v,i)=>Math.abs(v-expected[i])<.006),samples+'x coverage: '+actual);
      console.log(samples+'x WebGPU',actual.map(n=>n.toFixed(3)).join(' '));
    }
  } finally {
    await browser.close();
  }
}

movement();
assert.equal(temporalBudget(true,4),1048576);
assert.equal(temporalBudget(true,8),2097152);
assert.equal(temporalBudget(false,8),4194304);
if(process.argv.includes('--gpu')) await gpu();
console.log('Native camera exposure tests passed');
