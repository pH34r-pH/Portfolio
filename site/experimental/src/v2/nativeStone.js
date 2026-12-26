import * as THREE from 'three';
import { mineralWGSL } from './mineralDetail.js';

// Stack slices of the carving's periodic mineral volume. Pad top and
// bottom with a wrapped row so bilinear filtering never crosses slices.
const atlases = new WeakMap();
function mineralAtlas(volume) {
  if (atlases.has(volume)) return atlases.get(volume);
  const { width, height, depth, data } = volume.image;
  const stride = height + 2;
  const rows = new Uint8Array(width * stride * depth);
  for (let z = 0; z < depth; z++) {
    const start = z * width * height;
    const end = start + width * height;
    const offset = z * width * stride;
    rows.set(data.subarray(end - width, end), offset);
    rows.set(data.subarray(start, end), offset + width);
    rows.set(data.subarray(start, start + width), offset + width * (height + 1));
  }
  const map = new THREE.DataTexture(rows, width, stride * depth, THREE.RedFormat);
  map.name = 'Carved stone mineral sections';
  map.needsUpdate = true;
  atlases.set(volume, map);
  volume.addEventListener('dispose', () => {
    map.dispose();
    atlases.delete(volume);
  });
  return map;
}

export function stoneTextures(data, textures) {
  if (!data.runoff?.value) return 0;
  textures[6] = data.runoff.value;
  if (!data.mineral) return 1;
  textures[5] = mineralAtlas(data.mineral);
  if (!data.vesicles) return 3;
  textures[4] = data.vesicles;
  return 2;
}

export const stoneWGSL = /* wgsl */ `
${mineralWGSL}
struct Stone {
  color:vec3f, relief:f32, rough:f32, reflectance:f32, coat:f32, wet:f32,
}

// Periodic trilinear sampling. Fade the subpixel component toward the
// mean of this uniform noise field as the footprint exceeds a lattice cell.
fn stone_inclusion(p:vec3f)->f32 {
  let q=fract(p)*32.;
  let z=q.z-.5;
  let low=(floor(z)+32.)%32.;
  let high=(low+1.)%32.;
  let rows=(vec2f(low,high)*34.+q.y+1.)/1088.;
  let a=textureSampleLevel(tex5,repeatSampler,vec2f(p.x,rows.x),0.).r;
  let b=textureSampleLevel(tex5,repeatSampler,vec2f(p.x,rows.y),0.).r;
  let footprint=32.*max(length(dpdx(p)),length(dpdy(p)));
  return mix(mix(a,b,fract(z)),.5,smoothstep(.65,2.,footprint));
}

fn stone_river(p:vec3f,uv:vec2f,y:f32,spray:f32,base:vec3f)->Stone {
  let mottling=textureSample(tex0,repeatSampler,uv*vec2f(11.,7.)).g;
  let film=max(1.-smoothstep(.408,.432,y+.006*mottling),smoothstep(.02,.87,spray+.025*mottling));
  let chip=sin(614.*p.x+5.*sin(p.z*90.))*.00048+sin(1222.*p.z-1513.*p.x)*.00016;
  let seam=chip+p.y+.36*p.x-.26*p.z+.0018*sin(p.x*106.)+.0007*sin(p.z*157.+p.x*44.)+mottling*.005;
  let width=max(fwidth(seam),.00014);
  let vein=seam-.023+.0022*sin(p.x*61.+p.z*35.);
  var calcite=1.-smoothstep(.00018,.00056+width,abs(seam-.022));
  calcite+=.38*(1.-smoothstep(.00007,.00021+width,abs(vein)))*smoothstep(-.03,.02,p.x);
  calcite*=max(0.,.56+.41*sin(p.z*104.-p.x*119.)+.16*sin(p.y*1140.));
  // Wear recesses the softer vein by a few tens of microns. The water
  // film levels that groove. Filter the same seam for all three signals.
  calcite*=min(1.,.0006/width);
  let rock=base*mix(1.34,.65,film)*(.96+mottling)+vec3f(.19,.17,.14)*calcite;
  let relief=-.000023*calcite*(1.-.84*film);
  let rough=mix(.34-.072*calcite,.13,film)+min(.06,mottling*.32);
  return Stone(rock,relief,rough,mix(.029+.014*saturate(calcite),.007,film),mix(.08,1.,film),film);
}

fn stone_basalt(p:vec3f,uv:vec2f,grain:f32,film:f32)->Stone {
  let st=uv+vec2f(grain-.5,stone_inclusion(p.zyx*47.)-.5)*vec2f(.0014,.0028);
  let pit=textureSample(tex4,repeatSampler,vec2f(st.x,clamp(st.y,.00196,.99804)));
  let ground=stone_inclusion(p*4.7);
  let sediment=smoothstep(.50,.82,ground*.46+grain*.18+stone_inclusion(p*1.63)*.36);
  var rock=mix(vec3f(.058,.061,.065),vec3f(.139,.111,.085),sediment);
  rock*=(.49+.51*ground+.55*pit.b)*(1.-.85*pit.g);
  rock+=(.042*pit.a+.21*smoothstep(.71,1.,pit.a))*vec3f(1.,.95,.86);
  let relief=.000086*pit.b+.000117*pit.a+.000048*grain-.00076*pit.r;
  let rough=mix(.75,.21,film)+.11*(pit.b-.5)+.14*pit.g;
  let coat=film*(1.-.88*pit.g);
  let f0=mix((.023+.014*pit.a)*(1.-.8*pit.g),.005,coat);
  return Stone(rock*mix(1.16,.4,film),relief,rough,f0,coat,film);
}

// The awning, fishing basket, bindings and planks use distinct incisions.
// The entire object still intersects one continuous jade mineral field.
fn stone_jade(local:vec3f,detail:vec3f,grain:f32,film:f32)->Stone {
  let band=vec3f(local.x-.33*local.y,local.y+.44*local.x,local.z+.18*local.y);
  let p=band*vec3f(.95,2.2,1.67);
  let aggregate=stone_inclusion(p*7.64);
  let cloud=stone_inclusion(p+.026*(aggregate-.5));
  let stria=stone_inclusion(p*2.95+.015*grain);
  let stain=.57*cloud+.29*stria+.14*aggregate;
  let vein=1.-smoothstep(.014,.077,abs(stain-.56+.025*(grain-.5)));
  var stone=mix(vec3f(.008,.092,.045),vec3f(.033,.308,.168),smoothstep(.19,.61,stain));
  stone=mix(stone,vec3f(.345,.628,.452),smoothstep(.54,.79,stain));
  stone*=1.-vec3f(.62,.39,.46)*vein;
  stone+=.051*smoothstep(.72,.90,.43*aggregate+.57*grain);
  let cut=saturate(1.-abs(detail.z-vec4f(1.,2.,3.,4.)));
  let pixel=max(length(dpdx(local)),length(dpdy(local)));
  let angle=atan2(abs(local.z),max(.0001,local.y-.012));
  let loom=vec2f(local.x*520.,sign(local.z)*angle*14.)+.27*vec2f(aggregate,stria);
  let matting=.5*dot(cos(6.283*loom+vec2f(.48,.55)*sin(3.1416*loom.yx)),vec2f(1.));
  let groove=abs(fract((local.z+.0002)*196.)-.5);
  let joins=(1.-smoothstep(.014,.044+clamp(pixel*150.,0.,.44),groove))*(1.-smoothstep(.001,.004,pixel))*cut.y;
  let cuts=(1.-smoothstep(.00035,.0012,pixel))*
    (cut.x*matting+.66*cut.z*cos(local.y*5280.)+cut.w*sin(local.y*7840.));
  let relief=.000013*grain+.000012*aggregate+.000057*cuts-.00024*joins;
  let rough=mix(.245,.148,film)+.048*(grain-.5)+.032*vein;
  stone*=(1.08+.108*cuts-.41*joins)*mix(1.,.79,film)*detail.x;
  return Stone(stone,relief,rough,mix(.049-.01*joins,.011,film),.23+.67*film,film);
}

fn stone_scatter(axis:vec3f,n:vec3f,view:vec3f,thin:f32)->f32 {
  let rim=1.-saturate(dot(view,n));
  let wrap=.24*saturate(1.-abs(dot(n,axis)));
  let forward=pow(saturate(dot(-view,axis)),3.);
  return wrap*(.23+thin)+thin*(.28+.68*forward+.38*rim*rim)*saturate(-dot(n,axis));
}

fn stone_backlight(p:vec3f,n:vec3f,thin:f32,color:vec3f,s:vec3f)->vec3f {
  let view=normalize(frame.eye.xyz-p);
  let lamp=frame.lamp.xyz-p;
  let led=frame.ring.xyz-p;
  let key=frame.solar.rgb*frame.sun.w*s.x*stone_scatter(frame.sun.xyz,n,view,thin);
  let warm=frame.lamp.w*s.y*stone_scatter(normalize(lamp),n,view,thin)/max(.018,dot(lamp,lamp));
  let fill=frame.ring.w*s.z*stone_scatter(normalize(led),n,view,thin)/max(.08,dot(led,led));
  let radiance=key+vec3f(1.,.46,.18)*warm+vec3f(1.,.925,.85)*fill;
  return radiance*sqrt(max(color,vec3f(0.)))*vec3f(.37,.78,.56)*.31831;
}

fn stone_finish(v:Varying,model:f32,n0:vec3f,base:vec3f,uv:vec2f)->vec4f {
  let spray=textureSampleLevel(tex6,clampSampler,.5+v.local.xz/.132,0.).r;
  var stone:Stone;
  var n=n0;
  if(model<1.5){
    stone=stone_river(v.local,uv,v.world.y,spray,base);
  } else {
    let grain=stone_inclusion(v.local*31.);
    let water=1.-smoothstep(.406,.424,v.world.y+.003*(grain-.5));
    let film=max(water,smoothstep(.015,.86,spray+.025*grain));
    if(model<2.5){stone=stone_basalt(v.local,v.uv,grain,film);}
    else{stone=stone_jade(v.local,v.extra.xyz,grain,film);}
  }
  let dx=dpdx(v.world);
  let dy=dpdy(v.world);
  let a=cross(dy,n);
  let b=cross(n,dx);
  let det=dot(dx,a);
  let grad=(dpdx(stone.relief)*a+dpdy(stone.relief)*b)*sign(det);
  n=normalize(n-grad/max(abs(det),1e-11));
  // Fold the water coating into one dielectric lobe to reuse the existing
  // shadow lookups and parallax-corrected room reflection once per pixel.
  let coat=stone.coat*mix(.046,.0204,stone.wet);
  let f0=stone.reflectance*(1.-coat)+coat;
  let coatShare=coat/max(.001,f0);
  let rough=mix(stone.rough,mix(.26,.105,stone.wet),coatShare);
  let aa=filteredRoughness(n,rough);
  let s=visibility(v.world,normalize(v.normal));
  var color=lightSurface(v.world,n,stone.color,aa,0.,1.,s,f0/.04,false);
  if(model>2.5){color+=stone_backlight(v.world,n,v.extra.y,stone.color,s);}
  return vec4f(color,1.);
}
`;
