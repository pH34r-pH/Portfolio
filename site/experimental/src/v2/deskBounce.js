import { createDeskSources, MAX_PATCHES, PATCH_WORDS } from './deskSurfaces.js';
import { deskComputeWGSL } from './deskBounceCompute.js';

// Each probe holds RGB irradiance / pi, a visibility loss, and two
// low-order directions. Tetrahedral interpolation uses four packed reads.
export const deskBounceWGSL = /* wgsl */ `
struct DeskField {
  grid:vec4u,
  minimum:vec4f,
  accumulation:vec4u,
  cells:array<vec4u>,
}
@group(2) @binding(11) var<storage,read> deskField:DeskField;
fn deskSample(i:u32,n:vec3f)->vec4f {
  let v=deskField.cells[i];
  let rgbw=vec4f(unpack2x16float(v.x),unpack2x16float(v.y));
  let light=unpack4x8snorm(v.z).xyz;
  let mask=unpack4x8snorm(v.w).xyz;
  let incident=max(.0,.25+.75*dot(light,n));
  let coverage=max(.0,.25+.75*dot(mask,n));
  return rgbw*vec4f(vec3f(incident),coverage);
}
fn deskIrradiance(p:vec3f,n:vec3f,fill:vec3f)->vec3f {
  let grid=deskField.grid;
  if(grid.w==0u){return fill;}
  let q=(p-deskField.minimum.xyz)*deskField.minimum.w;
  let edge=min(q,vec3f(grid.xyz-1u)-q);
  let weight=smoothstep(0.,1.5,min(edge.x,min(edge.y,edge.z)));
  if(weight<=0.){return fill;}
  let stride=vec3u(1u,grid.x,grid.x*grid.y);
  let i=dot(vec3u(q),stride);
  let t=fract(q);
  // Sort the three fractions, preserving a stable X, Y, Z tie break.
  let xFirst=t.x>=t.y;
  let hi=select(stride.y,stride.x,xFirst);
  let lo=select(stride.x,stride.y,xFirst);
  let a=max(t.x,t.y);
  let c=min(t.x,t.y);
  let first=select(hi,stride.z,t.z>a);
  let last=select(lo,stride.z,t.z<=c);
  let far=i+stride.x+stride.y+stride.z;
  let v=vec3f(max(a,t.z),clamp(t.z,c,a),min(c,t.z));
  let sum=(1.-v.x)*deskSample(i,n)+(v.x-v.y)*deskSample(i+first,n)
    +(v.y-v.z)*deskSample(far-last,n)+v.z*deskSample(far,n);
  return fill*(1.-weight*min(.48,sum.w))+weight*sum.xyz;
}
`;

// Both grids contain a layer exactly on the worktop. The apron falls
// off outside the drawers before the volume can affect the rest of the room.
export function deskGrid(mobile,sparse=false) {
  // The reference field is retained for visual A/B comparisons. Halving the
  // grid width cuts the integrated cell count by about eight times while the
  // tetrahedral reconstruction below keeps interpolation continuous.
  const side=(mobile?24:30)/(sparse?2:1), pitch=1.8/side;
  const grid=[side+1,Math.ceil(1.26/pitch)+1,Math.ceil(1.5/pitch)+1];
  const cells=grid[0]*grid[1]*grid[2];
  const header=new Uint32Array(12);
  header.set(grid);
  const y=.42-pitch*Math.ceil(.42/pitch);
  new Float32Array(header.buffer,16).set([-.9,y,-1.11,1/pitch]);
  return {cells,header};
}

async function programs(device) {
  const module=device.createShaderModule({code:deskComputeWGSL,label:'Desk secondary light'});
  const entries=[{buffer:{type:'uniform'}},{texture:{sampleType:'depth',viewDimension:'2d-array'}},
    {texture:{}},{sampler:{}},{buffer:{type:'read-only-storage'}},{buffer:{type:'storage'}},{buffer:{type:'storage'}}];
  const layout=device.createBindGroupLayout({
    entries:entries.map((item,binding)=>({...item,binding,visibility:GPUShaderStage.COMPUTE})),
  });
  const pipelineLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
  const compile=entryPoint=>device.createComputePipelineAsync({
    layout:pipelineLayout,compute:{module,entryPoint},
  });
  const [illuminate,integrate]=await Promise.all([compile('illuminate'),compile('integrate')]);
  return {layout,illuminate,integrate};
}

function bindSources(device,layout,uniform,sources,emitters,buffer) {
  let group,oldDepth,oldMap;
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear'});
  return (depth,ink)=>{
    if(group && oldDepth===depth && oldMap===ink)return group;
    const resources=[{buffer:uniform},depth.createView(),ink,sampler,{buffer:sources},{buffer:emitters},{buffer}];
    group=device.createBindGroup({layout,entries:resources.map((resource,binding)=>({resource,binding}))});
    oldDepth=depth;
    oldMap=ink;
    return group;
  };
}

function lightingChanged(frame,lights) {
  for(let i=84;i<116;i++){
    if((i>=96 && i<=100) || (!frame[95] && ((i>=92 && i<95) || i>=112)))continue;
    if(Math.abs(frame[i]-lights[i])>.002*Math.max(.2,Math.abs(lights[i])))return true;
  }
  return false;
}

export function deskChanges() {
  // Ignore camera motion unless the camera-mounted LED is on. Test the
  // whole sampled pose, including wetness and changing print registration.
  const old=new Float32Array(MAX_PATCHES*PATCH_WORDS),lights=new Float32Array(116);
  let active=0,previousInk,version;
  return ({count,words,ink},frame)=>{
    if(!count && !active)return false;
    let changed=count!==active || previousInk!==ink || version!==ink?.version;
    for(let i=0;i<count*PATCH_WORDS && !changed;i++){
      changed=Math.abs(words[i]-old[i])>.0004;
    }
    if(!changed && !lightingChanged(frame,lights))return false;
    old.set(words);
    lights.set(frame.subarray(0,116));
    active=count;
    previousInk=ink;
    version=ink?.version;
    return true;
  };
}

// Test a fixed set of patches for motion. Only accumulate extra quadrants
// after the field settles, and stop dispatching after four samples.
export function deskSequence(options,sparse) {
  const full=createDeskSources(options);
  const reduced=sparse?createDeskSources(options,true):null;
  const changed=deskChanges();
  let phase=4;
  return frame=>{
    const ring=frame[95]>.0001;
    const pose=full(ring);
    const moving=changed(pose,frame);
    const cloth=options.cloth.group.visible && options.cloth.mesh.visible;
    if(moving) phase=sparse && cloth?0:4;
    if(!moving && phase===4) return null;
    const index=phase<4?phase++:0;
    const data=reduced && cloth?reduced(ring,index):pose;
    return {data,index};
  };
}

export async function deskBounce(device,options,uniform,view) {
  const mobile=options.plan.mobile;
  const sparse=new URLSearchParams(location.search).get('deskGI')==='sparse';
  const {cells,header}=deskGrid(mobile,sparse);
  header[9]=Number(sparse);
  const usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST;
  const buffer=device.createBuffer({size:header.byteLength+16*cells,usage});
  const input=device.createBuffer({size:MAX_PATCHES*PATCH_WORDS*4,usage});
  const emitters=device.createBuffer({size:MAX_PATCHES*64,usage:GPUBufferUsage.STORAGE});
  const {layout,illuminate,integrate}=await programs(device);
  const sample=deskSequence(options,sparse);
  const bind=bindSources(device,layout,uniform,input,emitters,buffer);
  let due=0;
  function update(encoder,shadow,frame) {
    const now=performance.now();
    if(now<due)return 0;
    due=now+(mobile?31:15);
    const next=sample(frame);
    if(!next)return 0;
    const {data,index}=next;
    header[8]=index;
    header[3]=data.count;
    device.queue.writeBuffer(buffer,0,header);
    if(!data.count)return 0;
    device.queue.writeBuffer(input,0,data.words,0,data.count*PATCH_WORDS);
    const pass=encoder.beginComputePass({label:'Moving desk bounce'});
    pass.setBindGroup(0,bind(shadow,view(data.ink)));
    pass.setPipeline(illuminate);
    pass.dispatchWorkgroups(Math.ceil(data.count/64));
    pass.setPipeline(integrate);
    pass.dispatchWorkgroups(Math.ceil(cells/64));
    pass.end();
    return data.count;
  }
  return {buffer,update};
}
