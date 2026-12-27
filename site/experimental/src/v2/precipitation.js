import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { extinction } from './shinjukuAir.js';

// Seeds remain static on the GPU. Integrating wind once, in WeatherSystem,
// lets a gust bend the streaks without teleporting any drops along their path.
const VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uTravel, uWind, uStorm;
uniform float uDay, uFlash, uExtinction;
uniform vec3 uSunDir, uStrike, uColor;
varying vec2 coord;
varying vec3 tint;
varying float strength;

// Far particles merge into the same volume as the skyline. A shaft of
// backlight picks out only the rain beneath it. Keep this per vertex.
vec3 dropLight(vec3 center, float distanceM, float radius) {
  vec3 ray = (center-cameraPosition) / max(.001, distanceM);
  float glow = smoothstep(.73,1.,dot(ray,uSunDir)) * uDay;
  float spill = (1.-uDay)/(1.+.85*radius*radius);
  vec3 lit = uColor * (.83+.24*aSeed.x+.64*glow);
  lit += vec3(.35,.165,.055)*spill;
  if (uFlash > .0001) {
    float scatter = smoothstep(.62,1.,dot(ray,normalize(uStrike-center)));
    lit += vec3(.86,1.08,1.41)*uFlash*(.64+1.64*scatter);
  }
  return lit;
}
void main() {
  float phase = aSeed.a * 6.283185;
  float radius = .32 + aSeed.z*aSeed.z * 28.;
  float side = 2.13 + radius*1.48;
  float high = 1.91 + radius*1.02;
  float shear = .77 + .24*aSeed.b + .14*aSeed.x;
  float wind = uWind*shear;
  float dx = uTravel*shear;
  #ifdef SNOW
    float fall = .5 + 1.34*aSeed.w;
    dx = .29*dx + .18*sin(uTime*1.4+phase) + .19*sin(uTime*.77+radius);
    radius += .13*sin(uTime*.89 + 2.*phase);
  #else
    float fall = 6.1+4.8*aSeed.w;
    float gust = uTime*1.73 + .37*radius;
    dx += .21*sin(gust);
    wind += .3633*cos(gust);
  #endif
  float x = mod(aSeed.x * side*2.+dx, side*2.)-side;
  float y = mod(aSeed.y * high*2.-fall*uTime, high*2.)-high;
  vec3 center = vec3(x,y+1.4,-1.83-radius);
  vec4 view = viewMatrix*vec4(center,1.);
  float distanceM = length(view.xyz);
  float edge = (1.-smoothstep(.87,1.,abs(x/side))) * (1.-smoothstep(.85,1.,abs(y/high)));
  edge *= exp(-distanceM*uExtinction);
  tint = dropLight(center,distanceM,radius);
  coord = position.xy*2.;
  #ifdef SNOW
    float flutter = sin(phase + uTime*(1.6+aSeed.g));
    float size = min(.009*distanceM, .005+.012*aSeed.w);
    float extent = max(.0024*distanceM, size);
    vec2 grain = coord*vec2(.92,.68+.26*flutter);
    float angle = phase+flutter*.48;
    vec2 axis = vec2(cos(angle),sin(angle));
    view.xy += mat2(axis,vec2(-axis.y,axis.x))*grain*extent;
    strength = edge * (.65+.18*flutter) * min(1., 1.75*size/extent);
  #else
    vec2 velocity = (viewMatrix*vec4(wind,-fall,0.,0.)).xy;
    vec2 sideAxis = normalize(vec2(velocity.y,-velocity.x)+vec2(.0001,0.));
    float width = max(.0015,distanceM*.0012);
    view.xy += sideAxis * coord.x * width + velocity * coord.y*(.0035+.002*aSeed.w+.0018*uStorm)*smoothstep(-.25,3.,distanceM);
    strength = edge * (.24+.68*aSeed.y) * min(1.,.007/width);
  #endif
  gl_Position=projectionMatrix*view;
}`;

const FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying vec2 coord;
varying vec3 tint;
varying float strength;
void main(){
  #ifdef SNOW
    float lobe = exp(-dot(coord,coord)*2.6) * (1.-smoothstep(.73,1.,dot(coord,coord)));
  #else
    float lobe = (1.-abs(coord.x)) * (1.-smoothstep(.18,1.,abs(coord.y)));
  #endif
  gl_FragColor = vec4(tint,lobe*strength*uOpacity);
}`;

function particles(group, snow) {
  const count = snow ? 5600 : 9200;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.setAttribute('position', quad.attributes.position);
  geo.setIndex(quad.index);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uTravel: { value: 0 },
    uStorm: { value: 0 },
    uDay: { value: 0 },
    uSunDir: { value: new THREE.Vector3() },
    uFlash: { value: 0 },
    uStrike: { value: new THREE.Vector3() },
    uExtinction: { value: 0 },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0 },
  };
  const drops = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms,
      transparent: true,
      depthWrite: false,
      defines: snow ? { SNOW: 1 } : {},
    })
  );
  drops.frustumCulled = false;
  drops.visible = false;
  drops.renderOrder = 1;
  group.add(drops);
  return function update(state, time, day) {
    const amount = snow ? state.snow : state.rain;
    drops.visible = amount > 0.025;
    if (!drops.visible) return;
    geo.instanceCount = Math.ceil(count * amount);
    uniforms.uTime.value = time;
    uniforms.uWind.value = state.wind;
    uniforms.uTravel.value = state.travel;
    uniforms.uStorm.value = state.storm;
    uniforms.uDay.value = day;
    uniforms.uFlash.value = state.lightning;
    uniforms.uSunDir.value.copy(state.sunDir);
    uniforms.uStrike.value.copy(state.strike);
    uniforms.uExtinction.value = extinction(state);
    uniforms.uOpacity.value = Math.min(1, amount * 3) * (snow ? 0.84 : 0.27);
    const level = (snow ? 2.6 : 1.45) * (0.29 + 0.87 * day);
    uniforms.uColor.value.setRGB(0.76 * level, 0.91 * level, level);
  };
}

export function createPrecipitation(group) {
  const rain = particles(group, false);
  const snow = particles(group, true);
  return (state, time, day) => {
    rain(state, time, day);
    snow(state, time, day);
  };
}
