// One channel shared by the sky, the room sun and the street. All use the
// same wind displacement in metres and linear, repeating texture samples.
const field = new Uint8Array(128 * 128);
let seed = 33391;
for (let i = 0; i < field.length; ++i) {
  seed = (seed * 16807) % 2147483647;
  field[i] = seed % 256;
}

export function cloudPixels() {
  return field;
}

function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z);
  const u = x - i, v = z - j;
  const a = i & 127, b = (i + 1) & 127;
  const c = (j & 127) * 128, d = ((j + 1) & 127) * 128;
  const row = field[c + a] * (1 - u) + field[c + b] * u;
  const next = field[d + a] * (1 - u) + field[d + b] * u;
  return (row * (1 - v) + next * v) / 255;
}

function ramp(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

// Project a point along the directional light onto the same low cloud
// deck as the sky shader. The sun glides across the field as the clock
// changes. Overcast attenuates the core separately in sourceBalance.
export function cloudShadow(wx, sunDir, time, world) {
  const cover = wx.cloudCover;
  const length = Math.max(0, 800 - 340 * cover - world.y) / Math.max(.065, sunDir.y);
  const x = 14 + (world.x + sunDir.x * length - 1.75 * wx.travel + 1.7 * time) * .0052;
  const z = 2 + (world.z + sunDir.z * length - .4 * wx.travel) * .0052;
  const broad = .69 * noise(x, z) + .31 * noise(2.3 * x - 1.48 * z, 1.48 * x + 2.3 * z);
  const shade = ramp((broad - .628 + .48 * cover) / .25);
  return 1 - (.19 + .75 * cover) * shade;
}

export function cloudTransmission(wx, sunDir, time, world) {
  return (1 - ramp((wx.cloudCover - .16) / .82)) * cloudShadow(wx, sunDir, time, world);
}

// Extinction per metre. The same base optical depth is used for moving
// objects and the city. Local scud and squalls add to it along the ray.
export const DRY_AIR = .000176;
export function extinction(wx) {
  const mist = Math.max(0, wx.fogDensity - .15);
  return DRY_AIR + .00024 * wx.cloudCover + .0068 * mist ** 2 + .00085 * wx.rain + .00111 * wx.snow;
}

// Angular footprint in radians, independent of the render target. The
// near blocks retain their fine glazing. Over long or humid paths, the
// aerial veil removes contrast and this bounded spread loses fine lines
// first. Combine variances with the camera footprint before sampling.
export const airSpread = /* glsl */ `
float airAngle(float metresAway,float extinctionRate) {
  float pathLength = metresAway*extinctionRate;
  return .0018*pathLength/(.175+pathLength);
}
`;

const deck = /* glsl */ `
${airSpread}
uniform float uExtinction;
uniform float uDistantRain, uFront;
uniform vec3 uStrike;

float airNoise(vec2 p) {
  // Ease across texel boundaries to avoid straight creases in the cloud
  // contours. Bilinear filtering still does all four taps in one fetch.
  vec2 uv = floor(p) + smoothstep(vec2(0.),vec2(1.),fract(p));
  return textureLod(uClouds, (uv + .5) / 128., 0.).r;
}

const mat2 airTurn = mat2(2.3, 1.48, -1.48, 2.3);
const vec2 cloudOffset = vec2(14.,2.);
vec2 advection() {
  return vec2(1.75*uWindTravel - 1.7*uTime, .4*uWindTravel);
}

float cloudHeight() {
  return 800. - 340.*uCover;
}

float lowerDeck(vec2 p) {
  p += cloudOffset;
  return .69*airNoise(p) + .31*airNoise(airTurn*p);
}

float cloudSun(vec3 world) {
  float t = max(0.,cloudHeight()-world.y) / max(.065,uSunDir.y);
  vec2 p = (world.xz + uSunDir.xz*t - advection())*.0052;
  float shade = smoothstep(.628,.878,lowerDeck(p) + .48*uCover);
  return (1.-smoothstep(.16,.98,uCover)) * (1.-(.19+.75*uCover)*shade);
}

// Heat shimmer is strongest in a shallow layer over the roofs and streets.
// Keep it under a pixel at desk focal lengths, zero on a cold wet horizon.
vec3 heatRay(vec3 ray, float rangeM) {
  float heat = uDay*(1.-uTwilight)*(1.-uCover)*(1.-uWet);
  float angle = (1.-smoothstep(.036,.17,ray.y))*smoothstep(-.68,-.21,ray.y);
  heat *= angle*smoothstep(8.,12.,uHour)*(1.-smoothstep(14.,17.,uHour));
  if (heat < .06) return ray;
  // A short sight line traverses fewer rising thermal cells. Extend the
  // angular distortion to the horizon without exceeding the distant cap.
  heat *= rangeM/(rangeM+260.);
  vec2 p = vec2(ray.x,ray.y)*vec2(86.,311.) - vec2(.14*uWindTravel,.83*uTime);
  vec2 jitter = vec2(airNoise(p),airNoise(1.56*p+vec2(42.,13.))) - .5;
  return normalize(ray + vec3(jitter * vec2(.00038,.00125) * heat,0.));
}
`;

const skylight = /* glsl */ `
// Two decks at different heights advect independently. Fade their fine
// structure into haze before the projected frequency exceeds a pixel.
vec3 litClouds(vec3 air, vec3 eye, vec3 ray, float bloom) {
  float up = max(.02,ray.y);
  vec2 slope = ray.xz / up;
  vec2 drift = advection();
  vec2 ice = (eye.xz + slope*(3150.-eye.y) - drift*2.75) * vec2(.00038,.0016);
  float cirrus = .57*airNoise(ice) + .27*airNoise(ice*2.4) + .16*airNoise(ice*5.1);
  float streamer = smoothstep(.44,.84,cirrus)*smoothstep(.045,.32,ray.y);
  vec3 cloud = mix(vec3(.036,.046,.069),vec3(1.25,1.37,1.51),uDay);
  vec3 ember = vec3(1.68,.64,.22) * bloom;
  cloud = mix(cloud,vec3(.25,.19,.27) + ember,uTwilight);
  air = mix(air,cloud,streamer*.53);

  vec2 p = (eye.xz + slope*(cloudHeight()-eye.y) - drift)*.0052;
  float fluff = lowerDeck(p);
  float detail = .66*airNoise(airTurn*airTurn*p + vec2(.018,-.006)*uTime)
               + .34*airNoise(airTurn*airTurn*airTurn*p);
  float body = mix(fluff,detail,.23*smoothstep(.035,.21,up));
  float limb = body - lowerDeck(p + .42*uSunDir.xz);
  float edge = body + .52*uCover - .676;
  float coverage = smoothstep(-.093,.098,edge);
  coverage = max(coverage,.99*smoothstep(.61,.95,uCover));
  float silver = exp(-17.*abs(edge))*bloom;
  vec3 shade = cloud * max(.18,1.03 - .60*body - .19*uRain + .62*limb);
  shade += (vec3(1.44,1.18,.93)*uDay + ember*uTwilight)*silver;
  shade += vec3(.053,.034,.019) * uCover * (1.-uDay);
  return mix(air,shade,coverage*smoothstep(.008,.091,ray.y));
}

vec3 skyRadiance(vec3 origin, vec3 ray, vec3 air, float alignment) {
  float h = max(0.,ray.y);
  float up = smoothstep(.0,.93,h);
  float bloom = exp(-3.4*(1.-alignment));
  vec3 dome = mix(vec3(.009,.014,.034),vec3(.052,.259,.882),uDay);
  dome = mix(dome,vec3(.025,.061,.212),uTwilight);
  vec3 horizon = mix(air,vec3(1.18,1.50,1.86),.84*uDay*(1.-uTwilight));
  vec3 clearSky = mix(horizon,dome,pow(up,.30));
  clearSky += vec3(1.97,.55,.17)*bloom*uTwilight*exp(-10.*abs(h-.063));
  float aureole = .31*bloom + 1.8*exp(-84.*(1.-alignment));
  float disk = smoothstep(.99998,.999997,alignment);
  clearSky += vec3(1.,.878,.692)*uDay*(aureole+12.*disk);
  vec3 sky = litClouds(clearSky,origin,ray,bloom);
  return mix(sky,air,.94*smoothstep(.50,.92,uFog)*(1.-smoothstep(.027,.54,h)));
}
`;

const moisture = /* glsl */ `
// Integrate the shallow bank that brushes the crowns of high-rises.
// The cloud base varies over roughly a block. Its underside casts a
// gradient over the top floors instead of switching the whole tower.
float groundCloud(vec3 origin, vec3 ray, float distanceM) {
  float density = smoothstep(.23,.88,uFog) + .33*uRain;
  if (density < .001) return 0.;
  float end = min(distanceM,1250.);
  vec3 p = origin + ray*end;
  vec2 at = (p.xz - .76*advection())*.007;
  float vapour = lowerDeck(at);
  float base = 166. - 137.*uFog - uRain*25. + 120.*(vapour-.5);
  float submerged = smoothstep(base-38.,base+44.,p.y);
  float middle = smoothstep(base-45.,base+58.,.5*(p.y+origin.y));
  return .009*density*end*(.35*submerged+.65*middle);
}

// Oblique swaths of heavier precipitation. Each ray intersects the same
// moving sheets, including when the viewpoint walks sideways. Integrate
// only the part closer than the first opaque surface.
float rainSheet(vec3 origin, vec3 ray, float rangeM, float z, float width, float seed) {
  vec2 drift = advection();
  float forward = max(.08,-ray.z+.21*ray.x);
  float plane = z + origin.z - .21*origin.x + .37*width*sin(.004*drift.x+seed);
  float t = plane / forward;
  float span = width / forward;
  float lengthM = clamp(rangeM - t,0.,span) - clamp(-t,0.,span);
  vec3 p = origin + ray*(t+.46*span);
  float x = (p.x - drift.x*.55 - .34*p.y)*.006;
  float broad = airNoise(vec2(x,seed + p.y*.0016));
  float veil = airNoise(vec2(5.4*x,seed + p.y*.005 + .056*uTime));
  float stripe = smoothstep(.38,.74,.74*broad+.26*veil);
  return lengthM*stripe*(.68+.32*veil);
}

float opticalDepth(vec3 origin, vec3 ray, float rangeM) {
  float tau = rangeM*uExtinction + groundCloud(origin,ray,rangeM);
  float falling = max(uRain,uDistantRain)+.44*uSnow;
  if (falling > .01) {
    float bands = rainSheet(origin,ray,rangeM,79.+uFront*857.,91.,16.);
    bands += rainSheet(origin,ray,rangeM,351.,172.,37.);
    bands += rainSheet(origin,ray,rangeM,760.,266.,92.);
    tau += .0046*falling*bands + .0021*max(0.,uDistantRain-uRain)*max(0.,rangeM-850.*uFront);
  }
  return tau;
}
`;

const scattering = /* glsl */ `
vec3 airLight(vec3 ray, float alignment) {
  float mist = max(uCover,uFog);
  float sunward = exp(-3.7*(1.-alignment));
  float belt = exp(-6.7*abs(ray.y+.063));
  vec3 glow = vec3(.118,.073,.045)*belt*(.32+.74*mist);
  vec3 night = vec3(.009,.018,.040) + glow;
  vec3 day = mix(vec3(.61,.88,1.25),vec3(.57,.72,.84),mist);
  day += vec3(.29,.29,.25)*uSnow + vec3(.63,.44,.24)*sunward*(1.-mist);
  vec3 air = mix(night,day*(1.-.32*uRain),uDay);
  vec3 dusk = vec3(.15,.158,.248)+vec3(.87,.268,.092)*sunward*belt;
  return mix(air,dusk,uTwilight);
}

vec3 outdoorAir(vec3 surface, vec3 origin, vec3 ray, float rangeM, float sky, float roof) {
  float alignment = clamp(dot(ray,uSunDir),-1.,1.);
  vec3 air = airLight(ray,alignment);
  vec3 skyLight = vec3(0.);
  if (sky > .0) skyLight = skyRadiance(origin,ray,air,alignment);
  float d = mix(rangeM,1800.,sky);
  float tau = opticalDepth(origin,ray,d);
  vec3 spectral = mix(vec3(1.),vec3(.83,.99,1.21),uDay*(1.-uCover));
  vec3 transmission = exp(-tau*spectral);
  vec3 radiance = mix(air,surface,transmission);
  // A shallow gaze crosses many more rain shafts than a view straight up
  // at the underside of the low cloud deck. Preserve the grey-out in fog.
  float veil = max(smoothstep(.38,.92,uFog),max(.51*uRain,.42*uSnow));
  float skyDepth = tau * (.13+.87*veil) / (1.+9.*max(.0,ray.y));
  radiance = mix(radiance,mix(air,skyLight,exp(-skyDepth)),sky);
  if (uFlash > .0001) {
    vec3 bolt = uStrike-origin;
    float path = clamp(dot(bolt,ray),0.,d);
    vec3 offset = bolt - path*ray;
    float scatter = 1. / (1.+dot(offset,offset)*.000017);
    float nearby = 1. / (1.+dot(bolt,bolt)*.00000089);
    float reflected = (.23+.16*roof)*nearby;
    radiance += vec3(.67,.82,1.16)*uFlash*(reflected+scatter*(.2+1.87*(1.-transmission.g)));
  }
  return radiance;
}
`;

export const atmosphere = deck + skylight + moisture + scattering;
