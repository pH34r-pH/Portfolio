import { gridSize,maskBytes,surfaceBytes,tiers,visibilityBytes,visibilityURL } from './probeLayout.js';

// Interpolate once per lighting change, not once per surface pixel. Most
// of the room can use hardware filtering. At partitions, discard hidden
// neighbours before normalizing the remaining trilinear weights.
export const resolveWGSL=(scale,offset)=>/* wgsl */ `
@group(0) @binding(0) var<storage,read> paths:array<u32>;
@group(0) @binding(1) var red:texture_3d<f32>;
@group(0) @binding(2) var green:texture_3d<f32>;
@group(0) @binding(3) var blue:texture_3d<f32>;
@group(0) @binding(4) var linear:sampler;
@group(0) @binding(5) var rOut:texture_storage_3d<rgba16float,write>;
@group(0) @binding(6) var gOut:texture_storage_3d<rgba16float,write>;
@group(0) @binding(7) var bOut:texture_storage_3d<rgba16float,write>;
@compute @workgroup_size(4,4,4) fn reconstruct(@builtin(global_invocation_id) id:vec3u) {
  let grid=textureDimensions(rOut);
  if(any(id>=grid)){return;}
  let i=id.x+grid.x*(id.y+grid.y*id.z);
  let mask=(paths[${offset/4}u+i/4u]>>(8u*(i%4u)))&255u;
  var r=vec4f(0.);
  var g=vec4f(0.);
  var b=vec4f(0.);
  var weight=0.;
  if(mask!=255u && mask!=0u) {
    let q=(vec3f(id)+.5)/${scale}.-.5;
    let lo=vec3i(floor(q));
    let f=fract(q);
    let last=vec3i(textureDimensions(red))-1;
    for(var k=0u;k<8u;k++){
      if((mask&(1u<<k))==0u){continue;}
      let delta=vec3i(vec3u(k,k>>1u,k>>2u)&vec3u(1u));
      let factors=select(1.-f,f,delta!=vec3i(0));
      let w=factors.x*factors.y*factors.z;
      let at=clamp(lo+delta,vec3i(0),last);
      r+=w*textureLoad(red,at,0);
      g+=w*textureLoad(green,at,0);
      b+=w*textureLoad(blue,at,0);
      weight+=w;
    }
  }
  if(weight>.0001){
    r/=weight;
    g/=weight;
    b/=weight;
  }else{
    // Completely enclosed cells still receive a little diffuse return.
    let gain=select(.25,1.,mask==255u);
    let uv=(vec3f(id)+.5)/vec3f(grid);
    r=gain*textureSampleLevel(red,linear,uv,0.);
    g=gain*textureSampleLevel(green,linear,uv,0.);
    b=gain*textureSampleLevel(blue,linear,uv,0.);
  }
  textureStore(rOut,id,r);
  textureStore(gOut,id,g);
  textureStore(bOut,id,b);
}`;

export async function visibilityData() {
  try {
    const response=await fetch(visibilityURL);
    const bytes=await response.arrayBuffer();
    if(!response.ok || bytes.byteLength!==visibilityBytes || new DataView(bytes).getUint32(0,true)!==1)
      throw Error('Lighting visibility layout mismatch');
    return bytes;
  }catch(error){
    console.warn('Using unfiltered room probes',error);
    return new ArrayBuffer(4);
  }
}

export async function resolveVisibility(device,mobile,coarse,data) {
  const scale=mobile?tiers[0]:tiers[1];
  const offset=surfaceBytes+(mobile?0:maskBytes(tiers[0]));
  const size=data.byteLength===4?4:offset+maskBytes(scale);
  const buffer=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  device.queue.writeBuffer(buffer,0,data,0,size);
  if(size===4) return {buffer,views:coarse,scale:1,update(){}};
  const grid=gridSize(scale);
  const module=device.createShaderModule({code:resolveWGSL(scale,offset),label:'Probe visibility'});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'reconstruct'}});
  const usage=GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING;
  const views=coarse.map(()=>device.createTexture({size:grid,format:'rgba16float',dimension:'3d',usage}).createView());
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const entries=[{buffer},...coarse,sampler,...views].map((resource,binding)=>({resource,binding}));
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
  function update(encoder) {
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(...grid.map(n=>Math.ceil(n/4)));
    pass.end();
  }
  return {buffer,views,scale,update};
}
