import { inspectionFrame } from './inspectionShaders.js';
import { GRID_SAMPLES, TILE_SIDE } from './fieldTiles.js';

// Use this frame's opaque depth, so a moving branch or a lens change
// exposes new grains in the same frame. The clip and fade calculations
// are shared with the final draw.
const visibility = /* wgsl */ `
${inspectionFrame}
struct Patch { job:vec4f, bounds:vec4f }
struct Box { origin:vec2i, extent:vec2i, nearest:f32, state:u32 }
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var<storage,read> patches:array<Patch>;
@group(0) @binding(3) var<storage,read_write> status:array<u32>;
@group(0) @binding(4) var<storage,read_write> resident:array<u32>;
@group(0) @binding(5) var<storage,read_write> pages:array<u32>;
@group(0) @binding(6) var<storage,read_write> jobs:array<vec4f>;
@group(0) @binding(7) var<storage,read_write> args:array<u32>;
const TEST=0u;
const KEEP=1u;
const OUTSIDE=2u;

fn project(t:Patch)->Box {
  var box=Box(vec2i(0),vec2i(0),0.,KEEP);
  if (frame.raster.w>0.) {return box;}
  let width=t.job.z*${TILE_SIDE}.;
  let bottom=vec3f(t.job.x-.000001,t.bounds.x,t.job.y-.000001);
  let top=vec3f(t.job.x+width+.000001,t.bounds.y,t.job.y+width+.000001);
  var low=vec3f(1e9);
  var high=vec3f(-1e9);
  for(var i=0u;i<8u;i++){
    let corner=select(bottom,top,(vec3u(i)&vec3u(1u,2u,4u))!=vec3u(0u));
    let clip=potClip(corner);
    if (clip.w<=0.) {return box;}
    let pos=clip.xyz/clip.w*vec3f(1.,-1.,1.);
    low=min(low,pos);
    high=max(high,pos);
  }
  // Match the screen-space blend disc. Expand by a pixel for rounding.
  let size=frame.raster.xy;
  let margin=2./size;
  let nearest=clamp(vec2f(0.),low.xy-margin,high.xy+margin);
  if(any(abs(nearest)>vec2f(1.)) || length(nearest)>FADE_RADIUS){
    box.state=OUTSIDE;
    return box;
  }
  let origin=max(vec2i(floor((.5*low.xy+.5)*size))-1,vec2i(0));
  let end=min(vec2i(ceil((.5*high.xy+.5)*size))+1,vec2i(size));
  let extent=end-origin;
  // Keep exceptionally broad or near-clipped bounds. Bound the cost
  // of a full scan, never infer occlusion from isolated samples.
  if(any(extent<=vec2i(0)) || extent.x*extent.y>65536 || low.z<=0.) {return box;}
  return Box(origin,extent,low.z-.000002,TEST);
}

var<workgroup> bound:Box;
var<workgroup> exposed:atomic<u32>;
@compute @workgroup_size(64)
fn classify(@builtin(local_invocation_index) lane:u32, @builtin(workgroup_id) id:vec3u) {
  if(lane==0u) {bound=project(patches[id.x]);}
  workgroupBarrier();
  if(bound.state==TEST) {
    let width=bound.extent.x;
    for(var i=i32(lane);i<width*bound.extent.y;i+=64) {
      if(atomicLoad(&exposed)!=0u) {break;}
      let pixel=bound.origin+vec2i(i%width,i/width);
      if(textureLoad(depth,pixel,0)>=bound.nearest) {
        atomicStore(&exposed,KEEP);
        break;
      }
    }
  }
  workgroupBarrier();
  if(lane==0u) {status[id.x]=max(bound.state,atomicLoad(&exposed));}
}

// Preserve the original page order. Overlapping triangles are alpha
// blended, so a racing atomic append could make edges change each frame.
var<workgroup> counts:array<vec4u,64>;
fn missing(i:u32)->bool {
  let t=patches[i];
  return resident[u32(t.job.w)]!=u32(t.bounds.z);
}
@compute @workgroup_size(64)
fn compact(@builtin(local_invocation_index) lane:u32) {
  let count=u32(frame.raster.z);
  let span=(count+63u)/64u;
  let first=span*lane;
  let end=min(count,first+span);
  var totals=vec4u(0u);
  for(var i=first;i<end;i++) {
    let state=status[i];
    totals+=vec4u(u32(state==KEEP),u32(state==KEEP && missing(i)),u32(state==OUTSIDE),u32(state==TEST));
  }
  counts[lane]=totals;
  workgroupBarrier();
  var at=vec4u(0u);
  for(var i=0u;i<lane;i++){at+=counts[i];}
  if(lane==63u) {
    let allPages=at+totals;
    args[0]=${TILE_SIDE*TILE_SIDE*6}u;
    args[1]=allPages.x;
    args[5]=${Math.ceil(GRID_SAMPLES/64)}u;
    args[6]=1u;
    args[7]=allPages.y;
    args[8]=allPages.z;
    args[9]+=allPages.y;
    args[10]=allPages.w;
  }
  for(var i=first;i<end;i++) {
    if(status[i]!=KEEP) {continue;}
    let t=patches[i];
    let slot=u32(t.job.w);
    pages[at.x]=slot;
    at.x++;
    if(missing(i)) {
      jobs[at.y]=t.job;
      at.y++;
      resident[slot]=u32(t.bounds.z);
    }
  }
}
`;

export async function visibilityPipelines(device) {
  const types=[{buffer:{}},{texture:{sampleType:'depth'}},{buffer:{type:'read-only-storage'}},
    ...Array(5).fill({buffer:{type:'storage'}})];
  const group=device.createBindGroupLayout({entries:types.map((resource,binding)=>
    ({binding,visibility:GPUShaderStage.COMPUTE,...resource}))});
  const layout=device.createPipelineLayout({bindGroupLayouts:[group]});
  const module=device.createShaderModule({code:visibility});
  const make=entryPoint=>device.createComputePipelineAsync({layout,compute:{module,entryPoint}});
  const [classify,compact]=await Promise.all([make('classify'),make('compact')]);
  return {classify,compact,group};
}

export function visibilityQueue(device,pipelines,storage,frame,capacity,stats) {
  const {STORAGE,INDIRECT,COPY_SRC}=GPUBufferUsage;
  const array=()=>device.createBuffer({size:capacity*4,usage:STORAGE});
  const status=array(),resident=array();
  // Five drawIndexed words, three dispatch words and three counters.
  const args=device.createBuffer({size:44,usage:STORAGE|INDIRECT|COPY_SRC});
  let group;
  function bind(depth) {
    const buffers=[frame,null,storage.candidates,status,resident,storage.pages,storage.jobs,args];
    const entries=buffers.map((buffer,binding)=>({binding,resource:buffer?{buffer}:depth}));
    group=device.createBindGroup({layout:pipelines.group,entries});
  }
  function encode(encoder) {
    const pass=encoder.beginComputePass();
    pass.setBindGroup(0,group);
    pass.setPipeline(pipelines.classify);
    pass.dispatchWorkgroups(stats.samples/GRID_SAMPLES);
    pass.setPipeline(pipelines.compact);
    pass.dispatchWorkgroups(1);
    pass.end();
    storage.generate(encoder,args);
  }
  return {args,encode,bind,drain:()=>readCounters(device,args,stats),release:()=>{group=null;}};
}

// Only requested by the QA drain hook. Never map data on the animation path.
async function readCounters(device,args,stats) {
  const copy=device.createBuffer({size:args.size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  try {
    const encoder=device.createCommandEncoder();
    encoder.copyBufferToBuffer(args,0,copy,0,args.size);
    device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const data=new Uint32Array(copy.getMappedRange());
    const active=stats.active && stats.samples && !stats.hideGrains;
    Object.assign(stats,{drawn:active?data[1]:0,newPages:active && !stats.reused?data[7]:0,
      outside:active?data[8]:0,generated:data[9],occluded:active?data[10]:0});
  } finally {
    copy.destroy();
  }
}
