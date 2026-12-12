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

float turbulence(vec2 p, float broad) {
  // Rotate successive octaves so cloud banks don't inherit the noise grid.
  const mat2 turn = mat2(1.79,1.36,-1.36,1.79);
  float field = broad * .47;
  p = turn * p;
  field += textureLod(uClouds,p,0.).r * .27;
  p = turn * p;
  field += textureLod(uClouds,p,0.).r * .16;
  return field + textureLod(uClouds,turn*p,0.).r * .10;
}

// Scattered light reddens the horizon at sunset while the canyon goes blue.
// Cloud bases move more quickly than the high haze above the distant towers.
vec3 skyLight(float h, float field, float glow, float sunward) {
  float up = smoothstep(-.025,.52,h);
  vec3 noon = mix(vec3(1.14,1.54,1.96),vec3(.058,.27,.86),pow(up,.24));
  vec3 dusk = mix(vec3(.76,.255,.14),vec3(.028,.071,.262),pow(up,.25));
  vec3 night = mix(vec3(.020,.025,.047),vec3(.003,.007,.018),up);
  float broken = smoothstep(.61-.51*uCover,.79-.40*uCover,field);
  broken = max(broken,.94*smoothstep(.63,.92,uCover));
  float edge = exp(-abs(field-(.57-.33*uCover))*11.);
  float rim = smoothstep(-.23,.23,field-sunward);
  float stratified = .94 - .38*field - .38*uRain - .13*up
                   + rim*(.68-.42*uCover) + .13*edge;
  vec3 cloud = mix(vec3(.048,.044,.055),vec3(1.25,1.36,1.52),uDay);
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
  float mast = (1.-smoothstep(.15,1.1,abs(px.x-1144.35)))*smoothstep(565.,568.,px.y);
  return sky*(1.-max(mast,whiteOffice*smoothstep(roofY-1.,roofY+1.,px.y)));
}

// The coarse depth matte spills across both tower edges and switches
// abruptly at street level. Carry the haze down into the trees instead.
float canyonDepth(vec2 uv, float depth) {
  vec2 px = uv * vec2(2048.,1536.);
  float left = px.x-(904.-.006*px.y);
  float right = (1204.-.01*px.y)-px.x;
  float gap = min(left,right);
  float street = smoothstep(919.,1080.,px.y);
  float nearDepth = left<right ? .22 : .14;
  float tower = mix(nearDepth,mix(.52,.22,street),smoothstep(-1.,1.,gap));
  float mask = smoothstep(-15.,-8.,gap)*smoothstep(576.,620.,px.y);
  return mix(depth,tower,mask*(1.-smoothstep(1080.,1100.,px.y)));
}

// Fit to the mullions on the 2048x1536 plate. Each floor has a different
// screen-space pitch on either side of the Mitsui corner. Keep emitters in
// facade coordinates so the lights stick to the glass during parallax.
vec2 windowGrid(vec2 px, bool mitsui) {
  if (mitsui) {
    float pitch = 22.46 - max((px.x-694.)*.0135,(694.-px.x)*.0201);
    float row = (px.y-727.)/pitch+.5 - max(px.x-686.,0.)*.00066
              + .17*smoothstep(840.,1170.,px.y);
    float x = px.x + .006*(px.y-650.) - 518.;
    float pane = x < 173. ? x/(3.96+.00485*x) : 36.+(x-173.)/(5.64-.0057*(x-173.));
    return vec2(pane*.20, row);
  }
  float x = px.x-1220.+.011*(px.y-650.);
  float row = (px.y-720.)/(29.32-.0146*(1517.-px.x))+.95;
  return vec2((x/(16.76+.0095*x)+.5)*.5, row);
}

// The black tower has reflective ribbons behind dark mullions. The stone
// tower is the inverse, with dark punched windows in pale concrete. Use the
// photo for the fine aperture edges and exclude opaque service cores.
float glazing(vec2 px, float luma, bool mitsui) {
  if (mitsui) {
    float x = px.x+.006*px.y;
    float core = smoothstep(763.,767.,x)-smoothstep(843.,847.,x);
    float roof = 115.+max((694.-px.x)*.55,(px.x-694.)*.45);
    float base = 1248.-abs(px.x-694.)*.48;
    return (1.-core)*smoothstep(roof,roof+12.,px.y)*(1.-smoothstep(base-10.,base,px.y))
         * smoothstep(.024,.117,luma);
  }
  float x = px.x+.011*(px.y-650.);
  float face = smoothstep(1211.,1215.,x)-smoothstep(1497.,1501.,x);
  // Measured local stone reflectance drops by nearly 2.5 stops toward
  // the street. A fixed threshold makes that shaded cladding emit light.
  float concrete = max(.155,.835-.00060*px.y);
  return face*(1.-smoothstep(1330.,1380.,px.y))*(1.-smoothstep(.38,.78,luma/concrete));
}

vec3 officeLight(vec2 suite, float aperture) {
  // Desks share a circuit. Keep an independently varied colour temperature
  // on each floor, with fewer occupied suites after midnight.
  vec2 atlas = (floor(suite)+smoothstep(.84,1.,fract(suite))+.5)/128.;
  float seed = textureLod(uClouds,atlas,0.).r;
  float kelvin = textureLod(uClouds,vec2(.75,atlas.y)+.21,0.).r;
  float late = smoothstep(-.25,.91,cos((uHour-2.)*.261799));
  // Independent occupancy intervals, stable within each suite. Crossfade
  // a relay over a fraction of a second without a building-wide pulse.
  float clock = uTime*(.0031+.007*kelvin) + seed*57.;
  float shift = floor(clock);
  vec2 cycles = fract((shift+vec2(0.,1.)+seed*67.3)*.618034);
  float change = mix(cycles.x,cycles.y,smoothstep(.994,1.,fract(clock)));
  float on = smoothstep(.34,.51,seed-.36*late+.19*(change-.5));
  vec3 lamp = mix(vec3(1.,.54,.24),vec3(.61,.85,1.),smoothstep(.13,.87,kelvin));
  return lamp * aperture * (.017+on*(.34+.76*seed));
}

vec3 facade(vec2 p, vec2 base, vec3 day, vec3 night, float field) {
  vec2 px = p * vec2(2048.,1536.);
  float west = 519.-.003*px.y;
  float east = 904.-.006*px.y;
  bool mitsui = px.x>west && px.x<east && px.y<1260.;
  bool stone = px.x>1204.-.01*px.y && px.x<1653.-.009*px.y && px.y<1465.;
  float luma = dot(day,LUMA);
  float sun = sin((clamp(uHour,5.5,20.)-11.)*.207);
  float overcast = smoothstep(.16,.98,uCover);
  float facing = .38;
  float glass = 0.;
  float openSky = 1.-smoothstep(.43,.75,p.y);
  vec3 lamps = night * mix(vec3(.85,.96,1.12),vec3(.37,.40,.43),smoothstep(.018,.40,dot(night,LUMA)));
  if (mitsui || stone) {
    float side = mitsui ? smoothstep(688.,694.,px.x+.005*px.y)
                        : smoothstep(1522.,1527.,px.x+.015*px.y);
    facing = mix(.24-.62*sun,.22+.72*sun,side);
    openSky = 1.-smoothstep(.25,.85,p.y);
    glass = glazing(px,luma,mitsui);
    vec2 grid = windowGrid(px,mitsui);
    float blinds = textureLod(uClouds,(floor(grid)+.5)/128.,0.).r;
    // Offset the sky seen through the glass relative to the tower itself.
    // Thicker low cloud reduces the blue cast and contrast of the reflection.
    vec2 reflection = vec2(p.x+.75*(base.x-p.x)+.16*side, p.y+.65*(base.y-p.y));
    float cloud = textureLod(uClouds,reflection*vec2(.32,.15),0.).r;
    float reflected = openSky*(.46+.49*cloud)*(1.-.73*overcast)*(1.-.48*side);
    vec3 wall = stone ? vec3(1.12,1.05,.94) : vec3(1.);
    day *= mix(wall,mix(vec3(.98,.98,.94),vec3(.42,.77,1.12),reflected)
             * (.72+.43*blinds),glass);
    if (uDay < 1. || uTwilight > .001) {
      float aperture = mitsui ? .19+1.62*luma : .89-1.22*luma;
      vec3 ambient = day*vec3(.022,.032,.055);
      lamps = ambient + officeLight(grid,glass*max(.08,aperture));
    }
  }
  // Daylight reaches the tops of the towers, while the street stays in
  // skylight. Occlusion rolls off independently on each side of the canyon.
  float direct = max(0.,facing)*(1.-overcast)*(.72+.44*field)*openSky*(1.-.75*glass);
  vec3 tint = mix(vec3(.82,1.04,1.31),vec3(.56,.73,.90),uCover);
  vec3 lit = day * (tint*(1.34-.66*uCover-.21*uRain) + vec3(2.36,1.96,1.42)*direct);
  vec3 sunset = day * (vec3(.24,.35,.60) + vec3(1.46,.65,.22)*direct);
  float daylight = uDay * (1.-uTwilight*.65);
  vec3 col = mix(lit,sunset,uTwilight);
  float floors = smoothstep(.70,.93,p.y);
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
  vec3 night = vec3(0.);
  if (uDay < 1. || uTwilight > .001) night = texture(uPlateNight,tex).rgb;
  float depth = texture(uDepthMap,tex).r;
  float skyMask = skyCoverage(p,depth,dot(day,LUMA));
  depth = canyonDepth(p,depth);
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
  vec2 cloudUv = windUv*vec2(.18,.40);
  // More cloud detail projects into a narrow band near the horizon.
  cloudUv.y /= 1.+2.3*max(h,0.);
  float field = texture(uClouds,cloudUv).r;
  float moisture = texture(uClouds,(windUv-vec2(.38*drift,.21))*vec2(.076, .039)).r;
  float glowX = mix(.405,.60,smoothstep(7.,17.,uHour));
  float glow = exp(-abs(h-.059)*22. - abs(base.x-glowX)*5.5)*(1.-.97*uCover);
  // Keep the high-frequency cloud taps out of the tower and road pixels.
  vec3 sky = vec3(0.);
  if (skyMask > 0.) {
    float sunward = textureLod(uClouds,cloudUv+vec2((glowX-base.x)*.021,.0035),0.).r;
    sky = skyLight(h,turbulence(cloudUv,field),glow,sunward);
  }
  vec3 walls = vec3(0.);
  if (skyMask < 1.) walls = facade(p,base,day,night,field);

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
