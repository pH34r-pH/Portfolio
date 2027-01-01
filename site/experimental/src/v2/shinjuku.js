import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { CITY } from './cityProjection.js';
import { AIR_RANGE } from './shinjukuVolume.js';
import { districtGeometry } from './shinjukuGeometry.js';
import { atmosphere, cityAir, extinction, cloudPixels, DRY_AIR } from './shinjukuAir.js';
import { surfaces } from './shinjukuSurfaces.js';
import { ground } from './shinjukuGround.js';
import { districtAtlas } from './shinjukuOffices.js';
import { distanceEffects } from './shinjukuDistance.js';
import { canopyMap } from './shinjukuPlaza.js';
import { details } from './shinjukuDetails.js';

const BASE = new URL('../../assets/v4/', import.meta.url).href;
const SKY_VERTEX = /* glsl */ `
in vec3 surface;
out vec3 vWorld;
out vec2 vCrown;
flat out vec3 vSurface;
void main() {
  vWorld = position;
  vCrown = sign(surface.yz);
  vSurface = surface.x==7. ? vec3(7.,abs(surface.y),0.) : surface;
  gl_Position = projectionMatrix * viewMatrix * vec4(position,1.);
}
`;

const SKY_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec2 vCrown;
flat in vec3 vSurface;
uniform vec3 uSunDir;
uniform sampler2D uPlateDay, uPlateNight, uClouds;
uniform float uTime, uDay, uTwilight, uCover, uFog, uRain, uSnow, uWindTravel;
uniform float uFlash, uFlashX, uHour, uWet;
uniform bool uWindowProbe;
out vec4 fragColor;
const vec3 LUMA = vec3(.2126,.7152,.0722);
const vec2 SIZE = vec2(${CITY.width}.,${CITY.height}.);
const vec3 EYE = vec3(0.,${CITY.eye},${CITY.pane});
const vec2 CENTER = vec2(SIZE.x*.5,${CITY.horizon}.);
${atmosphere}
${ground}
${cityAir}
${surfaces}
${distanceEffects}
${details}

vec2 project(vec3 v) {
  return CENTER + vec2(v.x,-v.y)*(${CITY.focal}/max(.01,-v.z));
}

// A side step exposes a thin sliver behind a closer wall. Supply it from
// the adjacent background, keeping the moving silhouette on the front mesh.
vec2 reveal(vec2 p) {
  if (vSurface.x==3. || vSurface.x==4. || vSurface.x==5.) return p;
  float depth = EYE.z-vWorld.z;
  if (depth>282. && p.y<1210.) {
    float edge = 904.-.006*p.y;
    if (p.x>865. && p.x<edge) p.x = 2.*edge-p.x+1.;
    edge = 519.-.003*p.y;
    if (p.x<554. && p.x>edge) p.x = 2.*edge-p.x-1.;
  }
  if (depth>224. && p.y<1370.) {
    float edge = 1204.-.01*p.y;
    if (p.x>edge && p.x<1260.) p.x = 2.*edge-p.x-1.;
    edge = 1653.-.009*p.y;
    if (p.x>1595. && p.x<edge) p.x = 2.*edge-p.x+1.;
  }
  return p;
}

vec3 district(vec3 ray, float rangeM, float tau) {
  if (vSurface.x==7.) return crown(vWorld);
  vec3 n = normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  float sun = streetSun(vWorld,cloudSun(vWorld));
  if (vSurface.x>=8.) return fitting(vWorld,n,sun);
  vec2 base = project(ray);
  vec2 px = project(vWorld-EYE+(heatRay(ray,rangeM)-ray)*rangeM);
  float angleWidth = airAngle(1.,tau);
  float plateWidth = ${CITY.focal}*angleWidth;
  // Use continuous gradients before reveal() moves an occluded strip.
  vec2 dx = dFdx(px), dy = dFdy(px);
  vec2 footprint = dx*dx+dy*dy+plateWidth*plateWidth;
  bool beacons = uDay<1. || uTwilight>.01;
  vec2 p = reveal(px);
  float border = min(min(px.x,SIZE.x-px.x),min(px.y,SIZE.y-px.y));
  float coverage = smoothstep(0.,55.,border)*smoothstep(20.,110.,EYE.z-vWorld.z);
  if (vSurface.x==4. && px.y<55.) {
    // The upper stories run beyond the frame. Advance a whole number of
    // window pitches, accounting for perspective along the wall.
    if (p.y<1.) {
      float rise = 5.*(29.32-.0146*(1517.-min(p.x,1517.)));
      p += vec2(-.013,1.)*rise;
    }
    coverage = 1.;
  }
  // Match the day plate at its boundary. Off-frame geometry is lit by
  // the same weather, without wrapping either complete skyline.
  vec3 surfaceColor = vec3(0.);
  if (coverage < 1.) {
    if (vSurface.x==2. && vSurface.y>.5) surfaceColor = fitting(vWorld,n,sun);
    else surfaceColor = vSurface.z>.5 ? aerial(vWorld,sun) : cladding(vWorld,n,sun,rangeM*angleWidth);
  }
  if (coverage>0.) {
    vec2 uv = p/SIZE;
    vec2 tex = vec2(uv.x,1.-uv.y);
    vec2 scale = vec2(1.,-1.)/SIZE;
    vec2 gx = scale*broaden(dx,vec2(plateWidth));
    vec2 gy = scale*broaden(dy,vec2(plateWidth));
    vec3 day = textureGrad(uPlateDay,tex,gx,gy).rgb;
    vec3 night = vec3(0.);
    // The two landmark facades generate their lights from the window grid.
    if (vSurface.x!=3. && vSurface.x!=4. && (uDay<1. || uTwilight>.001))
      night = textureGrad(uPlateNight,tex,gx,gy).rgb;
    float span = sqrt(max(dot(dx,dx),dot(dy,dy))+plateWidth*plateWidth);
    vec3 photo = facade(uv,base/SIZE,day,night,sun,span);
    if (vSurface.z>.5) photo *= .82+.45*sun;
    if (vSurface.x==4. && px.y<0.) {
      float cap = -27.-min(px.x-1290.,198.)*.39+max(0.,px.x-1488.)*.24;
      float trim = smoothstep(cap+2.,cap+7.,px.y);
      photo *= .56+.44*trim;
    }
    if (beacons) photo += obstructionLights(px,footprint);
    surfaceColor = mix(surfaceColor,photo,coverage);
  }
  return surfaceColor;
}

void main() {
  vec3 delta = vWorld-cameraPosition;
  float rangeM = length(delta);
  vec3 ray = delta/rangeM;
  float sky = vSurface.x==0. ? 1. : 0.;
  float surfaceM = rangeM;
  vec3 wall = vec3(0.);
  distantBlocks(ray,rangeM,sky,wall);
  float d = mix(rangeM,${AIR_RANGE}.,sky);
  vec4 path = outdoorPath(cameraPosition,ray,d);
  if (sky==0. && rangeM==surfaceM) wall = district(ray,rangeM,path.x);
  vec3 color = outdoorAir(wall,cameraPosition,ray,d,sky,max(vSurface.z,0.),path);
  // Reuse the reflection target's spare channel for reprojection depth.
  // The sky is at infinity. Keep the main camera opaque.
  float alpha = uWindowProbe ? (1. - sky) / max(.1, -delta.z) : 1.;
  fragColor = vec4(steam(color,ray,rangeM),alpha);
}
`;

// Filtered value noise for stratus and moisture density. The tiny periodic
// field stays on the GPU and drifts with the same wind as the precipitation.
function cloudTexture() {
  const texture = new THREE.DataTexture(cloudPixels(), 128, 128, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function createSkyline(group, detail = false) {
  const loader = new THREE.TextureLoader();
  const plate = (name) => {
    const texture = loader.load(BASE + name + '.webp', undefined, undefined, () => {
      if (name === 'shinjuku_detail') uniforms.uPlateDay = plate('shinjuku_day');
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { value: texture };
  };
  const uniforms = {
    uWindowProbe: { value: false },
    uPlateDay: plate(detail ? 'shinjuku_detail' : 'shinjuku_day'),
    uPlateNight: plate('shinjuku_night'),
    uGround: plate('shinjuku_ground'),
    uHeights: { value: districtAtlas(BASE + 'shinjuku-offices.bin') },
    uCanopy: { value: canopyMap() },
    uExtinction: { value: DRY_AIR },
    uSunDir: { value: new THREE.Vector3(0,.55,-.83) },
    uStrike: { value: new THREE.Vector3() },
    uClouds: { value: cloudTexture() },
    uTime: { value: 0 },
    uDay: { value: 0 },
    uTwilight: { value: 0 },
    uHour: { value: 12 },
    uCover: { value: 0 },
    uFog: { value: 0 },
    uRain: { value: 0 },
    uDistantRain: { value: 0 },
    uFront: { value: 0 },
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
    side: THREE.DoubleSide,
    depthWrite: true,
    glslVersion: THREE.GLSL3,
  });
  // Draw behind the opaque room so occluded pixels can be rejected early.
  const sky = new THREE.Mesh(districtGeometry(), material);
  sky.name = 'Shinjuku • projected district';
  sky.renderOrder = 4;
  group.add(sky);
  function updateSky(time, day, twilight, wx) {
    uniforms.uTime.value = time;
    uniforms.uExtinction.value = extinction(wx);
    if (wx.sunDir) uniforms.uSunDir.value.copy(wx.sunDir);
    if (wx.strike) uniforms.uStrike.value.copy(wx.strike);
    uniforms.uDay.value = day;
    uniforms.uTwilight.value = twilight;
    uniforms.uCover.value = wx.cloudCover;
    uniforms.uFog.value = wx.fogDensity;
    uniforms.uRain.value = wx.rain;
    uniforms.uDistantRain.value = wx.distantRain ?? wx.rain;
    uniforms.uFront.value = wx.front ?? 0;
    uniforms.uSnow.value = wx.snow;
    uniforms.uWet.value = wx.wetness;
    uniforms.uWindTravel.value = wx.travel ?? 0;
    uniforms.uHour.value = wx.hour ?? 12;
    uniforms.uFlash.value = wx.lightning;
    uniforms.uFlashX.value = wx.flashX ?? 0.5;
  }
  return { sky, updateSky };
}
