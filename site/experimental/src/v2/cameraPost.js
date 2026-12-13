// Resolve HDR history before applying lens, exposure and display response.
// The meter reads the ungraded scene independently of the selected camera profile.
import { lensGLSL } from './feedLens.js';
import { createMeter } from './cameraMeter.js';
import { createTemporal } from './cameraTemporal.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const POST_VS = /* glsl */ `
out vec2 imageUV;
void main() {
  imageUV = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POST_FS = /* glsl */ `
precision highp float;
in vec2 imageUV;

uniform sampler2D uSceneTex;
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uNear;
uniform float uFar;
uniform float uFocusDist;
uniform float uAperture;
uniform float uLensCA;
uniform float uLensBloom;
uniform float uAnamorphic;
uniform float uLensGrain;
uniform float uLensSharpen;
uniform float uLensDof;
uniform float uLensVig;
uniform float uLensExposure;
uniform float uLensWarmth;
uniform float uLiveFeed;
uniform float uAutoExposure;
uniform float uIsoNoise;
uniform float uRingGlare;
uniform float uMobile;

out vec4 fragColor;
${lensGLSL}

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

// Contact occlusion in the room only.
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
    float rangeW = 1.0 - smoothstep(0.02, 0.24, abs(dz));
    occ += smoothstep(0.004, 0.052, dz) * rangeW;
  }
  return 1.0 - clamp((occ / float(tapCount)) * 0.64, 0.0, 0.54);
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec2 vUv = sourcePoint(imageUV);
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);

  float rawDepth = texture(uDepthTex, vUv).r;
  float z = linearizeDepth(rawDepth);

  if (uClean>.5) {
    vec3 direct = texture(uSceneTex,vUv).rgb * computeContactAO(vUv,z,texel);
    fragColor = vec4(agxToneMap(direct*uAutoExposure),1.);
    return;
  }

  vec3 col = sensorBase(vUv,texel,r2);
  if (uSubjectExposure>0.) col = exposeSubject(col,vUv,z);
  // Small off-axis colour separation retains the area-filtered base.
  vec2 caOff = centered * r2 * min(vec2(uLensCA*.36),1.6*texel);
  vec2 centerRB = texture(uSceneTex,vUv).rb;
  col.rb += .65*(vec2(texture(uSceneTex,vUv+caOff).r,
                       texture(uSceneTex,vUv-caOff).b)-centerRB);
  col = max(vec3(0.),col);

  // Defocus is proportional to the error in diopters. Hold an in-focus
  // interval across the subject and stop down during room navigation.
  float powerError = abs(1. / max(z,.2) - 1. / uFocusDist);
  float radius = max(0., powerError - .095) * uLensDof * uAperture * min(10.,.012*uResolution.y);
  radius = min(radius, 3.8 * uAperture);
  if (radius > .44) {
    vec3 sum = col;
    float weight = 1.;
    int taps = uMobile > .5 ? 6 : 9;
    for (int i=0; i<9; i++) {
      if (i >= taps) break;
      float phase = float(i)*2.399963 + .21;
      float r = radius * sqrt((float(i)+.5) / float(taps));
      vec2 uv = vUv + vec2(cos(phase),sin(phase))*texel*r;
      float neighbor = linearizeDepth(texture(uDepthTex,uv).r);
      // Don't drag the skyline over foreground edges or leave dark halos.
      float w = 1.-smoothstep(.065,.24,abs(neighbor-z)/max(z,.3));
      sum += texture(uSceneTex,uv).rgb * w;
      weight += w;
    }
    col = mix(col,sum / weight,smoothstep(.44,1.2,radius));
  } else if (uLensSharpen > .01) {
    vec3 avg = (
      texture(uSceneTex, vUv + texel * vec2(1., 0.)).rgb +
      texture(uSceneTex, vUv - texel * vec2(1., 0.)).rgb +
      texture(uSceneTex, vUv + texel * vec2(0., 1.)).rgb +
      texture(uSceneTex, vUv - texel * vec2(0., 1.)).rgb
    ) * .25;
    // Reuse the lens taps to roll off fine contrast in the toe. Reject
    // high-contrast edges so narrow lettering and unlit silhouettes hold.
    vec3 band = col-avg;
    float light = dot(col,vec3(.2126,.7152,.0722));
    float acuity = smoothstep(.006,.076,light*uLensExposure*uAutoExposure);
    float edge = max(max(abs(band.r),abs(band.g)),abs(band.b)) / max(.001,light);
    float filterWeight = (1.-smoothstep(.18,.62,edge)) * (1.-acuity);
    col += clamp(band, -.32 * col, .32 * col) * (uLensSharpen*.45*acuity-.66*filterWeight);
  }

  if (uShutter>0.) col = integrateShutter(col,vUv,rawDepth);

  // Contact occlusion precedes optical glare.
  float ao = computeContactAO(vUv, z, texel);
  col *= ao;

  // A bounded highlight response avoids displaced replicas of the ring.
  vec3 bloom = vec3(0.0);
  float bWeightSum = 0.0;
  int bloomTaps = (uMobile > 0.5) ? 6 : 12;
  float invBloomN = 1.0 / float(bloomTaps);
  for (int i = 0; i < 12; i++) {
    if (i >= bloomTaps) break;
    float fi = float(i) + 0.5;
    float rN = sqrt(fi * invBloomN);
    float ang = fi * 2.39996323;
    vec2 off = vec2(cos(ang), sin(ang)) * texel * (rN * 8.2);
    vec3 s = texture(uSceneTex, clamp(vUv + off, 0.001, 0.999)).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    float w = exp(-rN * rN * 2.8);
    bloom += min(s, vec3(6.)) * smoothstep(1., 2.5, l) * w;
    bWeightSum += w;
  }
  col += (bloom / max(bWeightSum, 0.001)) * uLensBloom * (.51 + uLiveFeed * .08);

  // Film veiling glare shares the filtered bloom samples. Sparse
  // long-range taps produced several displaced copies of the ring.
  float veilAmt = uLiveFeed * 0.020 + uRingGlare * 0.012;
  if (veilAmt > 0.001) {
    col += min(vec3(1.0),bloom / max(bWeightSum,.001)) * veilAmt;
  }

  if (uAnamorphic > 0.01) {
    vec3 sL = texture(uSceneTex, clamp(vUv - vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR = texture(uSceneTex, clamp(vUv + vec2(7.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 streak = sL * smoothstep(1.1, 2.2, dot(sL, vec3(0.21, 0.72, 0.07)))
                + sR * smoothstep(1.1, 2.2, dot(sR, vec3(0.21, 0.72, 0.07)));
    col += streak * vec3(0.76, 0.88, 1.10) * uAnamorphic * 0.045;
  }

  // Optical vignetting and white balance precede filmic compression.
  col *= vec3(uBalance.x + uLensWarmth, 1., uBalance.y - uLensWarmth * .88);
  col *= clamp(1.0 - r2 * (uLensVig + uLiveFeed * 0.10), 0.52, 1.0);
  // Roll the lowest sensor values into black without lifting the noise
  // floor on unlit pixels. Keep brighter surfaces on the same AgX curve.
  col *= uLensExposure * uAutoExposure;
  float signal = dot(col,vec3(.2126,.7152,.0722));
  float toe = smoothstep(0.,.007,signal);
  // Finite full well on the smaller sensor. Strong highlights on the
  // windows and the ring clip by channel before the tone response.
  float ceiling = mix(15.8,5.2,uLiveFeed);
  vec3 charge = min(col,vec3(ceiling));
  col = agxToneMap(charge)*mix(.72,1.,toe);
  col += uLiveFeed * .115 * smoothstep(vec3(1.35),vec3(5.2),charge);
  // Subtle Punchy AgX cinema look: crisp shadow anchor & natural photographic saturation
  float lumaOut = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lumaOut), col, mix(1.12, 1.05, uLiveFeed));
  col = clamp(pow(max(col, vec3(0.0)), vec3(mix(1.08, 1.05, uLiveFeed))), 0.0, 1.0);

  // Low-level, mostly luminance grain in the remote feed. Keep sensor
  // noise out of the history so stationary details can converge.
  float lumaFinal = dot(col, vec3(.2126, .7152, .0722));
  float tick = floor(uTime * 60.);
  vec2 site = gl_FragCoord.xy;
  float shot = hashGrain(site + tick * 17.31) - .5;
  float fixedBias = hashGrain(site*.731) - .5;
  float gain = .27 + uLiveFeed * (.20 + 1.14*uIsoNoise);
  float noise = (shot + .19*fixedBias) * uLensGrain * gain;
  col += noise*(1.18-lumaFinal)*smoothstep(.0,.045,lumaFinal);
  fragColor = vec4(clamp(col,0.,1.), 1.);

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
    uRaster: { value: new THREE.Vector2(width,height) },
    uBarrel: { value: 0 },
    uBalance: { value: new THREE.Vector2(1,1) },
    uClean: { value: 0 },
    uShutter: { value: 0 },
    uSubjectExposure: { value: 0 },
    uPrior: { value: sceneTex },
    uPreviousClip: { value: new THREE.Matrix4() },
    uNear: { value: 0.05 },
    uFar: { value: 420.0 },
    uFocusDist: { value: 1.85 },
    uAperture: { value: 0.38 },
    uLensCA: { value: 0.004 },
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
  const meter = createMeter(sceneTex, depthTex, postCam, uniforms);
  const temporal = createTemporal(sceneTex, depthTex, postCam, uniforms);
  function capture(renderer, scene, camera, elapsed, focus, inspect) {
    // The shutter needs real elapsed time to reject a stale exposure after
    // a tab resumes. Keep metering smooth through a stall.
    temporal.render(renderer, scene, camera, elapsed);
    return meter(renderer, camera, Math.min(.05,elapsed), focus, inspect);
  }
  return { postScene, postCam, uniforms, capture, temporal };
}
