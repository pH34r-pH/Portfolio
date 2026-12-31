import { Matrix4 } from 'three';
import { frameWGSL, lightVisibilityWGSL } from './nativeSurface.js';
import { airFlowWGSL } from './airFlow.js';
import { AIR_LIGHT, airMin, airMax, airResolution, airWeights } from './airVolume.js';

// Broad light varies slowly in space. Evaluate the shadow maps in metres
// once per cell, then integrate the filtered field along each *visible*
// camera ray. Narrow scattering in the incense is resolved separately.
const bounds = /* wgsl */ `
const lower=vec3f(${airMin});
const upper=vec3f(${airMax});
@group(0) @binding(0) var<uniform> frame:Frame;
`;

const illuminate = frameWGSL + bounds + airFlowWGSL + lightVisibilityWGSL + /* wgsl */ `
@group(0) @binding(1) var shadows:texture_depth_2d_array;
@group(0) @binding(2) var compare:sampler_comparison;
@group(0) @binding(3) var field:texture_storage_3d<rgba16float,write>;

fn tapShadow(p:vec3f,i:i32,n:vec3f)->f32 {
  let clip=frame.lightVP[i]*vec4f(p,1.);
  if(clip.w<=0. || any(abs(clip.xyz)>vec3f(clip.w))){return 1.;}
  let uvz=clip.xyz/clip.w*vec3f(.5,-.5,.5)+.5;
  return textureSampleCompareLevel(shadows,compare,uvz.xy,i,uvz.z-.00003);
}
fn phase(c:f32)->f32 {
  let g=${AIR_LIGHT.g};
  let v=1.+g*g-2.*g*clamp(c,-1.,1.);
  return .07957747*(1.-g*g)*inverseSqrt(v)/v;
}
fn cone(p:vec3f,eye:vec3f,s:vec4f)->f32 {
  let d=p-s.xyz;
  let r2=max(.0001,dot(d,d));
  return s.w*phase(dot(eye,d*inverseSqrt(r2)))/max(.045,r2);
}
@compute @workgroup_size(4,4,4)
fn scatter(@builtin(global_invocation_id) cell:vec3u) {
  let uv=(vec3f(cell)+.5)/vec3f(textureDimensions(field));
  let p=mix(lower,upper,uv);
  let density=airDensity(p,frame.time.x);
  let d=frame.eye.xyz-p;
  let eye=d*inverseSqrt(max(.000001,dot(d,d)));
  let vis=visibility(p,vec3f(0.));
  var rgb=frame.solar.xyz*(vis.x*frame.sun.w*phase(dot(-frame.sun.xyz,eye)));
  if(vis.y>0.){rgb+=vec3f(1.,.46,.18)*(vis.y*cone(p,eye,frame.lamp));}
  if(vis.z>0.){rgb+=vec3f(1.,.925,.85)*(vis.z*cone(p,eye,frame.ring));}
  textureStore(field,vec3i(cell),vec4f(rgb*${AIR_LIGHT.scatter},${AIR_LIGHT.extinction})*density);
}`;

// No temporal noise, screen-space reprojection or fixed fog colour.
// Position comes from the same jittered projection as the scene depth.
function integrate(samples,mobile) {
  const weights=airWeights(mobile?2:4);
  const taps=weights.map((w,i)=>'    textureSampleLevel(field,linear,base+step*'+i+'.,0.)*'+w);
  return frameWGSL + bounds + /* wgsl */ `
@group(0) @binding(1) var<uniform> world:mat4x4f;
@group(0) @binding(2) var zBuffer:${samples===1?'texture_depth_2d':'texture_depth_multisampled_2d'};
@group(0) @binding(3) var field:texture_3d<f32>;
@group(0) @binding(4) var linear:sampler;
@vertex fn cover(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  let p=vec2f(f32(i&1u),f32(i>>1u));
  return vec4f(4.*p-1.,0.,1.);
}
@fragment fn air(@builtin(position) screen:vec4f)->@location(0) vec4f {
  let z=textureLoad(zBuffer,vec2i(screen.xy),0);
  let xy=(screen.xy/frame.size.xy*2.-1.)*vec2f(1.,-1.);
  let hit=world*vec4f(xy,2.*z-1.,1.);
  let start=frame.eye.xyz;
  let delta=hit.xyz/max(hit.w,.000001)-start;
  let depth=length(delta);
  let dir=delta/max(.00001,depth);
  let inv=select(vec3f(-1.),vec3f(1.),dir>=vec3f(0.))/max(abs(dir),vec3f(.000001));
  let a=(lower-start)*inv;
  let b=(upper-start)*inv;
  let near=min(a,b);
  let far=max(a,b);
  let begin=max(0.,max(near.x,max(near.y,near.z)));
  let end=min(depth,min(far.x,min(far.y,far.z)));
  let path=max(0.,end-begin);
  let base=(start+dir*begin-lower)/(upper-lower);
  let step=dir*path/(upper-lower)/${weights.length-1}.;
  let sum=(
${taps.join('+\n')})*path;
  // Constant-source Beer integral over the short indoor path.
  let opacity=1.-exp(-sum.a);
  return vec4f(sum.rgb*(opacity/max(.000001,sum.a)),opacity);
}`;
}

export async function createAirVolume(device,uniform,samples,mobile) {
  const size=airResolution(mobile);
  const field=device.createTexture({label:'Office scattering',dimension:'3d',size,format:'rgba16float',
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});
  const view=field.createView();
  const depthTest=device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'});
  const linear=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const buffer=device.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const inverse=new Matrix4(),values=new Float32Array(16);
  const module=device.createShaderModule({code:integrate(samples,mobile),label:'Air integration'});
  const [grid,render]=await Promise.all([
    device.createComputePipelineAsync({layout:'auto',compute:{
      module:device.createShaderModule({code:illuminate,label:'Air lighting'}),entryPoint:'scatter'}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'cover'},
      fragment:{module,entryPoint:'air',targets:[{format:'rgba16float',writeMask:7,
        blend:{color:{srcFactor:'one',dstFactor:'one-minus-src-alpha'},alpha:{}}}]}}),
  ]);
  const bind=(pipeline,slots)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:slots.map((resource,binding)=>({binding,resource}))});
  let shadow,depth,source,resolve;
  const passes=size.map(n=>n/4);
  function draw(encoder,rt,words) {
    if(rt.shadow!==shadow) {
      shadow=rt.shadow;
      source=bind(grid,[{buffer:uniform},shadow.createView(),depthTest,view]);
    }
    if(rt.depth!==depth) {
      depth=rt.depth;
      resolve=bind(render,[{buffer:uniform},{buffer},depth.createView(),view,linear]);
    }
    inverse.fromArray(words).invert().toArray(values);
    device.queue.writeBuffer(buffer,0,values);
    const compute=encoder.beginComputePass({label:'Office light volume'});
    compute.setPipeline(grid);
    compute.setBindGroup(0,source);
    compute.dispatchWorkgroups(...passes);
    compute.end();
    const pass=encoder.beginRenderPass({label:'Air to first surface',
      colorAttachments:[{view:rt.light.createView(),loadOp:'load',storeOp:'store'}]});
    pass.setPipeline(render);
    pass.setBindGroup(0,resolve);
    pass.draw(3);
    pass.end();
  }
  return {draw,size,release(){depth=resolve=null;}};
}
