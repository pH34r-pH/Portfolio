import { SCATTER } from './cameraScatter.js';

// Integrate an overlapping 8x8 tent at quarter resolution. Pair adjacent
// texels in a single linear read. The two phases of every 4:1 reduction
// overlap with complementary weights, so glints travel across cell edges
// without disappearing or jumping to a second image.
const reduceWGSL = /* wgsl */ `
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var linearSample:sampler;
@group(0) @binding(2) var result:texture_storage_2d<rgba16float,write>;

@compute @workgroup_size(8,8)
fn reduce(@builtin(global_invocation_id) id:vec3u) {
  let size=textureDimensions(result);
  if(any(id.xy>=size)){return;}
  // (1,3,5,7,7,5,3,1)/32 sampled at each pair's centre of mass.
  let shifts=array<f32,4>(-2.75,-11./12.,11./12.,2.75);
  let weight=array<f32,4>(.125,.375,.375,.125);
  let pitch=1./vec2f(size);
  let uv=(vec2f(id.xy)+.5)*pitch;
  var sum=vec3f(0.);
  for(var y=0;y<4;y++){
    for(var x=0;x<4;x++){
      let at=uv+vec2f(shifts[x],shifts[y])*.25*pitch;
      let c=max(vec3f(0.),textureSampleLevel(image,linearSample,at,0.).rgb);
      let luminance=dot(c,vec3f(.2126,.7152,.0722));
      sum+=c*(weight[x]*weight[y]*min(1.,${SCATTER.cap.toFixed(1)}/max(luminance,.0001)));
    }
  }
  textureStore(result,id.xy,vec4f(sum,1.));
}`;

// The sensor reads the same field for broad glare and the lens's
// horizontal streak. Expose this function to the point-source GPU test.
export const scatterWGSL=/* wgsl */ `
fn scattered(uv:vec2f,core:vec3f)->vec3f {
  let blur=textureSampleLevel(spread,linearSample,uv,0.).rgb;
  let c=mix(core,blur,f.focus.w);
  if(f.display.z<=.01){return c;}
  // Same paired five-cell anamorphic response as cameraOptics.js.
  let d=vec2f(1.2/f32(textureDimensions(spread).x),0.);
  let side=textureSampleLevel(spread,linearSample,uv-d,0.).rgb+
           textureSampleLevel(spread,linearSample,uv+d,0.).rgb;
  let wing=.375*blur+.3125*side;
  let gain=smoothstep(1.1,2.2,dot(max(wing,c),luma));
  return c+(wing-c)*vec3f(.76,.88,1.1)*(.09*f.display.z*gain);
}`;

export async function nativeScatter(device) {
  const module=device.createShaderModule({code:reduceWGSL,label:'Lens light spread'});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'reduce'}});
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  let field,groups;
  function release(){
    field?.destroy();
    groups=field=undefined;
  }
  function reduce(encoder,image){
    const w=Math.ceil(image.width/4),h=Math.ceil(image.height/4);
    if(field?.width!==w || field.height!==h){
      release();
      field=device.createTexture({label:'Lens light spread',size:[w,h],format:'rgba16float',
        usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});
      groups=new WeakMap();
    }
    // Temporal reconstruction alternates two inputs of the same size.
    if(!groups.has(image)){
      const entries=[image.createView(),sampler,field.createView()].map((resource,binding)=>({binding,resource}));
      groups.set(image,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries}));
    }
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,groups.get(image));
    pass.dispatchWorkgroups(Math.ceil(w/8),Math.ceil(h/8));
    pass.end();
    return field;
  }
  return {reduce,release};
}
