import { opticsParams } from './nativeOptics.js';

// Match the attributes and units of the live simulations. Weather uses
// instanced quads, while the thermal column and dust are expanded points.
export function particleMaterial(u, mat) {
  if (u.domoto) return { kind: 9, params: [2, u.domoto.value] };
  if (u.uEmber) return { kind: 8, params: [
    ...u.uEmber.value.toArray(), u.uHeat.value,
    u.uDay.value, u.uSunPower.value, u.uRing.value,
  ] };
  if (u.uStorm) return { kind: 10, params: [
    u.uOpacity.value, Number(!!mat.defines?.SNOW), u.uWind.value, u.uTravel.value,
    u.uTime.value, u.uStorm.value, u.uDay.value, u.uFlash.value,
    ...u.uColor.value.toArray(), u.uExtinction.value,
    ...u.uStrike.value.toArray(), 0, ...u.uSunDir.value.toArray(),
  ] };
  if (u.uCloud) return { kind: 11, params: [
    u.uTime.value, u.uPixelRatio.value, u.uSun.value, u.uLamp.value,
    u.uRing.value, u.uTwilight.value,
  ] };
  if (u.daylight) return { kind: 16, params: [
    ...u.daylight.value.toArray(), u.airLoss.value, u.rainfall.value,
    Number(!!mat.defines?.WALK), Number(!!mat.defines?.PARKED), ...u.sunRay.value.toArray(),
  ] };
  if (u.fieldHeight) return { kind: 9, params: [
    1, u.uTreeSky.value, u.uCyclesTwilight.value, u.uCyclesLightning.value,
    ...u.uGroveEnergy.value.toArray(), u.uGroveRing.value,
  ] };
  // The visible gem owns the plane upload. Its photons only need the
  // optical constants, which stay identical when the user changes cuts.
  if (u.uDispersion) return { kind: 17, params: opticsParams(u) };
  return { kind: 9, params: [0, u.uDayFactor?.value ?? 0] };
}

export const particlesWGSL = /* wgsl */ `
fn particle_lens() -> f32 {
  return .5 * frame.size.y * length(vec3f(frame.vp[0].y,frame.vp[1].y,frame.vp[2].y));
}
// Project R * diag(scale^2) * transpose(R) through the actual camera
// Jacobian. Keep the covariance cross-term for grazing needles and the pot.
fn particle_ellipse(p: vec3f, a: vec4f, b: vec4f) -> vec4f {
  let c = mat3x3f(a.xyz,vec3f(a.y,a.w,b.x),vec3f(a.z,b.x,b.y));
  let cam = frame.view*vec4f(p,1.);
  let invZ = 1./max(.05,-cam.z);
  let basis = transpose(frame.view);
  let x = basis[0].xyz + basis[2].xyz*cam.x*invZ;
  let y = basis[1].xyz + basis[2].xyz*cam.y*invZ;
  let screen = vec3f(dot(x,c*x),dot(y,c*y),dot(x,c*y));
  let pixel = 1./(particle_lens()*invZ);
  let blur = .24*pixel*pixel;
  let det = max(0.,screen.x*screen.y-screen.z*screen.z);
  let gain = sqrt(det/max(1e-23,det+blur*(screen.x+screen.y+blur)));
  return vec4f(screen.xy+blur,screen.z,gain);
}
fn particle_tree(v: Varying, q: vec2f, t: f32) -> vec4f {
  let e = particle_ellipse(v.world,v.extra,v.trim);
  let xy = q * 2.65;
  let corr = clamp(e.z*inverseSqrt(max(1e-23,e.x*e.y)),-.99999,.99999);
  let d2 = (dot(xy,xy)-2.*corr*xy.x*xy.y)/(1.-corr*corr);
  let packed = u32(round(v.trim.z));
  let opacity = f32(packed & 255u)/255.;
  let alpha = e.w*opacity*exp(-.5*d2);
  if (alpha < .006) { discard; }
  let n = normalize(v.normal);
  let view = normalize(frame.eye.xyz-v.world);
  let light = frame.lamp.xyz-v.world;
  let lamp = normalize(light);
  let warm = vec3f(1.,.56,.25)*(.71*frame.lamp.w/5.32/max(.27,dot(light,light)));
  let skyAccess = f32(packed >> 16u)/255.;
  let thin = f32((packed >> 12u)&15u)/15.;
  let rough = f32((packed >> 8u)&15u)/15.;
  let leaf = smoothstep(.18,.56,thin);
  let sky = mix(vec3f(.90,.96,1.04),vec3f(1.08,.82,.69),frame.time.w)*frame.time.y;
  let ambient = sky*(.46+.52*skyAccess+.14*n.y)+warm*mix(.061,.235,leaf)*(.65+.68*skyAccess);
  let transport = u32(round(v.trim.w));
  let k = min(3u,u32(t));
  let bins = transport >> (4u*k);
  let solar = mix(f32(bins&15u),f32((bins >> 4u)&15u),t-f32(k))/15.;
  let sun = frame.solar.xyz*(frame.sun.w/5.655)*solar*windowEdge(v.world,frame.sun.xyz);
  let task = warm*(f32(transport >> 20u)/15.)*smoothstep(frame.task.w,.973,dot(-lamp,frame.task.xyz));
  let ns = dot(n,frame.sun.xyz);
  let nl = dot(n,lamp);
  let through = vec3f(.62,1.,.40)*thin*.25;
  let back = max(0.,-dot(view,frame.sun.xyz));
  let key = 1.34*sun*(max(ns,0.)*(1.-thin*.25)+through*(.86+1.52*back*back)*max(-ns,0.));
  let lampLight = task*(max(nl,0.)*(1.-thin*.25)+through*max(-nl,0.));
  let shine = max(0.,dot(n,normalize(frame.sun.xyz+view)));
  let sheen = .029*(1.-rough)*sun*max(0.,ns)*pow(shine,mix(68.,7.,rough));
  let toEye = frame.eye.xyz - v.world;
  let ring = (frame.ring.w/6.8)*(.08+.48*max(dot(n,view),0.))/max(.9,dot(toEye,toEye));
  let grey = dot(v.color.rgb,vec3f(.213,.715,.072));
  let wood = mix(vec3f(grey),v.color.rgb,.54)*vec3f(.75,.77,.78);
  let rho = mix(wood,v.color.rgb*vec3f(.84,.81,.89),leaf);
  return vec4f(rho*(ambient+key+lampLight+.065+ring)+sheen,alpha);
}
fn footprint(in: Vertex, m: u32, kind: i32) -> vec2f {
  if (kind == 9 && materials[m].p[0].x > 1.5) {
    return 2.65*sqrt(particle_ellipse(in.pos,in.extra,in.trim).xy);
  }
  let radius = in.trim.x * length(materials[m].model[0].xyz);
  if (kind == 9 && materials[m].p[0].x < .5) { return vec2f(radius); }
  let p = (materials[m].model * vec4f(in.pos,1.)).xyz;
  let depth = max(.05,-(frame.view*vec4f(p,1.)).z);
  let pixel = depth / max(1.,particle_lens());
  if (kind == 8) { return vec2f(min(radius,46.*pixel)); }
  if (kind == 11) {
    let size = clamp(2.6*in.extra.z*materials[m].p[0].y/max(.35,depth),1.2,6.5);
    return vec2f(.5*size*pixel);
  }
  return vec2f(clamp(.92*radius+.225*pixel,.5*pixel,7.5*pixel));
}

fn particle_weather(q: vec2f, seed: vec4f, m: u32) -> vec3f {
  let time = materials[m].p[1].x;
  let phase = seed.w * 6.283185;
  var radius = .32 + seed.z*seed.z*28.;
  let limits = vec2f(2.13,1.91) + radius*vec2f(1.48,1.02);
  let shear = .77 + .24*seed.z + .14*seed.x;
  let snow = materials[m].p[0].y > .5;
  let fall = select(6.1+4.8*seed.w,.5+1.34*seed.w,snow);
  let gust = time*1.73 + .37*radius;
  var dx = materials[m].p[0].w*shear;
  if (snow) {
    dx = .29*dx + .18*sin(time*1.4+phase) + .19*sin(time*.77+radius);
    radius += .13*sin(time*.89+2.*phase);
  } else {
    dx += .21*sin(gust);
  }
  let offset = fract(seed.xy + vec2f(dx,-fall*time)/(2.*limits))*2.-1.;
  let center = vec3f(offset*limits + vec2f(0.,1.4), -1.83-radius);
  let dist = distance(center,frame.eye.xyz);
  var delta: vec2f;
  if (snow) {
    let flutter = sin(phase + time*(1.6+seed.y));
    let size = min(.009*dist,.005+.012*seed.w);
    let scale = max(.0024*dist,size);
    let angle = phase + flutter*.48;
    let axis = vec2f(cos(angle),sin(angle));
    delta = mat2x2f(axis,vec2f(-axis.y,axis.x)) * (q*vec2f(.92,.68+.26*flutter)*scale);
  } else {
    let wind = materials[m].p[0].z*shear + .3633*cos(gust);
    let velocity = (frame.view * vec4f(wind,-fall,0.,0.)).xy;
    let side = normalize(vec2f(velocity.y+.0001,-velocity.x));
    let shutter = .0035+.002*seed.w+.0018*materials[m].p[1].y;
    delta = side*q.x*max(.0015,dist*.0012) + velocity*q.y*shutter*smoothstep(-.25,3.,dist);
  }
  return center + (transpose(frame.view)*vec4f(delta,0.,0.)).xyz;
}

fn airborne(pos: vec3f, in: Vertex, m: u32, kind: i32) -> vec3f {
  if (kind == 10) {
    return particle_weather(in.pos.xy*2.,placements[in.index].transform[3],m);
  }
  let seed = in.extra.xyz;
  let t = materials[m].p[0].x * .14 * seed.y;
  return pos + vec3f(sin(t+seed.x)*.14+cos(t*.6+seed.z*4.)*.06,
                     sin(t*.75+seed.x*1.7)*.09,cos(t*.85+seed.x*.9)*.12);
}

fn particle_rain(v: Varying, m: u32) -> vec4f {
  let q = v.local.xy*2.;
  let seed = v.extra;
  let dist = distance(frame.eye.xyz,v.world);
  let radius = max(0.,-1.83-v.world.z);
  let offset = abs(v.world.xy-vec2f(0.,1.4))/(vec2f(2.13,1.91)+radius*vec2f(1.48,1.02));
  let margin = 1.-smoothstep(vec2f(.87,.85),vec2f(1.),offset);
  let edge = margin.x * margin.y * exp(-dist*materials[m].p[2].w);
  let day = materials[m].p[1].z;
  let ray = normalize(v.world-frame.eye.xyz);
  let glow = smoothstep(.73,1.,dot(ray,materials[m].p[4].xyz))*day;
  var color = materials[m].p[2].xyz*(.83+.24*seed.x+.64*glow) + vec3f(.35,.165,.055)*((1.-day)/(1.+.85*radius*radius));
  if (materials[m].p[1].w > .0001) {
    let scatter = smoothstep(.62,1.,dot(ray,normalize(materials[m].p[3].xyz-v.world)));
    color += vec3f(.86,1.08,1.41)*materials[m].p[1].w*(.64+1.64*scatter);
  }
  var alpha: f32;
  if (materials[m].p[0].y > .5) {
    let flutter = sin(seed.w*6.283185+materials[m].p[1].x*(1.6+seed.y));
    let size = min(.009*dist,.005+.012*seed.w);
    let lobe = exp(-dot(q,q)*2.6)*(1.-smoothstep(.73,1.,dot(q,q)));
    alpha = lobe*(.65+.18*flutter)*min(1.,1.75*size/max(.0024*dist,size));
  } else {
    let lobe = (1.-abs(q.x))*(1.-smoothstep(.18,1.,abs(q.y)));
    alpha = lobe*(.24+.68*seed.y)*min(1.,.007/max(.0015,dist*.0012));
  }
  return vec4f(color,alpha*edge*materials[m].p[0].x);
}

// Use the simulated optical depth of each parcel. The projected area,
// rather than just radius, determines coverage of a sub-pixel wisp.
fn particle_smoke(v: Varying, m: u32, sq: f32) -> vec4f {
  let k = max(0.,1.-sq) * v.color.a;
  let alpha = 1. - exp(-k*k*v.trim.y);
  if (alpha < .0001) { discard; }
  let view = normalize(frame.eye.xyz-v.world);
  let cone = v.world - frame.lamp.xyz;
  let delta = v.world - materials[m].p[0].xyz;
  let glow = materials[m].p[0].w / (.006+12.*dot(delta,delta));
  let phase = .15+.44*pow(max(0.,dot(-frame.sun.xyz,view)),3.);
  let s = visibility(v.world,vec3f(0.));
  var scatter = mix(vec3f(.21,.24,.31),vec3f(.46,.53,.63),materials[m].p[1].x);
  scatter += vec3f(1.,.85,.65)*phase*materials[m].p[1].y*s.x;
  scatter += vec3f(.48,.36,.24)*s.y/(1.+dot(cone,cone));
  scatter += vec3f(.106,.117,.14)*materials[m].p[1].z*s.z + vec3f(.75,.27,.06)*glow;
  return vec4f(scatter,alpha);
}

fn particle_phase(c: f32) -> f32 {
  return .7975 / pow(1.2025-.9*c,1.5);
}
fn particle_dust(v: Varying, m: u32, sq: f32) -> vec4f {
  let view = normalize(frame.eye.xyz - v.world);
  let dist = distance(frame.eye.xyz,v.world);
  let s = visibility(v.world,vec3f(0.));
  let sun = .12*materials[m].p[0].z*s.x*particle_phase(dot(-frame.sun.xyz,view));
  let ray = v.world-frame.lamp.xyz;
  let lamp = .045*materials[m].p[0].w*s.y*particle_phase(dot(normalize(ray),view))/max(.02,dot(ray,ray));
  let ring = materials[m].p[1].x*s.z*1.15*exp(-dist*.85);
  let flash = .55+.45*sin(materials[m].p[0].x*1.8*v.extra.y+v.extra.x*5.);
  let lit = min(1.35,(sun+lamp)*exp(-.03*dist)+ring);
  let alpha = lit*flash*.24*smoothstep(.22,.65,dist)*(1.-smoothstep(.12,1.,sqrt(sq)));
  let sky = mix(vec3f(1.,.97,.93),vec3f(1.,.74,.46),materials[m].p[1].y);
  let tint = mix(vec3f(1.,.82,.58),sky,saturate(sun/max(.0001,sun+lamp)));
  return vec4f(mix(tint,vec3f(1.,.97,.93),saturate(ring*.75)),alpha);
}

fn particle_soil(v: Varying, m: u32, sq: f32) -> vec4f {
  let pitch = particle_lens() * v.trim.x * v.position.w;
  let scale = clamp(frame.size.y/1250.,1.,2.);
  let falloff = 1.-smoothstep(.24,1.16,length(v.position.xy/frame.size.xy*2.-1.));
  let coverage = smoothstep(.36,1.25,pitch)*falloff*(1.-smoothstep(2.65,5.,pitch/scale));
  let weight = coverage*min(1.,2.25*exp2(-2.75*sq));
  let threshold = fract(52.9829189*fract(dot(floor(v.position.xy),vec2f(.06711056,.00583715))));
  if (threshold >= weight || v.local.y <= 0.) { discard; }
  let slope = v.extra.xy;
  let n = normalize(materials[m].normal*vec3f(slope.x,sqrt(max(0.,1.-dot(slope,slope))),slope.y));
  let s = visibility(v.world,n);
  let l = frame.lamp.xyz-v.world;
  let lamp = max(dot(n,normalize(l)),0.)*s.y*materials[m].p[1].y/max(.27,dot(l,l));
  let sun = max(dot(n,frame.sun.xyz),0.)*s.x*materials[m].p[1].x;
  let view = normalize(frame.eye.xyz-v.world);
  let ring = s.z*materials[m].p[1].z*max(0.,dot(n,view));
  let sky = vec3f(.82,.91,1.)*(.05+materials[m].p[0].y)*(.26+.28*n.y)+vec3f(.43,.57,.93)*materials[m].p[0].w;
  let beam = mix(vec3f(1.,.91,.79),vec3f(1.,.53,.29),materials[m].p[0].z);
  let warm = vec3f(1.,.57,.26)*(.66*lamp+.08*materials[m].p[1].y);
  let pigment = v.color.rgb*(sky+beam*1.65*sun+warm+.30*ring);
  return vec4f(pigment*(1.08-.24*sq),1.);
}

fn particle_bubble(v: Varying, m: u32, q: vec2f) -> vec4f {
  let size = 2.*particle_lens()*v.trim.x*v.position.w;
  let rim = smoothstep(.33,.78,length(q))*(1.-smoothstep(.78,1.,length(q)));
  let hi = q+vec2f(.36,.28);
  let glint = exp(-14.*dot(hi,hi));
  let light = visibility(v.world,vec3f(0.,1.,0.));
  let key = glint * saturate(light.x+light.y+light.z);
  let color = vec3f(.83,.94,1.)*(.18+.82*materials[m].p[0].y)*(.17+1.41*key+.53*rim);
  return vec4f(color,smoothstep(.2,2.2,size)*(.31*rim+.85*key));
}

fn particle_street(v: Varying, m: u32) -> vec4f {
  let day = materials[m].p[0];
  let foot = materials[m].p[1].z > .5;
  let parked = materials[m].p[1].w > .5;
  let panel = i32(round(v.trim.w));
  let n = normalize(v.normal);
  let view = frame.eye.xyz - v.world;
  let fade = v.extra.x * exp(-materials[m].p[1].x*length(view));
  if (panel == 0) {
    let p = v.local.xz;
    if (foot) { return vec4f(vec3f(.005),fade*.60*exp(-dot(p,p)*14.)); }
    let spot = 1.-smoothstep(.74,1.35,length(p*vec2f(.39,.94)));
    if (parked) { return vec4f(vec3f(.003),fade*.6*spot); }
    let x = max(0.,p.x-2.);
    let side = abs(p.y)-.56;
    let beam = (1.-smoothstep(0.,5.5,x))*smoothstep(1.9,2.8,p.x)*exp(-side*side/(.11+.074*x));
    let stop = exp(-2.4*abs(p.x+2.35)-4.*abs(abs(p.y)-.57));
    let col = (vec3f(.98,.84,.59)*beam+vec3f(1.,.05,.02)*stop)*day.y;
    return vec4f(col,fade*saturate(.6*(spot+(beam+stop)*day.y*(.4+.55*day.z))));
  }
  let sun = max(0.,dot(n,materials[m].p[2].xyz))*v.extra.y;
  let sky = vec3f(.8,.88,1.)*(.045+.76*day.x)*(.4+.6*max(0.,n.y));
  var paint = v.color.rgb;
  if (panel == 1) { paint = vec3f(.024,.027,.029); }
  if (panel == 3) { paint = mix(vec3f(.03,.04,.05),vec3f(.32,.42,.51),max(0.,n.y)); }
  if (panel == 6) { paint = mix(paint,vec3f(.29,.315,.325),.53); }
  var col = paint*(sky + vec3f(1.,.88,.68)*sun*day.x*.84+day.w*.44);
  if (!foot && !parked) {
    let gleam = pow(max(0.,dot(normalize(view),reflect(-materials[m].p[2].xyz,n))),32.);
    col += vec3f(gleam*day.x*v.extra.y*.74);
    if (panel == 4) { col += vec3f(3.5,3.2,2.7)*day.y; }
    if (panel == 5) { col += vec3f(2.6,.08,.015)*day.y; }
  }
  return vec4f(col,fade);
}

fn parcel(v: Varying, m: u32, kind: i32) -> vec4f {
  crispShadow = true;
  if (kind == 10) { return particle_rain(v,m); }
  if (kind == 16) { return particle_street(v,m); }
  if (kind == 17) { return photonLight(v); }
  let q = 2.*v.uv-1.;
  if (kind == 9 && materials[m].p[0].x > 1.5) { return particle_tree(v,q,materials[m].p[0].y); }
  let sq = dot(q,q);
  if (sq > 1.) { discard; }
  if (kind == 11) { return particle_dust(v,m,sq); }
  if (kind == 8) { return particle_smoke(v,m,sq); }
  if (materials[m].p[0].x > .5) { return particle_soil(v,m,sq); }
  return particle_bubble(v,m,q);
}
`;
