/**
 * V12 Cinema-Grade Optical & Live Remote Camera Post-Processing Pipeline:
 *  - True WebGL2 Depth-Buffer Screen-Space Ambient Occlusion (12-tap GTAO / Contact Shadows)
 *  - True Depth-Buffer Physical Circular Bokeh Depth-of-Field (auto-racks focus + AF micro-hunt)
 *  - Dual-Radius Isotropic HDR Optical Halation Bloom + Wide-Radius Veiling Glare + Anamorphic Streak
 *  - Dynamic Auto-Exposure (AE) Iris Breathing responding to window, frosted hallway & Ring Light!
 *  - Blender 4 AgX Filmic Tone Mapping (creamy highlight rolloff on frosted glass & city lights)
 *  - FEED: LIVE TOKYO mode (default): Radial Optical MTF Softening, H.264/WebRTC 4:2:0 YCbCr Chroma
 *    Subsampling, 2.0s I-Frame Pulse, Luminance-Dependent CMOS ISO Shadow Noise + High-ISO Night
 *    Vertical Banding (FPN), Micro Front-Element Dust Speck & Night Sensor Hot Pixels, 50Hz AC Mains Beat!
 *  - FEED: HD HYPERREAL mode: Pure razor-sharp 4x MSAA AgX cinema clarity with physical AE!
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
// V12 Live Tokyo Remote Feed & Auto-Exposure uniforms
uniform float uLiveFeed;      // 1.0 = FEED: LIVE TOKYO (default), 0.0 = FEED: HD HYPERREAL
uniform float uAutoExposure;  // Real-time AE iris multiplier (responds to Ring Light + scene brightness!)
uniform float uIsoNoise;      // 0.15 (day / ring light ON) .. 1.0 (dark Tokyo night, ring light OFF)
uniform float uRingGlare;     // 0.0 .. 1.0 subtle front-lens veiling glare from active camera Ring Light
uniform float uMobile;        // 1.0 on mobile GPUs (6-tap GTAO + 8-tap bloom), 0.0 on desktop (12/16-tap)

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
  col = clamp(col, 0.0, 1.0);
  return col;
}

float hashGrain(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 rgbToYCbCr(vec3 c) {
  float y  =  0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  float cb = -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b;
  float cr =  0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
  return vec3(y, cb, cr);
}

vec3 yCbCrToRgb(vec3 ycc) {
  float r = ycc.x + 1.402 * ycc.z;
  float g = ycc.x - 0.344136 * ycc.y - 0.714136 * ycc.z;
  float b = ycc.x + 1.772 * ycc.y;
  return vec3(r, g, b);
}

// V9/V14 Dual-ring Ground-Truth Contact Ambient Occlusion (12-tap desktop / 6-tap mobile for silky 120Hz!)
float computeContactAO(vec2 uv, float centerZ, vec2 texel) {
  if (centerZ > 5.2) return 1.0; // Skip distant city sky/towers
  float occ = 0.0;
  float radiusPx = clamp(22.0 / max(centerZ, 0.55), 5.0, 24.0);
  float rot = hashGrain(gl_FragCoord.xy) * 6.28318;
  float cR = cos(rot), sR = sin(rot);
  mat2 spin = mat2(cR, -sR, sR, cR);
  int tapCount = (uMobile > 0.5) ? 6 : 12;
  float angStep = (uMobile > 0.5) ? 1.0471975 : 0.5235988;

  for (int i = 0; i < 12; i++) {
    if (i >= tapCount) break;
    float a = float(i) * angStep;
    vec2 dir = spin * vec2(cos(a), sin(a));
    float stepScale = (i % 3 == 0) ? 1.0 : ((i % 3 == 1) ? 0.60 : 0.32);
    vec2 suv = clamp(uv + dir * texel * radiusPx * stepScale, 0.002, 0.998);
    float sz = linearizeDepth(texture(uDepthTex, suv).r);
    float dz = centerZ - sz;
    float rangeW = smoothstep(0.24, 0.02, abs(dz));
    occ += smoothstep(0.004, 0.052, dz) * rangeW;
  }
  return 1.0 - clamp((occ / float(tapCount)) * 0.64, 0.0, 0.54);
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);

  float rawDepth = texture(uDepthTex, vUv).r;
  float z = linearizeDepth(rawDepth);

  // 1. Optical corner chromatic aberration (slightly stronger in LIVE TOKYO remote-cam lens!)
  vec2 caOff = centered * r2 * (uLensCA * (1.0 + uLiveFeed * 0.45));
  vec3 col;
  col.r = texture(uSceneTex, clamp(vUv + caOff, 0.001, 0.999)).r;
  col.g = texture(uSceneTex, vUv).g;
  col.b = texture(uSceneTex, clamp(vUv - caOff, 0.001, 0.999)).b;

  // 1b. LIVE TOKYO Optical MTF Micro-Softening (real glass lenses are softer in corners than center!)
  if (uLiveFeed > 0.01) {
    float mtfRad = (0.42 + r2 * 1.45) * uLiveFeed;
    vec3 mtfTap = (
      texture(uSceneTex, clamp(vUv + texel * vec2( mtfRad,  mtfRad * 0.6), 0.001, 0.999)).rgb +
      texture(uSceneTex, clamp(vUv + texel * vec2(-mtfRad,  mtfRad * 0.6), 0.001, 0.999)).rgb +
      texture(uSceneTex, clamp(vUv + texel * vec2( mtfRad, -mtfRad * 0.6), 0.001, 0.999)).rgb +
      texture(uSceneTex, clamp(vUv + texel * vec2(-mtfRad, -mtfRad * 0.6), 0.001, 0.999)).rgb
    ) * 0.25;
    float mtfMix = clamp((0.20 + r2 * 0.34) * uLiveFeed, 0.0, 0.48);
    col = mix(col, mtfTap, mtfMix);
  }

  // 2. True Depth-Buffer Physical Circular Bokeh Depth-of-Field!
  float coc = clamp(abs(z - uFocusDist) / max(z, 0.5) * uLensDof * 1.65, 0.0, 1.0);
  if (uFocusDist < 3.5 && z < 3.4) coc *= 0.22;

  if (coc > 0.03) {
    vec3 bokehAcc = col;
    float wSum = 1.0;
    float bRad = coc * 5.2;
    for (int i = 0; i < 8; i++) {
      float ang = float(i) * 0.785398 + 0.35;
      vec2 bUv = clamp(vUv + vec2(cos(ang), sin(ang)) * texel * bRad, 0.002, 0.998);
      float bz = linearizeDepth(texture(uDepthTex, bUv).r);
      float fgGuard = (bz + 0.35 < z) ? 0.15 : 1.0;
      vec3 bs = texture(uSceneTex, bUv).rgb;
      float lumW = 1.0 + smoothstep(0.8, 2.5, dot(bs, vec3(0.21, 0.72, 0.07))) * 0.65;
      bokehAcc += bs * fgGuard * lumW;
      wSum += fgGuard * lumW;
    }
    col = mix(col, bokehAcc / wSum, clamp(coc * 0.82, 0.0, 0.85));
  } else if (uLensSharpen > 0.01) {
    // Flagship computational micro-sharpening (slightly dialed back in LIVE TOKYO so H.264 stays natural)
    vec3 nAvg = (
      texture(uSceneTex, vUv + texel * vec2(1.1, 0.0)).rgb +
      texture(uSceneTex, vUv + texel * vec2(-1.1, 0.0)).rgb +
      texture(uSceneTex, vUv + texel * vec2(0.0, 1.1)).rgb +
      texture(uSceneTex, vUv + texel * vec2(0.0, -1.1)).rgb
    ) * 0.25;
    col += (col - nAvg) * uLensSharpen * mix(1.0, 0.55, uLiveFeed);
  }

  // 3. Apply velvety Ground-Truth Screen-Space Contact Ambient Occlusion inside the 12x12 room!
  float ao = computeContactAO(vUv, z, texel);
  col *= ao;

  // 4. Smooth Golden-Angle Vogel-Disk Optical Halation Bloom (16-tap desktop / 8-tap mobile!)
  vec3 bloom = vec3(0.0);
  float bWeightSum = 0.0;
  int bloomTaps = (uMobile > 0.5) ? 8 : 16;
  float invBloomN = 1.0 / float(bloomTaps);
  for (int i = 0; i < 16; i++) {
    if (i >= bloomTaps) break;
    float fi = float(i) + 0.5;
    float rN = sqrt(fi * invBloomN);
    float ang = fi * 2.39996323;
    vec2 off = vec2(cos(ang), sin(ang)) * texel * (rN * 8.2);
    vec3 s = texture(uSceneTex, clamp(vUv + off, 0.001, 0.999)).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    float w = exp(-rN * rN * 2.8);
    bloom += s * smoothstep(0.95, 2.5, l) * w;
    bWeightSum += w;
  }
  col += (bloom / max(bWeightSum, 0.001)) * uLensBloom * (1.15 + uLiveFeed * 0.25);

  // 4b. Wide-Radius Internal Lens Veiling Glare (LIVE TOKYO optical scatter + Ring Light lens-hood haze)
  float veilAmt = uLiveFeed * 0.022 + uRingGlare * 0.016;
  if (veilAmt > 0.001) {
    vec3 veil = vec3(0.0);
    int veilTaps = (uMobile > 0.5) ? 4 : 8;
    float veilStep = (uMobile > 0.5) ? 1.570796 : 0.785398;
    for (int i = 0; i < 8; i++) {
      if (i >= veilTaps) break;
      float a = float(i) * veilStep + 0.22;
      vec2 vOff = vec2(cos(a), sin(a)) * texel * 26.0;
      veil += texture(uSceneTex, clamp(vUv + vOff, 0.002, 0.998)).rgb;
    }
    veil /= float(veilTaps);
    col += veil * veilAmt;
    // Subtle warm-neutral circular front-element stray bounce when Ring Light is switched ON
    if (uRingGlare > 0.01) {
      float ringHalo = exp(-abs(length(centered) - 0.38) * 7.0) * 0.014 + 0.006 * (1.0 - r2 * 1.4);
      col += vec3(1.0, 0.95, 0.89) * max(ringHalo, 0.0) * uRingGlare;
    }
  }

  if (uAnamorphic > 0.01) {
    vec3 sL = texture(uSceneTex, clamp(vUv - vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR = texture(uSceneTex, clamp(vUv + vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 streak = sL * smoothstep(1.1, 2.2, dot(sL, vec3(0.21, 0.72, 0.07)))
                + sR * smoothstep(1.1, 2.2, dot(sR, vec3(0.21, 0.72, 0.07)));
    col += streak * vec3(0.76, 0.88, 1.10) * uAnamorphic * 0.14;
  }

  // 4c. Subtle Eastern Japan 50Hz AC Mains Flicker Beat on artificial bright highlights in LIVE TOKYO!
  if (uLiveFeed > 0.01) {
    float lumPre = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // Rolling-shutter 50Hz vs 60Hz shutter interference beat (very subtle, ~1.2% peak)
    float acWave = sin(uTime * 12.566 + vUv.y * 5.2) * 0.012 * uLiveFeed;
    col *= 1.0 + acWave * smoothstep(0.65, 2.2, lumPre);
  }

  // 4d. Barely-perceptible front-element optical dust speck (visible only against bright daylight sky!)
  if (uLiveFeed > 0.01) {
    float dustD = length((vUv - vec2(0.76, 0.24)) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
    float dustMask = smoothstep(0.011, 0.003, dustD) * uLiveFeed;
    float skyBright = smoothstep(0.85, 2.1, dot(col, vec3(0.2126, 0.7152, 0.0722)));
    col *= 1.0 - dustMask * skyBright * 0.055;
  }

  // 5. White balance + optical vignette + Real-Time Auto-Exposure (AE) + Blender 4 AgX Filmic tone mapping
  col *= vec3(1.0 + uLensWarmth, 1.0, 1.0 - uLensWarmth * 0.88);
  col *= clamp(1.0 - r2 * (uLensVig + uLiveFeed * 0.10), 0.52, 1.0);
  col = agxToneMap(col * uLensExposure * uAutoExposure);
  // Subtle Punchy AgX cinema look: crisp shadow anchor & natural photographic saturation
  float lumaOut = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lumaOut), col, mix(1.12, 1.05, uLiveFeed));
  col = clamp(pow(max(col, vec3(0.0)), vec3(mix(1.08, 1.05, uLiveFeed))), 0.0, 1.0);

  // 6. LIVE TOKYO H.264 / WebRTC 4:2:0 Chroma Subsampling + Faint 8x8 Dark Macroblock Quantization
  if (uLiveFeed > 0.01) {
    // 2x2 pixel chroma block subsampling (keeps Y luma razor-sharp, gently softens Cb/Cr chroma!)
    vec2 cBlockUv = (floor(gl_FragCoord.xy * 0.5) * 2.0 + 1.0) * texel;
    vec3 cTap = texture(uSceneTex, clamp(cBlockUv, 0.001, 0.999)).rgb;
    cTap = agxToneMap(cTap * uLensExposure * uAutoExposure);
    vec3 yccCur = rgbToYCbCr(col);
    vec3 yccSub = rgbToYCbCr(cTap);
    vec3 col420 = clamp(yCbCrToRgb(vec3(yccCur.x, mix(yccCur.y, yccSub.y, 0.58), mix(yccCur.z, yccSub.z, 0.58))), 0.0, 1.0);
    col = mix(col, col420, uLiveFeed * 0.72);

    // Subtle 2.0s WebRTC I-frame keyframe refresh micro-pulse in deep shadows
    float gopPhase = fract(uTime * 0.5); // 2.0s GOP interval
    float iFrameSnap = smoothstep(0.06, 0.0, gopPhase);
    vec2 mbCoord = floor(gl_FragCoord.xy / 8.0);
    float mbHash = hashGrain(mbCoord + floor(uTime * 0.5) * 7.13) - 0.5;
    float shadowMask = smoothstep(0.26, 0.02, yccCur.x);
    col = clamp(col + vec3(mbHash * 0.0085 * shadowMask * uLiveFeed * (1.0 - iFrameSnap * 0.65) * (0.45 + 0.55 * uIsoNoise)), 0.0, 1.0);
  }

  // 7. Camera-Matched Luminance-Dependent CMOS ISO Noise + High-ISO Night Vertical FPN Banding
  float lumaFinal = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float tTick = floor(uTime * 29.97); // Real 29.97fps live broadcast sensor frame cadence!
  float gLuma = hashGrain(gl_FragCoord.xy + tTick * 17.31) - 0.5;
  float gR = hashGrain(gl_FragCoord.xy * 0.75 + vec2(31.7, tTick * 11.9)) - 0.5;
  float gB = hashGrain(gl_FragCoord.xy * 0.75 + vec2(91.3, tTick * 23.1)) - 0.5;

  // Shadows carry ~2.4x more CMOS read-noise than highlights; Ring Light ON reduces uIsoNoise cleanly!
  float shadowBoost = mix(1.0, 2.35, smoothstep(0.42, 0.03, lumaFinal));
  float liveGrainScale = uLensGrain * (1.0 + uLiveFeed * (0.65 + uIsoNoise * 1.45));
  vec3 isoVec = vec3(gLuma) + vec3(gR * 0.55, -0.15 * (gR + gB), gB * 0.62) * (0.35 + 0.65 * uIsoNoise) * uLiveFeed;
  col = clamp(col + isoVec * liveGrainScale * shadowBoost * (1.0 - lumaFinal * 0.42), 0.0, 1.0);

  // Ultra-subtle CMOS column readout FPN banding (only perceptible in deep dark shadows at night ISO!)
  if (uLiveFeed > 0.01 && uIsoNoise > 0.35) {
    float colFpn = (hashGrain(vec2(floor(gl_FragCoord.x * 0.5), 4.2)) - 0.5) * 0.0075;
    float deepShadow = smoothstep(0.18, 0.01, lumaFinal);
    col = clamp(col + vec3(colFpn * deepShadow * uLiveFeed * smoothstep(0.35, 1.0, uIsoNoise)), 0.0, 1.0);

    // 2 tiny fixed warm night-ISO hot pixels in peripheral corners (classic real CMOS signature!)
    float hp1 = step(length(gl_FragCoord.xy - floor(uResolution * vec2(0.184, 0.731))), 0.85);
    float hp2 = step(length(gl_FragCoord.xy - floor(uResolution * vec2(0.842, 0.193))), 0.85);
    float hpStr = (hp1 + hp2) * smoothstep(0.45, 0.95, uIsoNoise) * uLiveFeed * deepShadow;
    col = clamp(col + vec3(0.45, 0.16, 0.14) * hpStr, 0.0, 1.0);
  }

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
    // V12 defaults: FEED: LIVE TOKYO active!
    uLiveFeed: { value: 1.0 },
    uAutoExposure: { value: 1.0 },
    uIsoNoise: { value: 0.55 },
    uRingGlare: { value: 0.0 },
    uMobile: { value: 0.0 },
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
