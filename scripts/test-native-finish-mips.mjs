// node scripts/test-native-finish-mips.mjs [--gpu]
// Validate uploaded mip texels against the same scans shaded at full resolution.
import assert from 'node:assert/strict';
import { barkSlope, finishPair } from '../site/experimental/src/v2/finishMips.js';
import { createTextureLibrary } from '../site/experimental/src/v2/pbrTextures.js';

function profileTests() {
  globalThis.document={createElement:()=>({getContext:()=>({fillRect(){}})})};
  const sets=createTextureLibrary({capabilities:{getMaxAnisotropy:()=>4}});
  delete globalThis.document;
  const {slate,bark}=sets;
  for(const [name,set] of Object.entries(sets)){
    if(!set.normalMap || !set.roughnessMap) continue;
    const n=set.normalMap,r=set.roughnessMap;
    assert.equal(finishPair(n,r),null,'Placeholder');
    n.image={width:1024,height:1024};
    assert.equal(finishPair(n,r),null,'Partially loaded');
    r.image={...n.image};
    assert.equal(finishPair(n,r),set===slate || set===bark?name:null,name);
  }
  assert.equal(finishPair(slate.normalMap,bark.roughnessMap),null);
  slate.normalMap.generateMipmaps=false;
  assert.equal(finishPair(slate.normalMap,slate.roughnessMap),null);
}

// A pair of normal and roughness views. Read samples from the two GPU
// textures without changing their allocation or relying on a screenshot.
async function readPatches(device,normal,rough) {
  const module=device.createShaderModule({code:`
    @group(0) @binding(0) var n:texture_2d<f32>;
    @group(0) @binding(1) var r:texture_2d<f32>;
    @group(0) @binding(2) var<storage,read_write> patches:array<vec4f>;
    @compute @workgroup_size(8,8) fn samplePatches(
        @builtin(workgroup_id) g:vec3u,@builtin(local_invocation_id) t:vec3u) {
      let center=vec2i((vec2f(g.xy)+.5)*vec2f(textureDimensions(n,3))/16.);
      let id=(g.x+16u*g.y)*65u;
      let p=8*center+vec2i(t.xy);
      patches[id+8u*t.y+t.x]=vec4f(textureLoad(n,p,0).xyz,textureLoad(r,p,0).g);
      if(all(t.xy==vec2u(0))){
        patches[id+64u]=vec4f(textureLoad(n,center,3).xyz,textureLoad(r,center,3).g);
      }
    }`});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'samplePatches'}});
  const size=256*65*16;
  const out=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const read=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const entries=[normal,rough,{buffer:out}].map((resource,binding)=>({resource,binding}));
  const commands=device.createCommandEncoder();
  const pass=commands.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries}));
  pass.dispatchWorkgroups(16,16);
  pass.end();
  commands.copyBufferToBuffer(out,0,read,0,size);
  device.queue.submit([commands.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const samples=Array.from(new Float32Array(read.getMappedRange()));
  read.unmap();
  read.destroy();
  out.destroy();
  return samples;
}

async function glPatches(normal,rough) {
  const THREE=await import('three');
  const {filterGLFinish}=await import('/experimental/src/v2/glFinishMips.js');
  const renderer=new THREE.WebGLRenderer();
  const size=normal.image.width/8;
  function read(map) {
    const pixels=new Uint8Array(4*size*size);
    const dest=new THREE.WebGLRenderTarget(size,size,{depthBuffer:false});
    renderer.initRenderTarget(dest);
    renderer.copyTextureToTexture(map,dest.texture,null,null,3,0);
    renderer.readRenderTargetPixels(dest,0,0,size,size,pixels);
    dest.dispose();
    return pixels;
  }
  try {
    renderer.initTexture(normal);
    renderer.initTexture(rough);
    filterGLFinish(renderer,normal,rough);
    if(renderer.getRenderTarget()) throw Error('Finish left a framebuffer bound');
    const n=read(normal),r=read(rough);
    const samples=[];
    for(let y=0;y<16;y++)for(let x=0;x<16;x++){
      const pos=4*(Math.floor((y+.5)*size/16)*size+Math.floor((x+.5)*size/16));
      samples.push(n[pos],n[pos+1],n[pos+2],r[pos+1]);
    }
    if(renderer.getContext().getError()) throw Error('WebGL finish filter error');
    return samples;
  } finally {
    normal.dispose();
    rough.dispose();
    renderer.dispose();
  }
}

async function setup() {
  const {nativeTextures}=await import('/experimental/src/v2/nativeTextures.js');
  const {createTextureLibrary,fitMap}=await import('/experimental/src/v2/pbrTextures.js');
  const device=await (await navigator.gpu.requestAdapter()).requestDevice();
  const bind=nativeTextures(device);
  const sets=createTextureLibrary({capabilities:{getMaxAnisotropy:()=>4}});
  window.testPair=async ({key,mobile})=>{
    const {normalMap,roughnessMap}=sets[key];
    const maps=[null,normalMap,roughnessMap];
    const path=key==='slate'?(mobile?'v4/mobile/grey_slate':'v4/grey_slate'):'textures_v3/bark';
    const images=await Promise.all(['normal','roughness'].map(async suffix=>{
      const image=new Image();
      image.src='/experimental/assets/'+path+'_'+suffix+'.webp';
      await image.decode();
      return fitMap(image,mobile);
    }));
    device.pushErrorScope('validation');
    for(const [i,map] of maps.slice(1).entries()){
      map.dispose();
      map.image=images[i];
      map.needsUpdate=true;
      bind.views(maps); // First map arrives a frame before the second.
    }
    const [,normal,rough]=bind.views(maps);
    if(normal!==bind.views(maps)[1]) throw Error('Lost cached texture');
    const rows=await window.readPatches(device,normal,rough);
    bind.release(maps);
    const issue=await device.popErrorScope();
    if(issue) throw Error(issue.message);
    return {rows,gl:await window.glPatches(normalMap,roughnessMap)};
  };
}

function surface(data,tilt,base) {
  const x=(2*data[0]-1)*tilt,y=(2*data[1]-1)*tilt,z=Math.max(.25,2*data[2]-1);
  const length=Math.hypot(x,y,z);
  return [x/length,y/length,z/length,Math.max(.105,base*data[3])];
}

function directions(off) {
  const rays=[];
  const point=(angle,azimuth)=>{
    const deg=Math.PI/180;
    const span=Math.sin(angle*deg);
    return [span*Math.cos(azimuth*deg),span*Math.sin(azimuth*deg),Math.cos(angle*deg)];
  };
  for(const angle of [9,32,55,68])for(const azimuth of [22,67,112,157]){
    for(const shift of [-21,-12,-4,2,9,20]){
      const v=point(angle,azimuth),l=point(shift-angle,azimuth+off);
      const sum=l.map((c,i)=>c+v[i]),h=sum.map(c=>c/Math.hypot(...sum));
      rays.push({v,l,h,f:.04+.96*(1-dot(v,h))**5});
    }
  }
  return rays;
}

const dot=(a,b)=>Math.max(0,a[0]*b[0]+a[1]*b[1]+a[2]*b[2]);
function reflection(n,{l,v,h,f}){
  const alpha=n[3]**2,nh=dot(n,h),nl=dot(n,l),nv=Math.max(.001,dot(n,v));
  const ggx=alpha**2/(1-nh*nh*(1-alpha**2))**2;
  const visibility=.5/Math.max(.001,nl*(nv+(1-nv)*alpha)+nv*(nl+(1-nl)*alpha));
  return nl*f*ggx*visibility;
}

function compare(rows,tilt,base,off){
  let meanError=0,mipError=0,energy=0;
  const rays=directions(off);
  for(let i=0;i<rows.length;i+=260){
    const avg=[0,0,0,0],patch=[];
    for(let j=i;j<i+256;j+=4){
      const texel=rows.slice(j,j+4);
      texel.forEach((channel,k)=>{avg[k]+=channel/64;});
      patch.push(surface(texel,tilt,base));
    }
    const coarse=surface(avg,tilt,base),mip=surface(rows.slice(i+256,i+260),tilt,base);
    for(const ray of rays){
      const truth=patch.reduce((value,n)=>value+reflection(n,ray),0)/64;
      meanError+=Math.abs(reflection(coarse,ray)-truth);
      mipError+=Math.abs(reflection(mip,ray)-truth);
      energy+=truth;
    }
  }
  console.log(off+'°', 'mean',meanError/energy,'filtered',mipError/energy);
  assert.ok(energy>0 && mipError<.9*meanError,'Retain reflected energy under minification');
}

async function textureFixture(browser) {
  const {installRoutes,parseQaFlags}=await import('./qa_sanctuary.mjs');
  const page=await browser.newPage();
  const url='https://test.invalid/filters.html';
  const imports={three:'/assets/vendor/three@0.186.1/three.module.js'};
  const body='<script type="importmap">'+JSON.stringify({imports})+'</script>';
  await installRoutes(page,parseQaFlags([]),new Map());
  await page.route(url,route=>route.fulfill({body,contentType:'text/html'}));
  await page.goto(url);
  await page.addScriptTag({content:readPatches.toString()});
  await page.addScriptTag({content:glPatches.toString()});
  await page.evaluate(setup);
  return page;
}

async function gpu() {
  const {launchBrowser}=await import('./sanctuary-gpu-browser.mjs');
  const browser=await launchBrowser();
  try{
    const page=await textureFixture(browser);
    for(const [key,mobile,tilt,base] of [['slate',false,.026,.41],['slate',true,.026,.41],['bark',false,barkSlope,.92]]){
      console.log(key,mobile?'mobile size':'desktop size');
      const {rows,gl}=await page.evaluate(config=>window.testPair(config),{key,mobile});
      for(const angle of [0,25]) compare(rows,tilt,base,angle);
      // The two APIs decode the same base files. Replace each 8x8 patch's
      // mip texel with the value actually written to the GL texture.
      for(let i=0;i<gl.length;i++) rows[260*(i>>2)+256+(i%4)]=gl[i]/255;
      console.log('WebGL');
      for(const angle of [0,25]) compare(rows,tilt,base,angle);
    }
  }finally{await browser.close();}
}

profileTests();
if(process.argv.includes('--gpu'))await gpu();
console.log('Finish mip pairing passed');
