import * as THREE from 'three';
import { vertexLayout, issue } from './nativeGeometry.js';
import { smokeLayout } from './nativeSmoke.js';
import { declarations, depthVertex, illumination, vertices } from './nativeSurface.js';
import { finishWGSL } from './nativeFinish.js';
import { skyWGSL } from './nativeSky.js';
import { magneticWGSL, opticsWGSL } from './nativeOptics.js';
import { waterWGSL } from './nativeWater.js';
import { particlesWGSL } from './nativeParticles.js';
import { materialList } from './nativeMaterials.js';
import { nativeCamera } from './nativeCamera.js';
import { createMirror } from './nativeMirror.js';
import { roomOutput, outputSurface } from './roomGPU.js';
import { variantPipelines } from './nativeVariants.js';
import { bounceVolume } from './nativeBounce.js';
import { localReflections } from './nativeReflections.js';
import { FIXED_LIGHTS } from './reflectionLayout.js';
import { bounceWGSL, PANE } from './bounceVolume.js';
import { HALL } from './roomGeometrySpec.js';
import { shadowTaps, shadowWGSL } from './nativeShadow.js';

const hdr='rgba16float',depthFormat='depth32float';
const usages=()=>GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING;
function bind(device,layout,resources) {
  const entries=resources.map((resource,binding)=>({binding,resource}));
  return device.createBindGroup({layout,entries});
}
function layouts(device) {
  const visibility=GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT;
  const group=entries=>device.createBindGroupLayout({entries:entries.map((entry,binding)=>({visibility,binding,...entry}))});
  const scene=group(['uniform',...Array(3).fill('read-only-storage')].map(type=>({buffer:{type}})));
  const maps=group([{sampler:{}},{sampler:{}},...Array(7).fill({texture:{}})]);
  const light=group([{texture:{}},{texture:{sampleType:'depth',viewDimension:'2d-array'}},{sampler:{type:'comparison'}},
    {texture:{}},{texture:{}},{texture:{}},...Array(3).fill({texture:{viewDimension:'3d'}}),
    {texture:{viewDimension:'2d-array'}}]);
  return {scene,maps,light,depth:device.createPipelineLayout({bindGroupLayouts:[scene]}),
    full:device.createPipelineLayout({bindGroupLayouts:[scene,maps,light]})};
}

function pipelineCompiler(device,groups,module,samples) {
  const surface={module,buffers:[vertexLayout],entryPoint:'surface'};
  return (entryPoint,{blend,writeMask,constants,cullMode='none',depthWriteEnabled=!blend,vertex=surface,topology='triangle-list'}={})=>
    device.createRenderPipelineAsync({layout:groups.full,multisample:{count:samples},primitive:{cullMode,topology},vertex,
      fragment:{module,entryPoint,constants,targets:[{format:hdr,blend,writeMask}]},
      depthStencil:{format:depthFormat,depthWriteEnabled,depthCompare:'less-equal'}});
}
function blendInto(dstFactor) {
  // Remove translucent coverage from the weight of static temporal history.
  return {color:{srcFactor:'src-alpha',dstFactor},alpha:{srcFactor:'zero',dstFactor:'one-minus-src-alpha'}};
}
async function settle(promises) {
  const entries=await Promise.all(Object.entries(promises).map(async([key,p])=>[key,await p]));
  return Object.fromEntries(entries);
}

async function programs(device,groups,samples,mobile) {
  const lighting=bounceWGSL+shadowWGSL(shadowTaps(mobile))+illumination;
  const code=[declarations,lighting,skyWGSL,opticsWGSL,waterWGSL,particlesWGSL,vertices,finishWGSL].join('\n');
  const module=device.createShaderModule({code,label:'Sanctuary materials'});
  const compilation=await module.getCompilationInfo();
  const errors=compilation.messages.filter(m=>m.type==='error');
  if(errors.length) throw new Error(errors.slice(0,6).map(e=>e.message+' '+code.split('\n')[e.lineNum-1]).join('\n'));
  const depth=device.createShaderModule({code:declarations+magneticWGSL+depthVertex});
  const caster=lightIndex=>device.createRenderPipelineAsync({layout:groups.depth,
    vertex:{module:depth,buffers:[vertexLayout],entryPoint:'caster',constants:{lightIndex}},
    depthStencil:{format:depthFormat,depthWriteEnabled:true,depthCompare:'less-equal',depthBias:1,depthBiasSlopeScale:1.35}});
  const make=pipelineCompiler(device,groups,module,samples);
  const over=blendInto('one-minus-src-alpha');
  // Both face-culling modes of the depth pre-pass and of the generic shader.
  const culled=(entryPoint,options)=>settle({none:make(entryPoint,options),back:make(entryPoint,{...options,cullMode:'back'})});
  const ready=await settle({
    casters:Promise.all([0,1,2].map(caster)),
    depth:culled('nothing',{writeMask:0}),
    generic:culled('ordinary'),
    city:make('exterior'),
    mirror:pipelineCompiler(device,groups,module,1)('mirrorCapture'),
    glass:make('ordinary',{blend:over}),
    smoke:make('smokeFragment',{blend:over,topology:'triangle-strip',
      vertex:{module,buffers:[smokeLayout],entryPoint:'smokeVertex'}}),
    add:make('ordinary',{blend:blendInto('one')}),
    water:make('liquid',{blend:over}),
    optics:make('crystalline',{blend:over,depthWriteEnabled:true}),
  });
  const variant=variantPipelines((bits,cullMode)=>make('ordinary',{cullMode,constants:{VARIANT:bits}}),ready.generic);
  return {...ready,solid:ready.generic.none,variant};
}

function targets(device,layout,size,probe,volume,samples) {
  const shadow=device.createTexture({size:[size,size,3],format:depthFormat,usage:usages()});
  const layers=[0,1,2].map(baseArrayLayer=>shadow.createView({dimension:'2d',baseArrayLayer,arrayLayerCount:1}));
  const sample=device.createSampler({minFilter:'linear',magFilter:'linear',compare:'less-equal'});
  let depth,light,snapshot,coverage,binding,opaque,probes=[];
  function release() {
    for(const t of [depth,light,snapshot,coverage]) t?.destroy();
    depth=null;
  }
  function fit(width,height) {
    if(depth?.width!==width || height!==depth?.height){
      release();
      const create=(format,flags=0)=>device.createTexture({size:[width,height],format,usage:usages()|flags});
      const multi=(format,usage)=>device.createTexture({size:[width,height],format,sampleCount:samples,usage});
      depth=multi(depthFormat,usages());
      light=create(hdr,samples===1?GPUTextureUsage.COPY_SRC:0);
      snapshot=create(hdr,samples===1?GPUTextureUsage.COPY_DST:0);
      if(samples>1) coverage=multi(hdr,GPUTextureUsage.RENDER_ATTACHMENT);
      binding=null;
    }
    const next=probe();
    if(!binding || next.some((map,i)=>map!==probes[i])){
      probes=next;
      const lighting=[shadow.createView(),sample,...probes,...volume];
      binding=bind(device,layout,[snapshot.createView(),...lighting]);
      // A resolve target cannot be present anywhere in the sampled group.
      if(coverage) opaque=bind(device,layout,[light.createView(),...lighting]);
    }
    return {binding,opaque,depth,light,snapshot,coverage,layers};
  }
  return {fit,release};
}

// A moved or animated light must never inherit a baked shadow.
const centres=FIXED_LIGHTS.map(p=>new THREE.Vector3(...p));
function frameState({sun,lamp,scene,office},words) {
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3();
  function source(light,index) {
    light.shadow.updateMatrices(light);
    const camera=light.shadow.camera;
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).toArray(words,32+16*index);
    const dir=point.subVectors(light.position,light.target.position).normalize();
    if(!index) dir.toArray(words,84);
    else {
      dir.negate().toArray(words,104+index*4);
      words[107+index*4]=Math.cos(light.angle);
      light.position.toArray(words,84+index*4);
    }
    words[87+index*4]=light.intensity;
  }
  return (camera,info,width,height)=>{
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).toArray(words);
    camera.matrixWorldInverse.toArray(words,16);
    camera.position.toArray(words,80);
    source(sun,0);
    source(lamp,1);
    source(info.ring,2);
    words.set([width,height,camera.projectionMatrix.elements[0],camera.projectionMatrix.elements[5]],96);
    words.set([info.time,info.sky+info.flash,info.dayFactor,info.twilight],100);
    sun.color.toArray(words,104);
    words[107]=info.aperture;
    words.fill(0,116);
    const corridor=office.hallwaySpot.intensity/HALL.nightIntensity;
    words.set(PANE.map(c=>c*corridor),180);
    let cursor=116;
    scene.traverseVisible(node=>{
      if(!node.isPointLight || node.intensity<=0 || cursor>=180) return;
      // The bounce volume carries the light of the corridor pane.
      if(node===info.fill || node===office.spillLight) return;
      point.setFromMatrixPosition(node.matrixWorld).toArray(words,cursor);
      words[cursor+3]=node.distance>0?1/(node.distance*node.distance):0;
      words[cursor+7]=1+centres.findIndex(p=>point.distanceToSquared(p)<1e-8);
      point.set(node.color.r,node.color.g,node.color.b).multiplyScalar(node.intensity).toArray(words,cursor+4);
      cursor+=8;
    });
  };
}

function drawShadows(encoder,programs,binding,rt,casters,words,cache) {
  let draws=0;
  for(let i=0;i<3;i++){
    if(words[87+i*4]<=.0001 || !cache.needsDraw(i,words)) continue;
    draws++;
    const pass=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
      view:rt.layers[i],depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
    pass.setPipeline(programs.casters[i]);
    pass.setBindGroup(0,binding);
    for(const item of casters) issue(pass,item);
    pass.end();
  }
  return draws;
}
// Draw consecutive items that share a pipeline without rebinding it.
function drawWith(pass,items,choose) {
  let current;
  for(const item of items) {
    const pipeline=choose(item);
    if(!pipeline) continue;
    if(pipeline!==current) pass.setPipeline(pipeline);
    current=pipeline;
    pass.setBindGroup(1,item.group);
    issue(pass,item);
  }
}
// Resolve the opaque surfaces in depth first. Each sample of the room is
// then shaded once, by the surface that ends up visible.
function layDepth(pass,programs,items) {
  drawWith(pass,items,({variant})=>variant && !variant.cutout && programs.depth[variant.cull]);
}
function shade(pass,programs,items) {
  drawWith(pass,items,item=>item.variant?programs.variant(item.variant):programs[item.pass]);
}
// Keep per-sample colour and depth across the refractive pass. Water
// reads the opaque resolve, then the camera gets the complete HDR resolve.
function drawSurfaces(encoder,programs,binding,rt,items,loadOp,lastPass) {
  const attachment={view:(rt.coverage??rt.light).createView(),loadOp,storeOp:'store'};
  if(rt.coverage) {
    attachment.resolveTarget=(lastPass?rt.light:rt.snapshot).createView();
    if(lastPass) attachment.storeOp='discard';
  }
  const pass=encoder.beginRenderPass({colorAttachments:[attachment],
    depthStencilAttachment:{view:rt.depth.createView(),depthClearValue:1,depthLoadOp:loadOp,depthStoreOp:'store'}});
  pass.setBindGroup(0,binding);
  pass.setBindGroup(2,!lastPass && rt.coverage ? rt.opaque : rt.binding);
  if(loadOp==='clear') layDepth(pass,programs,items);
  shade(pass,programs,items);
  pass.end();
}

export async function nativeRoom(device,format,options,stats) {
  const groups=layouts(device);
  // Full 4K would require another 348 MiB of MSAA attachments. Keep
  // edge reconstruction there and on low-memory handsets.
  const params=new URLSearchParams(location.search);
  const lowMemory=options.plan.mobile && navigator.deviceMemory<=4;
  const samples=stats.samples=options.plan.fixed || lowMemory || params.get('msaa')==='1' ? 1 : 4;
  const [visibility,pipelines,resolve,bounce]=await Promise.all([
    localReflections(device),
    programs(device,groups,samples,options.plan.mobile),nativeCamera(device,format,options,samples),bounceVolume(device,options),
  ]);
  const assets=materialList(device,groups.maps,stats,options.reflections);
  const {officeIBL:ibl,plan}=options;
  const probes=()=>[ibl?.iblDayTex,ibl?.iblNightTex,ibl?.iblGoldenTex].map(assets.view);
  const target=targets(device,groups.light,plan.shadowSize,probes,[...bounce.views,visibility],samples);
  const words=new Float32Array(184);
  const frame=frameState(options,words);
  const mirror=createMirror(device,groups,options,assets.buffers,words,stats);
  const uniform=device.createBuffer({size:words.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const binding=bind(device,groups.scene,[uniform,...assets.buffers].map(buffer=>({buffer})));
  const source=options.renderer.domElement;
  return ()=>{
    const surface=outputSurface(device,source,format);
    let pending=0,releaseTimer=0;
    function hide() {
      if(!stats.active) return;
      stats.active=false;
      surface.hide();
      // Don't continually reallocate the room's MSAA targets when
      // the camera rocks back and forth across the pot silhouette.
      releaseTimer=setTimeout(()=>{target.release();mirror.release();resolve.release();releaseTimer=0;},750);
    }
    function present(camera,native,info) {
      if(releaseTimer) {clearTimeout(releaseTimer);releaseTimer=0;}
      const [w,h]=roomOutput(source,native,device.limits.maxTextureDimension2D);
      const {width,height}=source;
      frame(camera,info,width,height);
      device.queue.writeBuffer(uniform,0,words);
      const rt=target.fit(width,height);
      const pane=mirror.prepare(camera,info);
      const {solid,glass,casters}=assets.list(options.scene,camera,info.backdrop,pane);
      const encoder=device.createCommandEncoder();
      bounce.update(encoder,info);
      stats.shadowPasses=drawShadows(encoder,pipelines,binding,rt,casters,words,assets.cache);
      mirror.draw(encoder,pipelines.mirror,rt.binding,pane);
      drawSurfaces(encoder,pipelines,binding,rt,solid,'clear',!glass.length);
      if(glass.length) {
        if(!rt.coverage) encoder.copyTextureToTexture({texture:rt.light},{texture:rt.snapshot},[width,height]);
        drawSurfaces(encoder,pipelines,binding,rt,glass,'load',true);
      }
      resolve(encoder,camera,info,rt.light,rt.depth,surface.view(w,h),w,h);
      device.queue.submit([encoder.finish()]);
      pending++;
      device.queue.onSubmittedWorkDone().then(()=>pending--,()=>pending--);
      stats.frames++;
      stats.active=true;
      stats.shading=[width,height];
      stats.output=[w,h];
      surface.show();
    }
    return {present,busy:()=>pending>=2,drain:()=>device.queue.onSubmittedWorkDone(),
      hide,
      dispose(){clearTimeout(releaseTimer);surface.dispose();target.release();mirror.release();resolve.release();device.destroy();}};
  };
}
