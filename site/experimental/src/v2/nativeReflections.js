import { OIL } from './roomGeometrySpec.js';
import {
  STATIONS, SHADOW_LAYER, PROBE_W, PROBE_H, PROBE_BYTES, radianceByte,
} from './reflectionLayout.js';

// Decode before convolution. Averaging log-encoded bytes would make a bright
// window vanish far too soon on brushed metal. Solid angle shrinks at the poles.
const energy=Float32Array.from({length:256},(_,i)=>(2**(i*10/255)-1)/128);
export function blurRadiance(source,w,h) {
  const dest=new Uint8Array(w*h*SHADOW_LAYER);
  for(let row=0;row<h*SHADOW_LAYER;row+=2){
    const a=Math.sin(Math.PI*((row%h)+.5)/h);
    const b=Math.sin(Math.PI*((row%h)+1.5)/h);
    for(let col=0;col<w;col+=2){
      const base=(row*w+col)*4;
      for(let c=0;c<3;c++){
        const i=base+c,j=i+w*4;
        const upper=energy[source[i]]+energy[source[i+4]];
        const lower=energy[source[j]]+energy[source[j+4]];
        dest[row*w+2*col+c]=radianceByte((a*upper+b*lower)/((a+b)*2));
      }
    }
  }
  return dest;
}

export async function localReflections(device) {
  const create=(size,mipLevelCount)=>device.createTexture({label:'Furnished room radiance and visibility',
    size,mipLevelCount,format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  try {
    const response=await fetch(new URL('../../assets/v4/room-reflections.bin',import.meta.url));
    let data=new Uint8Array(await response.arrayBuffer());
    if(!response.ok || data.length!==PROBE_BYTES) throw new Error('Invalid reflection atlas');
    const levels=7;
    const atlas=create([PROBE_W,PROBE_H,SHADOW_LAYER+1],levels);
    for(let i=0;i<levels;i++){
      const w=PROBE_W>>i,h=PROBE_H>>i;
      device.queue.writeTexture({texture:atlas,mipLevel:i},data,{bytesPerRow:w*4,rowsPerImage:h},
        [w,h,i?SHADOW_LAYER:SHADOW_LAYER+1]);
      if(i<levels-1) data=blurRadiance(data,w,h);
    }
    return atlas.createView();
  } catch(error) {
    console.warn('Using room envelope reflections',error);
    return create([1,1,1],1).createView({dimension:'2d-array'});
  }
}

const coords=station=>'vec3f('+station.map(v=>v.toFixed(4)).join(',')+')';
export const reflectionWGSL=/* wgsl */`
@group(2) @binding(9) var captures:texture_2d_array<f32>;
fn panorama(ray:vec3f)->vec2f {
  let dir=ray*inverseSqrt(max(1e-9,dot(ray,ray)));
  return vec2f(.5+atan2(dir.x,-dir.z)*.15915494,.5+asin(clamp(dir.y,-1.,1.))*.31830989);
}
fn hdrLayer(uv:vec2f,index:i32,lod:f32)->vec3f {
  let rgb=textureSampleLevel(captures,repeatSampler,uv,index,lod).rgb;
  return (exp2(rgb*10.)-1.)/128.;
}
fn stationRadiance(p:vec3f,ray:vec3f,at:vec3f,origin:vec3f,base:i32,r:f32)->vec3f {
  // First project against the room envelope, then intersect the reflected
  // ray with the measured range shell. Never step behind the reflecting point.
  let rel=p-origin;
  let uv=panorama(at-origin);
  let encoded=textureSampleLevel(captures,repeatSampler,vec2f(uv.x,clamp(uv.y,.004,.996)),base,0.).a;
  let range=(exp2(encoded*8.)-1.)/32.;
  let forward=dot(rel,ray);
  let disc=range*range-dot(rel,rel)+forward*forward;
  let hit=min(length(at-p),sqrt(max(0.,disc))-forward);
  let weight=smoothstep(0.,.01,disc)*smoothstep(.012,.09,hit);
  let corrected=mix(at-origin,rel+ray*hit,weight);
  let lod=clamp(log2(1.+110.*r*r),0.,6.);
  let margin=exp2(lod)*.004;
  let st=panorama(corrected);
  let q=vec2f(st.x,clamp(st.y,margin,1.-margin));
  let day=hdrLayer(q,base,lod);
  let night=hdrLayer(q,base+1,lod);
  let light=mix(night,day*clamp(frame.time.y+.14,.25,1.15),frame.time.z);
  return mix(light,hdrLayer(q,base+2,lod),frame.time.w);
}
fn localRadiance(p:vec3f,d:vec3f,at:vec3f,r:f32)->vec3f {
  let near=1.-smoothstep(.48,1.05,length(p-${coords(STATIONS[0])}));
  let inlet=1.-smoothstep(.155,.475,length(p-${coords(STATIONS[1])}));
  var result=vec3f(0.);
  if(near<1.){result=stationRadiance(p,d,at,${coords(STATIONS[2])},6,r);}
  if(near>0. && inlet<1.){result=mix(result,stationRadiance(p,d,at,${coords(STATIONS[0])},0,r),near);}
  if(inlet>0.){result=mix(result,stationRadiance(p,d,at,${coords(STATIONS[1])},3,r),inlet);}
  return result;
}
fn sourceDepth(pixel:vec2i,id:i32)->f32 {
  let st=vec2i(pixel.x & ${PROBE_W-1},clamp(pixel.y,0,${PROBE_H-1}));
  let bytes=textureLoad(captures,st,${SHADOW_LAYER},0);
  return dot(select(bytes.rg,bytes.ba,id==2),vec2f(.255,65.28));
}
// Only the low sand bed receives this return. The roof, posts, curb and
// stones are already in the visibility integral. Raking changes the normal.
fn lanternReturn(p:vec3f,n:vec3f,delta:vec3f)->f32 {
  let uv=(p.xz-${coords(OIL.sand.centre)}.xz)/vec2f(${OIL.sand.size.join()})+.5;
  if(p.y>.025 || p.y<.004 || any(abs(uv-.5)>vec2f(.5)) || textureDimensions(captures).x==1u){return 0.;}
  let flux=textureSampleLevel(captures,clampSampler,uv,1,0.).a;
  let facingRoof=clamp(dot(n,delta+vec3f(0.,.05,0.))/(delta.y+.05),0.,1.8);
  return flux*flux*facingRoof;
}
fn transmission(ray:vec3f,distance:f32,id:i32)->f32 {
  if(id==0 || textureDimensions(captures).x==1u){return 1.;}
  let position=panorama(ray)*vec2f(${PROBE_W}.,${PROBE_H}.)-.5;
  let pixel=vec2i(floor(position));
  let z=vec4f(sourceDepth(pixel,id),sourceDepth(pixel+vec2i(1,0),id),
             sourceDepth(pixel+vec2i(0,1),id),sourceDepth(pixel+vec2i(1),id));
  let bias=.002+distance*.013;
  let visible=smoothstep(vec4f(distance-2.*bias),vec4f(distance),z);
  let f=fract(position);
  let pair=mix(visible.xz,visible.yw,f.x);
  return mix(pair.x,pair.y,f.y);
}
`;
