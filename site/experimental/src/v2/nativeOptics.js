import * as THREE from 'three';

// Native textures are 2D. Lay the two RG masks per specimen end-to-end
// without copying the underlying array or rebuilding it on each turn.
const slices = new WeakMap();
function inclusionStrip(source) {
  if (slices.has(source)) return slices.get(source);
  const { data, width, height, depth } = source.image;
  const strip = new THREE.DataTexture(data, width, height * depth, THREE.RGFormat);
  strip.magFilter = strip.minFilter = THREE.LinearFilter;
  strip.needsUpdate = true;
  slices.set(source, strip);
  source.addEventListener('dispose', () => {
    strip.dispose();
    slices.delete(source);
  });
  return strip;
}

const lattices = new WeakMap();
function magneticData(u) {
  const sites = u.uSite.value, motion = u.uMotion.value;
  if (!lattices.has(sites)) {
    const packed = new Float32Array(8 * sites.length);
    sites.forEach((s, i) => s.toArray(packed, i * 8));
    lattices.set(sites, packed);
  }
  const data = lattices.get(sites);
  motion.forEach((v, i) => v.toArray(data, i * 8 + 4));
  return data;
}

export function opticsParams(u) {
  const params = [
    u.uDetail.value, u.uAlpha.value, u.uSky.value, u.uRing.value,
    ...u.uSunColor.value.toArray(), u.uLampPower.value,
  ];
  if (u.uSite) {
    params.push(u.uPoolRadius.value);
    return params;
  }
  const mask = u.uInclusions.value;
  params.push(
    ...u.uIndex.value.toArray(), u.uBirefringence.value,
    ...u.uOpticalDepth.value.toArray(), u.uTanzanite.value,
    ...u.uGirdle.value.toArray(), u.uBatches.value, u.uSpan.value,
    u.uSpecimen.value, mask.image.depth, mask.image.width, u.uProjectionGain.value,
  );
  return params;
}

export function opticsMaterial(material) {
  const u = material.uniforms;
  const params = opticsParams(u);
  if (u.uSite) return { textures: [], params, data: magneticData(u) };
  return { textures: [inclusionStrip(u.uInclusions.value)], params, data: u.uPlanes.value };
}

export const magneticWGSL = /* wgsl */ `
// The two halves of the shared buffer hold pairs of vec4s per magnetic
// site, then the active gem's plane equations in four-plane batches.
fn optics_rotation(m: u32) -> mat3x3f {
  return mat3x3f(normalize(materials[m].model[0].xyz), normalize(materials[m].model[1].xyz), normalize(materials[m].model[2].xyz));
}
fn magnetic(pos: vec3f, sites: vec3f, m: u32) -> vec3f {
  let axis = normalize(pos);
  var p = axis * materials[m].p[2].x;
  for (var k = 0u; k < 3u; k++) {
    let index = u32(round(sites[k])) * 2u;
    let r = sqrt(max(0., 1. - dot(axis, opticsData[index].xyz)) / .038 + .0025);
    let f = max(1. - r, 0.) / .95;
    p += opticsData[index + 1u].xyz * f * f;
  }
  return p;
}

`;

export const opticsWGSL = magneticWGSL + /* wgsl */ `
// Differentiate the smooth peak, not the tessellated silhouette. A ray
// reflected across two adjacent triangles must see the same diffuser.
fn optics_crest(v: Varying, m: u32) -> vec3f {
  let axis = normalize(v.local);
  let helper = select(vec3f(0.,1.,0.), vec3f(1.,0.,0.), abs(axis.y) > .9);
  let t = normalize(cross(helper,axis));
  let b = cross(axis,t);
  var dx = t * materials[m].p[2].x;
  var dy = b * materials[m].p[2].x;
  for (var k = 0u; k < 3u; k++) {
    let index = u32(round(v.extra[k])) * 2u;
    let site = opticsData[index].xyz;
    let r = sqrt(max(0., 1. - dot(axis,site)) / .038 + .0025);
    let slope = opticsData[index + 1u].xyz * max(1. - r, 0.) / (.038 * .95 * .95 * r);
    dx += slope * dot(t,site);
    dy += slope * dot(b,site);
  }
  return normalize(optics_rotation(m) * cross(dx,dy));
}

// First scene boundary reached by a ray, including the worktop. Project
// into the linear colour pass when visible and fall back to the same
// room lighting used by rough reflective surfaces outside the frame.
fn optics_hit(p: vec3f, d: vec3f) -> vec3f {
  let wall = select(vec3f(-1.83,0.,-1.83),vec3f(1.83,2.95,1.83), d >= vec3f(0.));
  let plane = abs(wall - p) / max(abs(d),vec3f(.00001));
  var t = min(min(plane.x,plane.y),plane.z);
  if (p.y > .4201 && d.y < -.0001) {
    let table = (.42 - p.y) / d.y;
    let q = abs(p.xz + d.xz * table - vec2f(0.,-.58));
    if (q.x < .775 && q.y < .41) { t = min(t,table); }
  }
  return p + t * d;
}
fn optics_room(p: vec3f, d: vec3f, width: f32) -> vec3f {
  let hit = optics_hit(p,d);
  let indirect = environment(p,d,width);
  let clip = frame.vp * vec4f(hit,1.);
  if (clip.w <= .001) { return indirect; }
  let uv = clip.xy * vec2f(.5,-.5) / clip.w + .5;
  let edge = min(uv,1.-uv);
  let available = smoothstep(0.,.065,min(edge.x,edge.y))
                * smoothstep(.15,.62,dot(d,normalize(hit-frame.eye.xyz)));
  if (available <= 0.) { return indirect; }
  return mix(indirect,textureSampleLevel(background,clampSampler,backgroundUV(uv),0.).rgb,available);
}

// The physical emitter stays on the real camera even when the virtual
// eye is behind the glass. Intersect its plane in world space. Return
// distance from the tube centreline and travel along a front-side ray.
fn ringHit(p: vec3f, d: vec3f) -> vec2f {
  let delta = p - frame.ring.xyz;
  let front = -dot(d,frame.studio.xyz);
  let t = dot(delta,frame.studio.xyz) / max(.001,front);
  return vec2f(abs(length(delta + t*d) - .088),select(0.,t,front > .001 && t > 0.));
}
fn optics_ring(p: vec3f, d: vec3f, width: f32) -> f32 {
  let hit = ringHit(p,d);
  if (hit.y <= 0.) { return 0.; }
  let blur = clamp(hit.y * width, .002, .20);
  let coverage = 1. - smoothstep(max(0., .0082 - blur), .0082 + blur, hit.x);
  return coverage * min(1., .0164 / blur);
}
// The effective emitting area is pi * (0.0962² - 0.0798²) m².
// Use the same pre-exposed intensity as the spot that lights the scene.
// The material supplies Fresnel and the fraction of the tube it resolves.
fn ringRadiance(coverage:f32,visible:f32)->vec3f {
  return vec3f(1.,.925,.85)*(coverage*visible*frame.ring.w/.00907);
}
fn optics_sources(p: vec3f, d: vec3f, width: f32, m: u32, shadow: vec3f) -> vec3f {
  let lamp = frame.lamp.xyz - p;
  let soft = max(.013, width * length(lamp));
  let bulb = (1.-smoothstep(.063-soft,.063+soft,length(cross(lamp,d)))) * step(0.,dot(lamp,d));
  let warm = vec3f(1.,.625,.315) * (6.3 * materials[m].p[1].w * bulb * shadow.y);
  let solar = 1.-smoothstep(max(0.,.00465-width),.00465+width,length(d-frame.sun.xyz));
  let disk = max(.00465,width);
  let sun = max(materials[m].p[1].xyz-.055,vec3f(0.)) * (.0056 * solar * shadow.x / (disk * disk));
  let ring = ringRadiance(optics_ring(p,d,width),shadow.z);
  return warm + sun + ring;
}

// Coverage of the annulus when an entire reflection fits inside one pixel.
fn optics_smallRing(p: vec3f, d: vec3f) -> f32 {
  let ring = frame.ring.xyz - p;
  let miss = d - normalize(ring);
  let dx = dpdx(miss);
  let dy = dpdy(miss);
  let area = cross(dx,dy);
  let det = max(dot(area,area),1e-12);
  let st = abs(vec2f(dot(cross(miss,dy),area),dot(cross(dx,miss),area))) / det;
  let solid = .00907 / max(.0225,dot(ring,ring));
  let coverage = min(1., solid / sqrt(det)) * smoothstep(.8,3.,sqrt(det) / solid);
  return (1. - smoothstep(.24,.84,max(st.x,st.y))) * coverage * smoothstep(.18,.87,dot(d,normalize(ring)));
}
fn optics_fresnel(cosine: f32) -> f32 {
  return .046 + .954 * pow(1.-clamp(cosine,0.,1.),5.);
}
fn ferro(v: Varying, m: u32, n: vec3f, shadow: vec3f) -> vec4f {
  let normal = optics_crest(v,m);
  let view = normalize(frame.eye.xyz - v.world);
  let d = reflect(-view,normal);
  let width = clamp(.38 * (length(dpdx(d)) + length(dpdy(d))), .005, .14);
  let radial = v.world - materials[m].model[3].xyz;
  let radius = materials[m].p[2].x * length(materials[m].model[0].xyz);
  let openness = smoothstep(-.14,.25,dot(d,normalize(radial)));
  let ao = .20 + .80 * max(openness,smoothstep(0.,.045,length(radial)-radius));
  let key = optics_sources(v.world,d,width,m,shadow)
          + ringRadiance(optics_smallRing(v.world,d),shadow.z);
  var light = (1.45 * optics_room(v.world,d,width) + key) * ao;
  // A ray between spikes may hit the fluid again before leaving the pool.
  let approach = -dot(radial,d);
  let discriminant = approach * approach + radius * radius - dot(radial,radial);
  if (materials[m].p[0].x > .48 && approach > 0. && discriminant > 0.) {
    let delta = sqrt(discriminant);
    let hit = v.world + d * max(0.,approach-delta);
    let bounce = reflect(d,normalize(hit-materials[m].model[3].xyz));
    let second = optics_room(hit,bounce,width+.007) + optics_sources(hit,bounce,width+.007,m,shadow);
    light = mix(light, second * optics_fresnel(delta/radius), smoothstep(0.,.055+width,delta/radius));
  }
  return vec4f(vec3f(.0016,.0019,.0026) + light * optics_fresnel(dot(normal,view)),materials[m].p[0].y);
}

// The ray originates inside the convex cut. Four transposed plane
// equations per block find the nearest outward crossing in local metres.
fn optics_exit(p: vec3f, d: vec3f, cut: vec4f) -> vec4f {
  var t = 100.;
  var n = vec3f(0.,0.,1.);
  for (var i = 0u; i < u32(cut.z); i++) {
    if (i == 15u && cut.x > 0.) {
      let q = (p.xy+d.xy*t)*cut.xy;
      if (dot(q,q) < .99999) { break; }
    }
    let j = 512u + 4u*i;
    let f = mat4x4f(opticsData[j],opticsData[j+1u],opticsData[j+2u],opticsData[j+3u]);
    let denom = f * vec4f(d,0.);
    let distances = max(f * vec4f(-p,1.),vec4f(0.));
    if (!any(distances < denom*t)) { continue; }
    let epsilon = vec4f(.000001);
    let h = select(vec4f(100.),distances / max(denom,epsilon),denom > epsilon);
    let closest = min(min(h.x,h.y),min(h.z,h.w));
    if (closest < t) {
      t = closest;
      let k = select(select(select(3u,2u,t == h.z),1u,t == h.y),0u,t == h.x);
      n = vec3f(f[0][k],f[1][k],f[2][k]);
    }
  }
  return vec4f(n,min(t,1.));
}
fn optics_dielectric(air: f32, stone: f32, eta: f32) -> f32 {
  let a = vec2f(air,eta*air);
  let b = vec2f(eta*stone,stone);
  let r = (a-b)/max(a+b,vec2f(.00001));
  return .5 * dot(r,r);
}
// Each launch site expands to one indexed quad. At full detail three
// instances share an entry point and split according to the stone's IOR.
// Early exits leave all four vertices outside the clip volume.
fn photon(in: Vertex, m: u32) -> Varying {
  var v: Varying;
  let inst = placements[in.index];
  v.id = u32(inst.color.w);
  v.position = vec4f(3.,3.,3.,1.);
  let gain = materials[m].p[5].w;
  if (gain <= 0.) { return v; }
  let source = (in.vertexID / 4u) % 5u;
  let origin = (materials[m].model*vec4f(in.pos,1.)).xyz;
  let rotation = optics_rotation(m);
  let normal = normalize(in.normal);
  var ray = -frame.sun.xyz;
  var light = materials[m].p[1].rgb;
  var sourceId = 0;
  if (source == 4u) {
    sourceId = 2;
    ray = normalize(origin-frame.ring.xyz);
    light = vec3f(1.,.96,.91) * (1.4*materials[m].p[0].w*smoothstep(frame.studio.w,.965,dot(ray,frame.studio.xyz)));
  } else if (source >= 2u) {
    sourceId = 1;
    ray = normalize(origin-frame.lamp.xyz);
    light = vec3f(1.,.56,.23) * (materials[m].p[1].w*smoothstep(frame.task.w,.973,dot(ray,frame.task.xyz)));
  } else {
    light *= windowEdge(origin,frame.sun.xyz);
  }
  let incoming = transpose(rotation)*ray;
  let cosine = -dot(incoming,normal);
  if (cosine <= 0. || dot(light,light) < .0001) { return v; }
  light *= tapShadow(origin + (rotation*normal)*.00135,sourceId,rotation*normal);
  if (dot(light,light) < .0001) { return v; }
  let spectral = materials[m].p[0].x > .65;
  let band = select(1u,u32(inst.transform[0].w),spectral);
  if (spectral) {
    light *= select(vec3f(0.),vec3f(1.),vec3u(0u,1u,2u)==vec3u(band));
  }
  let axis = refract(incoming,normal,1./materials[m].p[2].y).y;
  let eta = materials[m].p[2][band]+.5*materials[m].p[2].w*(1.-axis*axis);
  var d = refract(incoming,normal,1./eta);
  var p = in.pos;
  let entry = 1.-optics_dielectric(cosine,-dot(d,normal),eta);
  var path = 0.;
  for (var i = 0u; i < 4u; i++) {
    let face = optics_exit(p,d,materials[m].p[4]);
    p += d*face.w;
    path += face.w;
    let escape = refract(d,-face.xyz,eta);
    if (dot(escape,escape) > .01) {
      let outgoing = rotation*escape;
      let exitPoint = (materials[m].model*vec4f(p,1.)).xyz;
      if (outgoing.y >= -.05 || exitPoint.y <= .422) { return v; }
      let center = exitPoint + outgoing*((.422-exitPoint.y)/outgoing.y);
      let radius = select(.04,.026,spectral);
      let scale = .04/radius;
      let transmission = 1.-optics_dielectric(dot(escape,face.xyz),dot(d,face.xyz),eta);
      let energy = light * exp(-4.*path*materials[m].p[3].xyz) * (cosine*entry*transmission*scale*scale*gain);
      // Rasterize on the slab itself. Perspective and hardware depth
      // resolve the footprint and occlusion without writing frag_depth.
      v.uv = in.uv;
      let q = (in.uv*2.-1.)*radius;
      v.world = center+vec3f(q.x,0.,-q.y);
      v.position = gpuClip(frame.vp*vec4f(v.world,1.));
      v.color = vec4f(energy,1.);
      return v;
    }
    d = reflect(d,face.xyz);
    p += d*.000002;
  }
  return v;
}

fn photonLight(v: Varying) -> vec4f {
  let spot = v.world.xz;
  if (abs(spot.x) > .773 || abs(spot.y+.58) > .404) { discard; }
  if (abs(spot.x) < .522 && abs(spot.y+.295) < .085) { discard; }
  let q = v.uv*2.-1.;
  let r2 = dot(q,q);
  if (r2 > 1.) { discard; }
  return vec4f(v.color.rgb*exp(-4.8*r2),1.);
}

fn optics_layer(uv: vec2f, layer: f32, spec: vec4f) -> vec2f {
  // Clamp to the centres of the two end texels to avoid slice bleed.
  let edge = vec2f(.5 / spec.z);
  let q = clamp(uv,edge,1.-edge);
  return textureSampleLevel(tex0,clampSampler,vec2f(q.x,(q.y+layer)/spec.y),0.).rg;
}
fn optics_slice(p: vec3f, d: vec3f, path: f32, pixel: f32, origin: vec3f,
                right: vec3f, up: vec3f, layer: f32, spec: vec4f) -> vec2f {
  let normal = cross(right,up);
  let cosine = dot(d,normal);
  if (abs(cosine) < .015) { return vec2f(0.); }
  let t = dot(origin-p,normal) / cosine;
  if (t < 0. || t > path) { return vec2f(0.); }
  let q = p + d*t - origin;
  let uv = vec2f(dot(q,right),dot(q,up)) / .09 + .5;
  if (any(abs(uv-.5) > vec2f(.5))) { return vec2f(0.); }
  let address = floor(spec.x) * 2. + layer;
  var mask = optics_layer(uv,address,spec);
  if (fract(spec.x) > 0.) { mask = mix(mask,optics_layer(uv,address+2.,spec),fract(spec.x)); }
  return mask * min(1.,.09*sqrt(abs(cosine))/(pixel*spec.z));
}
fn optics_defects(p: vec3f, d: vec3f, path: f32, pixel: f32, spec: vec4f) -> vec2f {
  let a = optics_slice(p,d,path,pixel,vec3f(.043,.036,.011),vec3f(.8,-.6,0.),vec3f(.48,.64,-.6),0.,spec);
  let b = optics_slice(p,d,path,pixel,vec3f(-.058,-.014,-.025),vec3f(.6,0.,.8),vec3f(0.,1.,0.),1.,spec);
  return a+b;
}

// Trace one wavelength, splitting transmitted energy from each partially
// reflecting face. xy returns indirect and direct radiance, zw inclusions.
fn optics_trace(v: Varying, m: u32, band: u32, eta: f32, absorption: f32,
                start: vec3f, pixel: f32, shadow: vec3f) -> vec4f {
  let rotation = optics_rotation(m);
  let fine = materials[m].p[0].x > .72;
  var d = start;
  var p = v.local;
  var radiance = vec2f(0.);
  var defects = vec2f(0.);
  var weight = 1.;
  for (var i = 0u; i < select(6u,9u,fine); i++) {
    let face = optics_exit(p,d,materials[m].p[4]);
    if (pixel > 0. && i < 2u) {
      defects += optics_defects(p,d,face.w,pixel,materials[m].p[5]) * select(.58*weight,1.,i==0u);
    }
    p += d * face.w;
    weight *= exp(-4.*absorption*face.w);
    if (weight < .003) { break; }
    let outRay = refract(d,-face.xyz,eta);
    if (dot(outRay,outRay) > .01) {
      let f = optics_dielectric(dot(face.xyz,outRay),dot(face.xyz,d),eta);
      let origin = (materials[m].model * vec4f(p,1.)).xyz;
      let ray = rotation * outRay;
      let room = optics_room(origin,ray,.003);
      let direct = optics_sources(origin,ray,.003,m,shadow);
      radiance += vec2f(room[band],direct[band]) * weight * (1.-f);
      weight *= f;
    }
    if (weight < select(.055,.012,fine)) { break; }
    d = reflect(d,face.xyz);
    p += d * .000002;
  }
  if (weight > .003) {
    let tail = environment(v.world,rotation*d,.5);
    radiance.x += weight * tail[band] * exp(-.64 * absorption);
  }
  return vec4f(radiance,defects);
}

// Six overlapping sensor responses preserve white with coincident rays
// while permitting the different dispersions of diamond and moissanite.
const optics_response = array<vec3f,6>(
  vec3f(.47,.008,0.), vec3f(.10,.427,.005), vec3f(0.,.055,.51),
  vec3f(.409,.2,0.), vec3f(0.,.31,.13), vec3f(.021,0.,.355)
);
fn gem(v: Varying, m: u32, n: vec3f, shadow: vec3f) -> vec4f {
  let rotation = optics_rotation(m);
  let incoming = normalize(v.world - frame.eye.xyz);
  let local = transpose(rotation) * incoming;
  let normal = normalize(transpose(rotation) * n);
  let axis = refract(local,normal,1./materials[m].p[2].y).y;
  let split = .5 * materials[m].p[2].w * (1.-axis*axis);
  let index = materials[m].p[2].xyz + split;
  let absorb = materials[m].p[3].xyz + materials[m].p[3].w * vec3f(.88,-.24,-.035) * (local.x*local.x-local.y*local.y);
  let pixel = max(.00001,fwidth(v.extra.w));
  let edge = (1.-smoothstep(0.,.00058+.5*pixel,v.extra.w)) * min(1.,.00116/pixel);
  let polished = normalize(mix(normal,v.extra.xyz,edge));
  let d = reflect(incoming,rotation*polished);
  let width = clamp(.36 * (length(dpdx(d))+length(dpdy(d))),.0025,.035);
  let reflected = optics_room(v.world,d,width) + optics_sources(v.world,d,width,m,shadow);
  let air = clamp(dot(-local,polished),0.,1.);
  let footprint = max(length(dpdx(v.local)),length(dpdy(v.local)));
  let resolve = materials[m].p[5].x > 0. && footprint < .009;
  let paired = materials[m].p[0].x > .85;
  var f = vec3f(0.);
  var transmitted = vec3f(0.);
  var defects = vec2f(0.);
  for (var j = 0u; j < select(3u,6u,paired); j++) {
    let i = j % 3u;
    let stone = sqrt(1.-(1.-air*air)/(index[i]*index[i]));
    f[i] = optics_dielectric(air,stone,index[i]);
    let spectral = materials[m].p[4].w * vec3f(.063,.078,.126)[i];
    let offset = length(vec2f(split,spectral));
    let eta = index[i] + select(0.,select(offset,-offset,j < 3u),paired);
    let inside = refract(local,normal,1./eta);
    let sampleWidth = select(0.,footprint,resolve && j == 1u);
    let light = optics_trace(v,m,i,eta,absorb[i],inside,sampleWidth,shadow);
    defects += light.zw;
    transmitted[i] += light.x * select(1.,.5,paired);
    let band = optics_response[i] + optics_response[i+3u];
    let tint = mix(.5*band,optics_response[j],spectral/max(offset,.00001));
    transmitted += light.y * select(band,tint,paired);
  }
  let fill = vec3f(.10,.075,.057)*materials[m].p[1].w*shadow.y + .105*materials[m].p[1].xyz*shadow.x
           + .20*materials[m].p[0].z + .26*materials[m].p[0].w*shadow.z;
  transmitted *= 1.-min(.82,defects.x);
  transmitted += defects.y * fill * exp(-absorb*.48);
  return vec4f(mix(transmitted,reflected,f),materials[m].p[0].y);
}
`;
