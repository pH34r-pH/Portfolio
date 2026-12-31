import { CITY } from './cityProjection.js';
import { skyGrid, AIR_RANGE, medium, airColour, sheetDistance, lightningScatter } from './shinjukuVolume.js';

// Grid directions are fixed to the window, independent of FOV, head rotation
// and camera jitter. Each column stores the integral up to successive depths.
// Layers are packed vertically into the district's spare 2D material slot.
const angle=CITY.azimuth*Math.PI/180;
const field = /* wgsl */ `
struct Weather {
  state:vec4f, water:vec4f, clock:vec4f, sun:vec4f, eye:vec4f, vp:mat4x4f
}
@group(0) @binding(0) var<uniform> w:Weather;
@group(0) @binding(1) var clouds:texture_2d<f32>;
@group(0) @binding(2) var heights:texture_2d<f32>;
@group(0) @binding(3) var repeatMap:sampler;
@group(0) @binding(4) var linearMap:sampler;
@group(0) @binding(5) var volume:texture_storage_2d<rgba16float,write>;

fn noise(p:vec2f)->f32 {
  let uv=floor(p)+smoothstep(vec2f(0),vec2f(1),fract(p));
  return textureSampleLevel(clouds,repeatMap,(uv+.5)/128.,0.).r;
}
fn deck(at:vec2f)->f32 {
  let p=at+vec2f(14.,2.);
  return .69*noise(p)+.31*noise(mat2x2f(2.3,1.48,-1.48,2.3)*p);
}
fn sunlight(p:vec3f,drift:vec2f)->f32 {
  let cover=w.state.z;
  let sun=w.sun.xyz;
  if(cover>=.98 || sun.y<=0.){return 0.;}
  let t=max(0.,800.-340.*cover-p.y)/max(.065,sun.y);
  let shade=smoothstep(.628,.878,deck((p.xz+sun.xz*t-drift)*.0052)+.48*cover);
  let direct=(1.-smoothstep(.16,.98,cover))*(1.-(.19+.75*cover)*shade);
  if(direct<.01 || length(p.xz)>690.){return direct;}
  let basis=mat2x2f(${-Math.sin(angle)},${-Math.cos(angle)},${-Math.cos(angle)},${Math.sin(angle)});
  let uv=.5+(vec2f(${CITY.east},${CITY.north})+basis*(p.xz-vec2f(0.,${CITY.pane})))/1600.;
  let axis=basis*sun.xz/1600.;
  var shadow=0.;
  for(var j=0;j<5;j++){
    let r=12.*exp2(f32(j));
    let roof=255.*textureSampleLevel(heights,linearMap,uv+axis*r,0.).r;
    let gap=roof-(p.y+${CITY.drop-CITY.eye}+r*sun.y);
    let width=6.+.11*r;
    shadow=max(shadow,smoothstep(-width,width,gap));
  }
  return direct*(1.-.89*shadow);
}
fn cell(p:vec3f)->vec4f {
  let drift=vec2f(1.75*w.clock.y-1.7*w.clock.x,.4*w.clock.y);
  let qAir=(p.xz-.76*drift)*.007+p.y*vec2f(.0013,-.0017);
  let vapour=.71*deck(qAir)+.29*noise(qAir*4.2+vec2f(.25,p.y*.025));
  let blocks=noise(p.xz*.061);
  let direct=sunlight(p,drift);
  let fog=w.state.w;
  let rain=w.water.x;
  let snow=w.water.y;
  let extinction=w.water.w;
  ${medium(true)}
}

override layers:u32;
// Test a direction against the four view planes. Expand by a full atlas
// cell in both angular axes so every bilinear neighbour is current even
// during a fast pan or a change in the reconstruction jitter.
fn outside(ray:vec3f,size:vec2u)->bool {
  let clip=w.vp*vec4f(ray,0.);
  let rows=transpose(w.vp);
  let limit=3.141593*(1./f32(size.x-1u)+1./f32(size.y-1u));
  let dx=sign(clip.x)*rows[0].xyz-rows[3].xyz;
  let dy=sign(clip.y)*rows[1].xyz-rows[3].xyz;
  return any(abs(clip.xy)>clip.w+limit*vec2f(length(dx),length(dy)));
}
@compute @workgroup_size(8,8)
fn integrate(@builtin(global_invocation_id) id:vec3u) {
  let size=textureDimensions(volume)/vec2u(1,layers+1);
  let a=(vec2f(id.xy)/vec2f(size-1u)-.5)*3.14159265;
  let ray=vec3f(sin(a.x)*cos(a.y),sin(a.y),-cos(a.x)*cos(a.y));
  if(outside(ray,size)){return;}
  let eye=w.eye.xyz;
  let pane=clamp((eye.z-(${CITY.pane}))/max(.001,-ray.z),0.,8.);
  let origin=eye+pane*ray;
  var sum=vec4f(0.);
  var start=0.;
  textureStore(volume,id.xy,sum);
  for(var i=1u;i<=layers;i++){
    let end=${AIR_RANGE}.*f32(i*(i+1u))/f32(layers*(layers+1u));
    let sample=cell(origin+ray*(.5*(start+end)));
    let tau=sample.x*(end-start);
    let weight=exp(-sum.x)*(1.-exp(-tau));
    sum+=vec4f(tau,sample.yzw*weight);
    textureStore(volume,id.xy+vec2u(0,i*size.y),sum);
    start=end;
  }
}
`;

export const skyPathWGSL = /* wgsl */ `
fn sky_path(ray:vec3f,d:f32)->vec4f {
  let size=textureDimensions(tex6);
  let levels=select(${skyGrid(false)[2]}.,${skyGrid(true)[2]}.,size.x==${skyGrid(true)[0]}u);
  let a=vec2f(atan2(ray.x,max(.00001,-ray.z)),asin(clamp(ray.y,-1.,1.)));
  let extent=vec2f(size)/vec2f(1.,levels+1.);
  let uv=(.5+(a/3.14159265+.5)*(extent-1.))/vec2f(size);
  let layer=sqrt(.25+levels*(levels+1.)*saturate(d/${AIR_RANGE}.))-.5;
  let low=min(levels-1.,floor(layer));
  let step=vec2f(0.,1./(levels+1.));
  let a0=textureSampleLevel(tex6,clampSampler,uv+step*low,0.);
  let a1=textureSampleLevel(tex6,clampSampler,uv+step*(low+1.),0.);
  // Interpolate in metres rather than in the nonlinear layer coordinate.
  let fraction=(layer-low)*(layer+low+1.)/(2.*(low+1.));
  return mix(a0,a1,fraction);
}
fn sky_light(ray:vec3f,mu:f32,light:vec3f,w:SkyWeather)->vec3f {
  let fog=w.fog;
  let cover=w.cover;
  let day=w.day;
  let dusk=w.dusk;
  let rain=w.rain;
  let snow=w.snow;
  ${airColour(true)}
}
fn sky_lightning(bolt:vec3f,ray:vec3f,d:f32,tau:f32)->f32 {
  ${lightningScatter(true)}
}
fn sky_sheet(x:f32,span:f32)->f32 {
  ${sheetDistance(true)}
}
`;

export async function createSkyVolume(device,mobile) {
  const size=skyGrid(mobile);
  const [width,height,layers]=size;
  const texture=device.createTexture({label:'Shinjuku air',size:[width,height*(layers+1)],format:'rgba16float',
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING});
  const view=texture.createView();
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{
    module:device.createShaderModule({code:field,label:'Shinjuku weather'}),entryPoint:'integrate',constants:{layers}}});
  const values=new Float32Array(36);
  const uniform=device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const linear=device.createSampler({magFilter:'linear',minFilter:'linear'});
  const repeat=device.createSampler({magFilter:'linear',minFilter:'linear',addressModeU:'repeat',addressModeV:'repeat'});
  let clouds,roofs,binding,pending=false;
  function prepare(def,maps) {
    const noise=maps.view(def.textures[2]),heights=maps.view(def.textures[4]);
    if(noise!==clouds || heights!==roofs) {
      clouds=noise;
      roofs=heights;
      const slots=[{buffer:uniform},clouds,roofs,repeat,linear,view];
      binding=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
        entries:slots.map((resource,binding)=>({binding,resource}))});
    }
    for(let i=0;i<16;i++) values[i]=def.params[i];
    pending=true;
  }
  function draw(encoder,words) {
    if(!pending) return;
    pending=false;
    values.set(words.subarray(80,84),16);
    values.set(words.subarray(0,16),20);
    device.queue.writeBuffer(uniform,0,values);
    const pass=encoder.beginComputePass({label:'Shinjuku air columns'});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,binding);
    pass.dispatchWorkgroups(width/8,height/8);
    pass.end();
  }
  return {view,prepare,draw,size};
}
