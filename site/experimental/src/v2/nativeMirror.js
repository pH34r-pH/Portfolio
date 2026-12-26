import * as THREE from 'three';
import { drawWith, layDepth } from './nativeGeometry.js';
import { mirrorCrop, coversPane, captureSchedule, windowFootprint } from './mirrorProjection.js';
import { drawMirrorOptics } from './nativeMirrorOptics.js';
import { rainMap } from './nativeRain.js';

// Clip the pane itself in homogeneous coordinates, including the near
// plane when walking along the window. A bounding sphere at this scale
// would keep the reflection running even with our back to the glass.
export function paneBounds(glass,vp) {
  const {width,height}=glass.geometry.parameters;
  const clip=vp.clone().multiply(glass.matrixWorld);
  let poly=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>
    new THREE.Vector4(x*width*.5,y*height*.5,0,1).applyMatrix4(clip));
  for(const axis of ['x','y','z']) {
    for(const side of [-1,1]){
      const next=[];
      let a=poly[poly.length-1],d=a.w+side*a[axis];
      for(const b of poly) {
        const e=b.w+side*b[axis];
        if((e<0)!==(d<0)) next.push(a.clone().lerp(b,d/(d-e)));
        if(e>=0) next.push(b);
        a=b;
        d=e;
      }
      if(!next.length) return null;
      poly=next;
    }
  }
  const box=new THREE.Box2();
  for(const p of poly) box.expandByPoint(new THREE.Vector2(.5+.5*p.x/p.w,.5-.5*p.y/p.w));
  return windowFootprint(box,poly,vp);
}

export function reflectedView(camera,z) {
  const flip=new THREE.Matrix4().makeScale(1,1,-1).setPosition(0,0,2*z);
  return camera.matrixWorldInverse.clone().multiply(flip);
}

function makeTarget(device,layout,w,h,rain) {
  const size=[w,h],usage=GPUTextureUsage.RENDER_ATTACHMENT;
  const color=device.createTexture({size,format:'rgba16float',usage:usage|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC});
  const depth=device.createTexture({size,format:'depth32float',usage});
  const view=color.createView(),sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  // This is a material map on the window alone. No sampler is consumed
  // on the other surfaces and the glass never samples its own render pass.
  const entries=[sampler,sampler,view,rain,...Array(5).fill(view)].map((resource,binding)=>({resource,binding}));
  return {color,w,h,group:device.createBindGroup({layout,entries}),pass:{label:'Reflected room',
    colorAttachments:[{view,loadOp:'clear',storeOp:'store'}],
    depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:1},
  },release(){color.destroy();depth.destroy();}};
}

function uniformCopy(device,groups,buffers,words) {
  const buffer=device.createBuffer({size:words.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const entries=[buffer,...buffers].map((buffer,binding)=>({binding,resource:{buffer}}));
  const binding=device.createBindGroup({layout:groups.scene,entries});
  const data=new Float32Array(words.length);
  return {binding,update(camera,z,projection,w,h) {
    data.set(words);
    const view=reflectedView(camera,z);
    const reflected=projection.clone().multiply(view);
    reflected.toArray(data);
    view.toArray(data,16);
    data[82]=2*z-camera.position.z;
    data[83]=z;
    data.set([w,h,projection.elements[0],projection.elements[5]],96);
    device.queue.writeBuffer(buffer,0,data);
    return reflected;
  }};
}

function drawMirror(encoder,programs,uniform,target,light,frame) {
  const pass=encoder.beginRenderPass(target.pass);
  pass.setScissorRect(...frame.rect);
  pass.setBindGroup(0,uniform.binding);
  pass.setBindGroup(2,light);
  layDepth(pass,programs,frame.items);
  drawWith(pass,frame.items,item=>item.variant?programs.variant(item.variant):programs.generic.none);
  pass.end();
}

function lightKey(words,uniforms) {
  return [84,85,86,87,91,95,101,102,103,180].map(i=>Math.round(words[i]*64)).join('/')+
    '/'+uniforms.uCameraShape.value;
}

function canReuse(frame,now,key,words,box,eye) {
  if(!frame?.ready || frame.key!==key || now<frame.time)return false;
  if(frame.width!==words[96] || frame.height!==words[97])return false;
  return now<frame.due-1 && coversPane(frame,box,eye);
}

function capture(camera,config,crop,uniform,target) {
  const {w,h,matrix,scale}=crop;
  const {z,width,height,plan}=config;
  const origin=camera.position.clone();
  const eye=origin.clone().setZ(2*z-origin.z);
  const projection=matrix.clone().multiply(camera.projectionMatrix);
  const reflected=uniform.update(camera,z,projection,w,h);
  const vp=projection.multiply(camera.matrixWorldInverse);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(reflected);
  // The true image lies behind the glass. Project its virtual position
  // through this exposure's cropped primary VP on intermediate frames.
  const previous=new Float32Array(24);
  vp.toArray(previous);
  const nominal=(plan.mobile?336:544)/Math.max(width,height);
  previous[17]=nominal*width/(w*matrix.elements[0]);
  previous[18]=nominal*height/(h*matrix.elements[5]);
  return {...config,w,h,scale,vp,previous,origin,eye,frustum,capture:true,items:[],glass:[],
    group:target.group,rect:[0,0,w,h]};
}

// The main eye runs independently. A lighting change, unsafe camera
// displacement or uncovered border can always demand a new exposure.
export function createMirror(device,groups,options,buffers,words,stats) {
  const {windowGlass:glass,windowGlassUniforms:uniforms,bonsai:proxy}=options.office;
  const uniform=uniformCopy(device,groups,buffers,words);
  const vp=new THREE.Matrix4(),plan=options.plan,cadence=captureSchedule(plan);
  const tripod=options.scene.getObjectByName('physical-camera-tripod');
  let target,frame,water;
  stats.mirrorFrames=stats.mirrorReuses=0;
  function prepare(camera,info) {
    stats.mirrorDraws=0;
    const {now,time,detail=1}=info;
    const {hz,period}=cadence(now);
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const z=glass.position.z;
    const box=glass.visible && camera.position.z>z && paneBounds(glass,vp);
    if(!box){frame=null;return null;}
    if(!water)water=rainMap(device);
    water.update(time,uniforms);
    const width=words[96],height=words[97],key=lightKey(words,uniforms);
    if(canReuse(frame,now,key,words,box,camera.position)){
      frame.capture=false;
      frame.previous[16]=Number(camera.position.distanceToSquared(frame.origin)>1e-12);
      stats.mirrorReuses++;
      return frame;
    }
    const crop=mirrorCrop(box,width,height,plan,detail,target);
    const {w,h}=crop;
    if(target?.w!==w || target.h!==h){
      target?.release();
      target=makeTarget(device,groups.maps,w,h,water.view);
    }
    // Preserve the clock phase across uneven display intervals.
    const due=frame?.ready && Math.abs(now-frame.due)<period*.4 ? frame.due+period : now+period;
    frame=capture(camera,{z,width,height,key,time:now,due,plan,proxy,tripod},crop,uniform,target);
    stats.mirrorSize=[w,h];
    stats.mirrorHz=hz;
    return frame;
  }
  function draw(encoder,pipelines,rt,view) {
    if(!view?.capture)return;
    drawMirror(encoder,pipelines.mirror,uniform,target,rt.binding,view);
    target.snapshot=rt.snapshot;
    drawMirrorOptics(encoder,pipelines.reflected,uniform.binding,target,rt.binding,view);
    target.snapshot=null;
    view.ready=true;
    stats.mirrorFrames++;
    stats.mirrorDraws=view.items.length+view.glass.length;
    stats.mirrorGlass=view.glass.length;
    view.items.length=view.glass.length=0;
  }
  return {prepare,draw,release(){
    target?.release();
    water?.release();
    target=null;
    water=null;
    frame=null;
  }};
}
