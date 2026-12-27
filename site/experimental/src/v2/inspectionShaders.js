import { foliageWGSL } from './foliageGPU.js';
import { rootWGSL } from './domotoRoots.js';
import { GRID_SAMPLES } from './fieldTiles.js';
import { yaw } from './domotoStudy.js';
import { WINDOW } from './roomGeometrySpec.js';
import { mappedNormalWGSL, filteredRoughnessWGSL } from './surfaceNormals.js';

export const inspectionFrame = /* wgsl */ `
struct Frame {
  clip:mat4x4f, sunMap:mat4x4f, lampMap:mat4x4f,
  eye:vec4f, sun:vec4f, lamp:vec4f, axis:vec4f,
  weather:vec4f, raster:vec4f, air:vec4f,
  barkUv:vec4f, barkFinish:vec4f,
}
// Let side views retain grit along the rim. The shared cut still
// excludes the far corners, where the coarser bed takes over.
const FADE_RADIUS=1.16;
fn pot(v:vec3f)->vec3f {
  let xz=mat2x2f(${Math.cos(yaw)},${-Math.sin(yaw)},${Math.sin(yaw)},${Math.cos(yaw)})*v.xz;
  return vec3f(xz.x,v.y,xz.y);
}
fn potClip(v:vec3f)->vec4f {
  return frame.clip*vec4f(pot(v)+vec3f(-1.32,0.,-.78),1.);
}
`;
const shared = /* wgsl */ `
struct Skin { color:vec3f, normal:vec3f, roughness:f32, transmission:f32 }
struct Grain { place:vec4f, look:vec4f }

@group(0) @binding(0) var<uniform> frame:Frame;
@group(1) @binding(0) var<uniform> kind:u32;
@group(2) @binding(0) var sunDepth:texture_depth_2d;
@group(2) @binding(1) var lampDepth:texture_depth_2d;
@group(2) @binding(2) var compare:sampler_comparison;
@group(2) @binding(3) var fines:texture_2d<f32>;
@group(2) @binding(4) var linearSampler:sampler;
@group(2) @binding(5) var<storage, read> grains:array<Grain>;
@group(2) @binding(6) var<storage, read> pages:array<u32>;
@group(2) @binding(7) var bark:texture_2d<f32>;
@group(2) @binding(8) var barkNormal:texture_2d<f32>;
@group(2) @binding(9) var barkRoughness:texture_2d<f32>;
${mappedNormalWGSL}
${filteredRoughnessWGSL}

fn hash(p:vec2f)->f32 {
  let a=fract(p.xyx*vec3f(.1031,.103,.0973));
  let b=a+dot(a,a.yzx+33.33);
  return fract((b.x+b.y)*b.z);
}
fn noise(p:vec2f)->f32 {
  let i=floor(p); let f=fract(p); let t=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2f(1.,0.)),t.x),mix(hash(i+vec2f(0.,1.)),hash(i+1.),t.x),t.y);
}
fn bump(n:vec3f,p:vec3f,h:f32)->vec3f {
  let x=dpdx(p); let y=dpdy(p); let a=cross(y,n); let b=cross(n,x);
  let det=dot(a,x);
  let grad=dpdx(h)*a+dpdy(h)*b;
  return normalize(n-grad*sign(det)/max(abs(det),1e-11));
}
fn film(linear:vec3f)->vec3f {
  let c=max(linear*frame.eye.w,vec3f(.00001));
  let c1=.80*c+vec3f(dot(c,vec3f(.0424,.0784,.0792)));
  let t=saturate((log2(c1)+12.47393)/16.5);
  let u=t*t; let v=u*u;
  let tone=15.5*v*u-40.14*v*t+31.96*v-6.868*u*t+.4298*u+.1191*t-.00232;
  return saturate(1.25*tone-vec3f(dot(tone,vec3f(.053,.098,.099))));
}

// Use the same mullions and frame aperture as the office. The distant
// skyline occlusion changes slowly enough to evaluate at the pot centre.
fn aperture(p:vec3f,d:vec3f)->f32 {
  if (d.z>=-.001) {return 0.;}
  let slope=d.xy/(-d.z);
  let span=p.z-(${WINDOW.glassZ});
  let ray=p.xy+span*slope;
  let jamb=abs(ray-vec2f(0.,${WINDOW.centreY}))+abs(slope)*vec2f(${WINDOW.revealX},${WINDOW.revealY});
  var edge=vec2f(${WINDOW.halfWidth},${WINDOW.halfHeight})-jamb;
  edge.x=min(edge.x,abs(abs(ray.x)-${WINDOW.mullionX})-${WINDOW.mullionHalf}-${WINDOW.mullionReveal}*abs(slope.x));
  let disk=max(vec2f(.0008),${WINDOW.solarHalfAngle}*span/(-d.z)*sqrt(1.+slope*slope));
  let open=smoothstep(-disk,disk,edge);
  return open.x*open.y;
}
fn shadow(map:texture_depth_2d,m:mat4x4f,p:vec3f)->f32 {
  let c=m*vec4f(p,1.);
  let pos=c.xyz/c.w;
  let uv=pos.xy*vec2f(.5,-.5)+.5;
  if(kind!=6u){return textureSampleCompareLevel(map,compare,uv,pos.z);}
  // The ceramic rim magnifies each shadow texel across several pixels.
  // A separable tent follows the sub-texel position in four bilinear
  // comparisons. Leave individual needles and tiny soil flecks alone.
  let size=vec2f(textureDimensions(map));
  let grid=uv*size-.5;
  let f=fract(grid);
  let center=floor(grid)+.5;
  let lo=(center-(1.-f)/(3.-2.*f))/size;
  let hi=(center+1.+f/(1.+2.*f))/size;
  let w=.25+.5*f;
  let a=textureSampleCompareLevel(map,compare,lo,pos.z);
  let b=textureSampleCompareLevel(map,compare,vec2f(hi.x,lo.y),pos.z);
  let c0=textureSampleCompareLevel(map,compare,vec2f(lo.x,hi.y),pos.z);
  let d=textureSampleCompareLevel(map,compare,hi,pos.z);
  return mix(mix(a,b,w.x),mix(c0,d,w.x),w.y);
}
fn response(s:Skin,v:vec3f,l:vec3f)->vec3f {
  let cosine=dot(s.normal,l);
  let h=normalize(v+l);
  let a=max(.006,pow(s.roughness,4.));
  let nh=saturate(dot(s.normal,h));
  let denom=nh*nh*(a-1.)+1.;
  let spec=.013*a/(denom*denom);
  return (s.color+spec)*max(cosine,0.)+s.color*vec3f(.71,1.21,.42)*s.transmission*max(-cosine,0.);
}
fn illuminate(s:Skin,p:vec3f,ao:f32)->vec3f {
  let v=normalize(frame.eye.xyz-p);
  let warm=vec3f(1.,.56,.25);
  let sky=vec3f(.82,.91,1.)*(.033+frame.weather.x)+frame.weather.z*vec3f(.43,.57,.93);
  let fill=sky*(.36+.19*s.normal.y)+warm*(frame.lamp.w*.093);
  var rgb=s.color*fill*mix(.28,1.,ao);
  if(frame.sun.w>.001) {
    let light=frame.sun.xyz;
    let lightMask=aperture(p,light)*shadow(sunDepth,frame.sunMap,p+light*.00032);
    let daylight=mix(vec3f(1.,.91,.79),vec3f(1.,.53,.29),frame.weather.y);
    rgb+=response(s,v,light)*daylight*(lightMask*frame.sun.w*1.16);
  }
  if(frame.lamp.w>.001) {
    let delta=frame.lamp.xyz-p;
    let l=normalize(delta);
    let mask=smoothstep(frame.axis.w,frame.air.z,dot(l,frame.axis.xyz));
    let lit=shadow(lampDepth,frame.lampMap,p+l*.00044);
    rgb+=response(s,v,l)*warm*(.77*frame.lamp.w*mask*lit/max(.27,dot(delta,delta)));
  }
  if(frame.weather.w>.001) {rgb+=response(s,v,v)*frame.weather.w*.50;}
  return rgb;
}
`;

const plant = /* wgsl */ `
struct Vertex {
  @location(0) p:vec3f, @location(1) n:vec3f, @location(2) color:vec3f, @location(3) uv:vec2f,
  @location(4) ambient:f32, @location(5) x:vec4f, @location(6) y:vec4f, @location(7) z:vec4f,
  @location(8) center:vec4f, @location(9) traits:vec4f,
}
struct Leaf {
  @builtin(position) clip:vec4f, @location(0) world:vec3f, @location(1) normal:vec3f,
  @location(2) pigment:vec4f, @location(3) uv:vec2f, @location(4) traits:vec2f,
}
fn position(a:Vertex)->vec3f {
  var p=a.p;
  if(kind==1u) { p=tuftPoint(p,a.color,a.traits.x); }
  if(kind==2u) {
    let arc=vec2f(sin(a.traits.z*62.8318),cos(a.traits.z*43.173));
    let offset=sin(a.traits.z*91.412+p.z*7.5+p.x*9.);
    let t=clamp(p.z,0.,1.2);
    let angle=t*arc.y*.34;
    let xy=p.xy+arc*vec2f(.14,.12)*t*t+vec2f(.011*t*offset,-.06*arc.x*abs(p.x));
    p=vec3f(mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle))*xy,p.z);
  }
  return (mat4x4f(a.x,a.y,a.z,a.center)*vec4f(p,1.)).xyz;
}
@vertex fn solar(a:Vertex)->@builtin(position) vec4f {return frame.sunMap*vec4f(position(a),1.);}
@vertex fn oil(a:Vertex)->@builtin(position) vec4f {return frame.lampMap*vec4f(position(a),1.);}
@vertex fn plant(a:Vertex)->Leaf {
  var p=position(a);
  var col=a.color;
  var n=a.n;
  var ao=a.ambient;
  let hue=a.traits.x;
  if(kind==1u) {
    col=tuftPigment(col,hue,a.traits.y);
    n=tuftNormal(n,a.color,hue);
  } else if(kind==2u) {
    col=mix(vec3f(.014,.034,.012),vec3f(.12,.24,.034),a.color.r);
    col=mix(col,vec3f(.094,.052,.025),a.color.b);
    ao=a.traits.y;
    let phase=dot(p,vec3f(8.,12.,-7.))+.9*a.traits.z;
    p.x+=frame.air.y*a.p.z*a.p.z*(.46+.5*sin(3.1*frame.air.x+phase));
  }
  let b=mat3x3f(a.x.xyz,a.y.xyz,a.z.xyz);
  let scale2=vec3f(dot(b[0],b[0]),dot(b[1],b[1]),dot(b[2],b[2]));
  let norm=normalize(b*(n/max(scale2,vec3f(1e-12))));
  return Leaf(frame.clip*vec4f(p,1.),p,norm,vec4f(col,ao),a.uv,vec2f(a.color.r,fract(19.4*hue+7.1*a.color.g)));
}
`;

const solid = /* wgsl */ `
// Share the same world-space grain between the bed and the finer
// displaced pages. A top projection alone streaks down steep clods.
fn mineral(st:vec3f,n:vec3f)->vec4f {
  let w=n*n;
  return w.x*textureSample(fines,linearSampler,st.zy)
        +w.y*textureSample(fines,linearSampler,st.xz)
        +w.z*textureSample(fines,linearSampler,st.xy);
}
fn material(a:Leaf,n:vec3f)->Skin {
  let col=a.pigment.xyz; let p=a.world;
  if (kind==1u || kind==3u) {return leafSkin(kind==1u,p,n,a.uv,col,a.traits);}
  if (kind==2u) {return Skin(col,n,.5,.19);}
  if (kind==7u) {return rootSkin(p,n,a.uv,col);}
  if (kind==4u) {
    let st=(p-vec3f(-1.32,.36,-.78))*34.;
    let clay=mineral(st,n);
    let fine=textureSample(fines,linearSampler,mat2x2f(1.86,-1.38,1.38,1.86)*st.xz+.013*clay.ba);
    let relief=.67*clay.r+.21*fine.r+.12*clay.a;
    let value=.52+.94*relief+.37*(clay.g-.5)+.31*(fine.b-.5)+.47*smoothstep(.8,.98,clay.b);
    return Skin(col*value,bump(n,p,relief*.00021),.74+.16*clay.r,0.);
  }
  if(kind==5u){
    let uv=a.uv*frame.barkUv.xy+frame.barkUv.zw;
    let albedo=textureSample(bark,linearSampler,uv).rgb;
    let normal=textureSample(barkNormal,linearSampler,uv).xyz*2.-1.;
    let tangent=vec3f(normal.xy*frame.barkFinish.xy,max(normal.z,.25));
    let grain=mappedNormal(n,p,uv,tangent);
    let width=textureSample(barkRoughness,linearSampler,uv).g*frame.barkFinish.z;
    return Skin(col*albedo*frame.barkFinish.w,grain,filteredRoughness(grain,width),0.);
  }
  let st=vec2f(.67*p.x-.74*p.z,p.y+.41*p.x+.37*p.z);
  let kiln=textureSample(fines,linearSampler,st*vec2f(26.,48.));
  return Skin(col*(.74+.20*kiln.g),bump(n,p,kiln.r*.000018),.69,0.);
}
@fragment fn shade(a:Leaf)->@location(0) vec4f {
  let n=normalize(a.normal);
  let toEye=frame.eye.xyz-a.world;
  let skin=material(a,select(-n,n,dot(n,toEye)>0.));
  return vec4f(film(illuminate(skin,a.world,a.pigment.a)),1.);
}
`;

const surface = /* wgsl */ `
struct Fleck {
 @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) light:vec3f,
 @location(2) st:vec3f, @location(3) normal:vec3f,
}
@vertex fn surface(@builtin(vertex_index) vertex:u32,@builtin(instance_index) i:u32)->Fleck {
  let sample=grains[pages[i]*${GRID_SAMPLES}u+vertex];
  let p=pot(sample.place.xyz)+vec3f(-1.32,0.,-.78);
  let clip=potClip(sample.place.xyz);
  let d=sample.place.xz/vec2f(.165,.115);
  let xz=vec2f(sample.place.w,sample.look.x);
  let n=pot(vec3f(xz.x,sqrt(max(.0,1.-dot(xz,xz))),xz.y));
  let rgb=illuminate(Skin(sample.look.yzw,n,.74,0.),p,.87);

  return Fleck(clip,d,rgb,(p-vec3f(-1.32,.36,-.78))*34.,n);
}
@fragment fn grain(a:Fleck)->@location(0) vec4f {
  let d=dot(a.uv,a.uv);
  // Keep coverage continuous across pages with different sample spacing.
  let radius=length(2.*a.clip.xy/frame.raster.xy-1.);
  let coverage=(1.-smoothstep(.42,FADE_RADIUS,radius))*(1.-smoothstep(.97,1.,d));
  // Preserve the fine pigment even where a single triangle spans
  // several pixels. Centre on the texture mean so distant mips are neutral.
  let clay=mineral(a.st,normalize(a.normal));
  let pigment=1.+dot(clay-vec4f(.337,.506,.5,.5),vec4f(.54,.28,.26,.18));
  return vec4f(film(a.light*pigment),coverage);
}
`;

export const inspectionShaders = [inspectionFrame,shared,foliageWGSL,rootWGSL,plant,solid,surface].join('\n');
