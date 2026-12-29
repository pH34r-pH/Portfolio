import { createMotion, shutterFraction } from './cameraTemporal.js';
import { motionBuffers, motionPipeline, motionWGSL, surfaceMotion } from './nativeMotion.js';
import { officeResolve } from './officeResolve.js';

// The HDR image is still a pinhole view here. Lens motion, distortion,
// adaptation and sensor noise are deliberately applied after reprojection.
export function trackNativeExposure() {
  const motion=createMotion();
  let previous,mode,time,age=0,sky,ring,inspect;
  function continuousLight(info,power) {
    return inspect===info.inspect && Math.abs(sky-info.sky)<.08 &&
      Math.abs(power-ring)<.4 && !info.backdrop && !(info.flash>.001);
  }
  return {
    motion,retention:0,shutter:0,
    reset(){previous=null;age=0;this.shutter=0;this.retention=0;},
    update(camera,light,info,feed,objects=false) {
      // Use the real time between exposures. The exposure meter clamps dt,
      // which would otherwise hide a long pause or a trip to inspection.
      const dt=(info.now-time)*.001;
      const samePoseSequence=motion.update(camera,light,dt);
      const power=info.ring?.intensity??0;
      const continuous=samePoseSequence && light===previous && mode===feed &&
        continuousLight(info,power);
      previous=light;
      time=info.now;
      mode=feed;
      inspect=info.inspect;
      sky=info.sky;
      ring=power;
      // A moving subject on a tripod should never blur the entire room.
      const moving=motion.speed>0 || motion.shifted;
      const active=(moving || objects) && continuous;
      age=active?Math.min(3,age+1):0;
      this.retention=age>0?Math.min(.62,1.-1./age):0;
      this.shutter=active && moving?shutterFraction(dt,feed===0):0;
      return active;
    },
  };
}

// Match the GL history budget. Above it (including native 4K) retain the
// current spatial reconstruction. A pair of RGBA16F images costs 16 B/px.
export function temporalBudget(mobile,memory) {
  if(!mobile) return 4194304;
  return memory<=4?1048576:2097152;
}

const historyBlend=/* wgsl */ `
fn brightest(rgb:vec3f)->f32 {return max(rgb.r,max(rgb.g,rgb.b));}
fn integrate(pixel:vec2i,c:vec3f,h:vec3f,weight:f32)->vec3f {
  let x=vec2i(1,0);
  let y=x.yx;
  let a=textureLoad(now,pixel+x,0).rgb;
  let b=textureLoad(now,pixel-x,0).rgb;
  let d=textureLoad(now,pixel+y,0).rgb;
  let e=textureLoad(now,pixel-y,0).rgb;
  let lo=min(c,min(min(a,b),min(d,e)));
  let hi=max(c,max(max(a,b),max(d,e)));
  // Do not feed moving glints or changes in illumination back into the
  // next frame. A clamp alone cannot reject a specular spike at an edge.
  let peak=max(brightest(h),brightest(c));
  let delta=brightest(abs(c-h))/(.008+peak);
  let agree=1.-smoothstep(.22,.78,delta);
  return mix(c,clamp(h,lo,hi),weight*agree);
}
`;

export function temporalShader(samples) {
  return /* wgsl */ `
struct History {
  previousClip:mat4x4f,
  range:vec4f, // near, far, retained camera and subject fractions
  lattice:vec4f, // source/output dimensions, projection shift in source pixels
  flags:vec4f, // upscaling, learned filter
}
@group(0) @binding(0) var<uniform> camera:History;
@group(0) @binding(1) var now:texture_2d<f32>;
@group(0) @binding(2) var zBuffer:${samples>1?'texture_depth_multisampled_2d':'texture_depth_2d'};
@group(0) @binding(3) var prior:texture_2d<f32>;
@group(0) @binding(4) var linearSample:sampler;
${officeResolve}
@vertex fn cover(@builtin(vertex_index) index:u32)->@builtin(position) vec4f {
  let xy=vec2f(f32(index & 1u),f32(index >> 1u));
  return vec4f(xy*4.-1.,0.,1.);
}
${historyBlend}
@fragment fn recover(@builtin(position) screen:vec4f)->@location(0) vec4f {
  let point=sourcePoint(screen.xy);
  let pixel=vec2i(point);
  let tap=textureLoad(now,pixel,0);
  let sample=vec4f(reconstruct(point,pixel,tap.rgb),tap.a);
  let size=vec2f(textureDimensions(now));
  // The room pass stores static coverage in alpha. A zero history depth
  // invalidates both the moving subject and the area it has just vacated.
  if(sample.a<.999 || any(min(point,size-point)<vec2f(1.))) {
    return vec4f(sample.rgb,0.);
  }
  let z=textureLoad(zBuffer,pixel,0);
  let metres=1./mix(1./camera.range.x,1./camera.range.y,z);
  if(metres>6. || metres<.09){return vec4f(sample.rgb,0.);}
  let current=vec4f(sample.rgb,metres);
  if(camera.range.z==0.){return current;}
  // Source matrices use Three's GL clip space. Undo gpuClip's [0,1]
  // remap, and invert the screen Y axis on both sides of the transform.
  let ndc=(2.*screen.xy/vec2f(textureDimensions(prior))-1.)*vec2f(1.,-1.);
  let old=camera.previousClip*vec4f(ndc,2.*z-1.,1.);
  if(old.w<=0.){return current;}
  let uv=.5+vec2f(.5,-.5)*old.xy/old.w;
  if(any(min(uv,1.-uv)*size<vec2f(1.))){return current;}
  let history=textureSampleLevel(prior,linearSample,uv,0.);
  let expected=old.w*metres;
  // An average depth can accidentally match across a newly revealed edge.
  if(camera.flags.x>0.){
    let depths=textureGather(3,prior,linearSample,uv);
    if(any(abs(depths-expected)>vec4f(.008+.018*expected))){return current;}
  }
  let error=abs(history.a-expected)/(.003+.009*expected);
  if(error>=1.){return current;}
  // Near the centre of a source texel this exposure resolves detail
  // directly. Between texels prefer a validated earlier phase. Preserve
  // the depth fade and the original native and moving-subject weights.
  let offset=point-vec2f(pixel)-.5;
  let travel=length(uv*vec2f(textureDimensions(prior))-screen.xy);
  let still=camera.flags.y*(1.-smoothstep(.08,.6,travel));
  let bias=.85+.21*still;
  let phase=select(1.,min(1.34+.06*still,bias+3.*dot(offset,offset)),camera.flags.x>0.);
  let weight=min(.82+.04*still,camera.range.z*phase)*(1.-smoothstep(.32,1.,error));
  return vec4f(integrate(pixel,sample.rgb,history.rgb,weight),metres);
}
const sampleOffset=vec2f(${samples>1?'-.125,-.375':'0.'});
${motionWGSL}
`;
}

function historyTargets(device,pipeline,replay) {
  const buffers=motionBuffers(device,replay);
  const usage=GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING;
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const uniform=device.createBuffer({size:112,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const words=new Float32Array(28);
  let input,depth,images=[],views,groups,inputs,write=0;
  function release() {
    buffers.release();
    for(const texture of images) texture.destroy();
    images=[];
    input=depth=groups=inputs=views=null;
  }
  function fit(light,z,size) {
    if(light===input && z===depth && images[0].width===size[0] && images[0].height===size[1]) return;
    release();
    input=light;
    depth=z;
    images=[0,1].map(()=>device.createTexture({format:'rgba16float',size,usage}));
    views=images.map(t=>t.createView());
    const base=[{buffer:uniform},light.createView(),z.createView()];
    const bind=program=>views.map(previous=>device.createBindGroup({
      layout:program.getBindGroupLayout(0),
      entries:[...base,previous,sampler].map((resource,binding)=>({binding,resource})),
    }));
    groups=bind(pipeline);
    inputs=bind(replay);
  }
  function render(encoder,camera,light,z,tracker,subjects,frame) {
    const up=frame?.active;
    const size=up?frame.output:[light.width,light.height];
    fit(light,z,size);
    tracker.motion.transform.toArray(words);
    words.set([camera.near,camera.far,(tracker.shutter||up)?tracker.retention:0,tracker.retention],16);
    words.set([light.width/size[0],light.height/size[1],...(frame?.shift??[0,0])],20);
    words.set([Number(!!up),Number(frame?.mode==='learned')],24);
    device.queue.writeBuffer(uniform,0,words);
    const pass=encoder.beginRenderPass({colorAttachments:[{view:views[write],loadOp:'clear',storeOp:'store'}]});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,groups[1-write]);
    pass.draw(3);
    buffers.draw(pass,inputs[1-write],subjects);
    pass.end();
    const image=images[write];
    write=1-write;
    return image;
  }
  return {render,release};
}

export async function nativeTemporal(device,samples,{plan,feed}) {
  const module=device.createShaderModule({code:temporalShader(samples),label:'Room reprojection'});
  const [pipeline,replay]=await Promise.all([device.createRenderPipelineAsync({layout:'auto',
    vertex:{module,entryPoint:'cover'},
    fragment:{module,entryPoint:'recover',targets:[{format:'rgba16float'}]}}),motionPipeline(device,module)]);
  const maxPixels=temporalBudget(plan.mobile,navigator.deviceMemory);
  const params=new URLSearchParams(location.search);
  const enabled=params.get('temporal')!=='0' && params.get('reconstruction')!=='spatial';
  const history=historyTargets(device,pipeline,replay);
  const surfaces=surfaceMotion();
  const tracker=trackNativeExposure();
  let draws=0,upscaling=false,lastMode,lastSize;
  function reset() {
    draws=0;
    upscaling=false;
    tracker.reset();
  }
  function release() {
    history.release();
    reset();
  }
  function bypass(light,frame) {
    if(!enabled || feed.mode===2 || light.width*light.height>maxPixels) return true;
    return frame?.cap || (frame && feed.mode===1 && frame.output[0]>light.width && !frame.active);
  }
  function prepare(frame) {
    const size=frame?.output;
    if(frame?.mode!==lastMode || size?.[0]!==lastSize?.[0] || size?.[1]!==lastSize?.[1]) release();
    lastSize=size;
    lastMode=frame?.mode;
    upscaling=!!frame?.active;
  }
  return {
    release,reset,
    get active(){return upscaling || tracker.shutter>0 || draws>0;},
    get shutter(){return tracker.shutter;},
    get transform(){return tracker.motion.transform;},
    get speed(){return tracker.motion.speed;},
    get draws(){return draws;},
    resolve(encoder,camera,info,light,depth,subjects=[],frame) {
      if(bypass(light,frame)) {
        release();
        return light;
      }
      prepare(frame);
      const moving=surfaces.update(camera,subjects);
      const active=tracker.update(camera,light,info,feed.mode,moving||upscaling);
      const image=active||upscaling?history.render(encoder,camera,light,depth,tracker,subjects,frame):light;
      draws=active?subjects.length:0;
      surfaces.save(subjects);
      return image;
    },
  };
}
