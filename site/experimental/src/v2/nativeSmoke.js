// The thermal solver has a compact live prefix. Stream one parcel per
// instance. The vertex index supplies the four corners without an index
// buffer or a second copy of the particle positions.
const stride=6;
export const smokeLayout={
  arrayStride:stride*Float32Array.BYTES_PER_ELEMENT,stepMode:'instance',
  attributes:[{shaderLocation:0,offset:0,format:'float32x3'},
    {shaderLocation:1,offset:12,format:'float32'},{shaderLocation:2,offset:16,format:'float32'},
    {shaderLocation:3,offset:20,format:'float32'}],
};

function stream(device,g,remove) {
  const count=g.attributes.position.count;
  const data=new Float32Array(count*stride);
  const vertex=device.createBuffer({label:'Incense parcels',size:data.byteLength,
    usage:GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST});
  function release(){
    vertex.destroy();
    g.removeEventListener('dispose',release);
    remove();
  }
  g.addEventListener('dispose',release);
  let version;
  function update(start,end){
    const {position,radius,density,secondary}=g.attributes;
    const next=[start,end,position.version,radius.version,density.version,secondary.version].join('/');
    if(version===next || start>=end) return;
    const p=position.array;
    for(let i=start,j=start*stride;i<end;i++,j+=stride) {
      data[j]=p[i*3];
      data[j+1]=p[i*3+1];
      data[j+2]=p[i*3+2];
      data[j+3]=radius.array[i];
      data[j+4]=density.array[i];
      data[j+5]=secondary.array[i];
    }
    device.queue.writeBuffer(vertex,4*start*stride,data,start*stride,(end-start)*stride);
    version=next;
  }
  return {vertex,smoke:true,count,release,update};
}

export function smokeCache(device) {
  const cache=new WeakMap();
  return g=>{
    let mesh=cache.get(g);
    if(mesh && mesh.count!==g.attributes.position.count){mesh.release();mesh=null;}
    if(!mesh){
      mesh=stream(device,g,()=>cache.delete(g));
      cache.set(g,mesh);
    }
    const {start,count}=g.drawRange;
    const end=Math.min(mesh.count,start+count);
    mesh.update(start,end);
    return {mesh,start,count:end-start};
  };
}

export const smokeWGSL=/* wgsl */ `
struct Smoke {
  @builtin(position) clip:vec4f,
  @location(0) corner:vec2f,
  @location(1) @interpolate(flat) light:vec4f,
  @location(2) @interpolate(flat) falloff:f32,
}
// Normalized Henyey-Greenstein scattering. The sunlight travels *from*
// the window, so the plume brightens as the eye turns into the beam.
fn smokePhase(cosine:f32)->f32 {
  let g=.46;
  let d=1.+g*g-2.*g*clamp(cosine,-1.,1.);
  return .07957747*(1.-g*g)*inverseSqrt(d)/d;
}
fn smokeLight(p:vec3f,m:u32)->vec3f {
  crispShadow=true;
  let s=visibility(p,vec3f(0.));
  let eye=normalize(frame.eye.xyz-p);
  let sky=bounceAt(p);
  var incident=mix(sky.mean,bounceView(sky,-eye),.46);
  incident+=frame.solar.xyz*(frame.sun.w*s.x*smokePhase(dot(-frame.sun.xyz,eye)));
  let bulb=p-frame.lamp.xyz;
  let lamp=frame.lamp.w*s.y*smokePhase(dot(normalize(bulb),eye))/max(.018,dot(bulb,bulb));
  let led=p-frame.ring.xyz;
  let ring=frame.ring.w*s.z*smokePhase(dot(normalize(led),eye))/max(.08,dot(led,led));
  incident+=vec3f(1.,.46,.18)*lamp+vec3f(1.,.925,.85)*ring;
  let delta=p-materials[m].p[0].xyz;
  let ember=materials[m].p[0].w/(.006+12.*dot(delta,delta));
  return incident*vec3f(.78,.84,.91)+vec3f(.75,.27,.06)*ember;
}

@vertex fn smokeVertex(@location(0) pos:vec3f,@location(1) radius:f32,
    @location(2) density:f32,@location(3) secondary:f32,@builtin(vertex_index) id:u32)->Smoke {
  // issue() puts the placement index in the upper bits of firstVertex.
  let m=u32(placements[id>>2u].color.w);
  let corner=2.*vec2f(f32(id&1u),f32((id>>1u)&1u))-1.;
  let p=(materials[m].model*vec4f(pos,1.)).xyz;
  if(behindPane(p)){return Smoke(vec4f(2.,2.,2.,1.),corner,vec4f(0.),0.);}
  let clip=gpuClip(frame.vp*vec4f(p,1.));
  let scale=length(materials[m].model[0].xyz);
  let pixels=radius*scale*particle_lens()/max(.05,clip.w);
  // Closed-form line integral through a spherical Gaussian, convolved
  // with the pixel variance. Projected mass remains pi*r^2*density/3.
  let variance=.19*pixels*pixels+1./12.;
  let extent=min(60.,3.5*sqrt(variance));
  let depth=density*pixels*pixels/(6.*variance);
  let rgb=smokeLight(p,m)*(1.+secondary*vec3f(.78,.84,.91));
  let offset=corner*2.*extent*clip.w/frame.size.xy;
  return Smoke(clip+vec4f(offset,0.,0.),corner,vec4f(rgb,depth),.5*extent*extent/variance);
}
@fragment fn smokeFragment(v:Smoke)->@location(0) vec4f {
  // Optical depths add across overlapping parcels. Resolve the plume
  // with a smooth radial kernel even when one parcel is subpixel.
  let depth=exp(-v.falloff*dot(v.corner,v.corner))*v.light.w;
  let alpha=1.-exp(-depth);
  return vec4f(v.light.rgb,alpha);
}
`;
