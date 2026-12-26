import * as THREE from 'three';
import { issue } from './nativeGeometry.js';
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
  return box;
}

export function reflectedView(camera,z) {
  const flip=new THREE.Matrix4().makeScale(1,1,-1).setPosition(0,0,2*z);
  return camera.matrixWorldInverse.clone().multiply(flip);
}

function makeTarget(device,layout,w,h,rain) {
  const size=[w,h],usage=GPUTextureUsage.RENDER_ATTACHMENT;
  const color=device.createTexture({size,format:'rgba16float',usage:usage|GPUTextureUsage.TEXTURE_BINDING});
  const depth=device.createTexture({size,format:'depth32float',usage});
  const view=color.createView(),sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  // This is a material map on the window alone. No sampler is consumed
  // on the other surfaces and the glass never samples its own render pass.
  const entries=[sampler,sampler,view,rain,...Array(5).fill(view)].map((resource,binding)=>({resource,binding}));
  return {w,h,group:device.createBindGroup({layout,entries}),pass:{
    colorAttachments:[{view,loadOp:'clear',storeOp:'store'}],
    depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthStoreOp:'discard',depthClearValue:1},
  },release(){color.destroy();depth.destroy();}};
}

function scissor(box,w,h) {
  // Leave a narrow overscan for the second surface reflection.
  const x=Math.max(0,Math.floor(w*box.min.x)-6),y=Math.max(0,Math.floor(h*box.min.y)-6);
  return [x,y,Math.min(w,Math.ceil(w*box.max.x)+6)-x,Math.min(h,Math.ceil(h*box.max.y)+6)-y];
}

function reflectedFrustum(reflected,rect,w,h) {
  const [x,y,dx,dy]=rect;
  const crop=new THREE.Matrix4().makeScale(w/dx,h/dy,1)
    .setPosition((w-2*x-dx)/dx,(2*y+dy-h)/dy,0);
  return new THREE.Frustum().setFromProjectionMatrix(crop.multiply(reflected));
}

function uniformCopy(device,groups,buffers,words) {
  const buffer=device.createBuffer({size:words.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const entries=[buffer,...buffers].map((buffer,binding)=>({binding,resource:{buffer}}));
  const binding=device.createBindGroup({layout:groups.scene,entries});
  return {binding,update(camera,z,w,h) {
    const data=words.slice();
    const view=reflectedView(camera,z);
    const reflected=camera.projectionMatrix.clone().multiply(view);
    reflected.toArray(data);
    view.toArray(data,16);
    data[82]=2*z-camera.position.z;
    data[83]=z;
    data.set([w,h],96);
    device.queue.writeBuffer(buffer,0,data);
    return reflected;
  }};
}

function drawMirror(encoder,pipeline,uniform,target,light,frame) {
  const pass=encoder.beginRenderPass(target.pass);
  pass.setScissorRect(...frame.rect);
  pass.setBindGroup(0,uniform.binding);
  pass.setBindGroup(2,light);
  pass.setPipeline(pipeline);
  for(const item of frame.items) {
    pass.setBindGroup(1,item.group);
    issue(pass,item);
  }
  pass.end();
}

// Offscreen surfaces use the same placement buffers, lighting and shadow
// maps as the primary eye. Only color + distance are retained for glazing.
export function createMirror(device,groups,options,buffers,words,stats) {
  const glass=options.office.windowGlass;
  const uniforms=options.office.windowGlassUniforms;
  const uniform=uniformCopy(device,groups,buffers,words);
  const maxSide=options.plan.mobile?336:544;
  const vp=new THREE.Matrix4(),saved=new THREE.Matrix4();
  const tripod=options.scene.getObjectByName('physical-camera-tripod');
  let target,frame,key,water,last=-Infinity;
  stats.mirrorFrames=0;
  function updateWater(time) {
    if(!water) water=rainMap(device);
    water.update(time,uniforms);
  }
  function prepare(camera,info) {
    stats.mirrorDraws=0;
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const box=glass.visible && camera.position.z>glass.position.z && paneBounds(glass,vp);
    if(!box) {key=null;return null;}
    updateWater(info.time);
    const aspect=camera.aspect;
    const w=Math.max(1,Math.round(maxSide*Math.min(aspect,1)));
    const h=Math.max(1,Math.round(maxSide*Math.min(1/aspect,1)));
    const lightKey=[84,85,86,87,91,95,101,102,103,180].map(i=>Math.round(words[i]*64)).join('/')+
      '/'+uniforms.uCameraShape.value;
    const motion=vp.elements.some((n,i)=>Math.abs(n-saved.elements[i])>.0007);
    // Retain the same eye for tiny subpixel shifts. Refresh moving contents
    // even at a stationary camera, without redrawing the room for each bead.
    if(frame?.ready && target.w===w && target.h===h && !motion && key===lightKey && info.now-last<90) {
      frame.capture=false;
      return frame;
    }
    if(target?.w!==w || target.h!==h){
      target?.release();
      target=makeTarget(device,groups.maps,w,h,water.view);
    }
    saved.copy(vp);
    key=lightKey;
    last=info.now;
    const rect=scissor(box,w,h);
    const reflected=uniform.update(camera,glass.position.z,w,h);
    const frustum=reflectedFrustum(reflected,rect,w,h);
    frame={capture:true,items:[],group:target.group,rect,previous:saved.elements,tripod,frustum};
    return frame;
  }
  function draw(encoder,pipeline,light,view) {
    if(!view?.capture) return;
    drawMirror(encoder,pipeline,uniform,target,light,view);
    view.ready=true;
    stats.mirrorFrames++;
    stats.mirrorDraws=view.items.length;
    view.items.length=0;
  }
  return {prepare,draw,release(){
    target?.release();
    water?.release();
    target=null;
    water=null;
    frame=null;
  }};
}
