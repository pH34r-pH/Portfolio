import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The day and night plates share a viewpoint. Keep their horizon and field of
// view fixed while the camera moves relative to the street, towers and sky.
const ARC = Math.PI * 0.96;
const HORIZON = 0.43;
const VERTICAL = (0.9 * 26) / 44;
export const STREET_RADIUS = 84;
const BASE = new URL('../../assets/v4/', import.meta.url).href;

export function plateToWorld(xImg, yImg, radius = STREET_RADIUS) {
  const theta = Math.PI + (0.5 - xImg) * ARC;
  // Invert the angular street projection, including the outer lanes.
  const angle = (HORIZON - yImg) / VERTICAL;
  const slope = angle < 0 ? Math.tan(1.23 * angle) / 1.23 : angle;
  return {
    x: radius * Math.sin(theta),
    y: 1.34 + slope * radius,
    z: radius * Math.cos(theta) - 1.8,
    theta,
  };
}

const SKY_VERTEX = /* glsl */ `
out vec3 direction;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  direction = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SKY_FRAGMENT = /* glsl */ `
in vec3 direction;
uniform sampler2D uPlateDay, uPlateNight, uDepthMap, uClouds;
uniform float uTime, uDay, uTwilight, uCover, uFog, uRain, uSnow, uWindTravel;
uniform float uFlash, uFlashX, uHour, uWet;
out vec4 fragColor;

const float ARC = ${ARC};
const float VERTICAL = ${VERTICAL};
const float HORIZON = ${HORIZON};
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Intersect the view ray with concentric depth layers. Reuse the radial
// decomposition, and approximate asin(x) by x for |x| < 0.1.
vec2 atRadius(vec2 base, vec3 offset, float r, float slope) {
  float travel = sqrt(r*r-offset.x*offset.x)-offset.z;
  return base + vec2(offset.x/ARC, -VERTICAL*(offset.y + (travel-r)*slope))/r;
}

// These edge profiles follow the original 2048px day photograph. The depth
// map is too coarse for parallax at roof lines. Rigid facade cores can reveal
// narrow strips of their neighbours, so feather *coordinates* into the far
// image on the far side of the silhouette to avoid holes and double windows.
vec2 projectCity(vec2 base, vec3 offset, float slope) {
  vec2 farUV = atRadius(base, offset, 285., slope);
  vec2 midUV = atRadius(base, offset, ${STREET_RADIUS}.0, slope);
  vec2 nearUV = atRadius(base, offset, 48., slope);
  vec2 m = midUV * vec2(2048., 1536.);
  float east = 904. - 0.006*m.y;
  float west = 519. - 0.003*m.y;
  float roof = 16. + max((670.-m.x)*0.62, (m.x-670.)*0.50);
  float tower = min(min(m.x-west,east-m.x), m.y-roof);
  float ground = m.y - (1012. - 0.043*m.x);
  float midWeight = smoothstep(-54., 0., max(tower, ground));

  vec2 n = nearUV * vec2(2048., 1536.);
  float rightEdge = 1653. - 0.009*n.y - max(n.y-860.,0.)*0.032;
  float leftEdge = 1204. - 0.01*n.y;
  float eastTower = min(min(n.x-leftEdge, rightEdge-n.x), 1465.-n.y);
  float westTower = 236. + 24.*smoothstep(310., 365., n.y) - n.x;
  float nearWeight = smoothstep(-58., 0., max(westTower, eastTower));
  return mix(mix(farUV,midUV,midWeight),nearUV,nearWeight);
}

float turbulence(vec2 p) {
  return texture(uClouds,p).r * .54 + texture(uClouds,p*2.41+.31).r * .29
       + texture(uClouds,p*5.91-.14).r * .12 + texture(uClouds,p*12.55).r * .05;
}

// Scattered light reddens the horizon at sunset while the canyon goes blue.
// Cloud bases move more quickly than the high haze above the distant towers.
vec3 skyLight(float h, float field, float glow) {
  float up = smoothstep(-.05,.48,h);
  vec3 noon = mix(vec3(.78,1.25,1.76),vec3(.049,.31,.94),pow(up,.32));
  vec3 dusk = mix(vec3(.76,.255,.14),vec3(.028,.071,.262),pow(up,.25));
  vec3 night = mix(vec3(.020,.025,.047),vec3(.003,.007,.018),up);
  float broken = smoothstep(.57-.49*uCover,.76-.40*uCover,field);
  broken = max(broken,.94*smoothstep(.63,.92,uCover));
  float edge = exp(-abs(field-(.57-.33*uCover))*11.);
  float stratified = .73 + .30*field - .39*uRain - .18*up;
  vec3 cloud = mix(vec3(.045,.047,.066),vec3(1.02,1.19,1.31),uDay);
  cloud = mix(cloud,vec3(.24,.18,.24) + vec3(1.42,.60,.23)*edge*glow,uTwilight);
  vec3 sky = mix(mix(night,noon,uDay),dusk,uTwilight);
  sky = mix(sky,cloud * stratified,broken);
  float belt = smoothstep(.026,.176,h+.058*(field-.5));
  sky = mix(sky,vec3(.061,.104,.225),belt*uTwilight*(1.-.71*uCover)*.87);
  return sky + vec3(2.10,.79,.31)*glow*uTwilight*(1.-.77*broken)*(1.-.85*belt);
}

// Correct the coarse depth mask where it includes a white office below
// the Docomo spire and the slim strip of sky along the black tower.
float skyCoverage(vec2 uv, float depth, float brightness) {
  vec2 px = uv * vec2(2048.,1536.);
  float sky = smoothstep(.52,.80,depth) * smoothstep(.54,.64,brightness);
  float border = px.x - (904.-px.y*.0065);
  float inGap = (1.-smoothstep(12.,19.,border)) * (1.-smoothstep(611.,624.,px.y));
  sky = max(sky, inGap*smoothstep(-.5,1.,border));
  float roofY = 668.7+.076*(px.x-1104.);
  float whiteOffice = smoothstep(1102.,1105.,px.x)*(1.-smoothstep(1163.,1166.,px.x));
  sky *= 1. - whiteOffice*smoothstep(roofY-1.,roofY+1.,px.y);
  return sky;
}

vec3 offices(vec2 p, vec3 photo) {
  // Correct the convergence of the horizontal strips on the black tower.
  float face = smoothstep(.25,.26,p.x)*(1.-smoothstep(.439,.445,p.x));
  float skew = abs(p.x-.339)*1.36*face;
  float floorY = (p.y-.476) / (1.-skew) + .476;
  vec2 suite = vec2(p.x*33.,floorY*70.);
  vec2 atlas = (floor(suite)+smoothstep(.38,.62,fract(suite))+.5)/128.;
  float seed = texture(uClouds,atlas).r;
  float roll = sin(uTime*.093+6.28*seed);
  float overtime = smoothstep(-.62,-.40,cos((uHour-2.)*.261799));
  float on = smoothstep(.10+.24*overtime,.31+.37*overtime,seed+.073*roll);
  vec3 lamp = mix(vec3(1.0,.65,.37),vec3(.75,.91,1.),texture(uClouds,atlas+.21).r);
  float light = smoothstep(.025,.49,dot(photo,LUMA));
  return photo * mix(vec3(.81,.91,1.13), lamp*(.46 + 2.55*on), light);
}

vec3 facade(vec2 p, vec3 day, vec3 night, float field) {
  float sun = sin((uHour-12.)*.261799);
  float face = smoothstep(.337,.342,p.x) - smoothstep(.43,.47,p.x) + smoothstep(.739,.747,p.x);
  float facing = mix(.5-.5*sun,.5+.5*sun,face);
  float shadeLine = .49 + .23*sun + (p.x-.5)*(.36-.53*face);
  float sunlit = facing * (1.-smoothstep(shadeLine,shadeLine+.008,p.y));
  float direct = sunlit * (1.-uCover) * (.87+.23*field);
  vec3 tint = mix(vec3(.74,.98,1.25),vec3(.56,.73,.90),uCover);
  vec3 lit = day * (tint*(1.30-.66*uCover-.21*uRain) + vec3(2.45,2.11,1.67)*direct);
  vec3 sunset = day * (vec3(.24,.35,.60) + vec3(1.03,.52,.18)*direct);
  float daylight = uDay * (1.-uTwilight*.65);
  vec3 col = mix(lit,sunset,uTwilight);
  float floors = smoothstep(.70,.93,p.y);
  vec3 lamps = offices(p,night);
  // Wet asphalt retains a cool sky reflection around the warmer sodium lamps.
  col += floors * (vec3(.09,.13,.16)*uWet + vec3(.28,.31,.36)*uSnow);
  float lightLevel = (1.-daylight)*(1.-daylight);
  return col*max(daylight,.37*uTwilight) + lamps * lightLevel;
}

void main(){
  vec2 ray = normalize(direction.xz);
  float slope = clamp(direction.y/max(.01,length(direction.xz)), -12., 1.8);
  vec3 eye = cameraPosition - vec3(0.,1.34,-1.8);
  vec3 offset = vec3(dot(eye.xz,vec2(-ray.y,ray.x)),eye.y,dot(eye.xz,ray));
  vec2 base = vec2(.5+atan(ray.x,-ray.y)/ARC, HORIZON - VERTICAL*slope);
  vec2 city = projectCity(base,offset,slope);
  vec2 p = city;
  // Continue the edge strips for views grazing the window.
  p.x = 1.-abs(1.-abs(p.x));
  if (p.y > HORIZON) p.y = HORIZON + VERTICAL/1.23 * atan(1.23*(p.y-HORIZON)/VERTICAL);
  p.y = clamp(p.y,.001,.999);
  vec2 tex = vec2(p.x,1.-p.y);
  vec3 day = texture(uPlateDay,tex).rgb;
  vec3 night = texture(uPlateNight,tex).rgb;
  float depth = texture(uDepthMap,tex).r;
  float skyMask = skyCoverage(p,depth,dot(day,LUMA));
  // Recover the baked-in haze on the distant office facades, particularly
  // the Docomo spire. Keep the sky and the nearer cladding unchanged.
  float distant = smoothstep(.29,.54,depth) * (1.-skyMask);
  day *= 1.-.49*distant;
  depth = mix(depth,.56,distant);
  skyMask = max(skyMask,1.-smoothstep(-.045,.005,city.y));
  float range = mix(36.,823.,depth*depth)*mix(.52,1.,smoothstep(.18,.47,depth));
  float h = clamp(HORIZON-base.y, -.5, .85);
  float drift = uWindTravel*.0007 - .00055*uTime;
  vec2 windUv = vec2(base.x-drift,h);
  float field = turbulence(windUv*vec2(.192,.43));
  float moisture = texture(uClouds,(windUv-vec2(.38*drift,.21))*vec2(.076, .039)).r;
  float glowX = mix(.405,.60,smoothstep(7.,17.,uHour));
  float glow = exp(-abs(h-.059)*22. - abs(base.x-glowX)*5.5)*(1.-.97*uCover);
  vec3 sky = skyLight(h, field, glow);
  vec3 walls = facade(p,day,night,field);

  // Tall towers disappear into broken low cloud first. Less integrated
  // moisture near the street keeps the pavement readable under a fog bank.
  float bank = smoothstep(-.14,.12,h + (moisture-.5)*.094 + uFog*.037);
  float thick = max(.0, uFog-.15);
  float sigma = .000051 + .00045*uCover + .0071*thick*thick
              + .00090*uRain + .00142*uSnow;
  float layers = (.61+bank*.72) * (.89+.22*moisture);
  float veil = 1.-exp(-range*sigma*mix(.95,layers,min(1.,uFog+.56*uRain)));
  vec3 airNight = mix(vec3(.013,.023,.040), vec3(.079,.069,.074),uCover);
  vec3 airDay = mix(vec3(.65,.94,1.27),vec3(.57,.74,.87),uCover);
  airDay += vec3(.24,.22,.21)*uSnow;
  vec3 air = mix(airNight,airDay,uDay);
  air = mix(air,vec3(.135,.14,.22) + vec3(.45,.12,.04)*glow,uTwilight);
  air *= (.82 + .07*moisture + .18*bank)*(1.-.34*uRain);
  sky = mix(sky, air,.84*smoothstep(.47,.95,uFog)*(1.-smoothstep(.07,.35,h)));
  vec3 col = mix(mix(walls,air,veil),sky,skyMask);
  float flash = exp(-abs(base.x-uFlashX)*4.)*(.22+bank+.8*field);
  col += vec3(.67,.83,1.15) * uFlash * flash * (.14+veil+.26*skyMask);
  fragColor=vec4(col,1.);
}
`;

// Filtered value noise for stratus and moisture density. The tiny periodic
// field stays on the GPU and drifts with the same wind as the precipitation.
function cloudTexture() {
  const pixels = new Uint8Array(128 * 128);
  let seed = 33391;
  for (let i = 0; i < pixels.length; ++i) {
    seed = (seed * 16807) % 2147483647;
    pixels[i] = seed % 256;
  }
  const texture = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function createSkyline(group) {
  const loader = new THREE.TextureLoader();
  const plate = (name) => {
    const texture = loader.load(BASE + name + '.webp');
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { value: texture };
  };
  const uniforms = {
    uPlateDay: plate('shinjuku_day'),
    uPlateNight: plate('shinjuku_night'),
    uDepthMap: { value: loader.load(BASE + 'city_depth.webp') },
    uClouds: { value: cloudTexture() },
    uTime: { value: 0 },
    uDay: { value: 0 },
    uTwilight: { value: 0 },
    uHour: { value: 12 },
    uCover: { value: 0 },
    uFog: { value: 0 },
    uRain: { value: 0 },
    uSnow: { value: 0 },
    uWet: { value: 0 },
    uWindTravel: { value: 0 },
    uFlash: { value: 0 },
    uFlashX: { value: 0.5 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    glslVersion: THREE.GLSL3,
  });
  // Draw behind the opaque room so occluded pixels can be rejected early.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(370, 16, 12), material);
  sky.name = 'Shinjuku • depth layers';
  sky.renderOrder = 4;
  group.add(sky);
  function updateSky(time, day, twilight, wx) {
    uniforms.uTime.value = time;
    uniforms.uDay.value = day;
    uniforms.uTwilight.value = twilight;
    uniforms.uCover.value = wx.cloudCover;
    uniforms.uFog.value = wx.fogDensity;
    uniforms.uRain.value = wx.rain;
    uniforms.uSnow.value = wx.snow;
    uniforms.uWet.value = wx.wetness;
    uniforms.uWindTravel.value = wx.travel ?? 0;
    uniforms.uHour.value = wx.hour ?? 12;
    uniforms.uFlash.value = wx.lightning;
    uniforms.uFlashX.value = wx.flashX ?? 0.5;
  }
  return { sky, updateSky };
}
