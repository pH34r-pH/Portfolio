import * as THREE from 'three';
import { cameraResolve } from './roomResolve.js';
import { createExposureAdapter, createWhiteBalanceAdapter, EXPOSURE } from './cameraExposure.js';
import { METER_LAW, meterReadings } from './cameraMeter.js';
import { scatterFraction } from './cameraOptics.js';
import { isoShot, isoRead, pixelStreamWGSL } from './cameraSensor.js';
import { localTone, toneStrength, toneWGSL } from './nativeTone.js';
import { nativeTemporal } from './nativeTemporal.js';
import { nativeScatter, scatterWGSL } from './nativeScatter.js';
import { lensWGSL } from './nativeLens.js';
import { profiles, rasterSize } from './cameraFeed.js';
import { createReconstruction } from './reconstructionPolicy.js';

const fields = `
  stops:vec4f,   // automatic gain, profile gain, full well and its display white
  balance:vec4f, // RGB white point and vignette
  lensPSF:vec4f, // blur, corner falloff, lateral colour and sharpen
  focus:vec4f,   // diopters, aperture, defocus, scatter
  noise:vec4f,   // shot, read, seed, Live
  display:vec4f, // swapchain dimensions, anamorphic streak and motion
  tone:vec4f,    // local exposure, shutter fraction, depth lattice offset
  previousClip:mat4x4f,
`;
const sensorShader = /* wgsl */ `
const luma = vec3f(.2126,.7152,.0722);
${toneWGSL}
@group(1) @binding(0) var<storage,read_write> samples: array<u32,256>;

// Same sparse measurement and byte layout consumed by cameraMeter.js.
// Only the readings cross the device boundary, never the colour image.
fn logLevel(uv: vec2f) -> f32 {
  let rgb=textureSampleLevel(light,linearSample,uv,0.).rgb;
  return clamp(log2(max(dot(rgb,luma),.002)),-8.,3.);
}
@compute @workgroup_size(8,8)
fn meter(@builtin(global_invocation_id) loc:vec3u) {
  let uv=(vec2f(loc.xy)+.5)/16.;
  let a=vec2f(.28,.14)/16.;
  let b=vec2f(a.y,-a.x);
  let ev=.25*(logLevel(uv+a)+logLevel(uv-a)+logLevel(uv+b)+logLevel(uv-b));
  let rgb=max(vec3f(0.),textureSampleLevel(light,linearSample,uv,0.).rgb);
  var bias=.5+.25*log2((rgb.rb+.0001)/(rgb.g+.0001));
  if(ev< -6.6 || ev>1.1 || any(abs(bias-.5)>vec2f(.27))){bias=vec2f(0.);}
  let power=1./metres(uv*f.output.xy);
  samples[loc.y*16u+loc.x]=pack4x8unorm(vec4f((ev+8.)/11.,sqrt(min(1.,power*.25)),bias));
}

fn agx(col:vec3f)->vec3f {
  let into=mat3x3f(vec3f(.84247906,.04232824,.04237565),
    vec3f(.07843360,.87846864,.07843360),vec3f(.07922375,.07916613,.87914297));
  let rgb=into*max(col,vec3f(1e-6));
  return film((log2(rgb)+12.47393)/16.499999,1.);
}
fn response(charge:vec3f)->vec3f {
  let x=max(charge,vec3f(0.))/f.stops.z;
  let well=f.stops.z*x*pow(1.+pow(x,vec3f(6.)),vec3f(-1./6.));
  let tone=agx(well);
  let y=dot(luma,tone);
  let gain=1.+(1./f.stops.w-1.)*smoothstep(.35,f.stops.w,y);
  let color=mix(vec3f(y),tone,mix(1.12,1.05,f.noise.w));
  return pow(max(color*gain,vec3f(0.)),vec3f(mix(1.08,1.05,f.noise.w)));
}
${pixelStreamWGSL}
fn sense(raw:vec3f,p:vec2f)->vec3f {
  let gain=1.+.006*(hash44(vec4f(p*.731,3.7,9.1)).x-.5);
  let col=hash44(vec4f(p.x,11.3,5.9,1.7)).x-.5;
  let charge=raw*gain+col*.45*sqrt(f.noise.y);
  let u=hash44(vec4f(p,f.noise.z,.37));
  let radius=sqrt(-2.*log(max(u.xz,vec2f(.00001))));
  let theta=u.yw*6.283185;
  let g=radius.xxyy*vec4f(cos(theta.x),sin(theta.x),cos(theta.y),sin(theta.y));
  let sigma=sqrt(max(charge,vec3f(0.))*f.noise.x+f.noise.y);
  return charge+sigma*(.824621*g.xyz+.565685*g.w);
}

${lensWGSL}

@group(2) @binding(1) var spread:texture_2d<f32>;
${scatterWGSL}
// Integrate the camera's motion over this exposure only. No shutter blur
// enters the history. Depth rejection keeps near objects out of the skyline.
fn shutter(rgb:vec3f,p:vec2f,z:f32,radius:f32)->vec3f {
  let ndc=(2.*p*f.output.zw-1.)*vec2f(1.,-1.);
  let near=f.source.z;
  let far=f.source.w;
  let depthNdc=(far+near-2.*near*far/z)/(far-near);
  let old=f.previousClip*vec4f(ndc,depthNdc,1.);
  if(old.w<=0.){return rgb;}
  let travel=(f.output.xy*(.5+vec2f(.5,-.5)*old.xy/old.w)-p)*f.tone.y;
  let distance=length(travel);
  if(distance<.45){return rgb;}
  let span=travel*min(1.,9./distance);
  let taps=select(6,4,f.focal.w>.5);
  var sum=rgb;
  var weight=1.;
  for(var i=0;i<taps;i++){
    let at=p+span*((f32(i)+.5)/f32(taps)-.5);
    let w=1.-smoothstep(.018,.08,abs(metres(at)-z)/max(.15,z));
    sum+=w*read(at);
    weight+=w;
  }
  return mix(rgb,sum/weight,smoothstep(.45,1.7,distance)/(1.+radius*radius*.45));
}
fn photograph(p:vec2f,xy:vec2f,z:f32,base:vec3f,visibility:f32)->vec3f {
  let q=p*f.output.zw-.5;
  let r2=dot(q,q);
  let d=1.7*f.lensPSF.x*(1.+f.lensPSF.y*smoothstep(.055,.48,r2));
  let x=vec2f(d,0.);
  let y=x.yx;
  let axis=read(p-x)+read(p+x)+read(p-y)+read(p+y);
  var ring=.25*axis;
  var rgb=.308*base+.173*axis;
  if(f.focal.w<.5){
    let corner=read(p+x+y)+read(p-x+y)+read(p+x-y)+read(p-x-y);
    ring=.125*(axis+corner);
    rgb=.42772*base+.11314*axis+.02993*corner;
  }
  let ca=f.lensPSF.z*pow(sqrt(2.*r2),2.5);
  if(ca>.03){
    let off=q*(ca/max(.0001,length(q)));
    rgb+=.65*vec3f(read(p+off).r-base.r,0.,read(p-off).b-base.b);
  }
  let radius=blurRadius(z);
  let lens=defocus(rgb,p,z,radius);
  rgb=lens.rgb;
  ring=mix(ring,rgb,lens.a);
  if(f.tone.y>0.){rgb=shutter(rgb,p,z,radius);ring=rgb;}
  // Meter the integrated light so local contrast cannot draw the pinhole
  // silhouette back over an out-of-focus edge.
  let ao=visibility*localExposure(p,rgb);
  rgb=scattered(p*f.output.zw,ao*rgb);
  let gain=clamp(1.-r2*f.balance.w,.52,1.)*f.stops.x*f.stops.y;
  let charge=rgb*gain;
  let shown=response(sense(charge,xy)*f.balance.rgb);
  let band=shown-response(ring*ao*gain*f.balance.rgb);
  let acuity=smoothstep(.006,.076,dot(luma,charge));
  let a=abs(band);
  let edge=max(a.r,max(a.g,a.b))/max(.02,dot(shown,luma));
  let soften=(1.-smoothstep(.1,.45,edge))*(1.-acuity);
  let sharp=shown+clamp(band,-.32*shown,.32*shown)*(f.lensPSF.w*.45*acuity-.66*soften);
  let h=hash44(vec4f(xy,f.noise.z+.5,2.1));
  return saturate(sharp+(h.x+h.y-1.)/255.);
}

// MSAA covers silhouettes. Interpolate along a high-contrast edge to
// integrate subpixel specular streaks and shader-drawn details as well.
// Bound each tap by its perceptual brightness to avoid HDR light leaks.
fn compact(c:vec3f)->vec4f {
  let w=1./(1.+dot(c,luma)*f.stops.x);
  return vec4f(c*w,w);
}
fn edgeColor(p:vec2f,base:vec3f)->vec3f {
  let pixel=max(vec2f(1.),f.output.xy/f.source.xy);
  let o=pixel*vec2f(.75,-.75);
  let a=compact(read(p+o.yy));
  let b=compact(read(p+o.xy));
  let c=compact(read(p+o.yx));
  let d=compact(read(p+o.xx));
  let mid=compact(base);
  let hi=max(max(a.w,b.w),max(c.w,d.w));
  let lo=min(min(a.w,b.w),min(c.w,d.w));
  let contrast=max(hi,mid.w)-min(lo,mid.w);
  if(contrast < .034){return base;}
  // Rotate the gradient by 90 degrees in screen coordinates.
  let tangent=vec2f(a.w+b.w-c.w-d.w,b.w+d.w-a.w-c.w);
  let length2=dot(tangent,tangent);
  let dir=pixel*tangent*inverseSqrt(max(.00001,length2));
  let along=.5*(compact(read(p-dir*.95))+compact(read(p+dir*.95)));
  let near=.5*(compact(read(p-dir*.39))+compact(read(p+dir*.39)));
  let weight=smoothstep(.035,.15,contrast);
  let edge=mix(mid,.44*along+.56*near,.86*weight);
  // Small bright points with no preferred direction have no reliable
  // tangent. Give their immediate neighbours a fraction of the footprint.
  let peak=mix(mid,(a+b+c+d)*.25,.32*weight);
  let result=mix(peak,edge,smoothstep(.0002,.008,length2));
  return result.rgb/max(result.w,.0001);
}

@fragment fn expose(@builtin(position) pixel:vec4f)->@location(0) vec4f {
  let p=sensor(pixel.xy);
  let z=metres(p);
  let color=edgeColor(p,resolve(p,p,z));
  let gain=shading(p,z);
  if(f.lens.w>.5){return vec4f(agx(color*gain*localExposure(p,color)*f.stops.x),1.);}
  return vec4f(photograph(p,pixel.xy,z,color,gain),1.);
}

// The physical sensor is capped independently of the swapchain. Sample
// chroma at the centres of 2x2 cells and retain full-rate luma detail.
@fragment fn present(@builtin(position) pixel:vec4f)->@location(0) vec4f {
  let p=pixel.xy*f.output.xy/f.display.xy;
  let rgb=read(p);
  if(f.noise.w<.5){return vec4f(rgb,1.);}
  let y=dot(luma,rgb);
  let dx=vec2f(1.,0.);
  let avg=.25*(read(p+dx)+read(p-dx)+read(p+dx.yx)+read(p-dx.yx));
  let residual=y-dot(luma,avg);
  let stepY=(1.15+2.35*f.display.w)/255.;
  let level=floor(abs(residual)/stepY+.28);
  let smoothY=sign(residual)*max(0.,level)*stepY*(.94-.26*f.display.w);
  let outY=mix(dot(luma,avg)+smoothY,y+.085*residual,smoothstep(.016,.112,abs(residual)));
  let chroma=read(2.*floor(.5*p)+1.);
  return vec4f(saturate(chroma-dot(luma,chroma)+outY),1.);
}
`;

// A tripod can hold the shutter open longer. Inspecting a subject in near
// darkness, such as the bonsai at night, earns up to 0.7 stops. A subject the
// lamp reaches meters above the limit and keeps its exposure.
export function inspectionGain(subject) {
  return Math.min(.7,Math.max(0,.8*(METER_LAW.target-3-subject)));
}

function createMeter(device, pipeline, uniforms) {
  const exposure=createExposureAdapter({max:EXPOSURE.max+.7}),whiteBalance=createWhiteBalanceAdapter();
  const result=device.createBuffer({size:1024,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const buffer=device.createBuffer({size:1024,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const output=device.createBindGroup({layout:pipeline.getBindGroupLayout(1),
    entries:[{binding:0,resource:{buffer:result}}]});
  let ready=0, pending=false, last=0;
  let aim={ev:0,red:1,blue:1,confidence:0,iso:.36,depth:1.9,subject:METER_LAW.target};
  function sample(encoder,group,info) {
    if(pending || info.now<ready) return;
    pending=true;
    ready=info.now+150;
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.setBindGroup(1,output);
    pass.dispatchWorkgroups(2,2);
    pass.end();
    encoder.copyBufferToBuffer(result,0,buffer,0,1024);
    // The caller finishes and submits this encoder synchronously.
    queueMicrotask(async()=>{
      try {
        await buffer.mapAsync(GPUMapMode.READ);
        aim=meterReadings(new Uint8Array(buffer.getMappedRange()),info.inspect?info.focus:0);
      } catch {
        ready=info.now+5000;
      } finally {
        if(buffer.mapState==='mapped') buffer.unmap();
        pending=false;
      }
    });
  }
  return (encoder,group,info)=>{
    sample(encoder,group,info);
    const dt=Math.max(0,Math.min(.05,(info.now-last)*.001));
    last=info.now;
    const white=whiteBalance.update(aim,dt);
    uniforms.uBalance.value.set(white.red,white.blue);
    const longer=info.inspect?inspectionGain(aim.subject):0;
    uniforms.uAutoExposure.value=2**exposure.update(aim.ev+longer,dt);
    const damp=(key,value,speed)=>{uniforms[key].value=THREE.MathUtils.damp(uniforms[key].value,value,speed,dt);};
    damp('uIsoNoise',aim.iso,2);
    const locked=info.focus>0;
    const focus=1/Math.max(.27,locked?info.focus:aim.depth);
    const current=1/uniforms.uFocusDist.value;
    uniforms.uFocusDist.value=1/THREE.MathUtils.damp(current,focus,locked?12:5,dt);
    damp('uAperture',locked?(info.inspect?1:.38):.15,6);
    return dt;
  };
}

function cameraState({post,feed,sun,lamp,plan}) {
  const words=new Float32Array(68);
  const point=new THREE.Vector3();
  const u=post.uniforms;
  let frame=0;
  return (camera,light,dt,size,strength,history,latticeShift)=>{
    const motion=history.speed;
    u.uPreviousClip.value=history.transform;
    u.uShutter.value=history.shutter;
    const [w,h,outputW,outputH]=size;
    const mat=camera.projectionMatrix.elements;
    const clean=feed.mode===2;
    post.micro.configure({clean});
    const shift=post.micro.advance(dt,motion>.05);
    post.displayShift.set(2*shift.x/w,2*shift.y/h);
    words.set([w,h,1/w,1/h,light.width,light.height,camera.near,camera.far]);
    words.set([u.uBarrel.value,post.displayShift.x,-post.displayShift.y,Number(clean)],8);
    words.set([.5*w*mat[0],.5*h*mat[5],u.uResidualAo.value,Number(plan.mobile)],12);
    point.subVectors(sun.position,sun.target.position).transformDirection(camera.matrixWorldInverse).toArray(words,16);
    words[19]=sun.intensity;
    point.copy(lamp.position).applyMatrix4(camera.matrixWorldInverse).toArray(words,20);
    words[23]=lamp.intensity;
    words.set([u.uAutoExposure.value,u.uLensExposure.value,u.uWhite.value,u.uWhiteOut.value],24);
    const wb=u.uBalance.value,warm=u.uLensWarmth.value;
    words.set([wb.x+warm,1,wb.y-.88*warm,u.uLensVig.value+.1*u.uLiveFeed.value],28);
    words.set([u.uPsfSigma.value,u.uPsfEdge.value,u.uLensCA.value,u.uLensSharpen.value],32);
    words.set([1/u.uFocusDist.value,u.uAperture.value,u.uLensDof.value,
      scatterFraction(u.uScatter.value,u.uRingGlare.value)],36);
    const iso=u.uIsoNoise.value;
    words.set([u.uShotScale.value*isoShot(iso),u.uReadVar.value*isoRead(iso),(++frame%1024)*.7311,u.uLiveFeed.value],40);
    words.set([outputW,outputH,u.uAnamorphic.value,motion,strength,history.shutter],44);
    words.set(latticeShift,50);
    history.transform.toArray(words,52);
    return words;
  };
}

function draw(encoder,pipeline,group,view,regions) {
  const pass=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
  pass.setPipeline(pipeline);
  pass.setBindGroup(0,group);
  if(regions) pass.setBindGroup(2,regions);
  pass.draw(3);
  pass.end();
}

function cameraBindings(device,buffer,pipelines,format) {
  const [expose,present,meter]=pipelines;
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  let previous,oldDepth,picture,inputs,bindings={};
  const bind=(pipe,resources)=>device.createBindGroup({layout:pipe.getBindGroupLayout(0),
    entries:resources.flatMap((resource,binding)=>resource?[{resource,binding}]:[])});
  return (light,depth,size,offscreen,image)=>{
    if(light!==previous || depth!==oldDepth){
      previous=light;
      oldDepth=depth;
      const resources=[{buffer},light.createView(),depth.createView(),sampler];
      inputs=new WeakMap();
      inputs.set(light,bind(expose,resources));
      bindings.meter=bind(meter,resources);
    }
    // The meter and tone grid use the raw frame. Only the exposure
    // changes inputs when alternating between history images.
    if(!inputs.has(image)) inputs.set(image,bind(expose,[{buffer},image.createView(),depth.createView(),sampler]));
    bindings.input=inputs.get(image);
    const [w,h]=size;
    if(picture && (!offscreen || picture.width!==w || picture.height!==h)){
      picture.destroy();
      picture=null;
      bindings.sensor=bindings.receiver=null;
    }
    if(offscreen && !picture){
      picture=device.createTexture({size:[w,h],format,
        usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
      bindings.sensor=picture.createView();
      bindings.receiver=bind(present,[{buffer},bindings.sensor,null,sampler]);
    }
    return bindings;
  };
}

export async function nativeCamera(device,format,options,samples) {
  const shader=cameraResolve(fields,true,samples,'f.tone.zw')+sensorShader;
  const planFrame=createReconstruction(options.plan,options.feed,location.search);
  let frame;
  const module=device.createShaderModule({label:'Office camera',code:shader});
  const pipeline=entryPoint=>device.createRenderPipelineAsync({
    layout:'auto',vertex:{module,entryPoint:'cover'},fragment:{module,entryPoint,targets:[{format}]},
  });
  const [tone,scatter,history,...pipelines]=await Promise.all([localTone(device),nativeScatter(device),
    nativeTemporal(device,samples,options),
    pipeline('expose'),pipeline('present'),
    device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'meter'}})]);
  const [expose,present,compute]=pipelines;
  options.post.temporal.native=history;
  const buffer=device.createBuffer({size:272,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const bind=cameraBindings(device,buffer,pipelines,format);
  const meter=createMeter(device,compute,options.post.uniforms);
  const state=cameraState(options);
  let map,field,regions;
  function regionsOf(encoder,light,image,strength) {
    const next=tone(encoder,light,strength);
    // Unfiltered bypasses photograph(). Bind the existing day grid as an
    // unused texture so this mode never has to allocate a scatter target.
    const clean=options.feed.mode===2;
    if(clean && field!==map) scatter.release();
    const blur=clean?next:scatter.reduce(encoder,image);
    if(next!==map || field!==blur){
      const entries=[next,blur].map((t,binding)=>({binding,resource:t.createView()}));
      regions=device.createBindGroup({layout:expose.getBindGroupLayout(2),entries});
      map=next;
      field=blur;
    }
    return regions;
  }
  // The full-resolution unfiltered view goes directly to the swapchain.
  // A capped sensor or Live transmission needs one intermediate target.
  const resolve=(encoder,camera,info,light,depth,view,...output)=>{
    const [w,h,subjects]=output;
    const size=[...frame.output,w,h];
    const offscreen=options.feed.mode===0 || w!==size[0] || h!==size[1];
    const image=history.resolve(encoder,camera,info,light,depth,subjects,frame);
    const groups=bind(light,depth,size,offscreen,image);
    const dt=meter(encoder,groups.meter,info);
    const strength=toneStrength(info.dayFactor);
    device.queue.writeBuffer(buffer,0,state(camera,image,dt,size,strength,history,frame.shift));
    draw(encoder,expose,groups.input,offscreen?groups.sensor:view,regionsOf(encoder,light,image,strength));
    if(offscreen) draw(encoder,present,groups.receiver,view);
  };
  resolve.prepare=(words,info,width,height,w,h,stats)=>{
    const output=rasterSize(w,h,profiles[options.feed.mode]);
    frame=planFrame(words,[width,height],output,info);
    stats.reconstruction=frame;
  };
  resolve.release=()=>{history.release();scatter.release();};
  return resolve;
}
