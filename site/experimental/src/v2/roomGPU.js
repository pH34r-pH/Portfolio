// Native WebGPU owns the full room. The original hybrid path remains
// selectable for visual comparisons. On loss, return to the GL canvas.
import { gpuView } from './gpuDevice.js';
import * as THREE from 'three';
import { roomRadiance } from './roomRadiance.js';

export function roomOutput(source, native, limit) {
  const w=Math.max(source.width,native.width), h=Math.max(source.height,native.height);
  const scale=Math.min(1,limit/w,limit/h);
  return [Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale))];
}

// Optional paired profiles for benchmarking 4K reconstruction. The
// production adaptive budget can lower the same ratio on its own.
export function shadingScale(search) {
  const scale=Number(new URLSearchParams(search).get('shading'));
  return scale>=.5 && scale<=1 ? scale : 1;
}

function frameUniforms({post,feed,sun,lamp,plan},stats) {
  const words=new Float32Array(24);
  const direction=new THREE.Vector3();
  const u=post.uniforms;
  return (camera,source,w,h)=>{
    words.set([w,h,1/w,1/h,source.width,source.height,camera.near,camera.far]);
    words.set([u.uBarrel.value,post.displayShift.x,-post.displayShift.y,Number(feed.mode===2)],8);
    const matrix=camera.projectionMatrix.elements;
    const residual=u.uResidualAo.value;
    words.set([.5*w*matrix[0],.5*h*matrix[5],feed.mode===2?residual:0,Number(plan.mobile)],12);
    direction.subVectors(sun.position,sun.target.position).transformDirection(camera.matrixWorldInverse).toArray(words,16);
    words[19]=sun.intensity;
    direction.copy(lamp.position).applyMatrix4(camera.matrixWorldInverse).toArray(words,20);
    words[23]=lamp.intensity;
    stats.shading=[source.width,source.height];
    stats.output=[w,h];
    return words;
  };
}

function bindings(device,pipeline,uniforms) {
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  let light,previous,group;
  return {
    update(source,depth) {
      if(light?.width!==source.width || light.height!==source.height) {
        light?.destroy();
        const {COPY_DST,RENDER_ATTACHMENT,TEXTURE_BINDING}=GPUTextureUsage;
        light=device.createTexture({size:[source.width,source.height],format:'rgba8unorm',
          usage:COPY_DST|RENDER_ATTACHMENT|TEXTURE_BINDING});
        group=null;
      }
      // Consume the GL canvas during the same animation callback, before
      // its non-preserved back buffer can be discarded by the compositor.
      device.queue.copyExternalImageToTexture({source},{texture:light},[source.width,source.height]);
      if(!group || previous!==depth) {
        previous=depth;
        const entries=[{buffer:uniforms},light.createView(),depth,sampler].map((resource,binding)=>({resource,binding}));
        group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
      }
      return group;
    },
    dispose(){light?.destroy(); light=null;group=null;previous=null;},
  };
}

export function outputSurface(device,source,format) {
  const canvas=document.createElement('canvas');
  canvas.id='room-gpu';
  canvas.setAttribute('aria-hidden','true');
  canvas.hidden=true;
  const context=canvas.getContext('webgpu');
  if(!context) throw new Error('No WebGPU presentation context');
  source.after(canvas);
  return {
    view(w,h) {
      if(canvas.width!==w || canvas.height!==h || canvas.hidden) {
        canvas.width=w;
        canvas.height=h;
        context.configure({device,format,alphaMode:'opaque'});
      }
      return context.getCurrentTexture().createView();
    },
    show(){canvas.hidden=false;},
    hide(){
      if(canvas.hidden) return;
      canvas.hidden=true;
      context.unconfigure();
    },
    dispose(){this.hide();canvas.remove();},
  };
}

function presenter(device,pipeline,visibility,format,options,stats) {
  const source=options.renderer.domElement;
  const surface=outputSurface(device,source,format);
  const frame=frameUniforms(options,stats);
  const cache=roomRadiance(options,stats);
  const uniforms=device.createBuffer({size:96,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const inputs=bindings(device,pipeline,uniforms);
  let pending=0;
  function present(camera,native) {
    const [w,h]=roomOutput(source,native,device.limits.maxTextureDimension2D);
    const encoder=device.createCommandEncoder();
    const depth=visibility.render(encoder,camera,w,h);
    const group=inputs.update(source,depth);
    device.queue.writeBuffer(uniforms,0,frame(camera,source,w,h));
    const view=surface.view(w,h);
    const pass=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    visibility.submitted();
    pending++;
    device.queue.onSubmittedWorkDone().then(()=>pending--,()=>pending--);
    stats.frames++;
    stats.active=true;
    surface.show();
  }
  function hide() {
    if(!stats.active) return;
    stats.active=false;
    surface.hide();
    cache.release();
    visibility.release?.();
    inputs.dispose();
  }
  return {
    present,hide,
    capture:(camera,state,fn)=>cache.capture(camera,state,()=>visibility.withCulling(camera,fn)),
    busy:()=>pending>=2,
    async drain(){await device.queue.onSubmittedWorkDone();await visibility.drain();},
    dispose(){cache.dispose();surface.dispose();inputs.dispose();visibility.dispose();device.destroy();},
  };
}

async function start(options,stats,failed) {
  return gpuView(async(device,format)=>{
    const [{roomResolve},{createRoomVisibility}]=await Promise.all([import('./roomResolve.js'),import('./roomVisibility.js')]);
    const module=device.createShaderModule({code:roomResolve});
    const pipeline=await device.createRenderPipelineAsync({
      layout:'auto',vertex:{module,entryPoint:'cover'},fragment:{module,entryPoint:'display',targets:[{format}]},
    });
    const visibility=await createRoomVisibility(device,options.roots,stats,{
      renderer:options.renderer,mobile:options.plan.mobile,
    });
    return ()=>presenter(device,pipeline,visibility,format,options,stats);
  },failed);
}

export function createRoomGPU(options) {
  const {renderer,feed,post}=options;
  const stats={backend:'webgl',active:false,frames:0};
  const native={width:0,height:0};
  const scale=shadingScale(location.search);
  let view;
  function failed(error) {
    console.warn('Keeping WebGL room after WebGPU error',error);
    stats.backend='webgl';
    stats.shadingBackend='webgl';
    stats.active=false;
    view?.dispose();
    view=null;
  }
  const selection=new URLSearchParams(location.search).get('renderer');
  async function initialize() {
    if(!navigator.gpu || selection==='webgl') return;
    const hybrid=selection==='hybrid';
    if(hybrid) view=await start(options,stats,failed);
    else {
      const {nativeRoom}=await import('./nativeRoom.js');
      view=await gpuView((device,format)=>{
        const {vendor,architecture}=device.adapterInfo??{};
        stats.adapter={vendor,architecture};
        return nativeRoom(device,format,options,stats);
      },failed);
    }
    if(view){
      stats.backend='webgpu';
      stats.shadingBackend=hybrid?'webgl':'webgpu';
    }
  }
  function draw(camera,info) {
    try {
      view.present(camera,native,info);
      feed.nativeExposure(info);
    } catch(error) {failed(error);}
  }
  const ready=initialize().catch(failed);
  function display(camera,info) {
    if(!view) return feed.display(renderer,info);
    const clean=post.uniforms.uClean;
    const old=clean.value;
    if(feed.mode===2) clean.value=2;
    let due;
    try {due=feed.display(renderer,info);}
    finally {clean.value=old;}
    if(!due && stats.active) return;
    try {view.present(camera,native);}
    catch(error) {
      failed(error);
      // Repaint this exposure immediately if the bridge had encoded it.
      if(feed.mode===2) {
        renderer.setRenderTarget(null);
        renderer.render(post.postScene,post.postCam);
      }
    }
  }
  return {
    stats,display,ready,draw,allowed:selection!=='webgl',
    get native(){return !!view && stats.shadingBackend==='webgpu';},
    get scale(){return view?scale:1;},
    size(width,height){native.width=width; native.height=height;},
    hide:()=>view?.hide(),
    busy:()=>stats.active && view?.busy(),
    capture:(camera,state,fn)=>view?view.capture(camera,state,fn):fn(),
    drain:()=>view?.drain(),
  };
}
