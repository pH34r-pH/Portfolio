import { HALL } from './roomGeometrySpec.js';
import { filteredRoughnessWGSL } from './surfaceNormals.js';
import { CITY } from './bounceVolume.js';
import { reflectionWGSL } from './nativeReflections.js';
import { deskBounceWGSL } from './deskBounce.js';
import { deskOpeningWGSL } from './deskOpening.js';
import { surfaceReturnWGSL } from './surfaceReturn.js';

// Linear HDR. Distances are metres. Projection matrices retain Three's
// clip convention until rasterization, including the three shadow views.
export const frameWGSL = /* wgsl */ `
diagnostic(off, derivative_uniformity);
struct Source { point:vec4f, radiance:vec4f }
struct Frame {
  vp:mat4x4f, view:mat4x4f, lightVP:array<mat4x4f,3>,
  eye:vec4f, sun:vec4f, lamp:vec4f, ring:vec4f, size:vec4f, time:vec4f,
  solar:vec4f, task:vec4f, studio:vec4f, local:array<Source,8>, pane:vec4f,
}
`;
export const declarations = frameWGSL + /* wgsl */ `
struct Material {
  model:mat4x4f, normal:mat3x3f, base:vec4f, finish:vec4f, emission:vec4f,
  flags:vec4f, extra:vec4f, p:array<vec4f,8>,
}
// Pass materials by index. Copying this 320-byte struct into each call makes
// the compiler spill registers, which costs more than the shading itself.
struct Placement { transform:mat4x4f, color:vec4f }
struct Vertex {
  @location(0) pos:vec3f, @location(1) normal:vec3f, @location(2) uv:vec2f,
  @location(3) color:vec4f, @location(4) extra:vec4f, @location(5) trim:vec4f,
  @builtin(instance_index) index:u32, @builtin(vertex_index) vertexID:u32,
}
struct Varying {
  @invariant @builtin(position) position:vec4f, @location(0) @interpolate(perspective,centroid) world:vec3f,
  @location(1) @interpolate(perspective,centroid) normal:vec3f,
  @location(2) uv:vec2f, @location(3) color:vec4f, @location(4) extra:vec4f,
  @location(5) @interpolate(flat) flatExtra:vec4f, @location(6) local:vec3f,
  @location(7) @interpolate(flat) id:u32, @location(8) trim:vec4f,
}
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(1) var<storage,read> materials:array<Material>;
@group(0) @binding(2) var<storage,read> placements:array<Placement>;
@group(0) @binding(3) var<storage,read> opticsData:array<vec4f>;
@group(1) @binding(0) var clampSampler:sampler;
@group(1) @binding(1) var repeatSampler:sampler;
@group(1) @binding(2) var tex0:texture_2d<f32>;
@group(1) @binding(3) var tex1:texture_2d<f32>;
@group(1) @binding(4) var tex2:texture_2d<f32>;
@group(1) @binding(5) var tex3:texture_2d<f32>;
@group(1) @binding(6) var tex4:texture_2d<f32>;
@group(1) @binding(7) var tex5:texture_2d<f32>;
@group(1) @binding(8) var tex6:texture_2d<f32>;
@group(2) @binding(0) var background:texture_2d<f32>;
// The cropped mirror borrows the upper left of the main HDR snapshot.
// Keep the bilinear footprint inside the pixels written by this eye.
fn backgroundUV(uv:vec2f)->vec2f {
  let pixel=clamp(uv*frame.size.xy,vec2f(.5),frame.size.xy-.5);
  return pixel/vec2f(textureDimensions(background));
}
@group(2) @binding(1) var shadows:texture_depth_2d_array;
@group(2) @binding(2) var compare:sampler_comparison;
@group(2) @binding(3) var dayProbe:texture_2d<f32>;
@group(2) @binding(4) var nightProbe:texture_2d<f32>;
@group(2) @binding(5) var duskProbe:texture_2d<f32>;
fn gpuClip(p:vec4f)->vec4f {return vec4f(p.xy,.5*(p.z+p.w),p.w);}
`;

export const vertices = /* wgsl */ `
fn organic(c:vec3f,mark:vec3f,moss:bool)->vec3f {
  let light=max(.14,mark.y);
  if(moss){
    let seed=fract(19.4*mark.x+7.1*c.g);
    let base=mix(vec3f(.036,.025,.008),vec3f(.034,.078,.012),smoothstep(.03,.52,c.r));
    let tip=mix(vec3f(.062,.192,.039),vec3f(.295,.386,.052),mark.x);
    let straw=(1.-smoothstep(.12,.79,c.b))*smoothstep(.52,.94,seed)*smoothstep(.46,.95,c.r);
    let fresh=mix(base,tip,smoothstep(.08,.97,c.r)*(.62+.38*seed));
    return mix(fresh,vec3f(.211,.104,.022),straw)*mix(.68,1.13,c.g)*light*mix(.35,1.,c.r);
  }
  var leaf=mix(vec3f(.009,.032,.012),vec3f(.123,.243,.034),smoothstep(.14,1.,c.r));
  leaf*=mix(vec3f(.70,.79,1.),vec3f(1.22,1.12,.8),mark.x);
  leaf=mix(leaf,vec3f(.147,.213,.134),.39*(1.-smoothstep(.55,.83,c.g)));
  if(c.r>1.05){leaf=vec3f(.142,.056,.015);}
  return mix(leaf,vec3f(.096,.055,.024),c.b)*mix(.76,1.02,c.g)*light;
}
@vertex fn surface(in:Vertex)->Varying {
  let inst=placements[in.index];
  var v:Varying;
  v.id=u32(inst.color.w);
  let m=v.id;
  v.uv=in.uv;
  v.local=in.pos;
  v.extra=in.extra;
  v.flatExtra=in.extra;
  v.trim=in.trim;
  var p=in.pos;
  let kind=i32(materials[m].finish.w);
  if(kind==17){return photon(in,m);}
  if(kind==13){
    let h=p.y*.5+.5;
    let power=max(materials[m].p[0].x,0.);
    let edge=p.xz*(.012-.010*h)*sqrt(power)+materials[m].p[0].yz*h*h;
    p=vec3f(edge.x,.362+.043*h*power,edge.y);
  }
  if(kind==16 && materials[m].p[1].z>.5){
    if(in.trim.w==1.){p.x+=inst.transform[2].w*sign(p.z)*.28*max(0.,1.-p.y/.75);}
    if(in.trim.w==6.){p*=vec3f(1.,1.,1.)-vec3f(1.,0.,1.)*(1.-smoothstep(.2,.53,materials[m].p[1].y));}
  }
  if(kind==4){p=magnetic(p,in.extra.xyz,m);}
  v.world=(materials[m].model*inst.transform*vec4f(p,1.)).xyz;
  if(kind==5){v.world.y+=waveHeight(v.uv,m);}
  if(kind==10){
    v.extra=inst.transform[3];
    v.world=airborne(in.pos,in,m,kind);
  }
  if(kind==11){v.world=airborne(v.world,in,m,kind);}
  if(kind==16){v.extra=vec4f(inst.transform[0].w,inst.transform[1].w,inst.transform[2].w,0.);}
  let mat=mat3x3f(inst.transform[0].xyz,inst.transform[1].xyz,inst.transform[2].xyz);
  let scale=vec3f(dot(mat[0],mat[0]),dot(mat[1],mat[1]),dot(mat[2],mat[2]));
  v.normal=normalize(materials[m].normal*(mat*(in.normal/max(vec3f(1e-16),scale))));
  v.color=vec4f(inst.color.rgb,1.);
  if(kind<=1 && (u32(materials[m].p[0].x)&32u)!=0u){v.color*=in.color;}
  if(kind==0 && (u32(materials[m].p[0].x)&512u)!=0u){
    v.color=vec4f(organic(in.color.rgb,inst.color.rgb,(u32(materials[m].p[0].x)&4096u)!=0u),1.);
  }
  v.position=gpuClip(frame.vp*vec4f(v.world,1.));
  if(materials[m].flags.w>.5){
    let extent=footprint(in,m,kind);
    if(kind==9){v.color*=in.color;}
    let clip=extent*frame.size.zw;
    let minimum=vec2f(1.2)*v.position.w/frame.size.xy;
    let w=max(clip,minimum);
    v.position+=vec4f((in.uv*2.-1.)*w,0.,0.);
    v.color.a*=min(1.,clip.x/w.x);
  }
  return v;
}
`;

export const depthVertex = /* wgsl */ `
override lightIndex:u32=0u;
@vertex fn caster(in:Vertex)->@builtin(position) vec4f {
  let inst=placements[in.index];
  let m=u32(inst.color.w);
  var p=in.pos;
  if(materials[m].finish.w==4.){p=magnetic(in.pos,in.extra.xyz,m);}
  return gpuClip(frame.lightVP[lightIndex]*materials[m].model*inst.transform*vec4f(p,1.));
}
`;

export const lightVisibilityWGSL = deskOpeningWGSL + /* wgsl */ `
fn windowEdge(p:vec3f,d:vec3f)->f32{
  let t=(p.z+1.81)/max(.0001,-d.z);
  let at=p.xy+d.xy*t;
  let edge=vec2f(1.76,1.37)-abs(at-vec2f(0.,1.46));
  let width=max(.001,t*.00465);
  let bar=abs(abs(at.x)-1.16)-.031;
  return select(0.,smoothstep(-width,width,min(bar,min(edge.x,edge.y))),d.z<0.);
}
fn visibility(p:vec3f,n:vec3f)->vec3f {
  let q=p+n*.00055;
  var s=vec3f(0.);
  // Look for blockers only where a source can reach. That is a small part
  // of the room for the sun.
  if(frame.sun.w>.0001){
    let beam=windowEdge(p,frame.sun.xyz);
    if(beam>0.){s.x=beam*tapShadow(q,0,n)*frame.solar.w;}
  }
  if(frame.lamp.w>.0001){
    let axis=dot(normalize(p-frame.lamp.xyz),frame.task.xyz);
    if(axis>frame.task.w){s.y=smoothstep(frame.task.w,.973,axis)*tapShadow(q,1,n);}
  }
  if(frame.ring.w>.0001){
    let axis=dot(normalize(p-frame.ring.xyz),frame.studio.xyz);
    if(axis>frame.studio.w){s.z=smoothstep(frame.studio.w,.965,axis)*tapShadow(q,2,n);}
  }
  if(inKneehole(p)){
    if(s.x>0.){s.x*=deskAperture(p,frame.sun.xyz);}
    if(s.y>0.){s.y*=deskAperture(p,normalize(frame.lamp.xyz-p));}
    if(s.z>0.){s.z*=deskAperture(p,normalize(frame.ring.xyz-p));}
  }
  return s;
}
`;
export const illumination = reflectionWGSL + deskBounceWGSL + surfaceReturnWGSL + lightVisibilityWGSL + /* wgsl */ `
fn probeRGBM(t:texture_2d<f32>,uv:vec2f,lod:f32)->vec3f{
  if(textureDimensions(t).x<2u){return vec3f(0.);}
  let rgbm=textureSampleLevel(t,repeatSampler,uv,lod);
  return rgbm.rgb*(10.*rgbm.a);
}
// Parallax-correct the office probe against the room envelope. Limit
// highlight energy here. The three direct emitters have their own shadows.
fn reflectedRoom(p:vec3f,d:vec3f,rough:f32)->vec3f{
  let boundary=select(vec3f(-1.81,0.,-1.81),vec3f(1.81,2.95,1.81),d>vec3f(0.));
  let travel=abs(boundary-p)/max(abs(d),vec3f(.0001));
  var hit=p+d*min(travel.x,min(travel.y,travel.z));
  if(textureDimensions(captures).x>1u){
    if(p.y>.421 && d.y<-.001){
      let table=p+d*((.42-p.y)/d.y);
      if(all(abs(table.xz-vec2f(0.,-.58))<vec2f(.775,.41))){hit=table;}
    }
    return localRadiance(p,d,hit,rough);
  }
  let r=normalize(hit-vec3f(0.,.82,.35));
  let uv=vec2f(.5+atan2(r.x,-r.z)*.15915494,clamp(.5+asin(clamp(r.y,-1.,1.))*.31831,.001,.999));
  let level=clamp(log2(1.+rough*rough*260.),0.,8.);
  let ambient=mix(probeRGBM(nightProbe,uv,level),probeRGBM(dayProbe,uv,level),frame.time.z);
  let mixed=mix(ambient,probeRGBM(duskProbe,uv,level),frame.time.w*.88);
  return min(mixed,vec3f(.12+frame.time.y*1.22));
}
// The two large sources are limited by their real openings. Rough finishes
// see a much wider, dimmer lobe than polished fittings.
fn environment(pos:vec3f,dir:vec3f,rough:f32)->vec3f {
  return roomView(bounceAt(pos),pos,dir,rough);
}
fn opening(at:vec2f,extent:vec2f,w:f32)->f32 {
  let edge=extent-abs(at);
  return smoothstep(-w,w,min(edge.x,edge.y));
}
fn windowView(pos:vec3f,dir:vec3f,lobe:f32)->f32 {
  let t=(pos.z+1.81)/max(.0001,-dir.z);
  let at=pos.xy+dir.xy*t;
  let w=.008+lobe*(1.4+.58*t);
  let bars=1.-smoothstep(.03-w,.03+w,abs(abs(at.x)-1.16));
  return opening(at-vec2f(0.,1.46),vec2f(1.76,1.37),w)*(1.-bars*.9)*smoothstep(.0,.15,-dir.z);
}
fn corridorView(pos:vec3f,dir:vec3f,lobe:f32)->f32 {
  let t=(${HALL.x}-pos.x)/max(.0001,dir.x);
  let at=pos.zy+dir.zy*t-vec2f(${HALL.z},${((HALL.bottom + HALL.top) / 2).toFixed(3)});
  return opening(at,vec2f(${(HALL.width / 2).toFixed(3)},${((HALL.top - HALL.bottom) / 2).toFixed(3)}),.008+lobe*(1.4+.58*t))*smoothstep(.0,.15,dir.x);
}
fn roomView(soft:Bounce,pos:vec3f,dir:vec3f,rough:f32)->vec3f {
  let lobe=rough*rough;
  let dim=1./(1.+4.*lobe);
  let window=vec3f(.67,.83,1.)*frame.time.y*(1.15+1.5*max(dir.y,0.))+vec3f(${CITY.join()})*(1.-frame.time.z);
  // The volume smears both sources over every direction, which only a very
  // rough surface would. Anything smoother sees the dark room beside them.
  let smeared=bounceView(soft,dir);
  let room=mix(min(smeared,.45*soft.mean),smeared,smoothstep(.45,.9,rough));
  let outside=windowView(pos,dir,lobe);
  let corridor=corridorView(pos,dir,lobe);
  let sky=mix(mix(room,window,dim*outside),frame.pane.rgb,dim*corridor);
  if(rough>.51){return sky;}
  let amount=(1.-smoothstep(.21,.51,rough))*.57;
  let captured=reflectedRoom(pos,dir,rough);
  if(textureDimensions(captures).x==1u){
    return mix(sky,captured*mix(.2,1.,max(outside,corridor)),amount);
  }
  // Sharp rays trust local silhouettes, even across a bright opening.
  return mix(sky,captured,1.55*amount);
}
${filteredRoughnessWGSL}
fn brdf(l:vec3f,n:vec3f,v:vec3f,albedo:vec3f,f0:vec3f,r:f32)->vec3f {
  let nl=saturate(dot(n,l));
  let nv=max(.001,dot(n,v));
  let h=normalize(l+v);
  let nh=saturate(dot(n,h));
  let vh=saturate(dot(h,v));
  let a=r*r;
  let a2=a*a;
  let d=1.-nh*nh*(1.-a2);
  let dist=a2/(3.141593*d*d);
  let g=.5/max(.001,nl*mix(nv,1.,a)+nv*mix(nl,1.,a));
  let f=mix(f0,vec3f(1.),pow(1.-vh,5.));
  return nl*((1.-f)*albedo*.31831+f*g*dist);
}
// Step off a surface by about half a cell, clear of its own shadow in the
// volume. Checked against path-traced surfaces in test-room-bounce.mjs.
// Step just over half a reconstructed cell into the receiving half-space.
// Keep the coarser fallback's reach if visibility data is unavailable.
var<private> bounceReach:f32=0.;
var<private> probeVisibility:f32=1.;
// How squarely the unmapped surface faces the eye. A normal map must not turn
// a groove past the silhouette, where every finish becomes a mirror.
var<private> facing:f32=0.;

// The window and the room probe know nothing of the furniture. Take their
// occlusion from the soft light, relative to the middle of the room.
fn openness(soft:Bounce)->f32 {
  let open=textureSampleLevel(bounceGreen,clampSampler,vec3f(.55,.5,.6),0.).x;
  return saturate(1.6*soft.mean.g/max(open,1e-5));
}
fn lightSurface(p:vec3f,n:vec3f,base:vec3f,r:f32,metal:f32,ao:f32,s:vec3f,polish:f32,instrument:bool)->vec3f {
  let v=normalize(frame.eye.xyz-p);
  let f0=mix(vec3f(.04*polish),base,metal);
  let diffuse=base*(1.-metal);
  let l=frame.lamp.xyz-p;
  let ring=frame.ring.xyz-p;
  let key=frame.solar.rgb*(frame.sun.w*s.x);
  let lamp=vec3f(1.,.46,.18)*(frame.lamp.w*s.y/max(.018,dot(l,l)));
  let led=vec3f(1.,.925,.85)*(frame.ring.w*s.z/max(.08,dot(ring,ring)));
  var direct=key*brdf(frame.sun.xyz,n,v,diffuse,f0,r);
  direct+=lamp*brdf(normalize(l),n,v,diffuse,f0,max(r,.22));
  if(s.z>0.){
    let l=normalize(ring);
    let response=brdf(l,n,v,diffuse,f0,max(r,.28));
    let polished=1.-smoothstep(.14,.38,r);
    let image=optics_ring(p,reflect(-v,n),max(.003,r*r*.48));
    let edge=f0+(1.-f0)*pow(1.-saturate(dot(n,v)),5.);
    let tube=ringRadiance(image,s.z);
    let diffuseLED=led*diffuse*(1.-f0)*.31831*saturate(dot(n,l));
    direct+=mix(led*response,diffuseLED+edge*tube,polished);
  }
  let offset=max(bounceReach,2.2/f32(textureDimensions(bounceGreen).x));
  let soft=bounceAt(p+n*min(.2,offset));
  let contact=nearReturn(p,n);
  var fill=bounceFill(soft,n);
  // The probe already includes the room-scale bounce. Resolve just
  // the near field, with its own measured occlusion and colour return.
  fill*=1.-.61*contact.a+.54*contact.rgb;
  fill=deskIrradiance(p,n,fill);
  for(var i=0;i<8;i++) {
    let a=frame.local[i];
    let delta=a.point.xyz-p;
    let d=dot(delta,delta);
    let energy=dot(a.radiance.rgb,vec3f(1.));
    if(a.radiance.w==1.){fill+=a.radiance.rgb*lanternReturn(p,n,delta);}
    if(energy>0. && d*a.point.w<1. && dot(n,delta)>0.){
      let mask=transmission(-delta,sqrt(d),i32(a.radiance.w));
      let falloff=.32*saturate(dot(n,normalize(delta)))/max(.003,d);
      fill+=a.radiance.rgb*falloff*(1.-d*a.point.w)*mask;
    }
  }
  let f=mix(f0,vec3f(1.),pow(1.-saturate(max(dot(n,v),.8*facing)),5.)*(1.-r));
  let d=reflect(-v,n);
  var env:vec3f;
  if(instrument){env=instrumentRoom(p,d,r);}
  else{env=roomView(soft,p,d,r)*openness(soft);}
  if(inKneehole(p)){
    // A ray into the walnut or floor sees local bounce, not the skyline.
    // Diffuse irradiance follows the solid angle of the open front.
    let depth=max(0.,-.19-p.z);
    let access=1./(1.+depth*depth/.095);
    fill*=sqrt(access);
    env=mix(.28*fill,env*access,deskAperture(p,d));
  }
  // A crease that hides half the room hides most of its reflections.
  return direct+ao*(diffuse*fill+ao*probeVisibility*(1.-.68*contact.a)*env*f*(1.-.64*r));
}
`;
