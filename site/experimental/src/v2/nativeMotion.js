import { Matrix4 } from 'three';
import { issue, vertexLayout } from './nativeGeometry.js';

// The cloth and four drawers occupy disjoint negative depth ranges in
// RGBA16F. Scaling by powers of two preserves relative depth precision.
// Static surfaces use positive metres and uncovered pixels use zero.
const scales=[1,1/4096,1/64,64,4096];

export const motionWGSL=/* wgsl */ `
struct Pose {
  current:mat4x4f,
  previous:mat4x4f,
  params:vec4f, // depth multiplier, deformed, valid prior pose, unused
}
@group(1) @binding(0) var<storage,read> poses:array<Pose>;
@group(1) @binding(1) var<storage,read> cloth:array<f32>;
struct Motion {
  @builtin(position) screen:vec4f,
  @location(0) old:vec4f,
  @location(1) @interpolate(flat) params:vec3f,
}
@vertex fn follow(@location(0) xyz:vec3f,@builtin(vertex_index) k:u32,
                  @builtin(instance_index) i:u32)->Motion {
  let pose=poses[i];
  let p=pose.current*vec4f(xyz,1.);
  var before=xyz;
  if(pose.params.y>0.){
    before=vec3f(cloth[k*3u],cloth[k*3u+1u],cloth[k*3u+2u]);
  }
  return Motion(vec4f(p.xy,.5*(p.z+p.w),p.w),pose.previous*vec4f(before,1.),pose.params.xyz);
}
@fragment fn recoverSurface(v:Motion)->@location(0) vec4f {
  let point=sourcePoint(v.screen.xy);
  let pixel=vec2i(point);
  let tap=textureLoad(now,pixel,0);
  let sample=vec4f(reconstruct(point,pixel,tap.rgb),tap.a);
  let z=textureLoad(zBuffer,pixel,0);
  let metres=1./v.screen.w;
  let size=vec2f(textureDimensions(now));
  // Match the front fold in the room depth buffer. At 4x MSAA
  // sample zero is offset from the pixel centre by (-1/8,-3/8).
  let slope=vec2f(dpdx(v.screen.z),dpdy(v.screen.z));
  let sampleDelta=(vec2f(pixel)+.5+sampleOffset-point)/camera.lattice.xy;
  let expected=v.screen.z+dot(slope,sampleDelta);
  if(sample.a>-.999 || abs(z-expected)>.000002 || metres<.1 || metres>6. ||
     any(min(point,size-point)<vec2f(1.))){discard;}
  let tag=-metres*v.params.x;
  let current=vec4f(sample.rgb,tag);
  if(camera.range.w==0. || v.params.z==0. || v.old.w<.1 || v.old.w>6.){return current;}
  let uv=.5+vec2f(.5,-.5)*v.old.xy/v.old.w;
  let travel=length(uv*vec2f(textureDimensions(prior))-v.screen.xy);
  if(any(min(uv,1.-uv)*size<vec2f(1.)) || travel>96.){return current;}
  // Check all four contributors before interpolating. A mean depth can
  // hide a different drawer, a newly exposed fold or the background.
  let depths=textureGather(3,prior,linearSample,uv);
  let error=abs(depths/v.params.x+v.old.w);
  let limit=.001+.002*v.old.w+min(.006,length(slope)*metres*metres/camera.range.x);
  if(any(error>vec4f(limit))){return current;}
  let old=textureSampleLevel(prior,linearSample,uv,0.).rgb;
  let weight=min(.48,camera.range.w)*(1.-smoothstep(20.,96.,travel));
  return vec4f(integrate(pixel,sample.rgb,old,weight),tag);
}
`;

export function motionPipeline(device,module) {
  return device.createRenderPipelineAsync({layout:'auto',
    vertex:{module,entryPoint:'follow',buffers:[vertexLayout]},
    fragment:{module,entryPoint:'recoverSurface',targets:[{format:'rgba16float'}]}});
}

// Snapshot only the visible display mesh, never the coarser solver cage.
// The solver mutates its positions in place between exposures.
function poseFor(obj,drawer) {
  const position=obj.geometry.attributes.position;
  return {position,drawer,index:obj.geometry.index,world:new Matrix4(),current:new Matrix4(),old:new Matrix4(),
    vertices:drawer?null:new Float32Array(position.array.length),tint:obj.material.color.clone()};
}

export function surfaceMotion() {
  const states=new WeakMap();
  const view=new Matrix4();
  let serial=0;
  function stateFor(obj,drawer) {
    let pose=states.get(obj);
    if(pose?.position!==obj.geometry.attributes.position || pose.index!==obj.geometry.index || pose.drawer!==drawer) {
      pose=poseFor(obj,drawer);
      states.set(obj,pose);
    }
    return pose;
  }
  function update(camera,subjects) {
    serial++;
    if(!subjects.length) return false;
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    let moving=false;
    for(const subject of subjects) {
      const {obj,drawer}=subject;
      const {position}=obj.geometry.attributes;
      const pose=stateFor(obj,drawer);
      const {ink,color}=obj.material;
      const print=ink?.uPrinted.value?ink.uHandPrint.value.version:0;
      const changed=pose.version!==position.version;
      pose.valid=pose.frame===serial-1 && print===pose.print && pose.tint.equals(color);
      pose.deformed=pose.valid && !drawer && changed;
      moving ||= !!drawer || (pose.valid && (changed || !pose.world.equals(obj.matrixWorld)));
      pose.old.copy(pose.current);
      pose.current.multiplyMatrices(view,obj.matrixWorld);
      pose.world.copy(obj.matrixWorld);
      pose.frame=serial;
      pose.print=print;
      pose.tint.copy(color);
      pose.version=position.version;
      subject.pose=pose;
    }
    return moving;
  }
  function save(subjects) {
    for(const {pose} of subjects) {
      if(pose.vertices && (!pose.valid || pose.deformed)) pose.vertices.set(pose.position.array);
    }
  }
  return {update,save};
}

// Reuse the room's vertex/index buffers and the existing history target.
// Only the previous XYZ stream needs uploading when the fabric changes.
export function motionBuffers(device,pipeline) {
  let poses,cloth,words,group;
  const allocate=size=>device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  function release() {
    poses?.destroy();
    cloth?.destroy();
    poses=cloth=group=null;
  }
  function fit(count,bytes) {
    if(group && words.length>=count*36 && cloth.size>=bytes) return;
    release();
    words=new Float32Array(Math.max(16,count)*36);
    poses=allocate(words.byteLength);
    cloth=allocate(Math.max(4,bytes));
    group=device.createBindGroup({layout:pipeline.getBindGroupLayout(1),
      entries:[poses,cloth].map((buffer,binding)=>({binding,resource:{buffer}}))});
  }
  function draw(pass,inputs,subjects) {
    if(!subjects.length) return;
    const fabric=subjects.find(s=>s.pose.vertices)?.pose;
    fit(subjects.length,fabric?.vertices.byteLength??0);
    if(fabric?.deformed) device.queue.writeBuffer(cloth,0,fabric.vertices);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,inputs);
    pass.setBindGroup(1,group);
    subjects.forEach(({pose,item,drawer},i)=>{
      pose.current.toArray(words,i*36);
      pose.old.toArray(words,i*36+16);
      words.set([scales[drawer],+pose.deformed,+pose.valid],i*36+32);
      issue(pass,{...item,first:i});
    });
    device.queue.writeBuffer(poses,0,words,0,subjects.length*36);
  }
  return {release,draw};
}
