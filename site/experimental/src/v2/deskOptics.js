import { windowView } from './windowProbe.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createMagneticSurface, MAGNETIC_VERTEX } from './magneticSurface.js';
import { createCaustics, photonSeeds } from './gemCaustics.js';
import { createCut, CUT_NAMES, MAX_BATCHES } from './gemCuts.js';

// Representative nD, red-violet spread (B–G), birefringence, and fitted
// three-band optical depth per 25 cm of the enlarged display specimen.
// nD ranges: https://www.gemsociety.org/article/table-refractive-index-double-refraction-gems/
// Dispersion: https://www.gemselect.com/gem-info/dispersion-chart.php
// Moissanite: GIA Gems & Gemology, Winter 1997, p. 266. Optical depth is
// an art-directed specimen fit, not a measured universal color for a species.
const SAMPLES = [
  ['Moissanite', 2.648, 0.104, 0.043, [0.008, 0.01, 0.019]],
  ['Pyrope garnet', 1.744, 0.022, 0.0, [0.68, 4.19, 3.04]],
  ['Ruby', 1.762, 0.018, 0.008, [0.105, 3.95, 2.56]],
  ['Citrine', 1.544, 0.013, 0.009, [0.045, 0.73, 3.04]],
  ['Yellow sapphire', 1.762, 0.018, 0.008, [0.055, 0.21, 3.69]],
  ['Emerald', 1.577, 0.014, 0.006, [3.6, 0.39, 1.64]],
  ['Blue sapphire', 1.762, 0.018, 0.008, [3.88, 2.01, 0.19]],
  ['Tanzanite', 1.691, 0.03, 0.009, [1.73, 2.43, 0.26]],
  ['Amethyst', 1.544, 0.013, 0.009, [0.85, 2.98, 0.43]],
  ['Diamond', 2.417, 0.044, 0.0, [0.003, 0.004, 0.006]],
];

const LIGHT = /* glsl */ `
${windowView}
uniform sampler2D uProbe;
uniform mat4 uLampView;
uniform float uMirror;
uniform float uSky;
uniform float uHasProbe;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uRing;
uniform float uAlpha;
uniform vec3 uLamp;
in vec3 vWorldPos;
in vec3 vNormal;
out vec4 fragColor;

// Box project the Cycles panorama using the baked camera at (0, .92, -.15).
// A nearer plane keeps rays meeting the desk at its actual height.
vec3 roomHit(vec3 p, vec3 d) {
  vec3 s = mix(vec3(-1.0), vec3(1.0), step(vec3(0.), d));
  vec3 inv = s / max(abs(d), vec3(0.0001));
  vec3 edge = vec3(1.83, 1.4, 1.83) * s + vec3(0., 1.4, 0.);
  vec3 plane = (edge - p) * inv;
  float t = min(min(plane.x, plane.y), plane.z);
  float top = (0.42 - p.y) * inv.y;
  vec2 xz = p.xz + d.xz * top;
  if (top > 0.0 && d.y < 0.0 && abs(xz.x) < 0.78 && abs(xz.y + 0.58) < 0.41)
    t = min(t, top);
  return p + d * t;
}

vec3 roomLight(vec3 hit, vec3 ray) {
  vec3 d = normalize(hit - vec3(0., 0.92, -0.15));
  vec2 uv = vec2(atan(d.x, -d.z) * 0.15915494, asin(clamp(d.y,-1.,1.)) * 0.31830989) + 0.5;
  vec3 probe = textureLod(uProbe, uv, 0.).rgb;
  float window = smoothstep(0.53, 0.59, -d.z);
  vec3 fallback = vec3(.026,.029,.034) + window * mix(vec3(.18,.26,.46),vec3(1.8,2.,2.2),uDayFactor);
  fallback += vec3(.9, .32, .12) * uTwilight * window;
  vec3 room = mix(fallback, probe, uHasProbe);
  // Resolve the two luminous openings in room space. They occupy a
  // different solid angle for every spike and refracted exit point.
  if (hit.z < -1.824 && hit.y > .13 && hit.y < 2.82) {
    float frame = mix(.06, 1., smoothstep(.019, .055, abs(abs(hit.x) - 1.16)));
    float sky = .16 + smoothstep(.35, 2.6, hit.y);
    vec3 exterior = cityLight(ray, .95);
    room = .22*room + frame * (exterior * (1.56 + 2.8*uSky) + vec3(1.88,2.11,2.68)*sky*uSky);
  }
  if (hit.x > 1.816 && abs(hit.z - .19) < .58 && hit.y > .08 && hit.y < 2.7)
    room += vec3(.55, .63, .82);
  return room;
}

vec3 emitters(vec3 p, vec3 d, float footprint) {
  vec3 lamp = uLamp - p;
  float r = length(cross(lamp, d));
  float soft = max(0.013, footprint * length(lamp));
  float bulb = (1.0 - smoothstep(0.063 - soft, 0.063 + soft, r)) * step(0.,dot(lamp, d));
  vec3 light = vec3(1., .625, .315) * bulb * mix(23., 7., uDayFactor);
  if (uRing > 0.001) {
    // Camera-space intersection with the actual 88 mm tripod diffuser.
    vec3 o = (uLampView * vec4(p, 1.)).xyz;
    vec3 w = mat3(uLampView) * d;
    float t = -o.z / max(w.z, 0.001);
    float radius = length(o.xy + t * w.xy);
    float blur = clamp(t * footprint, 0.002, 0.20);
    float coverage = 1.0 - smoothstep(max(0., 0.0082 - blur), 0.0082 + blur, abs(radius - 0.088));
    coverage *= min(1., 0.0164 / blur) * step(0., w.z);
    light += vec3(1., .963, .91) * (68.0 * uRing * coverage);
  }
  return light;
}
`;

const FERRO = /* glsl */ `
${LIGHT}
uniform vec3 uCenter;
in float vHeight;
void main() {
  vec3 n = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorldPos);
  vec3 d = reflect(-view, n);
  float F = 0.046 + 0.954 * pow(1.0 - clamp(dot(n,view), 0.,1.), 5.);
  float footprint = clamp(0.38 * (length(dFdx(d)) + length(dFdy(d))), .005, .14);
  vec3 light = roomLight(roomHit(vWorldPos, d), d);
  // Approximate sheltering between crests where rays would re-enter the pool.
  float openness = smoothstep(-0.14, 0.25, dot(d,normalize(vWorldPos - uCenter)));
  float ao = 0.20 + 0.80 * max(openness, smoothstep(.0, .045, vHeight));
  vec3 key = emitters(vWorldPos, d, footprint);
  // When an entire reflection is smaller than one pixel the center sample
  // misses the ring. Estimate its solid angle inside the local ray footprint.
  vec3 miss = d - view;
  vec3 dx = dFdx(miss), dy = dFdy(miss);
  vec3 area = cross(dx, dy);
  float det = max(dot(area, area), 1e-12);
  vec2 samplePos = vec2(dot(cross(miss,dy),area),dot(cross(dx,miss),area)) / det;
  float nearPixel = 1. - smoothstep(.24, .84, max(abs(samplePos.x), abs(samplePos.y)));
  float dist = max(.15,length(vWorldPos - cameraPosition));
  float solid = 0.00907 / (dist * dist);
  float cover = min(1., solid / sqrt(det)) * smoothstep(.8,3.,sqrt(det)/solid);
  float angular = smoothstep(.18,.87,dot(d,view));
  key += vec3(1., .963, .91) * (uRing * 68. * nearPixel * cover * angular);
  vec3 c = vec3(.0016,.0019,.0026) + (light * 1.45 + key) * F * ao;
  fragColor = vec4(c, uAlpha);
}
`;

const GEM_VERTEX = /* glsl */ `
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vLocal;
void main() {
  vLocal = position;
  vNormal = normal;
  vec4 p = modelMatrix * vec4(position,1.);
  vWorldPos = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

const BOUNDARY = /* glsl */ `
uniform mat4 uToWorld;
uniform mat3 uRotation;
uniform mat4 uViewProjection;
uniform mat4 uPlanes[${MAX_BATCHES}];
uniform int uBatches;
uniform vec3 uIndex;
uniform float uBirefringence;
uniform vec3 uOpticalDepth;
uniform float uTanzanite;

// The ray starts inside the convex solid. Its exit is the earliest positive
// outward plane crossing. The same geometry drives both the raster and rays.
float exitFace(vec3 p, vec3 dir, out vec3 normal) {
  float t = 100.0;
  normal = vec3(0.,0.,1.);
  for (int i = 0; i < uBatches; i++) {
    mat4 f = uPlanes[i];
    vec4 denom = f * vec4(dir, 0.);
    vec4 h = (f[3] - f * vec4(p, 0.)) / max(denom, vec4(0.000001));
    h = mix(vec4(100.), h, greaterThan(denom, vec4(0.000001)));
    float m = min(min(h.x,h.y), min(h.z,h.w));
    if (m < t) {
      t = m;
      int k = m == h.x ? 0 : (m == h.y ? 1 : (m == h.z ? 2 : 3));
      normal = vec3(f[0][k], f[1][k], f[2][k]);
    }
  }
  return min(t, 1.0);
}

`;

const GEM = /* glsl */ `
${LIGHT}
in vec3 vLocal;
uniform sampler2D uRefractTex;
${BOUNDARY}
vec3 exitLight(vec3 p, vec3 d) {
  vec3 hit = roomHit(p, d);
  vec3 sky = roomLight(hit, d);
  vec4 clip = uViewProjection * vec4(hit,1.);
  vec2 uv = clip.xy / max(clip.w, .001) * .5 + .5;
  vec2 border = min(uv, 1. - uv);
  float visible = smoothstep(.0,.065,min(border.x,border.y));
  visible *= smoothstep(.15,.62,dot(d,normalize(hit - cameraPosition))) * step(0.,clip.w);
  vec3 live = textureLod(uRefractTex, clamp(uv,.001,.999), 0.).rgb;
  return mix(sky, live, visible * (1. - uMirror)) + emitters(p,d,.003);
}

float throughGem(int band, vec3 incident, vec3 n, float eta, float absorption) {
  vec3 d = refract(incident, n, 1./eta);
  vec3 p = vLocal;
  float radiance = 0., weight = 1.;
  float f0 = (eta-1.) / (eta+1.);
  f0 *= f0;
  for (int stepIdx = 0; stepIdx < 6; stepIdx++) {
    vec3 outward;
    float t = exitFace(p, d, outward);
    p += d * t;
    weight *= exp(-absorption * max(0., t) * 4.);
    vec3 exitDir = refract(d, -outward, eta);
    if (dot(exitDir,exitDir) > .01) {
      float fresnel = f0 + (1.-f0) * pow(1.-clamp(dot(outward,exitDir),0.,1.),5.);
      vec3 light = exitLight((uToWorld * vec4(p,1.)).xyz, uRotation * exitDir);
      radiance += light[band] * weight * (1.-fresnel);
      weight *= fresnel;
    }
    if (weight < 0.055) break;
    d = reflect(d, outward);
    p += d * .000002;
  }
  // Bound the cost of paths trapped by total internal reflection.
  return radiance + weight * .055;
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 incident = normalize(vWorldPos - cameraPosition);
  vec3 local = transpose(uRotation) * incident;
  float axial = local.y * local.y;
  // Effective unpolarized IOR and a violet/blue pleochroic specimen.
  vec3 eta = uIndex + 0.5 * uBirefringence * (1.-axial);
  vec3 absorb = uOpticalDepth + uTanzanite * vec3(0.88, -0.24, -0.035) * (local.x*local.x-axial);
  vec3 d = reflect(incident,uRotation*n);
  float footprint = clamp(.36 * (length(dFdx(d))+length(dFdy(d))),.0025,.035);
  vec3 reflected = roomLight(roomHit(vWorldPos,d), d) + emitters(vWorldPos,d,footprint);
  vec3 F0 = (eta-1.)/(eta+1.);
  F0 *= F0;
  vec3 F = F0 + (1.-F0)*pow(1.-clamp(dot(-local,n),0.,1.),5.);
  vec3 transmitted;
  for (int i = 0; i < 3; i++) {
    transmitted[i] = throughGem(i, local, n, eta[i], absorb[i]);
  }
  fragColor = vec4(mix(transmitted, reflected, F), uAlpha);
}
`;

function applySpecimen(uniforms) {
  const phase = THREE.MathUtils.clamp(uniforms.uDispersion.value, 0, 1) * (SAMPLES.length - 1);
  const i = Math.floor(phase),
    j = Math.min(i + 1, SAMPLES.length - 1);
  const t = THREE.MathUtils.smoothstep(phase - i, 0, 1);
  const a = SAMPLES[i],
    b = SAMPLES[j];
  const index = THREE.MathUtils.lerp(a[1], b[1], t);
  const dispersion = THREE.MathUtils.lerp(a[2], b[2], t);
  // Three bands sampling a two-term Cauchy fit, referenced to sodium D.
  uniforms.uIndex.value.set(index - 0.15 * dispersion, index + 0.13 * dispersion, index + 0.61 * dispersion);
  uniforms.uBirefringence.value = THREE.MathUtils.lerp(a[3], b[3], t);
  uniforms.uTanzanite.value = (i === 7 ? 1 - t : 0) + (j === 7 ? t : 0);
  for (let k = 0; k < 3; k++) {
    uniforms.uOpticalDepth.value.setComponent(k, THREE.MathUtils.lerp(a[4][k], b[4][k], t));
  }
}

function makeMagneticInk(light, center) {
  const ferroUniforms = {
    ...light,
    uCenter: { value: center.clone() },
    uTime: { value: 0 },
    uFlux: { value: 0.55 },
    uAlpha: { value: 1 },
    uMagnetWorld: { value: center.clone() },
    uMagnetStrength: { value: 0 },
    uCloudCover: { value: 0.2 },
  };
  const magnetic = createMagneticSurface(ferroUniforms);
  const ferroMesh = new THREE.Mesh(
    magnetic.geometry,
    new THREE.ShaderMaterial({
      vertexShader: MAGNETIC_VERTEX,
      fragmentShader: FERRO,
      uniforms: ferroUniforms,
      transparent: true,
      glslVersion: THREE.GLSL3,
    })
  );
  // The shadow pass must deform the same shell as the visible material.
  // Three r186 reads the depth attachment for PCF shadows.
  ferroMesh.castShadow = true;
  ferroMesh.customDepthMaterial = new THREE.ShaderMaterial({
    vertexShader: MAGNETIC_VERTEX,
    uniforms: ferroUniforms,
    glslVersion: THREE.GLSL3,
    fragmentShader: 'out vec4 c; void main(){ c=vec4(vec3(1.-gl_FragCoord.z),1.); }',
  });
  ferroMesh.name = 'Magnetic ink';
  ferroMesh.position.copy(center);
  ferroMesh.visible = false;
  ferroMesh.renderOrder = 6;
  ferroMesh.userData = { kind: 'hero', demo: 1 };

  return { magnetic, ferroMesh, ferroUniforms };
}
function makeCrystal(light, center, refractTex, initialResolution) {
  const cuts = CUT_NAMES.map((_, i) => createCut(i));
  const prismUniforms = {
    ...light,
    uRefractTex: { value: refractTex },
    uResolution: { value: initialResolution.clone() },
    uSun: { value: new THREE.Vector3(1.65, 3.65, -4.65).normalize().negate() },
    uSunColor: { value: new THREE.Color() },
    uLampPower: { value: 1 },
    uScreenToWorld: { value: new THREE.Matrix4() },
    uProjectionGain: { value: 0 },
    uToWorld: { value: new THREE.Matrix4() },
    uViewProjection: { value: new THREE.Matrix4() },
    uRotation: { value: new THREE.Matrix3() },
    uDispersion: { value: 0 },
    uAlpha: { value: 1 },
    uIndex: { value: new THREE.Vector3() },
    uOpticalDepth: { value: new THREE.Vector3() },
    uBirefringence: { value: 0 },
    uTanzanite: { value: 0 },
    uPlanes: { value: cuts[0].packed },
    uBatches: { value: cuts[0].batches },
  };
  const prismGroup = new THREE.Group();
  const prism = new THREE.Mesh(
    cuts[0].geometry,
    new THREE.ShaderMaterial({
      vertexShader: GEM_VERTEX,
      fragmentShader: GEM,
      uniforms: prismUniforms,
      transparent: true,
      glslVersion: THREE.GLSL3,
    })
  );
  prism.renderOrder = 7;
  prism.userData = { kind: 'hero', demo: 2 };
  const seeds = cuts.map((c) => photonSeeds(c.geometry));
  const caustics = createCaustics(prismUniforms, BOUNDARY, seeds[0]);
  prismGroup.add(prism, caustics);
  prismGroup.position.copy(center);
  prismGroup.visible = false;
  return { cuts, prism, prismGroup, prismUniforms, seeds, caustics };
}
export function createDeskOptics(center, refractTex, initialResolution) {
  const light = {
    uWindowMap: { value: null },
    uLampView: { value: new THREE.Matrix4() },
    uSky: { value: 0 },
    uMirror: { value: 0 },
    uLamp: { value: new THREE.Vector3(-1.24, 1.18, -0.18) },
    uProbe: { value: null },
    uHasProbe: { value: 0 },
    uRing: { value: 0 },
    uDayFactor: { value: 0 },
    uTwilight: { value: 0 },
  };
  const { magnetic, ferroMesh, ferroUniforms } = makeMagneticInk(light, center);
  const { cuts, prism, prismGroup, prismUniforms, seeds, caustics } = makeCrystal(
    light,
    center,
    refractTex,
    initialResolution
  );
  const rotation = new THREE.Matrix4();
  function setCut(index) {
    if (!cuts[index]) return;
    const cut = cuts[index];
    prism.geometry = cut.geometry;
    caustics.geometry = seeds[index];
    prismUniforms.uPlanes.value = cut.packed;
    prismUniforms.uBatches.value = cut.batches;
    prism.name = CUT_NAMES[index];
  }
  setCut(0);

  function step(dt, camera, ring, officeIBL, lamp, sun) {
    if (lamp) light.uLamp.value.copy(lamp.position);
    light.uRing.value = ring;
    light.uLampView.value.copy(camera.matrixWorldInverse);
    const ready = officeIBL && officeIBL.iblReadyCount >= officeIBL.neededCount;
    light.uProbe.value = ready ? officeIBL.iblRT.texture : null;
    light.uHasProbe.value = ready ? 1 : 0;
    if (!ferroMesh.visible && !prismGroup.visible) return;
    if (ferroMesh.visible) {
      ferroUniforms.uCenter.value.copy(ferroMesh.position);
      magnetic.update(dt, camera, ferroMesh);
    }
    if (prismGroup.visible) {
      prism.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      prismUniforms.uToWorld.value.copy(prism.matrixWorld);
      prismUniforms.uRotation.value.setFromMatrix4(rotation.extractRotation(prism.matrixWorld));
      prismUniforms.uViewProjection.value.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
      );
      prismUniforms.uScreenToWorld.value.copy(prismUniforms.uViewProjection.value).invert();
      const day = light.uDayFactor.value;
      if (sun) {
        prismUniforms.uSun.value.subVectors(sun.target.position, sun.position).normalize();
        prismUniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
      } else prismUniforms.uSunColor.value.setScalar(0.16 + 1.35 * day);
      prismUniforms.uLampPower.value = lamp ? lamp.intensity * 0.56 : 1.25 - 0.81 * day;
      const gain =
        THREE.MathUtils.smoothstep(prismGroup.scale.x, 0.49, 0.98) *
        THREE.MathUtils.smoothstep(prismGroup.position.y, 0.48, 0.68);
      caustics.visible = camera.position.y > 0.422 && gain > 0.01;
      prismUniforms.uProjectionGain.value = 0.017 * gain * prismUniforms.uAlpha.value;
      applySpecimen(prismUniforms);
    }
  }
  const optics = {
    step,
    setCut,
    cutNames: CUT_NAMES,
    gemNames: SAMPLES.map((g) => g[0]),
    cutGeometry: (i) => cuts[i]?.geometry,
  };
  return { ferroMesh, ferroUniforms, prismGroup, prismUniforms, optics };
}
