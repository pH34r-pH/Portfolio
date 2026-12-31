// Shinjuku's atmosphere. World distances are metres from the window.
// The grid carries broad extinction and the light arriving from the sun,
// streets and sky. Thin rain bands and a return stroke stay analytic so
// they cannot disappear between cells. See Moroz's grid/beam split:
// https://michaelmoroz.github.io/Fast-Real-Time-Volumetric-Fog-Caustics-R3V/
import { CITY } from './cityProjection.js';
import { airWeights } from './airVolume.js';

export const AIR_RANGE = 1800;
export const skyGrid = mobile => mobile ? [64,40,16] : [128,72,24];

// Only straight-line expressions with immutable locals are shared. Keep
// texture bindings, branching and the two integration loops backend-specific.
function expression(body, native) {
  return native ? body.replace(/(float|vec[234]) (\w+) =/g,'let $2 =')
    .replace(/\bvec([234])\(/g,'vec$1f(').replace(/\batan\(/g,'atan2(') : body;
}

// Altitude above the surveyed street, rather than height above the eye.
// Low cloud wraps the towers, a separate inversion collects in the street
// canyons, and clear air approaches the dry background high overhead.
export function medium(native) {
  return expression(`
  float altitude = max(0.,p.y+${CITY.drop-CITY.eye});
  float wet = max(fog,max(.65*rain,.58*snow));
  float bank = smoothstep(.23,.88,fog)+.33*rain+.22*snow;
  float ceiling = 256.-134.*fog-28.*rain+158.*(vapour-.5);
  float scud = smoothstep(ceiling-30.,ceiling+38.,altitude);
  float inversion = 1.-smoothstep(3.,123.,altitude+64.*(vapour-.5));
  float thickness = max(.26,1.+(.16+1.46*wet)*(vapour-.53));
  float humidity = max(.24,1.-.71*smoothstep(128.,470.,altitude));
  float aerosol = extinction*humidity*(1.+.49*inversion-.26*bank);
  float tau = max(.000035,thickness*(aerosol+.0056*bank*scud));
  float ambient = .72+.38*smoothstep(18.,216.,altitude)-.40*bank*(vapour-.38);
  vec2 q = p.xz-vec2(31.,-106.);
  vec2 street = vec2(q.x+q.y,q.y-q.x)*.70710678;
  float avenue = min(abs(street.y),abs(street.x-.06*min(0.,street.y+17.))+max(0.,street.y));
  float lamps = exp(-.024*altitude-.038*avenue);
  float urban = lamps + .32*inversion*blocks*blocks;
  return vec4(tau,direct,urban,ambient);
`,native);
}

// The three light moments are integrated front-to-back, in camera order.
// Per-pixel phase preserves the narrow forward lobe as the camera rotates.
export function airColour(native) {
  return expression(`
  float wet = max(fog,cover);
  float glow = exp(-6.7*abs(ray.y+.063));
  float g = .62+.10*wet;
  float den = 1.+g*g-2.*g*mu;
  float phase = (1.-g*g)/(den*sqrt(den));
  float forwardGlow = phase/(1.+.19*phase);
  vec3 amber = vec3(1.,.54,.24);
  vec3 night = vec3(.011,.019,.044)*light.z + vec3(.113,.072,.049)*glow*(.32+.64*wet);
  vec3 pools = mix(amber,vec3(.56,.78,1.),.36)*(.067+.136*wet)*light.y;
  vec3 sky = mix(vec3(.59,.85,1.23),vec3(.57,.72,.84),wet)+vec3(.29,.29,.25)*snow;
  vec3 beam = mix(vec3(1.,.86,.66),amber,dusk)*light.x*(.12+.51*forwardGlow);
  vec3 sunlit = sky*light.z*(1.-.32*rain)+beam;
  vec3 sunset = vec3(.15,.165,.265)*light.z+amber*glow*(.12+.55*forwardGlow)+beam*.42;
  return mix(mix(night+pools,sunlit,day),sunset,dusk);
`,native);
}

// Integral of a finite-core inverse-square source over the visible ray.
// atan2 avoids subtracting two nearly equal angles for a distant flash.
// The first opaque surface clips the integral even if the bolt is behind it.
export function lightningScatter(native) {
  return expression(`
  float along = dot(bolt,ray);
  vec3 offset = bolt-along*ray;
  float h = sqrt(dot(offset,offset)+110.*110.);
  float angle = atan(d*h,h*h-along*(d-along));
  float section = clamp(along,0.,d);
  float loss = exp(-tau*section/max(1.,d));
  float attenuation = 1.-exp(-tau);
  return 110.*angle/h*(.18+.96*attenuation)*(.12+.88*loss);
`,native);
}

// Integrated smoothstep, constant outside the sheet after subtracting its
// shifted copy. A facade entering a shower reveals only the portion in front.
export function sheetDistance(native) {
  return expression(`
  float taper = span*.20;
  float a = clamp(x/taper,0.,1.);
  float b = clamp((span-x)/taper,0.,1.);
  float head = taper*a*a*a*(1.-.5*a);
  float tail = taper*b*b*b*(1.-.5*b);
  return (head+clamp(x-taper,0.,span-2.*taper)+.5*taper-tail)/.8;
`,native);
}

// The WebGL fallback integrates the same density directly in the district
// shader. Four weighted samples avoid another floating-point render target.
const samples = airWeights(1);
export const streetAirGLSL = /* glsl */ `
vec4 atmosphereCell(vec3 p) {
  vec2 drift = advection();
  vec2 qAir = (p.xz-.76*drift)*.007+p.y*vec2(.0013,-.0017);
  float vapour = .71*lowerDeck(qAir)+.29*airNoise(qAir*4.2+vec2(.25,p.y*.025));
  float blocks = airNoise(p.xz*.061);
  float direct = cloudSun(p);
  if (direct>.01 && length(p.xz)<690.) {
    vec2 uv = mapUV(p);
    vec2 axis = MAP*uSunDir.xz/1600.;
    float shade = 0.;
    for (int j=0;j<4;j++) {
      float r = 14.*exp2(float(j));
      float roof = 255.*textureLod(uHeights,uv+axis*r,0.).r;
      float gap = roof-(p.y+${CITY.drop-CITY.eye}+r*uSunDir.y);
      shade = max(shade,smoothstep(-12.,12.,gap));
    }
    direct *= 1.-.89*shade;
  }
  float fog=uFog, rain=uRain, snow=uSnow, extinction=uExtinction;
  ${medium(false)}
}
vec4 streetAir(vec3 origin, vec3 ray, float d) {
  float path = min(d,${AIR_RANGE}.);
  vec4 sum = vec4(0.);
  for(int i=0;i<4;i++){
    vec4 cell = atmosphereCell(origin+ray*path*(float(i)/3.));
    float tau = cell.x*path*((i==0 || i==3) ? ${samples[0]} : ${samples[1]});
    sum.yzw += exp(-sum.x)*(1.-exp(-tau))*cell.yzw;
    sum.x += tau;
  }
  return sum;
}
vec3 atmosphericLight(vec3 ray,float mu,vec3 light) {
  float fog=uFog, cover=uCover, day=uDay, dusk=uTwilight, rain=uRain, snow=uSnow;
  ${airColour(false)}
}
float lightningPath(vec3 bolt,vec3 ray,float d,float tau) {
  ${lightningScatter(false)}
}
float sheetPath(float x,float span) {
  ${sheetDistance(false)}
}
`;
