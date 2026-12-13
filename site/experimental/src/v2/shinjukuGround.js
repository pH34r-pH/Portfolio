import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { BLOCKS } from './shinjukuBlocks.js';
import { CITY } from './cityProjection.js';
import { plaza } from './shinjukuPavement.js';

// North-up, matching the orthophoto. Each texel covers 3.125 m. Rasterise
// once at startup, retaining the highest roof at every overlapping footprint.
const SPAN = 1600;
const N = 512;
function scanRing(bytes, [height, ...coords]) {
  const xs = [], ys = [];
  for (let i=0; i<coords.length; i+=2) {
    xs.push(N*(.5+coords[i]/SPAN));
    ys.push(N*(.5+coords[i+1]/SPAN));
  }
  const end = Math.min(N, Math.ceil(Math.max(...ys)));
  const crossings = [];
  for (let y=Math.max(0,Math.floor(Math.min(...ys))); y<end; y++) {
    crossings.length = 0;
    for (let i=0,j=ys.length-1; i<ys.length; j=i++) {
      if ((ys[i]>y+.5)===(ys[j]>y+.5)) continue;
      crossings.push(Math.round(xs[i]+(xs[j]-xs[i])*(y+.5-ys[i])/(ys[j]-ys[i])));
    }
    crossings.sort((a,b) => a-b);
    for (let i=1; i<crossings.length; i+=2) {
      const stop = Math.min(N,crossings[i]);
      for (let x=Math.max(0,crossings[i-1]); x<stop; x++) {
        const idx = y*N+x;
        bytes[idx] = Math.max(bytes[idx],Math.min(255,Math.round(height)));
      }
    }
  }
}

export function roofHeights() {
  const pixels = new Uint8Array(N*N);
  for (const building of BLOCKS) scanRing(pixels,building);
  const heights = new THREE.DataTexture(pixels,N,N,THREE.RedFormat);
  heights.magFilter = THREE.LinearFilter;
  heights.minFilter = THREE.LinearMipMapLinearFilter;
  heights.generateMipmaps = true;
  heights.needsUpdate = true;
  return heights;
}

const heading = CITY.azimuth*Math.PI/180;
export const ground = /* glsl */ `
uniform sampler2D uGround, uHeights;
${plaza}
const mat2 MAP = mat2(${-Math.sin(heading)},${-Math.cos(heading)},${-Math.cos(heading)},${Math.sin(heading)});
const vec2 ORIGIN = vec2(${CITY.east},${CITY.north});
vec2 mapUV(vec3 world) {
  return .5 + (ORIGIN+MAP*(world.xz-EYE.xz))/${SPAN}.;
}

// March from the receiver towards the same moving sun as the office.
// Projected shadows soften with the separation from their casting tower.
float streetSun(vec3 world, float sun) {
  if (sun<.005 || vSurface.z<.5 || length(world.xz)>690.) return sun;
  vec2 uv = mapUV(world);
  float height = world.y-EYE.y+${CITY.drop}.;
  vec2 axis = MAP*uSunDir.xz/${SPAN}.;
  float d = 4.;
  float shade = 0.;
  for (int i=0; i<12; ++i) {
    float h = textureLod(uHeights,uv+d*axis,clamp(.016*d,0.,2.)).r*255.;
    float stepM = 2. + .16*d;
    float diff = h-height-uSunDir.y*d;
    shade = max(shade,smoothstep(-stepM,stepM,diff));
    d = 1.33*d+4.;
  }
  return sun*(1.-.91*shade);
}

// Preserve blocks, crossings, rail yards, tree canopies and service courts
// outside the 2016 photograph. Fade into the distant district before the
// boundary of the ortho coverage. Keep sodium spill out of the tree crowns.
vec3 aerial(vec3 world, float sun) {
  vec2 at = mapUV(world);
  vec2 uv = 1.-abs(fract(.5*at)*2.-1.);
  vec3 color = texture(uGround,uv).rgb;
  float luma = dot(color,LUMA);
  float trees = smoothstep(.003,.042,color.g-.5*(color.r+color.b));
  float street = 1.-smoothstep(.025,.18,luma);
  float sky = .34+.13*uCover;
  float grain = airNoise(world.xz*1.3);
  vec3 lit = color*(sky*vec3(.75,.86,1.)+sun*vec3(.94,.84,.72))*(.82+.36*grain);
  lit += .058*uWet*street + vec3(.36,.41,.47)*uSnow*(1.-.56*trees);
  vec2 p = world.xz*.061;
  float pool = pow(airNoise(p),5.)+.34*pow(airNoise(p*2.91),8.);
  vec3 glow = mix(vec3(.64,.24,.063),vec3(.44,.57,.72),smoothstep(.58,.87,airNoise(p*.41)));
  vec3 lamps = glow*(.13+.6*luma)*pool*(1.-.86*trees);
  vec3 night = color*vec3(.016,.029,.058) + lamps*(.8+.28*uWet);
  vec3 base = mix(night,lit,uDay*(1.-.72*uTwilight));
  if (vSurface.x==1. && length(world.xz)<438.) return plazaGround(world,sun,grain,base);
  if (vSurface.x==6. && length(world.xz)<255.) {
    // Neighbouring service roofs carry drainage seams, gravel and
    // maintenance pads across surfaces the aerial image cannot resolve.
    vec2 q = world.xz + 64.*vSurface.y;
    vec2 pitch = abs(fract(q/vec2(2.71,5.42))-.5);
    float joint = smoothstep(.42,.499,max(pitch.x,pitch.y));
    float stain = .095*airNoise(q*.61)+.085*grain;
    vec3 slab = vec3(.19,.195,.20)*(.84+stain-.21*joint);
    vec3 dayRoof = slab*(vec3(.54,.61,.71)+.78*sun)+.37*uSnow;
    base=mix(base,mix(night,dayRoof,uDay*(1.-.72*uTwilight)),.69);
  }
  return base;
}
`;
