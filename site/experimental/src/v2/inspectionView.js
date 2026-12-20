import * as THREE from 'three';
import { yaw } from './domotoStudy.js';
import { createInspectionPass } from './inspectionPass.js';

// A conservative cylinder wholly inside the solid part of the glazed
// pot. Its perspective silhouette is convex. Proving that each corner
// ray intersects it proves the entire rectangle has a foreground hit.
const local=new THREE.Matrix4().makeRotationY(yaw).setPosition(-1.32,0,-.78).invert();
const eye=new THREE.Vector3(), ray=new THREE.Vector3();
export function insidePot(camera) {
  if (camera.fov>13) return false;
  eye.copy(camera.position).applyMatrix4(local);
  if(eye.y<.36) return false;
  for(const x of [-1,1]) {
    for(const y of [-1,1]) {
      ray.set(x,y,0).unproject(camera).applyMatrix4(local).sub(eye);
      if (ray.y>=0) return false;
      const u=eye.x/.161, v=eye.z/.111;
      const dx=ray.x/.161, dz=ray.z/.111;
      const t=THREE.MathUtils.clamp(-(u*dx+v*dz)/(dx*dx+dz*dz||1),(.344-eye.y)/ray.y,(.307-eye.y)/ray.y);
      if ((u+t*dx)**2+(v+t*dz)**2>1) return false;
    }
  }
  return true;
}

function presentation(device,pass,format,stats,failed) {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.id='inspection-view';
  canvas.hidden=true;
  const context=canvas.getContext('webgpu');
  if(!context) throw new Error('No GPU canvas');
  document.getElementById('sanctuary-canvas').after(canvas);
  let outstanding=0;
  function hide() {
    if(canvas.hidden) return;
    canvas.hidden=true;
    context.unconfigure();
    pass.release();
    Object.assign(stats,{active:false,samples:0,finest:-1,fineTiles:0,stepMm:null});
  }
  function present(camera,width,height) {
    if(!insidePot(camera)) {hide();return false;}
    if(canvas.hidden || canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
      context.configure({device,format,alphaMode:'opaque'});
    } else if(outstanding>=2) return 'busy';
    pass.render(camera,context,width,height);
    outstanding++;
    device.queue.onSubmittedWorkDone().then(()=>{outstanding--;},failed);
    canvas.hidden=false;
    stats.active=true;
    stats.frames++;
    return true;
  }
  return {present,hide,drain:()=>device.queue.onSubmittedWorkDone(),dispose(){
    hide();canvas.remove();device.destroy();
  }};
}

export async function createInspection(base,options,failed) {
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  if(!adapter || adapter.info?.isFallbackAdapter) return null;
  const device=await adapter.requestDevice();
  try {
    const format=navigator.gpu.getPreferredCanvasFormat();
    device.pushErrorScope('validation');
    const pass=await createInspectionPass(device,base,{...options,format});
    const error=await device.popErrorScope();
    if(error) throw error;
    const view=presentation(device,pass,format,options.stats,failed);
    device.lost.then(info=>{if(info.reason!=='destroyed') failed(info);});
    device.addEventListener('uncapturederror',e=>failed(e.error));
    return view;
  } catch(error) {
    device.destroy();
    throw error;
  }
}
