// Continuous thin indoor haze plus a few resolvable airborne glints.
// Native WebGPU integrates the world grid in nativeAir. WebGL uses
// depth-tested layers with the same aperture, phase and flow.
import { AIR_LIGHT, airMin, airMax } from './airVolume.js';
import { LAMP, majorShadowGLSL } from './roomGeometrySpec.js';
import { sunAperture } from './skylineLight.js';
import { airFlowGLSL } from './airFlow.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export const AIR = Object.freeze({
  motes: 54,
  scattering: AIR_LIGHT.scatter,
  extinction: AIR_LIGHT.extinction,
  phaseG: AIR_LIGHT.g,
  // Calibration of the pre-exposed sun beam and lamp to mote opacity,
  // matched to the previous art-directed look at clear noon (side view).
  moteSun: 0.12,
  moteLamp: 0.045,
});

const g = (v) => {
  const s = Number(v).toPrecision(7);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};
const vec3 = (p) => `vec3(${p.map(g).join(',')})`;

const lampAxis = LAMP.target.map((v, k) => v - LAMP.position[k]);
const lampLength = Math.hypot(...lampAxis);
const lampDir = lampAxis.map((v) => v / lampLength);
// Three's SpotLight: outer cone at `angle`, inner at angle * (1 - penumbra).
const lampOuter = Math.cos(LAMP.angle);
const lampInner = Math.cos(LAMP.angle * (1 - LAMP.penumbra));

// JS twin of the phase function, for tests.
export function henyeyGreenstein(cosTheta, gAsym = AIR.phaseG) {
  const g2 = gAsym * gAsym;
  return (1 - g2) / (4 * Math.PI * Math.pow(1 + g2 - 2 * gAsym * cosTheta, 1.5));
}

const shared = /* glsl */ `
  uniform float uTime, uSun, uLamp, uTwilight, uAperture;
  uniform vec3 uToSun, uCamPos;
  ${sunAperture}
  ${majorShadowGLSL()}
  // Phase relative to isotropic scattering. cosTheta is between the light's
  // direction of travel and the direction toward the camera.
  float airPhase(float cosTheta) {
    float g = ${g(AIR.phaseG)};
    return (1. - g*g) / pow(1. + g*g - 2.*g*cosTheta, 1.5);
  }
  vec3 airSunColor() {
    return mix(vec3(1., .97, .93), vec3(1., .74, .46), uTwilight);
  }
  float airSun(vec3 p) {
    if (uSun <= 0.) return 0.;
    return uSun * uAperture * windowSun(p, uToSun) * majorSunShadow(p, uToSun).x;
  }
  float airLamp(vec3 p) {
    vec3 d = p - ${vec3(LAMP.position)};
    float r2 = max(dot(d, d), .02);
    float cone = smoothstep(${g(lampOuter)}, ${g(lampInner)}, dot(d * inversesqrt(r2), ${vec3(lampDir)}));
    return uLamp * cone / r2;
  }
`;

const moteVertex = /* glsl */ `
  attribute vec3 aSeed;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying vec3 vTint;
  ${shared}
  ${airFlowGLSL}
  void main() {
    vec3 p = airForward(position, uTime);

    vec3 toCam = uCamPos - p;
    float camD = max(length(toCam), 1e-3);
    vec3 view = toCam / camD;
    float transmit = exp(-${g(AIR.extinction)} * camD);
    float sunLit = ${g(AIR.moteSun)} * airSun(p) * airPhase(dot(-uToSun, view));
    vec3 lampRay = normalize(p - ${vec3(LAMP.position)});
    float lampLit = ${g(AIR.moteLamp)} * airLamp(p) * airPhase(dot(lampRay, view));

    float tumble = uTime * (0.22 + 0.12 * aSeed.y) + aSeed.x;
    vec3 microNormal = normalize(vec3(cos(tumble), sin(tumble * 0.73), sin(tumble * 0.51 + aSeed.z)));
    vec3 sunHalf = normalize(uToSun + view + vec3(1e-6));
    vec3 lampHalf = normalize(view - lampRay + vec3(1e-6));
    float sunGain = 1. + 4. * pow(abs(dot(microNormal, sunHalf)), 32.);
    float lampGain = 1. + .65 * pow(abs(dot(microNormal, lampHalf)), 20.);
    float lit = min(2.65, (sunLit*sunGain + lampLit*lampGain) * transmit);
    vAlpha = lit * 0.16 * smoothstep(0.22, 0.65, camD);
    vec3 lampCol = vec3(1.0, 0.82, 0.58);
    vTint = mix(lampCol, airSunColor(), clamp(sunLit / max(sunLit + lampLit, 1e-4), 0.0, 1.0));

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((2.1 * aSeed.z * uPixelRatio) / max(-mvPos.z, 0.35), 1.1, 3.2);
  }
`;

const moteFragment = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying vec3 vTint;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    // Ascending edges only: soft disc, opaque at the centre.
    float a = (1.0 - smoothstep(0.06, 0.5, d)) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint, a);
  }
`;

// Midpoint quadrature for WebGL. Each instance spans the view at one
// distance. The regular depth test clips the stack against furniture.
const layerVertex = /* glsl */ `
  ${shared}
  ${airFlowGLSL}
  uniform float uLayers;
  varying vec3 vLight;
  void main() {
    vec2 xy = position.xy + projectionMatrix[2].xy;
    vec3 local = normalize(vec3(xy.x/projectionMatrix[0][0], xy.y/projectionMatrix[1][1], -1.));
    vec3 ray = local * mat3(viewMatrix);
    float stepSize = 5.8 / uLayers;
    float t = (float(gl_InstanceID) + .5) * stepSize;
    vec3 p = cameraPosition + t * ray;
    gl_Position = projectionMatrix * vec4(local*t, 1.);
    vec3 edge = min(p-${vec3(airMin)}, ${vec3(airMax)}-p);
    float inside = smoothstep(0., .09, min(edge.x, min(edge.y, edge.z)));
    float density = airDensity(p, uTime);
    vec3 lampRay = normalize(p-${vec3(LAMP.position)});
    vec3 sun = airSunColor() * airSun(p) * airPhase(dot(uToSun,ray));
    vec3 lamp = vec3(1.,.46,.18) * airLamp(p) * airPhase(dot(lampRay,-ray));
    vLight = (sun+lamp) * (inside*density*stepSize*${g(AIR.scattering / (4*Math.PI))});
  }
`;
const layerFragment = /* glsl */ `
  varying vec3 vLight;
  void main() { gl_FragColor = vec4(vLight, 1.); }
`;

function moteGeometry(count, random) {
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    position[i * 3] = (random() - 0.5) * 3.1;
    position[i * 3 + 1] = 0.18 + random() * 2.15;
    position[i * 3 + 2] = -1.55 + random() * 2.85;
    seed[i * 3] = random() * Math.PI * 2;
    seed[i * 3 + 1] = 0.4 + random() * 0.9;
    seed[i * 3 + 2] = 0.6 + random() * 1.1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  return geometry;
}

function airUniforms(pixelRatio) {
  return {
    uTime: { value: 0 },
    uSun: { value: 0 },
    uLamp: { value: 0 },
    uAperture: { value: 1 },
    uTwilight: { value: 0 },
    uToSun: { value: new THREE.Vector3(0.4, 0.6, -0.7).normalize() },
    uCamPos: { value: new THREE.Vector3() },
    uPixelRatio: { value: Math.min(pixelRatio || 1, 2) },
  };
}

function additive(uniforms, vertexShader, fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader,
    fragmentShader,
    ...extra,
  });
}

function createMotes(uniforms, count, random) {
  const points = new THREE.Points(moteGeometry(count, random), additive(uniforms, moteVertex, moteFragment));
  points.name = 'Sunlit airborne glints';
  points.frustumCulled = false;
  points.renderOrder = 8;
  return points;
}

function createLayers(uniforms, mobile) {
  const slices = mobile ? 8 : 16;
  const plane = new THREE.PlaneGeometry(2, 2, mobile ? 24 : 48, mobile ? 16 : 32);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', plane.attributes.position);
  geometry.setIndex(plane.index);
  geometry.instanceCount = slices;
  const material = additive({ ...uniforms, uLayers: { value: slices } }, layerVertex, layerFragment);
  const volume = new THREE.Mesh(geometry, material);
  volume.name = 'Office air scattering';
  volume.frustumCulled = false;
  volume.renderOrder = 9;
  return volume;
}

export function createRoomAir({ mobile = false, pixelRatio = 1, random = Math.random, motes = AIR.motes } = {}) {
  const uniforms = airUniforms(pixelRatio);
  const group = new THREE.Group();
  group.name = 'Office air';
  const points = createMotes(uniforms, motes, random);
  const volume = createLayers(uniforms, mobile);
  group.add(points, volume);
  return {
    group,
    points,
    volume,
    uniforms,
    setPixelRatio(dpr) {
      uniforms.uPixelRatio.value = Math.min(dpr || 1, 2);
    },
    // lights: the sourceBalance() result (with cloudShadow applied to sun).
    update({ time = 0, camera, toSun, lights = {}, twilight = 0, aperture = 1 } = {}) {
      uniforms.uTime.value = time;
      uniforms.uSun.value = Math.max(0, lights.sun ?? 0);
      uniforms.uLamp.value = Math.max(0, lights.lamp ?? 0);
      uniforms.uAperture.value = Math.max(0, aperture);
      uniforms.uTwilight.value = twilight;
      if (toSun) uniforms.uToSun.value.copy(toSun).normalize();
      if (camera) uniforms.uCamPos.value.copy(camera.position);
      volume.visible = uniforms.uSun.value * aperture + uniforms.uLamp.value > 1e-4;
    },
    dispose() {
      for (const object of [points, volume]) {
        object.geometry.dispose();
        object.material.dispose();
      }
    },
  };
}
