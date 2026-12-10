/**
 * Camera-Matched Optical Post-Processing Pass (HD Camcorder / Galaxy S26 Ultra / iPhone Pro / Pixel Pro).
 *
 * Applies physical lens optics to the linear HDR scene render target:
 *  - Corner chromatic aberration
 *  - Flagship computational foreground sharpening (S26 Ultra) or prime-lens far DoF (Camcorder)
 *  - Clean isotropic 8-tap optical halation bloom (zero X-star point artifacts!) + anamorphic streak
 *  - Physical camera auto-exposure + ACES Filmic tone mapping + lens vignette + CMOS micro-grain
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const POST_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POST_FS = /* glsl */ `
precision highp float;
varying vec2 vUv;

uniform sampler2D uSceneTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uLensCA;
uniform float uLensBloom;
uniform float uAnamorphic;
uniform float uLensGrain;
uniform float uLensSharpen;
uniform float uLensDof;
uniform float uLensVig;
uniform float uLensExposure;
uniform float uLensWarmth;

vec3 acesFilm(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hashGrain(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);

  // 1. Optical corner chromatic aberration
  vec2 caOff = centered * r2 * uLensCA;
  vec3 col;
  col.r = texture2D(uSceneTex, clamp(vUv + caOff, 0.001, 0.999)).r;
  col.g = texture2D(uSceneTex, vUv).g;
  col.b = texture2D(uSceneTex, clamp(vUv - caOff, 0.001, 0.999)).b;

  // 2. Neighbor sample for computational sharpening (S26 Ultra) / gentle distant DoF (Camcorder)
  vec3 nAvg = (
    texture2D(uSceneTex, vUv + texel * vec2(1.2, 0.0)).rgb +
    texture2D(uSceneTex, vUv + texel * vec2(-1.2, 0.0)).rgb +
    texture2D(uSceneTex, vUv + texel * vec2(0.0, 1.2)).rgb +
    texture2D(uSceneTex, vUv + texel * vec2(0.0, -1.2)).rgb
  ) * 0.25;

  float fgMask = 1.0 - smoothstep(0.55, 0.85, vUv.y);
  col += (col - nAvg) * uLensSharpen * fgMask;
  col = mix(col, nAvg, smoothstep(0.65, 0.96, vUv.y) * uLensDof);

  // 3. Clean isotropic 8-tap optical bloom
  vec3 bloom = vec3(0.0);
  vec2 offs[8];
  offs[0] = vec2( 1.5,  0.0); offs[1] = vec2(-1.5,  0.0);
  offs[2] = vec2( 0.0,  1.5); offs[3] = vec2( 0.0, -1.5);
  offs[4] = vec2( 2.2,  2.2); offs[5] = vec2(-2.2,  2.2);
  offs[6] = vec2( 2.2, -2.2); offs[7] = vec2(-2.2, -2.2);
  for (int i = 0; i < 8; i++) {
    vec3 s = texture2D(uSceneTex, clamp(vUv + offs[i] * texel, 0.001, 0.999)).rgb;
    float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
    bloom += s * smoothstep(0.92, 2.1, lum) * (i < 4 ? 0.16 : 0.09);
  }
  col += bloom * uLensBloom;

  if (uAnamorphic > 0.01) {
    vec3 sL = texture2D(uSceneTex, clamp(vUv - vec2(6.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR = texture2D(uSceneTex, clamp(vUv + vec2(6.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 streak = sL * smoothstep(1.15, 2.2, dot(sL, vec3(0.21, 0.72, 0.07)))
                + sR * smoothstep(1.15, 2.2, dot(sR, vec3(0.21, 0.72, 0.07)));
    col += streak * vec3(0.75, 0.88, 1.12) * uAnamorphic * 0.14;
  }

  // 4. White balance warmth + optical vignette + ACES Filmic tone mapping + sRGB gamma
  col *= vec3(1.0 + uLensWarmth, 1.0, 1.0 - uLensWarmth * 0.9);
  col *= clamp(1.0 - r2 * uLensVig, 0.58, 1.0);
  col = acesFilm(col * uLensExposure);
  col = pow(col, vec3(1.0 / 2.2));

  // 5. Camera-matched CMOS micro-grain
  float grain = hashGrain(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5;
  col = clamp(col + vec3(grain * uLensGrain * (1.0 - dot(col, vec3(0.33)) * 0.45)), 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createCameraPostPass(sceneTex, width, height) {
  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    uSceneTex: { value: sceneTex },
    uResolution: { value: new THREE.Vector2(width, height) },
    uTime: { value: 0 },
    uLensCA: { value: 0.004 },
    uLensBloom: { value: 0.25 },
    uAnamorphic: { value: 0.18 },
    uLensGrain: { value: 0.014 },
    uLensSharpen: { value: 0.10 },
    uLensDof: { value: 0.14 },
    uLensVig: { value: 0.28 },
    uLensExposure: { value: 1.05 },
    uLensWarmth: { value: 0.02 },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: POST_VS,
      fragmentShader: POST_FS,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })
  );
  postScene.add(quad);
  return { postScene, postCam, uniforms };
}
