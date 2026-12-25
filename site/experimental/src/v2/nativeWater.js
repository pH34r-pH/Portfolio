import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_Z } from './deskBuilder.js';
import { NX, NZ, TROUGH_W, TROUGH_D, nominal } from './weirHydraulics.js';

// The shared material layout has only 2D bindings. Stack the 29 horizontal
// sections vertically without copying or resampling the 3D signed distance.
// Each hull is immutable. Cache its texture across swaps and stone motion.
const sections = new WeakMap();
function flatten(field) {
  if (!field) return null;
  if (sections.has(field)) return sections.get(field);
  const { data, width, height, depth } = field.image;
  const atlas = new THREE.DataTexture(data, width, height * depth, THREE.RedFormat);
  atlas.name = 'Weir contact sections';
  atlas.needsUpdate = true;
  sections.set(field, atlas);
  return atlas;
}

// Two exact 12-bit unsigned integers per float keep all eight ripple
// packets in four uniform vectors. Age is relative to the solver clock.
function pair(a, b) {
  const word = x => Math.max(0, Math.min(4095, Math.round(x)));
  return word(a) + 4096 * word(b);
}

export function waterMaterial(material) {
  const u = material.uniforms;
  if (!u) return null;
  if (u.uIntercepted) return {
    textures: [u.uBasinTex?.value],
    params: [1, u.uTime.value, u.uIntercepted.value, Number(!!u.uBasinTex)],
  };
  if (u.uWaveTex) {
    const phase = u.uWaterPhase.value;
    const hull = u.uHull?.value;
    const params = [0, phase, hull ? 1 : 0, u.uDetail.value,
      ...u.uPose.value.toArray(), ...u.uLandings.value.toArray()];
    for (const hit of u.uHits.value) {
      params.push(pair(hit.x * 3600 + 2048, (hit.y - WEIR_Z) * 16000 + 2048),
        pair((phase - hit.z) * 4096, hit.w * 1024));
    }
    return { textures: [u.uWaveTex.value, flatten(hull), u.uBedTex.value], params };
  }
  return u.uHasRefract && u.uLamp && !u.uProbe && !u.uTime && !u.uWindowMap
    ? { textures: [], params: [2, 0, 0, 0] } : null;
}

export const waterWGSL = /* wgsl */ `
const water_extent = vec2f(${TROUGH_W}, ${TROUGH_D});
const water_centre = vec2f(0., ${WEIR_Z});
const water_bedY = ${(DESK_Y - .04).toFixed(3)};
const water_level = water_bedY+${nominal};
const water_size = vec2f(${NX}., ${NZ}.);

// PlaneGeometry has V=1 on the far edge. The finite volume grid counts
// rows from that edge toward the viewer. Match the cubic reconstruction
// in both shader stages, including its half-texel offset at the walls.
fn water_grid(uv: vec2f) -> vec4f {
  let p = vec2f(uv.x, 1.-uv.y) * water_size - .5;
  let f = fract(p);
  let i = floor(p);
  let d = 1.-f;
  let w0 = d*d*d/6.;
  let w1 = (4.-6.*f*f+3.*f*f*f)/6.;
  let w3 = f*f*f/6.;
  let g = w0 + w1;
  let a = (i-.5+w1/g)/water_size;
  let b = (i+1.5+w3/(1.-g))/water_size;
  let lower = mix(textureSampleLevel(tex0,clampSampler,b,0.),
    textureSampleLevel(tex0,clampSampler,vec2f(a.x,b.y),0.),g.x);
  let upper = mix(textureSampleLevel(tex0,clampSampler,vec2f(b.x,a.y),0.),
    textureSampleLevel(tex0,clampSampler,a,0.),g.x);
  return mix(lower,upper,g.y);
}

fn water_sdf(p: vec3f) -> f32 {
  // Clamp to texel centres *inside* the current slice to avoid leaking
  // one slice into another at the front and back of the basin.
  let q = clamp(p,vec3f(0.),vec3f(144.,120.,28.));
  let low = floor(q.z);
  let st = q.xy + .5;
  let size = vec2f(145.,3509.);
  let a = textureSampleLevel(tex1,clampSampler,(st+vec2f(0.,121.*low))/size,0.).x;
  let b = textureSampleLevel(tex1,clampSampler,(st+vec2f(0.,121.*min(28.,low+1.)))/size,0.).x;
  return (mix(a,b,fract(q.z))*255.-128.)*.00025;
}

fn water_contact(local: vec2f, h: f32, m: u32, slopes: bool) -> vec3f {
  let pose = materials[m].p[1];
  let xy = vec2f(local.x-pose.x,h-.015-pose.y);
  let turn = mat2x2f(pose.z,-pose.w,pose.w,pose.z)*xy;
  let p = vec3f(turn.x,local.y,turn.y)*vec3f(1000.,1000.,500.)+vec3f(72.,60.,18.);
  let outside = max(vec3f(0.),abs(p-vec3f(72.,60.,14.))-vec3f(72.,60.,14.))*vec3f(.001,.001,.002);
  if (materials[m].p[0].z == 0. || max(outside.x,outside.y)>.026 || outside.z>.004) {
    return vec3f(0.,0.,.1);
  }
  let gap = water_sdf(p)+length(outside);
  var g = vec2f(0.);
  if (slopes && abs(gap)<.018) {
    let e = vec2f(1.5,0.);
    g = vec2f(water_sdf(p+e.xyy)-water_sdf(p-e.xyy),water_sdf(p+e.yxy)-water_sdf(p-e.yxy));
  }
  return vec3f(g/max(.0025,length(g)),gap);
}

fn waveHeight(uv: vec2f, m: u32) -> f32 {
  let local = (uv-.5)*vec2f(water_extent.x,-water_extent.y);
  let gap = max(.5*water_extent-abs(local),vec2f(0.));
  let h = water_grid(uv).r;
  let hull = water_contact(local,h,m,false);
  let meniscus = .0011*dot(exp(-gap/.0027),vec2f(1.))+.001*exp(-abs(hull.z)/.0027);
  return min(h+meniscus,.019+.019*smoothstep(0.,.006,min(gap.x,gap.y)));
}

fn water_packets(local: vec2f, m: u32) -> vec2f {
  var sum = vec2f(0.);
  for (var k=0u; k<8u; k++) {
    let entry = materials[m].p[3u+k/2u];
    let pair = vec2u(select(entry.xy,entry.zw,k%2u==1u));
    let age = f32(pair.y & 4095u)/4096.;
    if (age>.72) { continue; }
    let strength = f32(pair.y >> 12u)/1024.;
    let q = local-(vec2f(f32(pair.x & 4095u),f32(pair.x >> 12u))-2048.)/vec2f(3600.,16000.);
    let d = length(q);
    let lag = d-.36*age;
    let a = lag/(.012+.043*age);
    let envelope = exp(-a*a-4.5*age)*smoothstep(0.,.027,age);
    sum += q/max(d,.002)*(.16*strength*envelope*cos(lag*307.-a*a*.55));
  }
  return sum;
}

fn water_inlet(q: vec2f, phase: f32, t: f32) -> vec2f {
  let d = length(q);
  let wave = d*238.-t*65.+phase+sin(d*48.-t*13.+phase)*.78;
  let amp = exp(-d*14.)*(.073+.029*sin(t*8.-d*28.+phase));
  return q/max(.002,d)*amp*sin(wave);
}

fn water_swell(q: vec2f, t: f32, shift: f32) -> vec2f {
  let d = length(q);
  let phase = t*17.1-48.*d;
  let wave = sin(phase+.86*sin(shift+t*2.8-d*8.6));
  let tail = sin(phase*1.72+.89*sin(t*4.3-d*16.)+shift);
  return q/max(.004,d)*(.031*wave+.014*tail)*exp(-d*1.34);
}

fn water_normal(local: vec2f, m: u32, w: vec4f, hull: vec3f, walls: vec2f) -> vec3f {
  let land = materials[m].p[2];
  let t = materials[m].p[0].y;
  let source = (land.xy+land.zw)*.5;
  let mirror = vec2f(source.x,sign(local.y)*water_extent.y-source.y);
  let current = smoothstep(0.,.021,min(walls.x,walls.y));
  let wide = water_swell(local-source,t,.73)
    +.53*smoothstep(0.,.047,abs(local.y))*water_swell(local-mirror,t,2.17);
  let fine = water_inlet(local-land.xy,.21,t)+water_inlet(local-land.zw,1.96,t*.91)
    +water_packets(local,m);
  let drain = local-vec2f(.491,.047);
  var n = -w.gb+.37*exp(-abs(hull.z)/.0027)*hull.xy-.407*sign(local)*exp(-walls/.0027);
  n += wide*mix(.28,1.,current)*smoothstep(0.,.01215,hull.z);
  n += fine*mix(.33,1.,current)*(1.-smoothstep(.002,.006,length(fwidth(local))));
  n += drain/max(.0001,length(drain))*.058*exp(-length(drain)*63.);
  return normalize(vec3f(n.x,1.,n.y));
}

fn water_area(p: vec2f) -> f32 {
  let x = dpdx(p);
  let y = dpdy(p);
  return abs(x.x*y.y-x.y*y.x);
}

fn water_screen(point: vec3f) -> vec2f {
  let clip = frame.vp*vec4f(point,1.);
  return clip.xy/max(.0001,clip.w)*vec2f(.5,-.5)+.5;
}

// Refract to the first side or bed intersection, following the height
// encoded in the gravel alpha channel. Use the opaque HDR capture here
// so the submerged grate, shadow and moving stone retain their real light.
fn water_through(p: vec3f, ray: vec3f, n: vec3f, hull: f32, sun: f32) -> vec3f {
  let depth = max(.001,p.y-water_bedY);
  let local = p.xz-water_centre;
  let travel = (.5*water_extent-sign(ray.xz)*local)/max(abs(ray.xz),vec2f(.000001));
  let side = min(travel.x,travel.y);
  let floorT = depth/max(.2,-ray.y);
  let footprint = local+ray.xz*min(floorT,side);
  let st = footprint/vec2f(1.06,-.17)+.5;
  let gravel = smoothstep(.021,.027,length(footprint-vec2f(.491,.047)));
  let height = mix(.56,textureSampleLevel(tex2,clampSampler,st,0.).a,gravel);
  let dist = min(side,max(.001,depth-height*.012)/max(.2,-ray.y));
  let imageUV = water_screen(p+dist*ray);
  let edge = min(imageUV,1.-imageUV);
  let original = water_screen(p);
  let uv = mix(original,imageUV,smoothstep(.0,.01,min(edge.x,edge.y)));
  let lit = textureSampleLevel(background,clampSampler,uv,0.).rgb;
  let sunRay = refract(-frame.sun.xyz,n,.7502);
  let projection = p.xz+sunRay.xz*(depth/max(.25,-sunRay.y));
  let flux = water_area(p.xz)/max(water_area(projection),1e-10);
  let caustic = mix(1.,clamp(flux,.56,1.74),.69*sun);
  let walls = .5*water_extent-abs(local);
  let occlusion = (.56+.44*smoothstep(0.,.011,min(walls.x,walls.y)))*(.4+.6*smoothstep(0.,.016,hull));
  return lit*occlusion*caustic*exp(-vec3f(3.8,1.1,.85)*dist);
}

// Only a visible source can produce a hot glint. Project the actual
// 88 mm camera ring onto its own plane for broad and tiny lenses alike.
fn water_light(p: vec3f, ray: vec3f, shadow: vec3f, fresnel: f32) -> vec3f {
  let reflected = (frame.view*vec4f(ray,0.)).xyz;
  let origin = (frame.view*vec4f(p,1.)).xyz;
  let hit = origin.xy+reflected.xy*(-origin.z/max(.001,reflected.z));
  let distance = abs(length(hit)-.088);
  let aa = max(fwidth(distance)*.6,.0001);
  let tube = (1.-smoothstep(.0082-aa,.0082+aa,distance))*min(1.,.0082/aa);
  let ring = vec3f(1.,.975,.94)*(frame.ring.w/6.8)*step(0.,reflected.z)*35.*tube;
  let lamp = frame.lamp.xyz-p;
  let warm = pow(saturate(dot(normalize(lamp),ray)),85.)*frame.lamp.w/max(.095,dot(lamp,lamp));
  let sun = pow(saturate(dot(frame.sun.xyz,ray)),145.)*frame.sun.w;
  return fresnel*(ring*shadow.z+vec3f(1.,.79,.52)*warm*shadow.y*4.+frame.solar.rgb*sun*shadow.x*23.);
}

fn water_lens(v: Varying, m: u32, n: vec3f, shadow: vec3f, view: vec3f) -> vec4f {
  let sheet = materials[m].p[0].x == 1.;
  var normal = faceForward(n,-view,n);
  var coverage = 1.;
  var roll = 0.;
  var rib = 0.;
  if (sheet) {
    if (materials[m].p[0].w > .5 && v.world.y < water_level+.045) {
      let gridUV = (v.world.xz-water_centre)/vec2f(water_extent.x,-water_extent.y)+.5;
      let height = water_level+water_grid(gridUV).r;
      coverage = smoothstep(-.001,.006,v.world.y-height);
    }
    let t = 49.*(materials[m].p[0].y-v.uv.y);
    rib = sin(33.*v.uv.x+.82*sin(t+11.*v.uv.x)+.51*sin(t*1.72+v.uv.x*23.)+.2*sin(19.*v.uv.x+.41*t));
    // Surface tension rounds each free edge. Disturbances travel with
    // the sheet. The back surface bends the background a second time.
    let across = v.uv.x*2.-1.;
    roll = sign(across)*smoothstep(.70,1.,abs(across));
    normal = normalize(normal+vec3f(.03*sin(t),.041*cos(t*1.3),.147*rib+roll*.82));
  }
  let ray = reflect(-view,normal);
  let front = .0204+.9796*pow(1.-saturate(dot(normal,view)),5.);
  let internal = refract(-view,normal,.7502);
  let back = normalize(normal-vec3f(.014,.012,.25*rib+roll*1.25));
  let exitRay = refract(internal,back,1.333);
  let tir = dot(exitRay,exitRay)<.01;
  let film = 2.*front/(1.+front);
  let fresnel = select(front,select(film,1.,tir),sheet);
  let bend = (frame.view*vec4f(select(internal,exitRay,sheet)+view,0.)).xy;
  let pixels = select(9.,frame.size.y*mix(.036,.108,smoothstep(.005,.050,v.uv.y)),sheet);
  let uv = (v.position.xy+vec2f(1.,-1.)*bend*pixels)/frame.size.xy;
  let transmission = textureSampleLevel(background,clampSampler,uv,0.).rgb;
  let reflected = environment(v.world,ray,.095);
  let hot = water_light(v.world,ray,shadow,fresnel);
  let alpha = coverage*min(.99,select(.52,.87,sheet)+fresnel+length(hot));
  let edgeSky = vec3f(.71,.84,1.)*frame.time.y*(.055*abs(roll)+.028*rib*rib);
  return vec4f(mix(transmission,reflected,fresnel)+hot+edgeSky,alpha);
}

fn water(v: Varying, m: u32, n: vec3f, shadow: vec3f) -> vec4f {
  let view = normalize(frame.eye.xyz-v.world);
  if (materials[m].p[0].x != 0.) { return water_lens(v,m,n,shadow,view); }
  let local = v.world.xz-water_centre;
  let walls = max(.5*water_extent-abs(local),vec2f(0.));
  let w = water_grid(v.uv);
  let hull = water_contact(local,w.r,m,true);
  let normal = water_normal(local,m,w,hull,walls);
  let fresnel = .0204+.9796*pow(1.-saturate(dot(normal,view)),5.);
  let ray = reflect(-view,normal);
  let bed = water_through(v.world,refract(-view,normal,.7502),normal,hull.z,saturate(frame.sun.w/5.655)*shadow.x);
  let footprint = clamp(.102+length(fwidth(ray)),.102,.26);
  let reflected = environment(v.world,ray,footprint);
  let hot = water_light(v.world,ray,shadow,fresnel);
  let foam = smoothstep(.46,.98,w.a)*.105;
  let col = mix(bed,reflected,min(fresnel,.94))+hot;
  return vec4f(mix(col,vec3f(.58,.62,.65)*(.06+.94*frame.time.z),foam),.99);
}
`;
