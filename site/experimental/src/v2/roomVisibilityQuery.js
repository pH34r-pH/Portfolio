import { solid } from './roomVisibilityGeometry.js';

// One workgroup per world-space box. Every pixel must pass, including
// the guard band for a subpixel shutter offset. Clip-plane crossings and
// large rectangles are always retained. Read only the earlier rigid pass.
const query = /*wgsl*/ `
struct Bounds { lo:vec4f, hi:vec4f }
@group(0) @binding(0) var<uniform> clip:mat4x4f;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var<storage,read> boxes:array<Bounds>;
@group(0) @binding(3) var<storage,read_write> retain:array<atomic<u32>>;
@compute @workgroup_size(64) fn check(@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) i:u32) {
  let box=boxes[id.x];
  let size=vec2f(textureDimensions(depth));
  var low=vec3f(size,1.);
  var high=vec2f(0.);
  for(var k=0u;k<8u;k++) {
    let xyz=select(box.lo.xyz,box.hi.xyz,(vec3u(k)&vec3u(1,2,4))!=vec3u(0));
    let h=clip*vec4f(xyz,1.);
    if(h.w<=0. || h.z<=-h.w) { atomicStore(&retain[id.x],1u); return; }
    let v=h.xyz/h.w;
    let pixel=(v.xy*vec2f(.5,-.5)+.5)*size;
    low=min(low,vec3f(pixel,.5*v.z+.5));
    high=max(high,pixel);
  }
  let start=vec2i(floor(low.xy))-3;
  let end=vec2i(ceil(high))+3;
  let span=end-start;
  let count=u32(span.x*span.y);
  if (any(start<vec2i(0)) || any(end>vec2i(size)) || count>65536u) {
    atomicStore(&retain[id.x],1u);
    return;
  }
  for (var n=i;n<count;n+=64u) {
    let p=start+vec2i(i32(n)%span.x,i32(n)/span.x);
    if (textureLoad(depth,p,0)>=low.z-.00004) {atomicStore(&retain[id.x],1u); return;}
  }
}`;

function snapshot(r) {
  const {mesh,geo}=r;
  const lineage=[];
  for(let p=mesh;p;p=p.parent) lineage.push(p);
  return {mesh,g:geo.g,lineage,revision:r.revision,r,world:r.world.clone(),side:mesh.material.side,
    start:geo.g.drawRange.start,count:geo.g.drawRange.count,pVersion:geo.pVersion,iVersion:geo.iVersion};
}

function unchanged(s,g) {
  const p=g.attributes.position;
  const version=p.isInterleavedBufferAttribute ? p.data.version : p.version;
  return s.revision===s.r.revision && s.g===g && s.start===g.drawRange.start && s.count===g.drawRange.count &&
    p===s.r.geo.positions && g.index===(s.r.geo.indices ?? null) && version===s.pVersion && g.index?.version===s.iVersion;
}

function current(s,camera) {
  const {mesh}=s;
  if (!mesh.layers.test(camera.layers) || !solid(mesh.material) || mesh.material.side!==s.side) return false;
  if (!unchanged(s,mesh.geometry)) return false;
  let p=mesh;
  for (const node of s.lineage) {
    if (p!==node || !p.visible) return false;
    p=p.parent;
  }
  mesh.updateWorldMatrix(true,false);
  return mesh.matrixWorld.equals(s.world);
}

function apply(result,camera,fn,stats,renderer) {
  const restore=[];
  const shadows=renderer?.shadowMap;
  const cached=shadows && !shadows.autoUpdate && !shadows.needsUpdate;
  try {
    for(const item of result.hidden) {
      const m=item.mesh;
      if ((m.castShadow && !cached) || !current(item,camera)) continue;
      restore.push([m,m.layers.mask]);
      m.layers.mask=0;
    }
    stats.occluded=restore.length;
    return fn();
  } finally {
    for(const [m,mask] of restore) m.layers.mask=mask;
  }
}

function same(set,clip,geometry) {
  return set && set.geometry===geometry && set.clip.every((x,i)=>x===clip[i]) &&
    set.blocks.length===geometry.blockers.length &&
    set.blocks.every((s,i)=>s.r===geometry.blockers[i] && s.r.revision===s.revision);
}

const limit=1024;
function encode(device,pipeline,encoder,bindings,candidates) {
  const {camera,view,boxes,flags,stage}=bindings;
  const data=new Float32Array(candidates.length*8);
  candidates.forEach(({box},i)=>{
    box.min.toArray(data,8*i);
    box.max.toArray(data,8*i+4);
  });
  device.queue.writeBuffer(boxes,0,data);
  const entries=[{buffer:camera},view,{buffer:boxes},{buffer:flags}].map((resource,binding)=>({binding,resource}));
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
  encoder.clearBuffer(flags);
  const pass=encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0,group);
  pass.dispatchWorkgroups(candidates.length);
  pass.end();
  encoder.copyBufferToBuffer(flags,0,stage,0,candidates.length*4);
}

export function roomQuery(device,camera,stats,options) {
  const {COPY_DST,COPY_SRC,STORAGE,MAP_READ}=GPUBufferUsage;
  const boxes=device.createBuffer({size:limit*32,usage:STORAGE|COPY_DST});
  const flags=device.createBuffer({size:limit*4,usage:STORAGE|COPY_DST|COPY_SRC});
  const stage=device.createBuffer({size:limit*4,usage:MAP_READ|COPY_DST});
  const module=device.createShaderModule({code:query});
  const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'check'}});
  let ready,pending,reading,closed=false,epoch=0;
  function wanted(clip,geometry) {
    return !closed && !pending && !reading && geometry.blockers.length && !same(ready,clip,geometry) &&
      geometry.subjects.some(r=>!r.im && !Array.isArray(r.mesh.material));
  }
  function test(encoder,view,clip,geometry) {
    const candidates=geometry.subjects.filter(r=>!r.im && !Array.isArray(r.mesh.material)).slice(0,limit);
    if (!candidates.length) return;
    encode(device,pipeline,encoder,{camera,view,boxes,flags,stage},candidates);
    pending={geometry,epoch,clip:clip.slice(),blocks:geometry.blockers.map(snapshot),items:candidates.map(snapshot)};
    stats.queries++;
  }
  function submitted() {
    if (!pending || closed) return;
    const result=pending;
    pending=null;
    reading=stage.mapAsync(GPUMapMode.READ).then(()=>{
      if (closed) return;
      const visible=new Uint32Array(stage.getMappedRange());
      result.hidden=result.items.filter((s,i)=>!visible[i]);
      stats.rejected=result.hidden.length;
      stage.unmap();
      if (result.epoch===epoch) ready=result;
    }).catch(()=>{ ready=null; }).finally(()=>{reading=null;});
  }
  function run(cam,clip,geometry,fn) {
    stats.occluded=0;
    if(!same(ready,clip,geometry) || !ready.hidden.length || !ready.blocks.every(s=>current(s,cam))) return fn();
    return apply(ready,cam,fn,stats,options.renderer);
  }
  return {wanted,test,submitted,run,drain:()=>reading,reset(){epoch++;ready=null;},dispose(){
    closed=true;
    boxes.destroy();flags.destroy();stage.destroy();
  }};
}
