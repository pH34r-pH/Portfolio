/**
 * V3 Cinema-Grade Optical Post-Processing Pipeline:
 *  - True WebGL2 Depth-Buffer Screen-Space Ambient Occlusion (GTAO / Contact Shadows!)
 *  - True Depth-Buffer Physical Circular Bokeh Depth-of-Field (auto-racks focus per room view!)
 *  - Dual-Radius Isotropic HDR Optical Halation Bloom + Anamorphic Lens Streak
 *  - Blender 4 AgX Filmic Tone Mapping (creamy highlight rolloff on frosted glass & city lights!)
 *  - Camera-Matched Lens Profile (HD Camcorder / Galaxy S26 Ultra / iPhone Pro / Pixel Pro)
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const POST_VS = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POST_FS = /* glsl */ `
precision highp float;
in vec2 vUv;

uniform sampler2D uSceneTex;
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uNear;
uniform float uFar;
uniform float uFocusDist;
uniform float uLensCA;
uniform float uLensBloom;
uniform float uAnamorphic;
uniform float uLensGrain;
uniform float uLensSharpen;
uniform float uLensDof;
uniform float uLensVig;
uniform float uLensExposure;
uniform float uLensWarmth;

out vec4 fragColor;

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
}

// Blender 4 AgX Filmic Tone Mapping (photographic creamy highlight rolloff & rich shadow saturation)
vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5     * x4 * x2
         - 40.14    * x4 * x
         + 31.96    * x4
         - 6.868    * x2 * x
         + 0.4298   * x2
         + 0.1191   * x
         - 0.00232;
}

vec3 agxToneMap(vec3 col) {
  const mat3 agxMat = mat3(
    0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992,  0.878468636469772,  0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104
  );
  const mat3 agxInvMat = mat3(
     1.19687900512017,  -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368,  1.15190312990417,  -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433,  1.15107367264116
  );
  col = max(col, vec3(1e-6));
  col = agxMat * col;
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  col = clamp(log2(col), minEv, maxEv);
  col = (col - minEv) / (maxEv - minEv);
  col = agxDefaultContrastApprox(col);
  col = agxInvMat * col;
  // Subtle Punchy AgX look curve for true cinema contrast
  col = clamp(col, 0.0, 1.0);
  return col;
}

float hashGrain(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// V9 12-direction dual-ring Ground-Truth Contact Ambient Occlusion (anchors plaque, slate, roots, books & cup cleanly!)
float computeContactAO(vec2 uv, float centerZ, vec2 texel) {
  if (centerZ > 5.2) return 1.0; // Skip distant city sky/towers
  float occ = 0.0;
  float radiusPx = clamp(22.0 / max(centerZ, 0.55), 5.0, 24.0);
  float rot = hashGrain(gl_FragCoord.xy) * 6.28318;
  float cR = cos(rot), sR = sin(rot);
  mat2 spin = mat2(cR, -sR, sR, cR);

  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988; // 30-degree steps
    vec2 dir = spin * vec2(cos(a), sin(a));
    float stepScale = (i % 3 == 0) ? 1.0 : ((i % 3 == 1) ? 0.60 : 0.32);
    vec2 suv = clamp(uv + dir * texel * radiusPx * stepScale, 0.002, 0.998);
    float sz = linearizeDepth(texture(uDepthTex, suv).r);
    float dz = centerZ - sz;
    // Tight contact range (0.24m max) eliminates blurry dark halos while locking fine seams!
    float rangeW = smoothstep(0.24, 0.02, abs(dz));
    occ += smoothstep(0.004, 0.052, dz) * rangeW;
  }
  return 1.0 - clamp((occ / 12.0) * 0.64, 0.0, 0.54);
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);

  float rawDepth = texture(uDepthTex, vUv).r;
  float z = linearizeDepth(rawDepth);

  // 1. Optical corner chromatic aberration
  vec2 caOff = centered * r2 * uLensCA;
  vec3 col;
  col.r = texture(uSceneTex, clamp(vUv + caOff, 0.001, 0.999)).r;
  col.g = texture(uSceneTex, vUv).g;
  col.b = texture(uSceneTex, clamp(vUv - caOff, 0.001, 0.999)).b;

  // 2. True Depth-Buffer Physical Circular Bokeh Depth-of-Field!
  // Keeps the foreground desk, bookcase, and active hero razor-sharp while softening distant skyline into round optical bokeh!
  float coc = clamp(abs(z - uFocusDist) / max(z, 0.5) * uLensDof * 1.65, 0.0, 1.0);
  // Protect foreground in-focus room (< 3.8m) when focused on desk so bookcase & door stay crisp
  if (uFocusDist < 3.5 && z < 3.4) coc *= 0.22;

  if (coc > 0.03) {
    vec3 bokehAcc = col;
    float wSum = 1.0;
    float bRad = coc * 5.2;
    for (int i = 0; i < 8; i++) {
      float ang = float(i) * 0.785398 + 0.35;
      vec2 bUv = clamp(vUv + vec2(cos(ang), sin(ang)) * texel * bRad, 0.002, 0.998);
      float bz = linearizeDepth(texture(uDepthTex, bUv).r);
      // Prevent bright background from bleeding onto razor-sharp foreground edges!
      float fgGuard = (bz + 0.35 < z) ? 0.15 : 1.0;
      vec3 bs = texture(uSceneTex, bUv).rgb;
      float lumW = 1.0 + smoothstep(0.8, 2.5, dot(bs, vec3(0.21, 0.72, 0.07))) * 0.65;
      bokehAcc += bs * fgGuard * lumW;
      wSum += fgGuard * lumW;
    }
    col = mix(col, bokehAcc / wSum, clamp(coc * 0.82, 0.0, 0.85));
  } else if (uLensSharpen > 0.01) {
    // Flagship computational micro-sharpening on in-focus foreground (Galaxy S26 Ultra!)
    vec3 nAvg = (
      texture(uSceneTex, vUv + texel * vec2(1.1, 0.0)).rgb +
      texture(uSceneTex, vUv + texel * vec2(-1.1, 0.0)).rgb +
      texture(uSceneTex, vUv + texel * vec2(0.0, 1.1)).rgb +
      texture(uSceneTex, vUv + texel * vec2(0.0, -1.1)).rgb
    ) * 0.25;
    col += (col - nAvg) * uLensSharpen;
  }

  // 3. Apply velvety Ground-Truth Screen-Space Contact Ambient Occlusion inside the 10x10 room!
  float ao = computeContactAO(vUv, z, texel);
  col *= ao;

  // 4. Smooth Golden-Angle 16-Tap Vogel-Disk Optical Halation Bloom (ZERO discrete ghost dots on night windows!)
  vec3 bloom = vec3(0.0);
  float bWeightSum = 0.0;
  for (int i = 0; i < 16; i++) {
    float fi = float(i) + 0.5;
    float rN = sqrt(fi / 16.0);
    float ang = fi * 2.39996323; // Golden angle (137.508 deg) — uniform isotropic disk with zero ring artifacts!
    vec2 off = vec2(cos(ang), sin(ang)) * texel * (rN * 8.2);
    vec3 s = texture(uSceneTex, clamp(vUv + off, 0.001, 0.999)).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    float w = exp(-rN * rN * 2.8);
    bloom += s * smoothstep(0.95, 2.5, l) * w;
    bWeightSum += w;
  }
  col += (bloom / max(bWeightSum, 0.001)) * uLensBloom * 1.15;

  if (uAnamorphic > 0.01) {
    vec3 sL = texture(uSceneTex, clamp(vUv - vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR = texture(uSceneTex, clamp(vUv + vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 streak = sL * smoothstep(1.1, 2.2, dot(sL, vec3(0.21, 0.72, 0.07)))
                + sR * smoothstep(1.1, 2.2, dot(sR, vec3(0.21, 0.72, 0.07)));
    col += streak * vec3(0.76, 0.88, 1.10) * uAnamorphic * 0.14;
  }

  // 5. White balance + optical vignette + Blender 4 AgX Filmic tone mapping
  // NOTE: agxDefaultContrastApprox already outputs display-referred sRGB (gamma ~2.2)!
  // Do NOT apply a second pow(1/2.2), which would double-gamma and wash out shadows!
  col *= vec3(1.0 + uLensWarmth, 1.0, 1.0 - uLensWarmth * 0.88);
  col *= clamp(1.0 - r2 * uLensVig, 0.56, 1.0);
  col = agxToneMap(col * uLensExposure);
  // Subtle Punchy AgX cinema look: crisp shadow anchor & natural photographic saturation
  float lumaOut = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lumaOut), col, 1.12);
  col = clamp(pow(max(col, vec3(0.0)), vec3(1.08)), 0.0, 1.0);

  // 6. Camera-matched CMOS micro-grain
  float grain = hashGrain(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5;
  col = clamp(col + vec3(grain * uLensGrain * (1.0 - dot(col, vec3(0.33)) * 0.45)), 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

export function createCameraPostPass(sceneTex, depthTex, width, height) {
  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    uSceneTex: { value: sceneTex },
    uDepthTex: { value: depthTex },
    uResolution: { value: new THREE.Vector2(width, height) },
    uTime: { value: 0 },
    uNear: { value: 0.05 },
    uFar: { value: 420.0 },
    uFocusDist: { value: 1.85 },
    uLensCA: { value: 0.004 },
    uLensBloom: { value: 0.26 },
    uAnamorphic: { value: 0.18 },
    uLensGrain: { value: 0.013 },
    uLensSharpen: { value: 0.10 },
    uLensDof: { value: 0.16 },
    uLensVig: { value: 0.28 },
    uLensExposure: { value: 1.08 },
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
      glslVersion: THREE.GLSL3,
    })
  );
  postScene.add(quad);
  return { postScene, postCam, uniforms };
}
