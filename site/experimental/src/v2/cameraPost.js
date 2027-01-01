// Image formation for the camera feed, in physical order:
//   scene-linear HDR -> depth-aware temporal reconstruction -> shutter ->
//   field-dependent PSF and defocus -> broad optical scatter -> sensor
//   exposure -> shot/read noise and white balance -> full-well clipping and
//   calibrated AgX -> display-referred sharpening -> (Live) transmission.
// The meter reads the ungraded scene independently of the selected profile.
// Unfiltered returns before the optical chain and is the control condition.
import { lensGLSL } from './feedLens.js';
import { createMeter } from './cameraMeter.js';
import { createTemporal } from './cameraTemporal.js';
import { toneGLSL, FULL_WELL, displayWhite } from './cameraTone.js';
import { sensorGLSL } from './cameraSensor.js';
import { opticsGLSL } from './cameraOptics.js';
import { scatterGLSL, createScatter } from './cameraScatter.js';
import { createMicroMotion, withProjectionShift } from './cameraMicroMotion.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const POST_VS = /* glsl */ `
out vec2 imageUV;
void main() {
  imageUV = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Both AO tap counts repeat the same three radii on the opposite side
// of the disk. Rotate a half-kernel per pixel and reuse each offset twice.
function contactKernel(taps) {
  return Array.from({ length: taps / 2 }, (_, i) => {
    const a = i * 2 * Math.PI / taps, r = [1, 0.6, 0.32][i % 3];
    const offset = `vec2(${(r * Math.cos(a)).toFixed(9)}, ${(r * Math.sin(a)).toFixed(9)})`;
    return `    occ += contactPair(uv, centerZ, disk * ${offset});`;
  }).join('\n');
}

const POST_FS = /* glsl */ `
precision highp float;
in vec2 imageUV;

uniform sampler2D uSceneTex;
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uNear;
uniform float uFar;
uniform float uLensBloom;
uniform float uLensGrain;
uniform float uLensVig;
uniform float uLensExposure;
uniform float uLensWarmth;
uniform float uLiveFeed;
uniform float uAutoExposure;
uniform float uRingGlare;
uniform float uMobile;
// Share of the screen-space contact occlusion kept. Lighting that already
// carries its own occlusion lowers this toward zero.
uniform float uResidualAo;

out vec4 fragColor;
${lensGLSL}

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
}
${toneGLSL}
${sensorGLSL}
${scatterGLSL}
${opticsGLSL}

float hashGrain(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Contact occlusion in the room only.
float contactTap(vec2 uv, float centerZ) {
  float dz = centerZ - linearizeDepth(texture(uDepthTex, clamp(uv, .002, .998)).r);
  return smoothstep(.004, .052, dz) * (1. - smoothstep(.02, .24, abs(dz)));
}
float contactPair(vec2 uv, float centerZ, vec2 offset) {
  return contactTap(uv + offset, centerZ) + contactTap(uv - offset, centerZ);
}
float computeContactAO(vec2 uv, float centerZ, vec2 texel) {
  if (centerZ > 5.2 || uResidualAo <= 0.001) return 1.0; // Skip distant city sky/towers
  float occ = 0.0;
  float radiusPx = clamp(22.0 / max(centerZ, 0.55), 5.0, 24.0);
  float rot = hashGrain(gl_FragCoord.xy) * 6.28318;
  float cR = cos(rot), sR = sin(rot);
  vec2 stepUV = texel * radiusPx;
  mat2 disk = mat2(vec2(cR, -sR) * stepUV, vec2(sR, cR) * stepUV);
  if (uMobile > .5) {
${contactKernel(6)}
    occ /= 6.;
  } else {
${contactKernel(12)}
    occ /= 12.;
  }
  return 1.0 - clamp(occ * 0.64, 0.0, 0.54) * clamp(uResidualAo, 0.0, 1.0);
}

// The clean GL feed bypasses the temporal lens. Follow the luminance
// gradient tangent for sloping edges and retain the full-rate texture.
vec3 edgeSample(vec2 uv) {
  vec2 px=1./uResolution;
  vec2 d=px*vec2(.75,-.75);
  vec3 base=texture(uSceneTex,uv).rgb;
  vec3 y=vec3(.2126,.7152,.0722)*uAutoExposure;
  vec4 t=vec4(dot(y,texture(uSceneTex,uv+d.yy).rgb),dot(y,texture(uSceneTex,uv+d.xy).rgb),
              dot(y,texture(uSceneTex,uv+d.yx).rgb),dot(y,texture(uSceneTex,uv+d.xx).rgb));
  t=1./(1.+t);
  vec2 axis=vec2(t.x+t.y-t.z-t.w,t.x+t.z-t.y-t.w);
  float energy=dot(axis,axis);
  if(energy<.002) return base;
  vec2 v=.67*px*axis*inversesqrt(energy);
  vec3 a=texture(uSceneTex,uv+v).rgb;
  vec3 b=texture(uSceneTex,uv-v).rgb;
  float wa=1./(1.+dot(a,y)),wb=1./(1.+dot(b,y));
  return mix(base,(a*wa+b*wb)/(wa+wb),.76*smoothstep(.002,.045,energy));
}

// Scene-linear light that reaches the sensor before exposure, per channel.
vec3 opticalPath(vec2 vUv, vec2 centered, float r2, float z, float rawDepth, out vec3 ring) {
  vec2 texel = 1.0 / uResolution;
  vec2 centerRB;
  vec3 col = sensorBase(vUv, r2, ring, centerRB);
  if (uSubjectExposure > 0.) col = exposeSubject(col, vUv, z);
  col = max(vec3(0.), lateralColor(col, vUv, centered, centerRB));
  float radius = defocusRadius(z);
  col = defocusBlend(col, vUv, z, radius, ring);
  if (uShutter > 0.) col = integrateShutter(col, vUv, rawDepth);
  // Contact occlusion precedes optical scatter.
  float ao = computeContactAO(vUv, z, texel);
  col *= ao;
  ring *= ao;
  float scatter = scatterAmount();
  if (scatter > .0005) col = mix(col, scatterField(vUv), scatter);
  return col + anamorphicStreak(vUv,col);
}

void main() {
  vec2 vUv = sourcePoint(imageUV);
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);
  float rawDepth = texture(uDepthTex, vUv).r;
  float z = linearizeDepth(rawDepth);

  // For native room presentation the linear reference is transported
  // in log space. The room fragment shader applies the display response.
  if (uClean > 1.5) {
    vec3 sensor = agxLog(texture(uSceneTex,vUv).rgb*uAutoExposure);
    fragColor = vec4(sensor+(hashGrain(gl_FragCoord.xy)-.5)/255.,1.);
    return;
  }
  if (uClean > .5) {
    vec3 direct = edgeSample(vUv) * computeContactAO(vUv, z, 1.0 / uResolution);
    fragColor = vec4(agxToneMap(direct * uAutoExposure), 1.);
    return;
  }

  vec3 ring;
  vec3 light = opticalPath(vUv, centered, r2, z, rawDepth, ring);

  // Exposure: optical vignetting and the stop set by the meter.
  float vignette = clamp(1.0 - r2 * (uLensVig + uLiveFeed * 0.10), 0.52, 1.0);
  float exposure = vignette * uLensExposure * uAutoExposure;
  vec3 wb = vec3(uBalance.x + uLensWarmth, 1., uBalance.y - uLensWarmth * .88);

  // Sensor charge, then noise and white balance. Noise is drawn here, after
  // the temporal history, so it never smears or crawls on a held frame.
  vec3 charge = light * exposure;
  float signal = dot(charge, LUMA);
  charge = addSensorNoise(charge, gl_FragCoord.xy) * wb;

  float punch = mix(1.12, 1.05, uLiveFeed);
  float gamma = mix(1.08, 1.05, uLiveFeed);
  vec3 shown = displayResponse(charge, punch, gamma);
  vec3 blurred = displayResponse(ring * exposure * wb, punch, gamma);
  shown = sharpenDisplay(shown, blurred, signal);
  shown += displayDither(gl_FragCoord.xy);
  fragColor = vec4(clamp(shown, 0., 1.), 1.);
}
`;

// Shader sources, exposed for compile and invariant tests.
export const shaders = { vertex: POST_VS, fragment: POST_FS };

function createUniforms(sceneTex, depthTex, width, height) {
  const white = FULL_WELL.live;
  return {
    uSceneTex: { value: sceneTex },
    uDepthTex: { value: depthTex },
    uResolution: { value: new THREE.Vector2(width, height) },
    uTime: { value: 0 },
    uRaster: { value: new THREE.Vector2(width, height) },
    uBarrel: { value: 0 },
    uBalance: { value: new THREE.Vector2(1, 1) },
    uClean: { value: 0 },
    uShutter: { value: 0 },
    uSubjectExposure: { value: 0 },
    uPrior: { value: sceneTex },
    uPreviousClip: { value: new THREE.Matrix4() },
    uNear: { value: 0.05 },
    uFar: { value: 420.0 },
    uFocusDist: { value: 1.85 },
    uAperture: { value: 0.38 },
    uLensCA: { value: 0.5 },
    uLensBloom: { value: 0.26 },
    uAnamorphic: { value: 0.18 },
    uLensGrain: { value: 0.013 },
    uLensSharpen: { value: 0.1 },
    uLensDof: { value: 0.16 },
    uLensVig: { value: 0.28 },
    uLensExposure: { value: 1.08 },
    uLensWarmth: { value: 0.02 },
    uLiveFeed: { value: 1.0 },
    uAutoExposure: { value: 1.0 },
    uIsoNoise: { value: 0.55 },
    uRingGlare: { value: 0.0 },
    uMobile: { value: 0.0 },
    uResidualAo: { value: 1.0 },
    uScatter: { value: 0.012 },
    uPsfSigma: { value: 0.62 },
    uPsfEdge: { value: 0.9 },
    uShotScale: { value: 3.1e-5 },
    uReadVar: { value: 1.5e-6 },
    uNoiseSeed: { value: 0 },
    uWhite: { value: white },
    uWhiteOut: { value: displayWhite(white) },
  };
}

export function createCameraPostPass(sceneTex, depthTex, width, height) {
  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = createUniforms(sceneTex, depthTex, width, height);
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: POST_VS,
      fragmentShader: POST_FS,
      uniforms,
      depthTest: false,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    })
  );
  postScene.add(quad);
  const meter = createMeter(sceneTex, depthTex, postCam, uniforms);
  const temporal = createTemporal(sceneTex, depthTex, postCam, uniforms);
  const scatter = createScatter(uniforms, postCam);
  // Micro-motion is opt-in per lens profile through the feed, so a bare pass
  // renders the exact physical projection.
  const micro = createMicroMotion({ rms: 0 });
  const shift = { x: 0, y: 0 };
  const ndc = new THREE.Vector2();

  function pose(elapsed) {
    micro.configure({ clean: uniforms.uClean.value > 0.5 });
    const state = micro.advance(elapsed, temporal.motion.speed > 0);
    shift.x = state.x;
    shift.y = state.y;
    const raster = uniforms.uRaster.value;
    ndc.set((2 * shift.x) / raster.x, (2 * shift.y) / raster.y);
    return shift;
  }

  function capture(renderer, scene, camera, elapsed, focus, inspect) {
    const offset = pose(Math.min(0.1, elapsed));
    return withProjectionShift(camera, offset, uniforms.uRaster.value, () => {
      // The shutter needs real elapsed time to reject a stale exposure after
      // a tab resumes. Keep metering smooth through a stall.
      temporal.render(renderer, scene, camera, elapsed);
      return meter(renderer, camera, Math.min(0.05, elapsed), focus, inspect);
    });
  }

  // Broad scatter pyramid. Call once per exposure, before rendering postScene.
  function prepare(renderer) {
    if (uniforms.uClean.value > 0.5) return;
    if (uniforms.uAnamorphic.value <= .01 && uniforms.uScatter.value + uniforms.uRingGlare.value * .004 <= .0005) return;
    scatter.render(renderer);
  }

  return {
    postScene,
    postCam,
    uniforms,
    capture,
    prepare,
    temporal,
    meter,
    micro,
    scatter,
    // The principal-point offset (NDC) used by the most recent capture.
    get displayShift() {
      return ndc;
    },
    // Lowers screen-space contact AO once the lighting carries its own.
    setResidualAoStrength(strength) {
      uniforms.uResidualAo.value = THREE.MathUtils.clamp(strength, 0, 1);
    },
  };
}
