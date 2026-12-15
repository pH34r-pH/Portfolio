// Airborne dust and restrained single scattering in the office air.
//
// The motes and the beam segments are lit by the same sources as the room:
// the real solar aperture (windowSun) and the major fixed blockers, the
// architect lamp cone from roomGeometrySpec, the camera ring light, cloud
// cover and the pre-exposed intensities from sourceBalance(). Light reaching
// the camera is attenuated by the air's extinction over the viewing path and
// weighted by a Henyey-Greenstein phase function, so motes glint when the
// camera looks toward the sun and fade when it looks away.
//
// Integration (main.js, Track C): replace the inline dust block with
//   const air = createRoomAir({ mobile: isMobileGPU, pixelRatio: dpr });
//   scene.add(air.group);
// and per frame, after sourceBalance() and cloudShadow():
//   air.update({ time, camera, toSun: weather.state.sunDir, lights,
//                cloud: overcast, twilight, ring: ringVal });
// Call air.setPixelRatio(dpr) where dustUniforms.uPixelRatio was updated.
import { LAMP, majorShadowGLSL, WINDOW } from './roomGeometrySpec.js';
import { sunAperture } from './skylineLight.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export const AIR = Object.freeze({
  motes: 140,
  // Visible beam segments on desktop. Each is a camera-facing ribbon that
  // follows the sun into the room from a point on the glazing.
  segments: 28,
  segmentLength: [0.7, 1.6],
  segmentWidth: 0.07,
  // Dusty, still office air, per metre.
  scattering: 0.02,
  extinction: 0.03,
  // Henyey-Greenstein asymmetry of fine dust.
  phaseG: 0.45,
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
  uniform float uTime, uSun, uLamp, uRing, uCloud, uTwilight;
  uniform vec3 uToSun, uCamPos, uCamFwd;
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
    return uSun * windowSun(p, uToSun) * majorSunShadow(p, uToSun).x;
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
  void main() {
    vec3 p = position;
    float t = uTime * 0.14 * aSeed.y;
    p.x += sin(t + aSeed.x) * 0.14 + cos(t * 0.6 + aSeed.z * 4.0) * 0.06;
    p.y += sin(t * 0.75 + aSeed.x * 1.7) * 0.09;
    p.z += cos(t * 0.85 + aSeed.x * 0.9) * 0.12;

    vec3 toCam = uCamPos - p;
    float camD = max(length(toCam), 1e-3);
    vec3 view = toCam / camD;
    float transmit = exp(-${g(AIR.extinction)} * camD);
    float sunLit = ${g(AIR.moteSun)} * airSun(p) * airPhase(dot(-uToSun, view));
    vec3 lampRay = normalize(p - ${vec3(LAMP.position)});
    float lampLit = ${g(AIR.moteLamp)} * airLamp(p) * airPhase(dot(lampRay, view));
    float ringLit = smoothstep(0.68, 0.96, dot(-view, uCamFwd)) * exp(-camD * 0.85) * uRing * 1.15;

    float sparkle = 0.55 + 0.45 * sin(uTime * 1.8 * aSeed.y + aSeed.x * 5.0);
    float lit = clamp((sunLit + lampLit) * transmit + ringLit, 0.0, 1.35);
    vAlpha = lit * sparkle * 0.24 * smoothstep(0.22, 0.65, camD);
    vec3 lampCol = vec3(1.0, 0.82, 0.58);
    vTint = mix(lampCol, airSunColor(), clamp(sunLit / max(sunLit + lampLit, 1e-4), 0.0, 1.0));
    vTint = mix(vTint, vec3(1.0, 0.97, 0.93), clamp(ringLit * 0.75, 0.0, 1.0));

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((2.6 * aSeed.z * uPixelRatio) / max(-mvPos.z, 0.35), 1.2, 6.5);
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

// Beam segments. Vertex attributes: anchor on the glazing (x, y), the
// position along the segment (0..1), the side of the ribbon (-1, 1) and a
// seed. The ribbon follows the live sun, so it is rebuilt in the shader.
const segmentVertex = /* glsl */ `
  attribute vec4 aSegment;
  attribute float aSeedS;
  varying float vLight;
  varying float vAcross;
  ${shared}
  void main() {
    vec3 travel = -normalize(uToSun);
    float segLength = mix(${g(AIR.segmentLength[0])}, ${g(AIR.segmentLength[1])}, fract(aSeedS * 7.31));
    // Slow drift of the dust bands across the aperture.
    vec2 drift = vec2(sin(uTime * .031 + aSeedS * 40.), cos(uTime * .023 + aSeedS * 17.)) * .05;
    vec3 start = vec3(aSegment.xy + drift, ${g(WINDOW.glassZ + 0.01)});
    float along = aSegment.z * segLength;
    vec3 p = start + travel * along;
    vec3 toCam = uCamPos - p;
    float camD = max(length(toCam), 1e-3);
    vec3 view = toCam / camD;
    vec3 side = cross(travel, view);
    side *= inversesqrt(max(dot(side, side), 1e-6));
    p += side * aSegment.w * ${g(AIR.segmentWidth * 0.5)};

    float density = .5 + .5 * sin(uTime * .05 * (1. + aSeedS) + aSeedS * 31.);
    float ends = smoothstep(0., .18, aSegment.z) * (1. - smoothstep(.62, 1., aSegment.z));
    // Single scattering: sigma_s * E_sun * phase * path, over the ribbon's
    // equivalent depth, extinguished along the beam and toward the camera.
    float path = ${g(AIR.segmentWidth)};
    vLight = ${g(AIR.scattering)} * airSun(p) * airPhase(dot(travel, view)) / ${g(4 * Math.PI)}
           * path * ends * density * (1. - .85 * uCloud)
           * exp(-${g(AIR.extinction)} * (along + camD));
    vAcross = aSegment.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }
`;

const segmentFragment = /* glsl */ `
  precision highp float;
  uniform float uTwilight;
  varying float vLight;
  varying float vAcross;
  void main() {
    float profile = exp(-3. * vAcross * vAcross);
    float L = vLight * profile;
    if (L < 1e-5) discard;
    vec3 tint = mix(vec3(1., .97, .93), vec3(1., .74, .46), uTwilight);
    gl_FragColor = vec4(tint * L, 1.);
  }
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

const STEPS = 6;
function segmentGeometry(count, random) {
  const vertices = count * (STEPS + 1) * 2;
  const segment = new Float32Array(vertices * 4);
  const seeds = new Float32Array(vertices);
  const index = [];
  for (let s = 0, v = 0; s < count; s++) {
    // Anchor inside one of the three lights, clear of the mullions.
    let x = (random() - 0.5) * 2 * (WINDOW.halfWidth - 0.08);
    if (Math.abs(Math.abs(x) - WINDOW.mullionX) < 0.08) x += 0.16 * Math.sign(x || 1);
    const y = WINDOW.centreY + (random() - 0.5) * 2 * (WINDOW.halfHeight - 0.1);
    const seed = random();
    for (let k = 0; k <= STEPS; k++) {
      for (const across of [-1, 1]) {
        segment.set([x, y, k / STEPS, across], v * 4);
        seeds[v++] = seed;
      }
      if (k < STEPS) {
        const a = v - 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  // `position` is required by Three for draw ranges; the shader rebuilds it.
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
  geometry.setAttribute('aSegment', new THREE.BufferAttribute(segment, 4));
  geometry.setAttribute('aSeedS', new THREE.BufferAttribute(seeds, 1));
  geometry.setIndex(index);
  return geometry;
}

function airUniforms(pixelRatio) {
  return {
    uTime: { value: 0 },
    uSun: { value: 0 },
    uLamp: { value: 0 },
    uRing: { value: 0 },
    uCloud: { value: 0 },
    uTwilight: { value: 0 },
    uToSun: { value: new THREE.Vector3(0.4, 0.6, -0.7).normalize() },
    uCamPos: { value: new THREE.Vector3() },
    uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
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
  points.name = 'Office dust motes';
  points.frustumCulled = false;
  points.renderOrder = 8;
  return points;
}

function createSegments(uniforms, random) {
  const material = additive(uniforms, segmentVertex, segmentFragment, { side: THREE.DoubleSide });
  const segments = new THREE.Mesh(segmentGeometry(AIR.segments, random), material);
  segments.name = 'Office sun beam segments';
  segments.frustumCulled = false;
  segments.renderOrder = 8;
  return segments;
}

export function createRoomAir({ mobile = false, pixelRatio = 1, random = Math.random, motes = AIR.motes } = {}) {
  const uniforms = airUniforms(pixelRatio);
  const group = new THREE.Group();
  group.name = 'Office air';
  const points = createMotes(uniforms, motes, random);
  // Beam segments are a desktop refinement; mobile keeps the motes only.
  const segments = mobile ? null : createSegments(uniforms, random);
  group.add(points);
  if (segments) group.add(segments);
  const forward = new THREE.Vector3();
  return {
    group,
    points,
    segments,
    uniforms,
    setPixelRatio(dpr) {
      uniforms.uPixelRatio.value = Math.min(dpr || 1, 2);
    },
    // lights: the sourceBalance() result (with cloudShadow applied to sun).
    update({ time = 0, camera, toSun, lights = {}, cloud = 0, twilight = 0, ring = 0 } = {}) {
      uniforms.uTime.value = time;
      uniforms.uSun.value = Math.max(0, lights.sun ?? 0);
      uniforms.uLamp.value = Math.max(0, lights.lamp ?? 0);
      uniforms.uRing.value = ring;
      uniforms.uCloud.value = cloud;
      uniforms.uTwilight.value = twilight;
      if (toSun) uniforms.uToSun.value.copy(toSun).normalize();
      if (camera) {
        uniforms.uCamPos.value.copy(camera.position);
        uniforms.uCamFwd.value.copy(camera.getWorldDirection(forward));
      }
      if (segments) segments.visible = uniforms.uSun.value > 1e-3;
    },
    dispose() {
      for (const object of [points, segments].filter(Boolean)) {
        object.geometry.dispose();
        object.material.dispose();
      }
    },
  };
}
