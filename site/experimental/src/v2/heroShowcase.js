/**
 * Hero Interactive Physical Demonstrations + Calm Time-Integrated Slow Water Channel.
 *
 * Mounted on the Resolute Granite Sitting Desk dais (Y = 0.42m, Z = -0.39m):
 *  - Demo 01: Geometry Video Cloth (64x64 7,938-tri VAT unpacked from 79.8 KB cloth_geom.mp4)
 *             using our baked 1K woven hemp PBR maps + direct touch-and-drag 3D fabric pull!
 *  - Demo 02: Deep Inky-Black Raymarched 3D SDF Ferrofluid + direct touch-and-drag magnetic pole!
 *  - Demo 03: Dual-Pass Refractive Optical Crystal Prism (sampling live offscreen scene!)
 *             + direct touch-and-drag 3D rotational inertia!
 *  - Water Channel: Calm, clear, slow laminar water with PROPERLY TIME-INTEGRATED phase
 *             (waterPhase += dt * speed — ZERO speed jump when dragging the weir stone!).
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';

export const HERO_CENTER = new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05);

const CLOTH_VS = /* glsl */ `
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray uGeomFrames;
uniform float uFrameA;
uniform float uFrameB;
uniform float uFrameBlend;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform vec2 uGridSize;
uniform float uTime;
uniform float uScale;
uniform vec3 uOffset;
uniform vec3 uDragWorld;
uniform vec3 uDragDelta;
uniform float uDragStrength;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;

vec3 sampleGeomPos(vec2 uvc, float layer) {
  vec2 texel = vec2(0.5) + clamp(uvc, vec2(0.0), vec2(1.0)) * (uGridSize - vec2(1.0));
  float inv3W = 1.0 / (uGridSize.x * 3.0);
  float vCoord = texel.y / uGridSize.y;
  float x = texture(uGeomFrames, vec3(texel.x * inv3W, vCoord, layer)).r;
  float y = texture(uGeomFrames, vec3((texel.x + uGridSize.x) * inv3W, vCoord, layer)).r;
  float z = texture(uGeomFrames, vec3((texel.x + uGridSize.x * 2.0) * inv3W, vCoord, layer)).r;
  return mix(uBoundsMin, uBoundsMax, vec3(x, y, z));
}

vec3 evalPos(vec2 uvc) {
  vec3 pA = sampleGeomPos(uvc, uFrameA);
  vec3 pB = sampleGeomPos(uvc, uFrameB);
  vec3 p = mix(pA, pB, uFrameBlend) * uScale + uOffset;

  // Subtle natural office air-conditioning breath
  p.y += sin(uvc.x * 7.5 + uTime * 1.05) * cos(uvc.y * 6.5 - uTime * 0.85) * 0.004;

  // Direct touch-and-drag tactile cloth pull & swirl!
  if (uDragStrength > 0.001) {
    vec3 toC = p - uDragWorld;
    float d = length(toC);
    float pull = exp(-d * d * 28.0) * uDragStrength;
    p += uDragDelta * pull * 0.85;
    p.y += pull * 0.025 * sin(d * 18.0 - uTime * 5.0);
  }
  return p;
}

void main() {
  vUv = uv;
  vec2 du = vec2(1.0 / (uGridSize.x - 1.0), 0.0);
  vec2 dv = vec2(0.0, 1.0 / (uGridSize.y - 1.0));

  vec3 P  = evalPos(uv);
  vec3 pL = evalPos(uv - du);
  vec3 pR = evalPos(uv + du);
  vec3 pD = evalPos(uv - dv);
  vec3 pU = evalPos(uv + dv);

  vNormal = normalize(cross(pU - pD, pR - pL) + vec3(0.0, 1e-5, 0.0));
  vWorldPos = P;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}
`;

const CLOTH_DEPTH_VS = /* glsl */ `
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray uGeomFrames;
uniform float uFrameA;
uniform float uFrameB;
uniform float uFrameBlend;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform vec2 uGridSize;
uniform float uTime;
uniform float uScale;
uniform vec3 uOffset;
uniform vec3 uDragWorld;
uniform vec3 uDragDelta;
uniform float uDragStrength;
uniform float uWeirPhase;
uniform vec3 uPullOffset;
uniform float uWaveAge;

vec3 sampleGeomPos(vec2 uvc, float layer) {
  vec2 texel = vec2(0.5) + clamp(uvc, vec2(0.0), vec2(1.0)) * (uGridSize - vec2(1.0));
  float inv3W = 1.0 / (uGridSize.x * 3.0);
  float vCoord = texel.y / uGridSize.y;
  float x = texture(uGeomFrames, vec3(texel.x * inv3W, vCoord, layer)).r;
  float y = texture(uGeomFrames, vec3((texel.x + uGridSize.x) * inv3W, vCoord, layer)).r;
  float z = texture(uGeomFrames, vec3((texel.x + uGridSize.x * 2.0) * inv3W, vCoord, layer)).r;
  return mix(uBoundsMin, uBoundsMax, vec3(x, y, z));
}

void main() {
  vec3 pA = sampleGeomPos(uv, uFrameA);
  vec3 pB = sampleGeomPos(uv, uFrameB);
  vec3 p = mix(pA, pB, uFrameBlend) * uScale + uOffset;

  // V14 Dramatic Sculptural Cloth Deformation: helical twist, diagonal billowing pleats & elastic drag!
  vec3 cCenter = vec3(0.0, uOffset.y + 0.36, uOffset.z);
  vec3 rel = p - cCenter;
  float hNorm = clamp((p.y - (uOffset.y + 0.14)) / 0.44, 0.0, 1.0);
  float pinMask = smoothstep(0.75, 1.0, uv.y) * smoothstep(0.18, 0.0, abs(abs(uv.x - 0.5) - 0.46));
  float freeW = 1.0 - pinMask * 0.72;

  // 1. Weir-driven sculptural helical torsion twist + diagonal tension pleats!
  float twistAngle = (uWeirPhase - 0.32) * 2.35 * (0.25 + 0.75 * (1.0 - hNorm)) * freeW;
  float ct = cos(twistAngle), st = sin(twistAngle);
  rel.xz = mat2(ct, -st, st, ct) * rel.xz;
  float radial = length(rel.xz) + 1e-4;
  float ang = atan(rel.z, rel.x);
  float twistMag = abs(uWeirPhase - 0.32);
  float pleat = sin(ang * 5.0 + hNorm * 10.5 - uTime * 2.1) * (0.011 + 0.022 * twistMag) * freeW;
  rel.xz += (rel.xz / radial) * pleat;

  // 2. Alive multi-octave flowing breeze & hem billow
  float billow1 = sin(uv.x * 7.5 - uTime * 1.95 + uv.y * 4.8) * 0.020;
  float billow2 = cos(uv.x * 13.5 + uTime * 2.65 - uv.y * 8.2) * 0.0085;
  rel.z += (billow1 + billow2) * freeW;
  rel.y += sin(uv.x * 9.0 + uTime * 1.6) * cos(uv.y * 6.5 - uTime * 1.2) * 0.010 * freeW;
  p = cCenter + rel;

  // 3. Elastic persistent touch-and-drag pull + radial pinch creases + release whip shockwave!
  vec3 toC = p - uDragWorld;
  float d = length(toC);
  float pullW = exp(-d * d * 10.5);
  p += uPullOffset * pullW * 1.45 * freeW;
  if (uDragStrength > 0.001) {
    float pAng = atan(toC.y, toC.x + 1e-4);
    float crease = sin(pAng * 7.0 + d * 14.0) * 0.014 * pullW * uDragStrength;
    p.z += crease;
  }
  if (uWaveAge < 2.2) {
    float whip = sin(d * 28.0 - uWaveAge * 15.0) * exp(-d * 4.2 - uWaveAge * 2.3) * 0.026 * freeW;
    p.z += whip;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const CLOTH_DEPTH_FS = /* glsl */ `
precision highp float;
out vec4 fragColor;

vec4 packDepthToRGBA(const in float v) {
  const float PackUpscale = 256.0 / 255.0;
  const vec3 PackFactors = vec3(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0);
  const float ShiftRight8 = 1.0 / 256.0;
  vec4 r = vec4(fract(v * PackFactors), v);
  r.yzw -= r.xyz * ShiftRight8;
  return r * PackUpscale;
}

void main() {
  fragColor = packDepthToRGBA(gl_FragCoord.z);
}
`;

const CLOTH_FS = /* glsl */ `
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;

uniform sampler2D uHempAlbedo;
uniform sampler2D uHempNormal;
uniform sampler2D uHempRough;
uniform float uOpacity;
uniform float uInspectMode;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform int uFabricFinish;

out vec4 fragColor;

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  // Sample real CC0 1K photogrammetry rough_linen PBR maps + natural hemp slub variegation!
  vec2 tileUv = vUv * 2.15;
  vec3 texAlb = texture(uHempAlbedo, tileUv).rgb;
  float macroVar = 0.5 + 0.5 * sin(vUv.x * 13.0 + sin(vUv.y * 9.0) * 1.4) * cos(vUv.y * 11.0 - vUv.x * 5.0);
  vec3 warmHempTint = mix(vec3(0.46, 0.34, 0.23), vec3(0.76, 0.62, 0.46), macroVar);
  vec3 rawHemp = texAlb * warmHempTint * 1.42;
  vec3 texN = texture(uHempNormal, tileUv).xyz * 2.0 - 1.0;
  float texR = texture(uHempRough, tileUv).r;

  // Smooth tangent basis from mesh derivatives
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  vec2 duvdx = dFdx(vUv);
  vec2 duvdy = dFdy(vUv);
  vec3 T = normalize(dpdx * duvdy.y - dpdy * duvdx.y + vec3(1e-5, 0.0, 0.0));
  T = normalize(T - N * dot(N, T));
  vec3 B = cross(N, T);
  vec3 microN = normalize(N + (T * texN.x + B * texN.y) * 0.58);

  // Selvedge stitched border
  float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float border = smoothstep(0.022, 0.010, edge) * smoothstep(0.002, 0.007, edge);

  vec3 albedo = rawHemp;
  float rough = texR;
  float specScale = 0.08;
  vec3 sheenCol = vec3(0.58, 0.46, 0.32);

  if (uFabricFinish == 0) {
    // 0: VARIEGATED RAW BROWN HEMP (Default!)
    albedo = mix(rawHemp, rawHemp * 0.46, border * 0.65);
    rough = clamp(texR * 0.96, 0.68, 0.96);
    specScale = 0.06;
    sheenCol = mix(vec3(0.56, 0.44, 0.31), vec3(0.76, 0.68, 0.58), uDayFactor);
  } else if (uFabricFinish == 1) {
    // 1: OBSIDIAN SILK
    float luma = dot(texAlb, vec3(0.3, 0.59, 0.11));
    albedo = mix(vec3(0.018, 0.020, 0.026), vec3(0.065, 0.072, 0.088), luma * 2.2);
    albedo = mix(albedo, vec3(0.08, 0.58, 1.05), border * 0.85);
    rough = 0.34;
    specScale = 0.35;
    sheenCol = vec3(0.30, 0.42, 0.60);
  } else if (uFabricFinish == 2) {
    // 2: JAPANESE AIZOME INDIGO LINEN
    float luma = dot(texAlb, vec3(0.3, 0.59, 0.11));
    albedo = mix(vec3(0.025, 0.045, 0.092), vec3(0.095, 0.165, 0.285), luma * 2.4);
    rough = 0.78;
    specScale = 0.10;
    sheenCol = vec3(0.28, 0.50, 0.82);
  } else {
    // 3: BRUSHED TITANIUM ACOUSTIC MESH
    float luma = dot(texAlb, vec3(0.3, 0.59, 0.11));
    albedo = mix(vec3(0.22, 0.25, 0.29), vec3(0.56, 0.62, 0.68), luma * 2.3);
    rough = 0.26;
    specScale = 0.72;
    sheenCol = vec3(0.65, 0.78, 0.94);
  }

  // Multi-source physical office lighting matching the 10x10 room:
  // 1. Panoramic window daylight (-Z)
  vec3 winDir = normalize(vec3(0.14, 0.58, -0.80));
  vec3 winCol = mix(vec3(0.14, 0.22, 0.38) * 0.45, mix(vec3(1.18, 1.16, 1.12), vec3(0.75, 0.82, 0.92), uCloudCover) * 1.45, uDayFactor);
  winCol = mix(winCol, vec3(1.15, 0.58, 0.28) * 1.15, uTwilight * 0.75);

  // 2. Warm off-camera executive desk lamp (upper-left-front)
  vec3 lampDir = normalize(vec3(-1.1, 1.45, 0.85) - vWorldPos);
  vec3 lampCol = vec3(1.0, 0.68, 0.36) * mix(1.65, 0.45, uDayFactor);

  // 3. Permanent cool-white frosted hallway window spill (+X right side!)
  vec3 hallDir = normalize(vec3(1.52, 1.35, 0.25) - vWorldPos);
  vec3 hallCol = vec3(0.78, 0.88, 1.0) * 0.48;

  float foldAO = 0.58 + 0.42 * smoothstep(-0.35, 0.75, N.y);
  vec3 diffuse = albedo * (
    winCol * max(dot(microN, winDir), 0.0) +
    lampCol * max(dot(microN, lampDir), 0.0) +
    hallCol * max(dot(microN, hallDir), 0.0) +
    mix(vec3(0.05, 0.055, 0.068), vec3(0.20, 0.22, 0.26), uDayFactor)
  ) * foldAO;

  // Grazing specular + Charlie cloth fiber sheen
  float NdotV = max(dot(microN, V), 0.0);
  vec3 Hw = normalize(V + winDir);
  vec3 Hl = normalize(V + lampDir);
  float expS = mix(48.0, 6.0, rough);
  vec3 spec = (winCol * pow(max(dot(microN, Hw), 0.0), expS) + lampCol * pow(max(dot(microN, Hl), 0.0), expS)) * specScale;
  vec3 sheen = sheenCol * pow(1.0 - NdotV, 3.2) * 0.26 * foldAO;

  // Soft translucent backlighting from the city window
  float backL = pow(max(dot(V, -winDir), 0.0), 3.0);
  vec3 trans = albedo * winCol * backL * 0.22;

  vec3 col = diffuse + spec + sheen + trans;

  // Optional Geometry Video UV grid inspection overlay (04 · VAT)
  if (uInspectMode > 0.01) {
    vec2 g = abs(fract(vUv * 32.0 - 0.5) - 0.5) / max(fwidth(vUv * 32.0), vec2(1e-4));
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    col = mix(col, col * 0.55 + vec3(0.08, 0.70, 1.2) * line, uInspectMode * 0.82);
  }

  fragColor = vec4(col, uOpacity);
}
`;

const FERRO_VS = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FERRO_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;

uniform vec3 uCenter;
uniform float uTime;
uniform float uFlux;
uniform vec3 uMagnetWorld;
uniform float uMagnetStrength;
uniform float uAlpha;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float mapFerro(vec3 p) {
  vec3 q = p - uCenter;
  float r = length(q);

  float a = uTime * 0.34;
  mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 rq = q;
  rq.xz = rot * rq.xz;

  float baseR = 0.135 + 0.005 * sin(uTime * 1.5 + rq.y * 12.0);
  float d = r - baseR;

  vec3 dir = rq / max(r, 1e-4);
  float freq = 5.4 + 3.2 * uFlux;
  float sp = sin(dir.x * freq + uTime * 0.85) * sin(dir.y * freq - uTime * 0.65) * sin(dir.z * freq + uTime * 0.72);
  d -= pow(max(sp * 0.5 + 0.5, 0.0), 2.7) * (0.008 + 0.082 * uFlux);

  // Orbiting glossy ink droplets merging smoothly
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float ang = uTime * (0.68 + fi * 0.22) + fi * 2.094;
    float orbR = 0.155 + 0.045 * uFlux + 0.012 * sin(uTime * 1.2 + fi);
    vec3 orb = vec3(cos(ang) * orbR, sin(ang * 1.3 + fi) * 0.055, sin(ang) * orbR);
    d = smin(d, length(q - orb) - (0.022 + 0.010 * uFlux), 0.052);
  }

  // Direct touch-and-drag 3D magnetic pole pull!
  if (uMagnetStrength > 0.01) {
    vec3 toM = normalize(uMagnetWorld - uCenter + vec3(1e-4));
    vec3 qDir = q / max(r, 1e-4);
    float align = max(dot(qDir, toM), 0.0);
    d -= pow(align, 4.0) * (0.045 + 0.055 * uFlux) * uMagnetStrength;
  }

  return d * 0.68;
}

vec3 calcNormal(vec3 p) {
  const float e = 0.0009;
  return normalize(vec3(
    mapFerro(p + vec3(e, 0, 0)) - mapFerro(p - vec3(e, 0, 0)),
    mapFerro(p + vec3(0, e, 0)) - mapFerro(p - vec3(0, e, 0)),
    mapFerro(p + vec3(0, 0, e)) - mapFerro(p - vec3(0, 0, e))
  ));
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPos - ro);
  vec3 oc = ro - uCenter;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - 0.30 * 0.30;
  float h = b * b - c;
  if (h < 0.0) discard;
  float t = max(0.0, -b - sqrt(h));
  float tMax = -b + sqrt(h);

  bool hit = false;
  for (int i = 0; i < 52; i++) {
    float d = mapFerro(ro + rd * t);
    if (d < 0.0008) { hit = true; break; }
    t += d;
    if (t > tMax) break;
  }
  if (!hit) discard;

  vec3 P = ro + rd * t;
  vec3 N = calcNormal(P);
  vec3 V = -rd;
  float NdotV = max(dot(N, V), 0.001);
  float fresnel = 0.055 + 0.945 * pow(1.0 - NdotV, 5.0);

  vec3 R = reflect(-V, N);
  // Rich mirror-oil environment reflection of the window, frosted hallway glass, warm desk lamp & dais
  vec3 env = vec3(0.012, 0.014, 0.018);
  float winM = smoothstep(0.10, 0.65, -R.z) * smoothstep(-0.2, 0.15, R.y);
  vec3 winCol = mix(vec3(0.18, 0.28, 0.48), mix(vec3(1.5, 1.6, 1.85), vec3(0.95, 1.05, 1.18), uCloudCover), uDayFactor);
  winCol = mix(winCol, vec3(1.5, 0.72, 0.32), uTwilight * 0.7);
  env += winCol * winM;
  // Bright 4800K frosted hallway window reflection on +X flank!
  float hallM = smoothstep(0.45, 0.88, R.x) * smoothstep(-0.3, 0.5, R.y);
  env += vec3(1.25, 1.42, 1.68) * hallM * 0.85;
  // Warm desk lamp specular highlight
  vec3 lampDir = normalize(vec3(-1.1, 1.45, 0.85) - P);
  vec3 winDir = normalize(vec3(0.14, 0.58, -0.80));
  vec3 blueDir = normalize(vec3(0.0, 0.42, -0.39) - P);
  float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 190.0) * mix(2.4, 0.55, uDayFactor);
  float sWin = pow(max(dot(N, normalize(V + winDir)), 0.0), 220.0) * (0.35 + 1.9 * uDayFactor);
  float sBlue = pow(max(dot(N, normalize(V + blueDir)), 0.0), 68.0) * 0.48;

  // Pitch-black glossy ferrofluid ink body + sharp Fresnel mirror reflections (solid opaque alpha!)
  vec3 col = vec3(0.002, 0.002, 0.003) + env * fresnel * 1.15;
  col += vec3(1.0, 0.72, 0.40) * sLamp + vec3(1.0, 0.99, 0.96) * sWin + vec3(0.10, 0.68, 1.45) * sBlue;

  gl_FragColor = vec4(col, smoothstep(0.05, 0.45, uAlpha));
}
`;

const PRISM_VS = /* glsl */ `
out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PRISM_FS = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform sampler2D uRefractTex;
uniform vec2 uResolution;
uniform float uDispersion;
uniform float uAlpha;
uniform float uDayFactor;
uniform float uTwilight;

out vec4 fragColor;

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  float NdotV = max(dot(N, V), 0.001);
  float F = 0.056 + 0.944 * pow(1.0 - NdotV, 5.0);

  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec3 vRight = normalize(cross(vec3(0.0, 1.0, 0.0), V));
  vec3 vUp = cross(V, vRight);
  vec2 nScreen = vec2(dot(N, vRight), dot(N, vUp));

  float faceSign = gl_FrontFacing ? 1.0 : -0.55;
  float baseR = (0.042 + 0.036 * uDispersion) * faceSign;
  float disp = (0.008 + 0.022 * uDispersion) * faceSign;

  vec3 refrScene = vec3(
    texture(uRefractTex, clamp(screenUv - nScreen * (baseR - disp), 0.002, 0.998)).r,
    texture(uRefractTex, clamp(screenUv - nScreen * baseR, 0.002, 0.998)).g,
    texture(uRefractTex, clamp(screenUv - nScreen * (baseR + disp), 0.002, 0.998)).b
  ) * vec3(1.06, 1.09, 1.14);

  vec3 winDir = normalize(vec3(0.14, 0.58, -0.80));
  vec3 lampDir = normalize(vec3(-1.1, 1.45, 0.85) - vWorldPos);
  vec3 hallDir = normalize(vec3(1.80, 1.35, 0.25) - vWorldPos);

  float gWin = pow(max(dot(N, normalize(V + winDir)), 0.0), 360.0) * (0.65 + 2.4 * uDayFactor);
  float gLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 260.0) * mix(2.8, 0.80, uDayFactor);
  float gHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 220.0) * 1.15;

  float ridge = clamp(length(fwidth(N)) * 2.1, 0.0, 1.0);
  float bevel = pow(1.0 - NdotV, 3.2);
  float ph = NdotV * 8.5 + vLocalPos.y * 14.0 + uDispersion * 4.5;
  vec3 rainbow = 0.5 + 0.5 * cos(ph + vec3(0.0, 2.094, 4.188));
  vec3 edgeCol = mix(vec3(0.82, 0.94, 1.15), rainbow * 1.35, 0.42 + 0.46 * uDispersion);

  vec3 col = mix(refrScene, edgeCol * 0.24 + vec3(0.10, 0.16, 0.26) * (0.4 + uDayFactor), clamp(F * 0.92, 0.04, 0.65));
  col += vec3(1.0, 0.99, 0.96) * gWin + vec3(1.0, 0.74, 0.44) * gLamp + vec3(0.82, 0.92, 1.05) * gHall;
  col += edgeCol * (bevel * 0.45 + ridge * 0.42);

  float passAlpha = gl_FrontFacing ? uAlpha : uAlpha * 0.36;
  fragColor = vec4(col, passAlpha);
}
`;

// V14.1 Crystal-Clear Plain Water Shader with True 2D Potential-Flow Streamlines Around Weir Stone (ZERO Stone Clipping!)
const WATER_VS = /* glsl */ `
uniform float uWaterPhase;
uniform float uWeirX;
uniform sampler2D uWaveTex;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;

// Exact organic waterline contour matching deskBuilder.js createOrganicStoneGeometry(9.4, 0.056, 0.042, 0.046)
float weirStoneRadius(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 waveData = texture2D(uWaveTex, uv);
  float simH = (waveData.r - 0.5) * 0.052;

  // Normalized elliptical coordinates relative to the solid weir stone
  vec2 d = (wp.xz - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float r = length(d);
  vec2 dir = d / max(r, 1e-4);
  float rRim = weirStoneRadius(dir);
  float distOut = r - rRim;

  // Suppress wave height smoothly inside/at stone footprint so NO wave crest ever pokes through the stone!
  float outsideMask = smoothstep(-0.05, 0.28, distOut);

  // Physical upstream (-X) bow-wave swell piling against the stone nose + flanking side-stream ripples + trailing V-wake!
  float bowSwell = exp(-max(distOut, 0.0) * 3.6) * smoothstep(0.25, -0.85, dir.x) * 0.0026;
  float wakeDist = max(0.0, d.x - 0.35);
  float vWakeArm = abs(abs(d.y) - (0.72 + wakeDist * 0.42));
  float vWake = sin(r * 16.0 - uWaterPhase * 12.0) * exp(-vWakeArm * 2.8) * exp(-wakeDist * 0.55) * step(0.1, d.x) * 0.0014;
  float cap2 = cos(wp.x * 32.0 - uWaterPhase * 7.2 + wp.z * 28.0) * 0.0007;

  float hTotal = (simH + cap2) * outsideMask + (bowSwell + vWake) * step(-0.02, distOut);
  // Pin vertices strictly inside the stone slightly below waterline so geometry never clips above the stone dome
  if (distOut < 0.0) {
    hTotal = -0.006;
  }
  vWaveH = hTotal;
  vWaveFoam = waveData.a * outsideMask + bowSwell * 120.0;
  wp.y += hTotal;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;

uniform sampler2D uRefractTex;
uniform sampler2D uWaveTex;
uniform vec2 uResolution;
uniform float uWaterPhase;
uniform float uWeirX;
uniform float uDayFactor;
uniform float uHasRefract;

float hash21w(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Exact organic waterline contour matching deskBuilder.js weirStone
float weirStoneRadiusFS(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

// Sharp refracted optical caustic filament web (signature of pure crystal-clear plain water!)
float sharpCaustics(vec2 p, float ph) {
  vec2 q1 = p * 28.0 + vec2(-ph * 2.6, ph * 0.7);
  vec2 q2 = mat2(0.80, -0.60, 0.60, 0.80) * p * 36.0 + vec2(ph * 2.1, -ph * 0.9);
  float w1 = abs(sin(q1.x + sin(q1.y * 1.2 + ph * 1.4)) + cos(q1.y + sin(q1.x * 0.95 - ph)));
  float w2 = abs(sin(q2.x - cos(q2.y * 1.15 - ph * 1.2)) + cos(q2.y + sin(q2.x * 1.1 + ph)));
  float f1 = pow(clamp(1.0 - w1 * 0.72, 0.0, 1.0), 5.5);
  float f2 = pow(clamp(1.0 - w2 * 0.72, 0.0, 1.0), 5.5);
  return clamp((f1 + f2 * 0.95) * 1.15, 0.0, 1.6);
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;

  // 0. SOLID WEIR-STONE SILHOUETTE CUTOUT + 2D ANALYTICAL POTENTIAL FLOW AROUND THE STONE!
  // Water NEVER clips through the stone — it splits smoothly around both flanks & forms a Kelvin V-wake!
  vec2 dRel = (p - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float rStone = length(dRel);
  vec2 dirStone = dRel / max(rStone, 1e-4);
  float rRim = weirStoneRadiusFS(dirStone);
  float rimDist = rStone - rRim;
  if (rimDist < -0.015) discard;

  // Analytical 2D potential-flow streamline deflection around an ellipse (phi + psi):
  // Streamlines bend outward around +/-Z flanks, accelerate past the sides, and close gently downstream!
  float invR2 = 1.0 / max(rStone * rStone, 0.85);
  float flankAccel = exp(-max(rimDist, 0.0) * 1.85);
  vec2 flowDeflect = vec2(
    -(dirStone.x * dirStone.x - dirStone.y * dirStone.y) * invR2 * 0.018,
    -(2.0 * dirStone.x * dirStone.y) * invR2 * 0.022
  );
  // Warped streamline coordinate makes ripples & caustics visibly curve around the pebble!
  vec2 pStream = p + flowDeflect * (0.85 + 0.55 * flankAccel);

  // High-density 96x20 shallow-water slope + streamline-curved capillary ripples + Kelvin V-wake!
  vec4 wSample = texture2D(uWaveTex, vUv);
  float sloshDx = (wSample.g - 0.5) * 2.85;
  float sloshDz = (wSample.b - 0.5) * 2.85;
  float wakeDist = max(0.0, dRel.x - 0.25);
  float vArm = abs(abs(dRel.y) - (0.76 + wakeDist * 0.44));
  float vWakeWave = cos(rStone * 24.0 - uWaterPhase * 13.5) * exp(-vArm * 3.0) * exp(-wakeDist * 0.6) * smoothstep(0.0, 0.55, dRel.x);
  float bowWave = sin(rimDist * 34.0 - uWaterPhase * 10.5) * exp(-max(rimDist, 0.0) * 4.0) * smoothstep(0.35, -0.75, dirStone.x);

  float r1 = sin(pStream.x * 44.0 - uWaterPhase * 5.8 + pStream.y * 34.0);
  float r2 = cos(pStream.x * 70.0 - uWaterPhase * 8.4 - pStream.y * 52.0);
  float r3 = sin((pStream.x + pStream.y * 0.8) * 118.0 - uWaterPhase * 11.0);
  vec3 N = normalize(vec3(
    (r1 * 0.030 + r2 * 0.017 + r3 * 0.008 - sloshDx * 0.50 + dirStone.x * bowWave * 0.075 + dirStone.x * vWakeWave * 0.055),
    1.0,
    (r2 * 0.026 - r1 * 0.019 + r3 * 0.008 - sloshDz * 0.50 + dirStone.y * bowWave * 0.065 + sign(dRel.y) * vWakeWave * 0.065)
  ));

  // 1. PURE CRYSTAL-CLEAR OPTICAL TRANSMISSION (ZERO muddy/inky darkening!)
  vec3 bed;
  if (uHasRefract > 0.5) {
    vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    vec2 refr = N.xz * 0.024;
    bed.r = texture2D(uRefractTex, clamp(screenUv + refr * 0.96, 0.002, 0.998)).r;
    bed.g = texture2D(uRefractTex, clamp(screenUv + refr,        0.002, 0.998)).g;
    bed.b = texture2D(uRefractTex, clamp(screenUv + refr * 1.04, 0.002, 0.998)).b;
    bed = bed * vec3(0.96, 0.99, 1.00) + mix(vec3(0.022, 0.024, 0.028), vec3(0.055, 0.062, 0.070), uDayFactor);
  } else {
    vec2 bp = (pStream + N.xz * 0.022) * 42.0;
    float grain = hash21w(floor(bp)) * 0.25 + hash21w(floor(bp * 2.3)) * 0.15;
    float wallAO = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y) * smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
    // Subtle dark wet contact shadow directly around the submerged flanks of the stone
    float stoneAO = 0.55 + 0.45 * smoothstep(0.0, 0.55, rimDist);
    bed = mix(vec3(0.048, 0.054, 0.062), vec3(0.14, 0.16, 0.18), uDayFactor) * (0.78 + grain * 0.45) * (0.52 + 0.48 * wallAO) * stoneAO;
  }

  // 2. RAZOR-SHARP STREAMLINE-DEFLECTED OPTICAL CAUSTICS DANCING AROUND THE STONE!
  float c = sharpCaustics(pStream + N.xz * 0.032, uWaterPhase);
  vec3 cCol = mix(vec3(1.00, 0.84, 0.60), vec3(0.96, 0.98, 1.00), uDayFactor);
  bed += cCol * c * (0.24 + 0.34 * uDayFactor + wSample.a * 0.28 + abs(vWakeWave) * 0.22);

  // 3. PHYSICAL WATER FRESNEL (IOR 1.333, F0 = 0.02) + PINPOINT SPECULAR SPARKLE!
  float NdotV = max(dot(N, V), 0.001);
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = mix(vec3(0.05, 0.06, 0.08), vec3(0.52, 0.60, 0.72), uDayFactor);
  refl += mix(vec3(0.22, 0.30, 0.44), vec3(1.15, 1.20, 1.28), uDayFactor) * smoothstep(0.05, 0.72, -R.z) * 0.72;
  refl += vec3(0.88, 0.94, 1.05) * smoothstep(0.32, 0.85, R.x) * 0.68;

  vec3 lampDir = normalize(vec3(-1.24, 1.18, -0.18) - vWorldPos);
  vec3 winDir  = normalize(vec3(0.10, 0.55, -0.82));
  vec3 hallDir = normalize(vec3(1.80, 1.45, 0.20) - vWorldPos);
  float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 340.0) * mix(3.4, 0.85, uDayFactor);
  float sWin  = pow(max(dot(N, normalize(V + winDir)), 0.0), 380.0) * (0.55 + 2.8 * uDayFactor);
  float sHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 260.0) * 1.15;
  vec3 specGlints = vec3(1.0, 0.82, 0.56) * sLamp + vec3(1.0, 0.99, 0.97) * sWin + vec3(0.88, 0.95, 1.0) * sHall;

  // Tight sparkling clear-water meniscus collar hugging the exact organic stone rim (brighter on upstream bow!)
  float meniscus = smoothstep(0.20, 0.02, rimDist) * smoothstep(-0.015, 0.025, rimDist) * (0.30 + 0.28 * smoothstep(0.2, -0.8, dirStone.x));
  float wakeSparkle = clamp(abs(vWakeWave), 0.0, 1.0) * 0.20;
  float wallRim = (smoothstep(0.045, 0.008, vUv.y) + smoothstep(0.955, 0.992, vUv.y)) * 0.16;
  float crestSparkle = smoothstep(0.42, 0.94, max(vWaveFoam, wSample.a)) * 0.32;

  vec3 col = mix(bed, refl, clamp(F * 1.05, 0.02, 0.78))
           + specGlints
           + mix(vec3(0.88, 0.90, 0.94), vec3(1.0, 1.0, 1.0), uDayFactor) * (meniscus + wakeSparkle + wallRim + crestSparkle);
  float edgeFade = smoothstep(0.0, 0.02, vUv.x) * smoothstep(1.0, 0.98, vUv.x) *
                   smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
  // Crisp feathered contact right at the exact organic stone waterline (zero hard stair-step, zero clipping!)
  float stoneFeather = smoothstep(-0.015, 0.045, rimDist);
  float baseAlpha = (uHasRefract > 0.5) ? 0.94 : clamp(0.46 + F * 0.50 + clamp(sLamp + sWin + sHall, 0.0, 0.45) + crestSparkle * 0.35 + meniscus * 0.5, 0.42, 0.94);
  gl_FragColor = vec4(col, baseAlpha * edgeFade * stoneFeather);
}
`;

export function createHeroShowcase(textures, refractTex, initialResolution) {
  const group = new THREE.Group();
  group.name = 'hero-showcase';

  // --- 1. GEOMETRY VIDEO CLOTH (64x64 grid, 7,938 tris) ---
  // Placeholder 1x1x1 DataArrayTexture until the 79.8 KB cloth_geom.mp4 finishes decoding!
  const placeholderData = new Uint8Array([128]);
  const placeholderArrayTex = new THREE.DataArrayTexture(placeholderData, 1, 1, 1);
  placeholderArrayTex.format = THREE.RedFormat;
  placeholderArrayTex.type = THREE.UnsignedByteType;
  placeholderArrayTex.needsUpdate = true;

  const clothUniforms = {
    uGeomFrames: { value: placeholderArrayTex },
    uFrameA: { value: 0 },
    uFrameB: { value: 0 },
    uFrameBlend: { value: 0 },
    uBoundsMin: { value: new THREE.Vector3(-1, 0, -1) },
    uBoundsMax: { value: new THREE.Vector3(1, 2, 1) },
    uGridSize: { value: new THREE.Vector2(64, 64) },
    uTime: { value: 0 },
    uScale: { value: 0.35 },
    uOffset: { value: new THREE.Vector3(0, DESK_Y - 0.165, DESK_Z - 0.05) },
    uDragWorld: { value: new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05) },
    uDragDelta: { value: new THREE.Vector3(0, 0, 0) },
    uDragStrength: { value: 0 },
    uWeirPhase: { value: 0.42 },
    uPullOffset: { value: new THREE.Vector3(0, 0, 0) },
    uWaveAge: { value: 9.0 },
    uHempAlbedo: { value: textures.hemp.map },
    uHempNormal: { value: textures.hemp.normalMap },
    uHempRough: { value: textures.hemp.roughnessMap },
    uOpacity: { value: 1.0 },
    uInspectMode: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.2 },
    uFabricFinish: { value: 0 },
  };
  const clothGeo = new THREE.PlaneGeometry(1, 1, 63, 63);
  const clothMat = new THREE.MeshPhysicalMaterial({
    map: textures.hemp.map,
    normalMap: textures.hemp.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.hemp.roughnessMap,
    color: new THREE.Color(0x82664a),
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.85,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xcab292),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 1.0,
  });

  // Inject our 80 KB Geometry Video VAT displacement & finite-difference normals directly into
  // Three.js's full PBR MeshPhysicalMaterial so the cloth receives real shadows, IBL, & Charlie sheen!
  clothMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, clothUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray uGeomFrames;
        uniform float uFrameA;
        uniform float uFrameB;
        uniform float uFrameBlend;
        uniform vec3 uBoundsMin;
        uniform vec3 uBoundsMax;
        uniform vec2 uGridSize;
        uniform float uTime;
        uniform float uScale;
        uniform vec3 uOffset;
        uniform vec3 uDragWorld;
        uniform vec3 uDragDelta;
        uniform float uDragStrength;
        uniform float uWeirPhase;
        uniform vec3 uPullOffset;
        uniform float uWaveAge;
        varying vec2 vClothRawUv;
        varying vec3 vClothWorldPos;
        varying float vClothFoldAO;

        vec3 sampleClothGeom(vec2 uvc, float layer) {
          vec2 texel = vec2(0.5) + clamp(uvc, vec2(0.0), vec2(1.0)) * (uGridSize - vec2(1.0));
          float inv3W = 1.0 / (uGridSize.x * 3.0);
          float vCoord = texel.y / uGridSize.y;
          float x = texture(uGeomFrames, vec3(texel.x * inv3W, vCoord, layer)).r;
          float y = texture(uGeomFrames, vec3((texel.x + uGridSize.x) * inv3W, vCoord, layer)).r;
          float z = texture(uGeomFrames, vec3((texel.x + uGridSize.x * 2.0) * inv3W, vCoord, layer)).r;
          return mix(uBoundsMin, uBoundsMax, vec3(x, y, z));
        }

        vec3 evalClothPos(vec2 uvc) {
          vec3 pA = sampleClothGeom(uvc, uFrameA);
          vec3 pB = sampleClothGeom(uvc, uFrameB);
          vec3 p = mix(pA, pB, uFrameBlend) * uScale + uOffset;

          // V14 Dramatic Sculptural Cloth Deformation: helical twist, diagonal billowing pleats & elastic drag!
          vec3 cCenter = vec3(0.0, uOffset.y + 0.36, uOffset.z);
          vec3 rel = p - cCenter;
          float hNorm = clamp((p.y - (uOffset.y + 0.14)) / 0.44, 0.0, 1.0);
          float pinMask = smoothstep(0.75, 1.0, uvc.y) * smoothstep(0.18, 0.0, abs(abs(uvc.x - 0.5) - 0.46));
          float freeW = 1.0 - pinMask * 0.72;

          // 1. Weir-driven sculptural helical torsion twist + spiral tension pleats!
          float twistAngle = (uWeirPhase - 0.32) * 2.35 * (0.25 + 0.75 * (1.0 - hNorm)) * freeW;
          float ct = cos(twistAngle), st = sin(twistAngle);
          rel.xz = mat2(ct, -st, st, ct) * rel.xz;
          float radial = length(rel.xz) + 1e-4;
          float ang = atan(rel.z, rel.x);
          float twistMag = abs(uWeirPhase - 0.32);
          float pleat = sin(ang * 5.0 + hNorm * 10.5 - uTime * 2.1) * (0.011 + 0.022 * twistMag) * freeW;
          rel.xz += (rel.xz / radial) * pleat;

          // 2. Alive multi-octave flowing breeze & billowing folds
          float billow1 = sin(uvc.x * 7.5 - uTime * 1.95 + uvc.y * 4.8) * 0.020;
          float billow2 = cos(uvc.x * 13.5 + uTime * 2.65 - uvc.y * 8.2) * 0.0085;
          rel.z += (billow1 + billow2) * freeW;
          rel.y += sin(uvc.x * 9.0 + uTime * 1.6) * cos(uvc.y * 6.5 - uTime * 1.2) * 0.010 * freeW;
          p = cCenter + rel;

          // 3. Elastic persistent finger grab-pull + radial tension creases + release whip-ripples!
          vec3 toC = p - uDragWorld;
          float d = length(toC);
          float pullW = exp(-d * d * 10.5);
          p += uPullOffset * pullW * 1.45 * freeW;
          if (uDragStrength > 0.001) {
            float pAng = atan(toC.y, toC.x + 1e-4);
            float crease = sin(pAng * 7.0 + d * 14.0) * 0.014 * pullW * uDragStrength;
            p.z += crease;
          }
          if (uWaveAge < 2.2) {
            float whip = sin(d * 28.0 - uWaveAge * 15.0) * exp(-d * 4.2 - uWaveAge * 2.3) * 0.026 * freeW;
            p.z += whip;
          }
          return p;
        }`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vClothRawUv = uv;
        vec2 cDu = vec2(1.0 / max(uGridSize.x - 1.0, 1.0), 0.0);
        vec2 cDv = vec2(0.0, 1.0 / max(uGridSize.y - 1.0, 1.0));
        vec3 cP  = evalClothPos(uv);
        vec3 cPL = evalClothPos(uv - cDu);
        vec3 cPR = evalClothPos(uv + cDu);
        vec3 cPD = evalClothPos(uv - cDv);
        vec3 cPU = evalClothPos(uv + cDv);
        vec3 objectNormal = normalize(cross(cPU - cPD, cPR - cPL) + vec3(0.0, 1e-5, 0.0));
        // Compute local fold concavity/crevice AO so deep sculptural pleats look lush and three-dimensional!
        vec3 lapAvg = (cPL + cPR + cPD + cPU) * 0.25 - cP;
        float foldDepth = clamp(dot(lapAvg, objectNormal) * 42.0, -0.5, 1.0);
        vClothFoldAO = clamp(0.92 - max(0.0, foldDepth) * 0.44 + max(0.0, -foldDepth) * 0.14, 0.48, 1.08);`
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = cP;
        vClothWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uInspectMode;
        uniform float uDayFactor;
        uniform float uTwilight;
        varying vec2 vClothRawUv;
        varying vec3 vClothWorldPos;
        varying float vClothFoldAO;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Natural botanical slub variegation + sculptural fold-valley self-shadowing + selvedge hem darkening
        float macroSlub = 0.5 + 0.5 * sin(vClothRawUv.x * 13.0 + sin(vClothRawUv.y * 9.0) * 1.4) * cos(vClothRawUv.y * 11.0 - vClothRawUv.x * 5.0);
        diffuseColor.rgb *= mix(0.76, 1.24, macroSlub) * vClothFoldAO;
        float cEdge = min(min(vClothRawUv.x, 1.0 - vClothRawUv.x), min(vClothRawUv.y, 1.0 - vClothRawUv.y));
        float hem = smoothstep(0.022, 0.010, cEdge) * smoothstep(0.002, 0.007, cEdge);
        diffuseColor.rgb *= (1.0 - hem * 0.42);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // V5 Backlit Woven Flax Subsurface Translucency from Panoramic Tokyo Window (-Z) & Warm Architect Lamp (-X)!
        vec3 clothV = normalize(cameraPosition - vClothWorldPos);
        vec3 winDir = normalize(vec3(0.12, 0.36, -1.0));
        vec3 lampDir = normalize(vec3(-1.02, 1.18, -0.22) - vClothWorldPos);
        float winBack = pow(clamp(dot(clothV, -winDir), 0.0, 1.0), 2.4);
        float lampBack = pow(clamp(dot(clothV, -lampDir), 0.0, 1.0), 2.2);
        float thinWeave = mix(0.55, 1.25, macroSlub);
        vec3 sssDay = vec3(0.95, 0.80, 0.58) * winBack * uDayFactor * 0.42;
        vec3 sssTwi = vec3(1.00, 0.58, 0.28) * winBack * uTwilight * 0.48;
        vec3 sssLamp = vec3(1.00, 0.68, 0.34) * lampBack * (1.0 - uDayFactor * 0.65) * 0.22;
        totalEmissiveRadiance += diffuseColor.rgb * (sssDay + sssTwi + sssLamp) * thinWeave;
        if (uInspectMode > 0.01) {
          vec2 g = abs(fract(vClothRawUv * 32.0 - 0.5) - 0.5) / max(fwidth(vClothRawUv * 32.0), vec2(1e-4));
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          totalEmissiveRadiance += vec3(0.08, 0.72, 1.25) * line * uInspectMode * 0.9;
        }`
      );
  };
  clothMat.customProgramCacheKey = () => 'v4-physical-vat-cloth';

  const clothMesh = new THREE.Mesh(clothGeo, clothMat);
  clothMesh.frustumCulled = false;
  clothMesh.castShadow = true;
  clothMesh.receiveShadow = true;
  clothMesh.customDepthMaterial = new THREE.ShaderMaterial({
    vertexShader: CLOTH_DEPTH_VS,
    fragmentShader: CLOTH_DEPTH_FS,
    uniforms: clothUniforms,
    side: THREE.DoubleSide,
    glslVersion: THREE.GLSL3,
  });
  clothMesh.userData = { kind: 'hero', demo: 0 };
  group.add(clothMesh);

  let lastFinishApplied = -1;
  function applyFabricFinish(finishId) {
    if (finishId === lastFinishApplied) return;
    lastFinishApplied = finishId;
    if (finishId === 0) {
      // RAW HEMP (warm organic variegated raw flax/umber with soft botanical sheen!)
      clothMat.color.setHex(0x9a7852);
      clothMat.roughness = 0.92;
      clothMat.metalness = 0.0;
      clothMat.sheen = 0.45;
      clothMat.sheenColor.setHex(0xcab08a);
      clothMat.envMapIntensity = 0.42;
    } else if (finishId === 1) {
      // OBSIDIAN SILK
      clothMat.color.setHex(0x1b202b);
      clothMat.roughness = 0.34;
      clothMat.metalness = 0.12;
      clothMat.sheen = 0.85;
      clothMat.sheenColor.setHex(0x4672a8);
    } else if (finishId === 2) {
      // JAPANESE AIZOME INDIGO LINEN
      clothMat.color.setHex(0x213b66);
      clothMat.roughness = 0.80;
      clothMat.metalness = 0.0;
      clothMat.sheen = 0.65;
      clothMat.sheenColor.setHex(0x4f84c4);
    } else {
      // BRUSHED TITANIUM ACOUSTIC MESH
      clothMat.color.setHex(0x9ca6b2);
      clothMat.roughness = 0.28;
      clothMat.metalness = 0.85;
      clothMat.sheen = 0.15;
      clothMat.sheenColor.setHex(0xc8dcf0);
    }
  }

  // Soft ambient contact-shadow disc grounding the active hero sculpture onto the granite dais!
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 128;
  const aoCtx = aoCanvas.getContext('2d');
  const aoGrad = aoCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  aoGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.62)');
  aoGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.26)');
  aoGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const aoTex = new THREE.CanvasTexture(aoCanvas);
  const contactAO = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.42),
    new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, opacity: 0.78 })
  );
  contactAO.rotation.x = -Math.PI / 2;
  contactAO.position.set(0, DESK_Y + 0.004, DESK_Z - 0.05);
  group.add(contactAO);

  // --- 2. RAYMARCHED DEEP INKY-BLACK FERROFLUID ---
  const ferroUniforms = {
    uCenter: { value: HERO_CENTER.clone() },
    uTime: { value: 0 },
    uFlux: { value: 0.55 },
    uMagnetWorld: { value: HERO_CENTER.clone() },
    uMagnetStrength: { value: 0.0 },
    uAlpha: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.2 },
  };
  const ferroMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.62, 0.62),
    new THREE.ShaderMaterial({
      vertexShader: FERRO_VS,
      fragmentShader: FERRO_FS,
      uniforms: ferroUniforms,
      transparent: true,
      side: THREE.FrontSide,
    })
  );
  ferroMesh.position.copy(HERO_CENTER);
  ferroMesh.visible = false;
  ferroMesh.userData = { kind: 'hero', demo: 1 };
  group.add(ferroMesh);

  // --- 3. DUAL-PASS REFRACTIVE CRYSTAL PRISM ---
  const prismGeo = createHexCrystalGeometry(0.115, 0.36);
  const prismUniforms = {
    uRefractTex: { value: refractTex },
    uResolution: { value: initialResolution.clone() },
    uDispersion: { value: 0.50 },
    uAlpha: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
  };
  const prismBackMat = new THREE.ShaderMaterial({
    vertexShader: PRISM_VS,
    fragmentShader: PRISM_FS,
    uniforms: prismUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    glslVersion: THREE.GLSL3,
  });
  const prismFrontMat = new THREE.ShaderMaterial({
    vertexShader: PRISM_VS,
    fragmentShader: PRISM_FS,
    uniforms: prismUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    glslVersion: THREE.GLSL3,
  });
  const prismGroup = new THREE.Group();
  prismGroup.position.copy(HERO_CENTER);
  prismGroup.visible = false;
  const prismBack = new THREE.Mesh(prismGeo, prismBackMat);
  const prismFront = new THREE.Mesh(prismGeo, prismFrontMat);
  prismBack.renderOrder = 6;
  prismFront.renderOrder = 7;
  prismFront.userData = { kind: 'hero', demo: 2 };
  prismGroup.add(prismBack, prismFront);
  group.add(prismGroup);

  // --- 4. V7 SANDALWOOD INCENSE + INTERACTIVE VOLUMETRIC CURL-NOISE SMOKE ---
  const incenseSystem = createIncenseDemo(textures);
  group.add(incenseSystem.group);

  // --- 5. V10 RESPONSIVE SHALLOW-WATER SLOSH & CALM LAMINAR CHANNEL ---
  const dummyWaveTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 0]), 1, 1);
  dummyWaveTex.needsUpdate = true;
  const waterUniforms = {
    uRefractTex: { value: refractTex },
    uWaveTex: { value: dummyWaveTex },
    uResolution: { value: initialResolution.clone() },
    uWaterPhase: { value: 0.0 },
    uWeirX: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uHasRefract: { value: 1.0 },
  };
  const waterGeo = new THREE.PlaneGeometry(1.03, 0.152, 96, 20);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(
    waterGeo,
    new THREE.ShaderMaterial({
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: false,
    })
  );
  waterMesh.position.set(0, DESK_Y - 0.015, WEIR_Z);
  waterMesh.renderOrder = 5;
  waterMesh.userData = { kind: 'water' };
  group.add(waterMesh);

  // Invisible hit-volume around HERO_CENTER for effortless touch-and-drag hero & smoke whorl manipulation!
  const heroHitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  heroHitMesh.position.copy(HERO_CENTER);
  heroHitMesh.userData = { kind: 'hero' };
  group.add(heroHitMesh);

  return {
    group,
    clothMesh,
    clothMat,
    clothUniforms,
    applyFabricFinish,
    ferroMesh,
    ferroUniforms,
    prismGroup,
    prismUniforms,
    incense: incenseSystem,
    waterMesh,
    waterUniforms,
    heroHitMesh,
  };
}

/**
 * V8 Hyperrealistic Continuous 3-Strand Silk Smoke Ribbon Shader:
 * Renders a razor-narrow glassy laminar filament rising straight off the ember tip before
 * breaking into delicate twisting ribbon loops, hairpin whorls, and wispy internal filaments
 * (ZERO blurry dot-cloud fan!).
 */
const RIBBON_SMOKE_VS = /* glsl */ `
precision highp float;
attribute vec2 aUv;
attribute float aAlpha;
attribute float aStrand;
attribute float aVort;

uniform float uGlobalAlpha;

varying vec2 vUv;
varying float vAlpha;
varying float vStrand;
varying float vVort;
varying vec3 vWorldPos;

void main() {
  vUv = aUv;
  vAlpha = aAlpha * uGlobalAlpha;
  vStrand = aStrand;
  vVort = aVort;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const RIBBON_SMOKE_FS = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uEmberStoke;

varying vec2 vUv;
varying float vAlpha;
varying float vStrand;
varying float vVort;
varying vec3 vWorldPos;

void main() {
  if (vAlpha < 0.003) discard;

  // vUv.x = 0..1 across ribbon width, vUv.y = 0..1 from glowing ember up into room air
  float u = vUv.x;
  float age = vUv.y;

  // Delicate silky cross-section: razor-crisp glassy core near ember -> gossamer striated threads aloft!
  float sinU = sin(clamp(u, 0.0, 1.0) * 3.14159265);
  float laminarCore = pow(sinU, 2.2);

  // Fine internal silk-filament striations that twist organically along the curling loops!
  float phase = age * 28.0 - uTime * 2.4 + vStrand * 2.1;
  float strand1 = 0.5 + 0.5 * sin(u * 12.5 + sin(phase * 0.6) * 2.1);
  float strand2 = 0.5 + 0.5 * cos(u * 21.0 - phase * 0.85 + sin(age * 16.0) * 1.4);
  float silkFilaments = mix(1.0, 0.42 + 0.58 * pow(strand1 * 0.65 + strand2 * 0.35, 1.35), smoothstep(0.14, 0.48, age));

  // Subtle folded-ribbon Fresnel edge brilliance (real incense smoke looks brightest along folded ribbon creases!)
  float creaseEdge = pow(1.0 - abs(u * 2.0 - 1.0), 0.75) * (0.45 + 0.55 * pow(sin(u * 6.28318 + phase * 0.35), 2.0));
  float density = mix(laminarCore * 1.15, (laminarCore * 0.65 + creaseEdge * 0.55) * silkFilaments, smoothstep(0.15, 0.45, age));

  // Authentic Rayleigh-scattered incense smoke color:
  // Cool luminous sapphire-blue-silver laminar thread near the ember -> warm silver-white wisps aloft!
  vec3 coolThread = vec3(0.60, 0.76, 0.96);
  vec3 warmWisp = vec3(0.90, 0.87, 0.84);
  vec3 baseCol = mix(coolThread, warmWisp, smoothstep(0.08, 0.48, age));

  // Lit by panoramic Tokyo window (-Z), warm architect desk lamp (-X), and glowing ember bounce right at the base!
  vec3 winCol = mix(vec3(0.36, 0.48, 0.72), vec3(1.22, 1.24, 1.28), uDayFactor);
  winCol = mix(winCol, vec3(1.18, 0.74, 0.46), uTwilight * 0.65);
  vec3 lampCol = vec3(1.08, 0.78, 0.48) * mix(0.95, 0.30, uDayFactor);
  vec3 emberBounce = vec3(1.8, 0.58, 0.14) * exp(-age * 24.0) * (0.45 + 1.25 * uEmberStoke);

  float vortHighlight = 1.0 + clamp(vVort * 0.28, 0.0, 0.45);
  vec3 col = baseCol * (winCol * 0.54 + lampCol * 0.46 + vec3(0.18, 0.22, 0.28)) * vortHighlight + emberBounce;

  float alpha = clamp(density * vAlpha, 0.0, 0.88);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

function createIncenseDemo(textures) {
  const group = new THREE.Group();
  group.name = 'demo-04-incense-smoke';
  group.visible = false;

  const basePos = new THREE.Vector3(0.0, DESK_Y + 0.002, DESK_Z - 0.05);

  // 1. Carved Honed Dark Basalt Kōro Incense Boat (tapered canoe-shaped ash trough!)
  const boatGeo = new THREE.BoxGeometry(0.29, 0.022, 0.068, 22, 4, 10);
  const bPos = boatGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    let x = bPos.getX(i);
    let y = bPos.getY(i);
    let z = bPos.getZ(i);
    const nx = x / 0.145;
    const nz = z / 0.034;
    const taper = Math.max(0.28, 1.0 - nx * nx * 0.58);
    z *= taper;
    const upturn = nx * nx * 0.011;
    const channel = y > 0 ? -(1.0 - Math.min(1, nz * nz)) * (1.0 - Math.min(1, nx * nx * 0.92)) * 0.011 : 0;
    y += upturn + channel;
    bPos.setXYZ(i, x, y, z);
  }
  boatGeo.computeVertexNormals();

  const basaltMat = new THREE.MeshPhysicalMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.granite.roughnessMap,
    color: 0x2a2e35,
    roughness: 0.52,
    metalness: 0.06,
    clearcoat: 0.12,
  });
  const boatMesh = new THREE.Mesh(boatGeo, basaltMat);
  boatMesh.position.set(basePos.x, basePos.y + 0.011, basePos.z);
  boatMesh.castShadow = true;
  boatMesh.receiveShadow = true;
  group.add(boatMesh);

  // Fine pale grey wood-ash bed resting inside the carved basalt trough
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.96, metalness: 0.0 });
  const ashBed = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.028), ashMat);
  ashBed.rotation.x = -Math.PI / 2;
  ashBed.position.set(basePos.x + 0.015, basePos.y + 0.014, basePos.z);
  group.add(ashBed);

  // Antique-bronze machined lotus stick holder socket at the left end of the boat
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x9b7947,
    metalness: 0.88,
    roughness: 0.30,
  });
  const holderSocket = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.018, 20), bronzeMat);
  holderSocket.position.set(basePos.x - 0.104, basePos.y + 0.020, basePos.z);
  holderSocket.castShadow = true;
  group.add(holderSocket);

  // 2. Real-Time 15-Minute Burning Kyara Sandalwood Incense Stick + Growing Fragile Ash + Oxygen-Stoked Ember!
  const BURN_DURATION_SEC = 900.0; // Exact 15-minute burn cycle!
  const FULL_STICK_LEN = 0.195;
  const MIN_STUB_LEN = 0.018;

  const stickPivot = new THREE.Group();
  stickPivot.position.set(basePos.x - 0.104, basePos.y + 0.024, basePos.z);
  stickPivot.rotation.z = -Math.PI * 0.32;
  group.add(stickPivot);

  const stickMat = new THREE.MeshStandardMaterial({
    color: 0x4b3526,
    roughness: 0.92,
    metalness: 0.0,
  });
  // Unit-length cylinder scaled dynamically as the stick burns down over 15 minutes!
  const stickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0017, 0.0021, 1.0, 10), stickMat);
  stickMesh.castShadow = true;
  stickPivot.add(stickMesh);

  // Glowing HDR orange-white ember tip (flares incandescent when blown on / stoked!)
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.85, 0.15) });
  const emberMesh = new THREE.Mesh(new THREE.ConeGeometry(0.0020, 0.0068, 10), emberMat);
  stickPivot.add(emberMesh);

  // Fragile growing grey-white burned ash tip overhanging the glowing coal, snapping off periodically!
  const ashTipMat = new THREE.MeshStandardMaterial({ color: 0xbcbec2, roughness: 0.98 });
  const ashTipMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0016, 1.0, 8), ashTipMat);
  ashTipMesh.rotation.z = 0.18; // Slight delicate gravity droop on hanging burned ash!
  stickPivot.add(ashTipMesh);

  // Warm localized ember PointLight (surges brightly onto the tray & ash when stoked with oxygen!)
  const emberLight = new THREE.PointLight(0xff681a, 0.0, 0.72, 2.0);
  stickPivot.add(emberLight);

  // Fallen ash flakes pool resting in the basalt kōro ash trough (real ash drops as the stick burns!)
  const MAX_ASH_FLAKES = 18;
  const ashFlakes = [];
  const flakeGeo = new THREE.CylinderGeometry(0.0014, 0.0015, 0.014, 6);
  flakeGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < MAX_ASH_FLAKES; i++) {
    const m = new THREE.Mesh(flakeGeo, ashTipMat);
    m.visible = false;
    group.add(m);
    ashFlakes.push({ mesh: m, vy: 0, falling: false });
  }
  let nextFlakeIdx = 0;

  let burnProgress = 0.0; // 0.0 (fresh 15:00 stick) -> 1.0 (burned down to stub & extinguished!)
  let isLit = true;
  let emberStoke = 0.0;   // 0..1 oxygen flare when user blows/swipes near ember tip!
  let ashHangLen = 0.006; // Grows as stick burns; breaks off into tray at ~0.022m!
  const emberWorld = new THREE.Vector3();

  function syncStickGeometry() {
    const curLen = MIN_STUB_LEN + (FULL_STICK_LEN - MIN_STUB_LEN) * Math.max(0, 1.0 - burnProgress);
    stickMesh.scale.set(1, curLen, 1);
    stickMesh.position.y = curLen * 0.5;
    emberMesh.position.y = curLen + 0.003;
    emberLight.position.set(0, curLen + 0.008, 0);
    ashTipMesh.scale.set(1, Math.max(0.001, ashHangLen), 1);
    ashTipMesh.position.set(ashHangLen * 0.10, curLen + 0.004 + ashHangLen * 0.45, 0);
    ashTipMesh.visible = ashHangLen > 0.002;
    stickPivot.updateMatrixWorld(true);
    emberMesh.getWorldPosition(emberWorld);
  }
  syncStickGeometry();

  // 3. CONTINUOUS 3-STRAND SILK SMOKE RIBBON FLUID (Razor-Narrow Laminar Line -> Curling Whorls & Loops!)
  const NUM_STRANDS = 3;
  const NODES = 128;
  const SUB_DT = 0.026; // Spine emit cadence (~38 nodes/sec -> smooth continuous curls!)
  let emitAccum = 0.0;

  // Each strand is an advected chain of NODES 3D spine vertices!
  const strands = Array.from({ length: NUM_STRANDS }, (_, sIdx) => ({
    sIdx,
    phase: sIdx * 2.0944,
    nodes: Array.from({ length: NODES }, () => ({
      pos: emberWorld.clone(),
      vel: new THREE.Vector3(0, 0.13, 0),
      emitAlpha: 0.0,
      vort: 0.0,
      seed: Math.random() * 100,
    })),
  }));

  // Build indexed triangle-strip BufferGeometry covering all 3 continuous camera-facing silk ribbons!
  const totalVerts = NUM_STRANDS * NODES * 2;
  const totalTris = NUM_STRANDS * (NODES - 1) * 2;
  const rPositions = new Float32Array(totalVerts * 3);
  const rUvs = new Float32Array(totalVerts * 2);
  const rAlphas = new Float32Array(totalVerts);
  const rStrands = new Float32Array(totalVerts);
  const rVorts = new Float32Array(totalVerts);
  const rIndices = new Uint16Array(totalTris * 3);

  let idxPtr = 0;
  for (let s = 0; s < NUM_STRANDS; s++) {
    const baseV = s * NODES * 2;
    for (let j = 0; j < NODES; j++) {
      const v0 = baseV + j * 2;
      const v1 = v0 + 1;
      const vAge = j / (NODES - 1);
      rUvs[v0 * 2 + 0] = 0.0;
      rUvs[v0 * 2 + 1] = vAge;
      rUvs[v1 * 2 + 0] = 1.0;
      rUvs[v1 * 2 + 1] = vAge;
      rStrands[v0] = s;
      rStrands[v1] = s;
      if (j < NODES - 1) {
        const n0 = v0 + 2;
        const n1 = v0 + 3;
        rIndices[idxPtr++] = v0;
        rIndices[idxPtr++] = v1;
        rIndices[idxPtr++] = n1;
        rIndices[idxPtr++] = v0;
        rIndices[idxPtr++] = n1;
        rIndices[idxPtr++] = n0;
      }
    }
  }

  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.BufferAttribute(rPositions, 3));
  ribbonGeo.setAttribute('aUv', new THREE.BufferAttribute(rUvs, 2));
  ribbonGeo.setAttribute('aAlpha', new THREE.BufferAttribute(rAlphas, 1));
  ribbonGeo.setAttribute('aStrand', new THREE.BufferAttribute(rStrands, 1));
  ribbonGeo.setAttribute('aVort', new THREE.BufferAttribute(rVorts, 1));
  ribbonGeo.setIndex(new THREE.BufferAttribute(rIndices, 1));

  const smokeUniforms = {
    uTime: { value: 0 },
    uGlobalAlpha: { value: 0 },
    uDayFactor: { value: 0 },
    uTwilight: { value: 0 },
    uEmberStoke: { value: 0 },
  };
  const ribbonMat = new THREE.ShaderMaterial({
    vertexShader: RIBBON_SMOKE_VS,
    fragmentShader: RIBBON_SMOKE_FS,
    uniforms: smokeUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 9;
  group.add(ribbonMesh);

  // Persistent interactive 3D vortex ring pool for user swipes & blowing!
  const MAX_VORTICES = 14;
  const vortices = [];
  let swipeCooldown = 0;

  function relight() {
    burnProgress = 0.0;
    isLit = true;
    emberStoke = 0.65; // Freshly lit orange glow!
    ashHangLen = 0.005;
    ashFlakes.forEach((f) => { f.mesh.visible = false; f.falling = false; });
    syncStickGeometry();
    for (const st of strands) {
      for (const nd of st.nodes) {
        nd.pos.copy(emberWorld);
        nd.vel.set(0, 0.13, 0);
        nd.emitAlpha = 0.0;
        nd.vort = 0.0;
      }
    }
  }

  function injectSwipe(worldPos, deltaVec, viewDir) {
    // If burned out, tapping/swiping near the holder relights a fresh 15-minute stick!
    if (!isLit) {
      relight();
      return;
    }
    const speed = deltaVec.length();
    if (speed < 0.002) return;

    // BLOWING / SWIPING NEAR THE EMBER TIP: feeds oxygen -> coal flares incandescent & burns faster!
    const distToEmber = worldPos.distanceTo(emberWorld);
    if (distToEmber < 0.16) {
      const prox = 1.0 - distToEmber / 0.16;
      emberStoke = Math.min(1.0, emberStoke + (0.14 + speed * 7.5) * (0.45 + 0.55 * prox));
    }

    const dir = deltaVec.clone().normalize();
    const axis = new THREE.Vector3().crossVectors(dir, viewDir).normalize();
    if (axis.lengthSq() < 0.01) axis.set(0, 0, 1);

    if (swipeCooldown <= 0) {
      swipeCooldown = 0.042;
      const offset = axis.clone().multiplyScalar(0.026);
      for (const sign of [1, -1]) {
        vortices.push({
          pos: worldPos.clone().addScaledVector(offset, sign),
          axis: viewDir.clone().multiplyScalar(sign),
          dir: dir.clone(),
          strength: Math.min(2.8, 0.85 + speed * 16.0),
          radius: 0.115,
          life: 0,
          maxLife: 2.8 + Math.random() * 0.8,
        });
        if (vortices.length > MAX_VORTICES) vortices.shift();
      }
    }
  }

  // Reusable scratch vectors (zero per-frame GC!)
  const tmpDiff = new THREE.Vector3();
  const tmpSwirl = new THREE.Vector3();
  const tmpTang = new THREE.Vector3();
  const tmpToCam = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();

  function stepRibbons(dt, time, airflowParam) {
    // 1. Advance 15-minute live burn-down (accelerated up to 6.5x when blown on / stoked!)
    emberStoke = Math.max(0, emberStoke - dt * 0.42);
    if (isLit) {
      const burnMul = 1.0 + airflowParam * 0.75 + emberStoke * 5.8;
      const prevBurn = burnProgress;
      burnProgress = Math.min(1.0, burnProgress + (dt / BURN_DURATION_SEC) * burnMul);
      const dLen = (burnProgress - prevBurn) * (FULL_STICK_LEN - MIN_STUB_LEN);
      ashHangLen += dLen * 0.92;
      // Fragile ash tip breaks off when heavy (~2.2cm) or shaken by strong blow!
      if (ashHangLen >= (emberStoke > 0.65 ? 0.015 : 0.022)) {
        const fl = ashFlakes[nextFlakeIdx % MAX_ASH_FLAKES];
        nextFlakeIdx++;
        fl.mesh.position.copy(emberWorld).add(new THREE.Vector3((Math.random() - 0.5) * 0.008, -0.004, (Math.random() - 0.5) * 0.008));
        fl.mesh.rotation.set(0, Math.random() * Math.PI, (Math.random() - 0.5) * 0.3);
        fl.mesh.visible = true;
        fl.vy = 0;
        fl.falling = true;
        ashHangLen = 0.004;
      }
      if (burnProgress >= 1.0) {
        isLit = false;
        emberStoke = 0.0;
      }
    }
    syncStickGeometry();

    // Gravity fall for broken-off ash flakes into basalt kōro tray
    for (const fl of ashFlakes) {
      if (!fl.falling) continue;
      fl.vy -= 2.4 * dt;
      fl.mesh.position.y += fl.vy * dt;
      if (fl.mesh.position.y <= basePos.y + 0.016) {
        fl.mesh.position.y = basePos.y + 0.016;
        fl.falling = false;
      }
    }

    // 2. Advance interactive 3D vortex whorls
    for (let v = vortices.length - 1; v >= 0; v--) {
      const vt = vortices[v];
      vt.life += dt;
      vt.pos.y += dt * 0.095;
      vt.pos.x += dt * airflowParam * 0.085;
      vt.radius += dt * 0.022;
      if (vt.life >= vt.maxLife) vortices.splice(v, 1);
    }

    // 3. Emit fresh ribbon spine nodes right off the glowing ember tip at steady cadence
    emitAccum += dt;
    while (emitAccum >= SUB_DT) {
      emitAccum -= SUB_DT;
      for (const st of strands) {
        for (let j = NODES - 1; j >= 1; j--) {
          const dst = st.nodes[j];
          const src = st.nodes[j - 1];
          dst.pos.copy(src.pos);
          dst.vel.copy(src.vel);
          dst.emitAlpha = src.emitAlpha;
          dst.vort = src.vort;
        }
        const n0 = st.nodes[0];
        const jOff = st.sIdx === 0 ? 0.0 : 0.0009;
        n0.pos.set(
          emberWorld.x + Math.cos(time * 2.5 + st.phase) * jOff,
          emberWorld.y + 0.002,
          emberWorld.z + Math.sin(time * 2.5 + st.phase) * jOff
        );
        n0.vel.set(airflowParam * 0.018, 0.135 + emberStoke * 0.065, 0);
        n0.emitAlpha = isLit ? (st.sIdx === 0 ? 1.0 : 0.72) * (1.0 + emberStoke * 0.45) : 0.0;
        n0.vort = emberStoke * 0.55;
      }
    }

    // 4. Advect all ribbon spine nodes:
    //    - At 0 breeze: ultra-narrow straight laminar vertical filament up to ~20cm (age ~0.26)
    //    - Above inflection height: crisp curling 3D hairpin loops, helical eddies & figure-8 whorls!
    const laminarBreak = Math.max(0.08, 0.27 - airflowParam * 0.16 - emberStoke * 0.09);
    const draftX = airflowParam * 0.21;
    const draftZ = airflowParam * 0.032;

    for (const st of strands) {
      // Pin head strictly to live burning tip
      st.nodes[0].pos.set(emberWorld.x, emberWorld.y + 0.002, emberWorld.z);

      for (let j = 1; j < NODES; j++) {
        const nd = st.nodes[j];
        const age = j / (NODES - 1);

        // Smooth transition from pure laminar silk thread (0) -> curling looping whorls (1)!
        const breakT = Math.max(0, Math.min(1, (age - laminarBreak) / 0.26));
        const loopAmt = breakT * breakT * (3.0 - 2.0 * breakT);

        // Coherent helical loop & Kelvin-Helmholtz hairpin curl velocity field (creates actual LOOPS, not a wide fan!)
        const loopPhase = age * 14.5 - time * 1.95 + st.phase * 0.65;
        const whorlPhase = age * 26.0 - time * 3.10 - st.phase;
        // Thin sinusoidal sway in laminar zone (< 2mm), blooming into crisp curling loops above inflection!
        const lamSwayX = Math.sin(time * 1.35 - age * 6.5) * 0.0045 * (1.0 - loopAmt);
        const lamSwayZ = Math.cos(time * 1.10 - age * 5.8) * 0.0035 * (1.0 - loopAmt);

        const curlRadiusVel = (0.072 + 0.055 * airflowParam + 0.045 * emberStoke) * loopAmt;
        const loopVx = Math.cos(loopPhase) * curlRadiusVel + Math.sin(whorlPhase) * curlRadiusVel * 0.48;
        const loopVz = Math.sin(loopPhase * 1.12 + 0.7) * curlRadiusVel * 0.85 + Math.cos(whorlPhase * 0.9) * curlRadiusVel * 0.42;
        // Local vertical roll-up eddy creates genuine upward-and-over hairpin smoke loops!
        const loopVy = Math.sin(loopPhase * 1.45) * 0.048 * loopAmt;

        const targetVx = lamSwayX + draftX * (0.12 + 1.15 * loopAmt) + loopVx;
        const targetVy = (0.135 - 0.058 * age) + loopVy;
        const targetVz = lamSwayZ + draftZ * (0.12 + 1.0 * loopAmt) + loopVz;

        const blend = Math.min(1, dt * 5.2);
        nd.vel.x += (targetVx - nd.vel.x) * blend;
        nd.vel.y += (targetVy - nd.vel.y) * blend;
        nd.vel.z += (targetVz - nd.vel.z) * blend;

        // Apply interactive user-swiped 3D vortex rings to bend & coil the continuous silk ribbons!
        let vMag = 0;
        for (let v = 0; v < vortices.length; v++) {
          const vt = vortices[v];
          const fade = 1.0 - vt.life / vt.maxLife;
          tmpDiff.subVectors(nd.pos, vt.pos);
          const d2 = tmpDiff.lengthSq();
          const r2 = vt.radius * vt.radius;
          if (d2 < r2 * 4.5) {
            const w = Math.exp(-d2 / (r2 * 0.65)) * fade * vt.strength;
            tmpSwirl.crossVectors(vt.axis, tmpDiff);
            nd.vel.x += (tmpSwirl.x * 4.2 + vt.dir.x * 0.28) * w * dt * 8.5;
            nd.vel.y += (tmpSwirl.y * 4.2 + vt.dir.y * 0.28) * w * dt * 8.5;
            nd.vel.z += (tmpSwirl.z * 4.2 + vt.dir.z * 0.28) * w * dt * 8.5;
            vMag += w;
          }
        }
        nd.vort += (vMag - nd.vort) * Math.min(1, dt * 6.0);

        nd.pos.x += nd.vel.x * dt;
        nd.pos.y += nd.vel.y * dt;
        nd.pos.z += nd.vel.z * dt;
      }
    }
  }

  // Pre-warm the silk ribbon at startup so Demo 04 immediately opens with a graceful rising filament & curls!
  for (let w = 0; w < 90; w++) {
    stepRibbons(0.032, w * 0.032, 0.06);
  }
  burnProgress = 0.0;
  ashHangLen = 0.006;
  syncStickGeometry();

  function update(dt, time, presence, airflowParam, dayFactor, twilight, cameraPos) {
    group.visible = presence > 0.015;
    if (!group.visible) {
      emberLight.intensity = 0;
      return;
    }

    swipeCooldown = Math.max(0, swipeCooldown - dt);
    stepRibbons(dt, time, airflowParam);

    // Update glowing coal appearance: warm smolder at rest -> incandescent bright orange-white when blown on -> cold charcoal when burned out!
    if (isLit) {
      const pulse = 0.82 + 0.18 * Math.sin(time * 3.4) * Math.cos(time * 2.1) + airflowParam * 0.25 + emberStoke * 1.45;
      emberMat.color.setRGB(
        3.2 * pulse + emberStoke * 3.2,
        0.72 * pulse + emberStoke * 1.45,
        0.12 * pulse + emberStoke * 0.35
      );
      emberLight.intensity = (0.20 + emberStoke * 0.65) * pulse * presence;
    } else {
      emberMat.color.setRGB(0.14, 0.14, 0.15);
      emberLight.intensity = 0.0;
    }

    smokeUniforms.uTime.value = time;
    smokeUniforms.uGlobalAlpha.value = presence;
    smokeUniforms.uDayFactor.value = dayFactor;
    smokeUniforms.uTwilight.value = twilight;
    smokeUniforms.uEmberStoke.value = emberStoke;

    // Build camera-facing continuous ribbon triangle strip vertices for all 3 interwoven strands!
    const camP = cameraPos || new THREE.Vector3(0.08, 0.94, 1.28);
    const laminarBreak = Math.max(0.08, 0.27 - airflowParam * 0.16 - emberStoke * 0.09);

    for (let s = 0; s < NUM_STRANDS; s++) {
      const st = strands[s];
      const baseV = s * NODES * 2;
      for (let j = 0; j < NODES; j++) {
        const nd = st.nodes[j];
        const age = j / (NODES - 1);
        const prev = st.nodes[Math.max(0, j - 1)].pos;
        const next = st.nodes[Math.min(NODES - 1, j + 1)].pos;
        tmpTang.subVectors(next, prev);
        if (tmpTang.lengthSq() < 1e-8) tmpTang.set(0, 1, 0);
        else tmpTang.normalize();

        tmpToCam.subVectors(camP, nd.pos).normalize();
        tmpSide.crossVectors(tmpTang, tmpToCam);
        if (tmpSide.lengthSq() < 1e-6) tmpSide.set(1, 0, 0);
        else tmpSide.normalize();

        // Width profile: razor-thin 2.2mm-4.4mm laminar line -> delicate 6mm-22mm curling silk ribbon (NO wide fan!)
        const breakT = Math.max(0, Math.min(1, (age - laminarBreak) / 0.30));
        const strandW = s === 0 ? 1.0 : 0.76;
        const pinch = 0.72 + 0.28 * Math.sin(age * 22.0 - time * 2.2 + st.phase);
        const halfW = (0.0018 + 0.0022 * (1.0 - breakT) * age * 3.0 + Math.pow(breakT, 1.15) * 0.0175) * strandW * pinch;

        const v0 = baseV + j * 2;
        const v1 = v0 + 1;
        rPositions[v0 * 3 + 0] = nd.pos.x - tmpSide.x * halfW;
        rPositions[v0 * 3 + 1] = nd.pos.y - tmpSide.y * halfW;
        rPositions[v0 * 3 + 2] = nd.pos.z - tmpSide.z * halfW;
        rPositions[v1 * 3 + 0] = nd.pos.x + tmpSide.x * halfW;
        rPositions[v1 * 3 + 1] = nd.pos.y + tmpSide.y * halfW;
        rPositions[v1 * 3 + 2] = nd.pos.z + tmpSide.z * halfW;

        // Smooth fade-in right off ember tip & graceful upper-loop dissipation!
        const fadeIn = Math.min(1.0, age / 0.025);
        const fadeOut = Math.pow(Math.max(0, 1.0 - age), 1.45);
        const laminarOpacity = 0.62 - breakT * 0.28;
        const aVal = nd.emitAlpha * fadeIn * fadeOut * laminarOpacity;
        rAlphas[v0] = aVal;
        rAlphas[v1] = aVal;
        rVorts[v0] = nd.vort;
        rVorts[v1] = nd.vort;
      }
    }

    ribbonGeo.attributes.position.needsUpdate = true;
    ribbonGeo.attributes.aAlpha.needsUpdate = true;
    ribbonGeo.attributes.aVort.needsUpdate = true;
  }

  return {
    group,
    emberWorld,
    injectSwipe,
    relight,
    getStatus: () => ({
      remainingSec: Math.max(0, (1.0 - burnProgress) * BURN_DURATION_SEC),
      isLit,
      emberStoke,
    }),
    update,
  };
}

function createHexCrystalGeometry(radius, height) {
  // Double-terminated hexagonal quartz crystal prism with crisp flat facets
  const halfBody = height * 0.28;
  const tipY = height * 0.50;
  const positions = [];
  const pushTri = (a, b, c) => positions.push(...a, ...b, ...c);

  const topTip = [0, tipY, 0];
  const botTip = [0, -tipY, 0];
  const ringTop = [];
  const ringBot = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ringTop.push([Math.cos(a) * radius, halfBody, Math.sin(a) * radius]);
    ringBot.push([Math.cos(a) * radius, -halfBody, Math.sin(a) * radius]);
  }
  for (let i = 0; i < 6; i++) {
    const n = (i + 1) % 6;
    pushTri(topTip, ringTop[n], ringTop[i]);
    pushTri(ringTop[i], ringTop[n], ringBot[n]);
    pushTri(ringTop[i], ringBot[n], ringBot[i]);
    pushTri(botTip, ringBot[i], ringBot[n]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}
