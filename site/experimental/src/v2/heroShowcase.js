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
  p.y += sin(uv.x * 7.5 + uTime * 1.05) * cos(uv.y * 6.5 - uTime * 0.85) * 0.004;
  if (uDragStrength > 0.001) {
    vec3 toC = p - uDragWorld;
    float d = length(toC);
    float pull = exp(-d * d * 28.0) * uDragStrength;
    p += uDragDelta * pull * 0.85;
    p.y += pull * 0.025 * sin(d * 18.0 - uTime * 5.0);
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

// Calm, Slow Laminar Water Channel Shader (TIME-INTEGRATED uWaterPhase — ZERO speed jump on slider drag!)
const WATER_VS = /* glsl */ `
uniform float uWaterPhase;
uniform float uWeirX;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Subtle calm ripples around the weir stone (time-integrated phase!)
  float dWeir = abs(wp.x - uWeirX);
  float ripple = sin(dWeir * 42.0 - uWaterPhase * 12.0) * exp(-dWeir * 6.5) * 0.0018;
  float laminar = sin(wp.x * 16.0 - uWaterPhase * 5.0 + wp.z * 14.0) * 0.0009;
  wp.y += ripple + laminar;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec2 vUv;

uniform sampler2D uRefractTex;
uniform vec2 uResolution;
uniform float uWaterPhase;
uniform float uWeirX;
uniform float uDayFactor;

float caustics(vec2 p, float ph) {
  vec2 q1 = p * 18.0 + vec2(-ph * 2.2, ph * 0.4);
  vec2 q2 = mat2(0.82, -0.57, 0.57, 0.82) * p * 24.0 + vec2(ph * 1.6, -ph * 0.5);
  float w1 = abs(sin(q1.x + sin(q1.y * 1.15 + ph)) + cos(q1.y + sin(q1.x * 0.9 - ph)));
  float w2 = abs(sin(q2.x - cos(q2.y * 1.1 - ph)) + cos(q2.y + sin(q2.x * 1.05 + ph)));
  return clamp((pow(clamp(1.0 - w1 * 0.62, 0.0, 1.0), 4.2) + pow(clamp(1.0 - w2 * 0.62, 0.0, 1.0), 4.2) * 0.8) * 0.65, 0.0, 1.0);
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  // Slow, calm surface micro-ripples using time-integrated uWaterPhase!
  vec2 p = vWorldPos.xz;
  float r1 = sin(p.x * 26.0 - uWaterPhase * 4.5 + p.y * 18.0);
  float r2 = cos(p.x * 40.0 - uWaterPhase * 6.2 - p.y * 32.0);
  vec3 N = normalize(vec3((r1 * 0.028 + r2 * 0.016), 1.0, (r2 * 0.025 - r1 * 0.018)));

  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec3 bed = texture2D(uRefractTex, clamp(screenUv + N.xz * 0.010, 0.002, 0.998)).rgb;
  bed *= vec3(0.64, 0.72, 0.80);

  // Delicate underwater optical caustics (slow, gentle shimmer)
  float c = caustics(p, uWaterPhase);
  vec3 cCol = mix(vec3(0.45, 0.62, 0.82), vec3(0.92, 0.95, 1.0), uDayFactor);
  bed += cCol * c * (0.09 + 0.12 * uDayFactor);

  // Crisp mirror Fresnel reflection of office window + warm lamp + bright hallway glass
  float NdotV = max(dot(N, V), 0.001);
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = mix(vec3(0.02, 0.025, 0.036), vec3(0.32, 0.38, 0.48), uDayFactor);
  refl += vec3(0.75, 0.88, 1.05) * smoothstep(0.35, 0.85, R.x) * 0.45;
  refl += vec3(1.0, 0.70, 0.38) * pow(max(dot(N, normalize(V + normalize(vec3(-1.1, 1.45, 0.85) - vWorldPos))), 0.0), 220.0) * mix(1.1, 0.3, uDayFactor);

  float dWeir = length((p - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) * vec2(1.0, 1.15));
  float meniscus = smoothstep(0.072, 0.056, dWeir) * smoothstep(0.042, 0.056, dWeir) * 0.22;

  vec3 col = mix(bed, refl, clamp(F * 1.1 + 0.04, 0.0, 0.76)) + vec3(0.55, 0.74, 0.92) * meniscus;
  float edgeFade = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x) *
                   smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);
  gl_FragColor = vec4(col, 0.92 * edgeFade);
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
    uScale: { value: 0.31 },
    uOffset: { value: new THREE.Vector3(0, DESK_Y - 0.145, DESK_Z - 0.05) },
    uDragWorld: { value: new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05) },
    uDragDelta: { value: new THREE.Vector3(0, 0, 0) },
    uDragStrength: { value: 0 },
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
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.hemp.roughnessMap,
    color: new THREE.Color(0x8e7255),
    roughness: 0.90,
    metalness: 0.0,
    sheen: 0.72,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xbfa688),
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
        varying vec2 vClothRawUv;
        varying vec3 vClothWorldPos;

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
          p.y += sin(uvc.x * 7.5 + uTime * 1.05) * cos(uvc.y * 6.5 - uTime * 0.85) * 0.004;
          if (uDragStrength > 0.001) {
            vec3 toC = p - uDragWorld;
            float d = length(toC);
            float pull = exp(-d * d * 28.0) * uDragStrength;
            p += uDragDelta * pull * 0.85;
            p.y += pull * 0.025 * sin(d * 18.0 - uTime * 5.0);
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
        vec3 objectNormal = normalize(cross(cPU - cPD, cPR - cPL) + vec3(0.0, 1e-5, 0.0));`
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
        varying vec3 vClothWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Natural botanical slub variegation + subtle selvedge hem darkening
        float macroSlub = 0.5 + 0.5 * sin(vClothRawUv.x * 13.0 + sin(vClothRawUv.y * 9.0) * 1.4) * cos(vClothRawUv.y * 11.0 - vClothRawUv.x * 5.0);
        diffuseColor.rgb *= mix(0.76, 1.24, macroSlub);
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

  // --- 5. CALM TIME-INTEGRATED SLOW WATER CHANNEL ---
  const waterUniforms = {
    uRefractTex: { value: refractTex },
    uResolution: { value: initialResolution.clone() },
    uWaterPhase: { value: 0.0 },
    uWeirX: { value: 0.0 },
    uDayFactor: { value: 0.0 },
  };
  const waterGeo = new THREE.PlaneGeometry(1.03, 0.152, 64, 12);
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
 * Procedural wispy multi-lobe curl smoke puff sprite texture (128x128) for silky volumetric ribbons!
 */
function createSmokePuffTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(128, 128);
  const d = img.data;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const nx = (x - 63.5) / 63.5;
      const ny = (y - 63.5) / 63.5;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      // Organic twisted curl-wisp lobes (avoid uniform circular dots!)
      const swirl =
        0.52 +
        0.24 * Math.sin(ang * 2.0 + r * 4.2) +
        0.16 * Math.cos(ang * 3.0 - r * 5.8 + 0.9) +
        0.10 * Math.sin(nx * 7.5 + ny * 6.2);
      const falloff = Math.max(0, 1.0 - r * r);
      const softEdge = Math.pow(falloff, 1.75) * Math.max(0, Math.min(1, swirl));
      // Subtle translucent wispy filament rim
      const filament = Math.exp(-Math.pow((r - 0.42) / 0.16, 2)) * (0.45 + 0.55 * Math.sin(ang * 2.0 + 1.2)) * 0.28;
      const alpha = Math.max(0, Math.min(1, softEdge * 0.92 + filament));
      const idx = (y * 128 + x) * 4;
      d[idx] = 242;
      d[idx + 1] = 246;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SMOKE_VS = /* glsl */ `
precision highp float;
attribute float aSize;
attribute float aAlpha;
attribute float aRot;
attribute float aAge;
attribute float aVort;

uniform float uPixelRatio;
uniform float uGlobalAlpha;

varying float vAlpha;
varying float vRot;
varying float vAge;
varying float vVort;
varying vec3 vWorldPos;

void main() {
  vAlpha = aAlpha * uGlobalAlpha;
  vRot = aRot;
  vAge = aAge;
  vVort = aVort;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((aSize * uPixelRatio * 420.0) / max(-mv.z, 0.18), 2.0, 240.0);
}
`;

const SMOKE_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSmokeTex;
uniform float uDayFactor;
uniform float uTwilight;

varying float vAlpha;
varying float vRot;
varying float vAge;
varying float vVort;
varying vec3 vWorldPos;

void main() {
  if (vAlpha < 0.004) discard;
  vec2 uv = gl_PointCoord - vec2(0.5);
  float c = cos(vRot);
  float s = sin(vRot);
  vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + vec2(0.5);
  vec4 tex = texture2D(uSmokeTex, ruv);
  float a = tex.a * vAlpha;
  if (a < 0.004) discard;

  // Rayleigh-inspired smoke scattering: cool blue-silver wispy laminar filament near ember,
  // warming softly under desk lamp (-X) & backlit crisp white-blue from Tokyo window (-Z)!
  vec3 coolFil = vec3(0.62, 0.74, 0.88);
  vec3 warmWisp = vec3(0.92, 0.86, 0.80);
  vec3 baseCol = mix(coolFil, warmWisp, smoothstep(0.08, 0.52, vAge));

  // Directional soft lighting from panoramic window (-Z), warm architect lamp (-X), and hallway (+X)
  vec3 winTint = mix(vec3(0.32, 0.44, 0.66), vec3(1.18, 1.20, 1.24), uDayFactor);
  winTint = mix(winTint, vec3(1.15, 0.72, 0.46), uTwilight * 0.65);
  vec3 lampTint = vec3(1.05, 0.76, 0.48) * mix(0.92, 0.28, uDayFactor);
  vec3 hallTint = vec3(0.66, 0.78, 0.94) * 0.38;

  // Subtle internal puff shading gradient (brighter on lamp/window rim, smoky core)
  float rim = clamp(0.62 + uv.x * -0.45 + uv.y * -0.35, 0.25, 1.15);
  // Extra crisp highlight when user swirls a high-vorticity whorl!
  float vortGlow = 1.0 + clamp(vVort * 0.32, 0.0, 0.45);
  vec3 col = baseCol * (winTint * 0.56 + lampTint * 0.44 + hallTint) * rim * vortGlow;

  gl_FragColor = vec4(col, a);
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
    const nx = x / 0.145; // -1..1
    const nz = z / 0.034; // -1..1
    // Boat taper toward prow & stern + gentle upturned tips
    const taper = Math.max(0.28, 1.0 - nx * nx * 0.58);
    z *= taper;
    const upturn = nx * nx * 0.011;
    // Recessed concave ash channel on top face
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

  // 2. Slender Japanese Kyara Sandalwood Incense Stick + Ash Collar + Pulsing Blackbody Ember!
  const stickPivot = new THREE.Group();
  stickPivot.position.set(basePos.x - 0.104, basePos.y + 0.024, basePos.z);
  // Tilted 32 degrees upward toward center of dais so smoke rises dead-center above the hero!
  stickPivot.rotation.z = -Math.PI * 0.32;
  group.add(stickPivot);

  const stickLen = 0.195;
  const stickMat = new THREE.MeshStandardMaterial({
    color: 0x4b3526,
    roughness: 0.92,
    metalness: 0.0,
  });
  const stickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0017, 0.0021, stickLen, 10), stickMat);
  stickMesh.position.y = stickLen * 0.5;
  stickMesh.castShadow = true;
  stickPivot.add(stickMesh);

  // Delicate pale-grey burned ash crust just below the glowing ember tip
  const ashTipMat = new THREE.MeshStandardMaterial({ color: 0xb6b9be, roughness: 0.98 });
  const ashCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0018, 0.012, 10), ashTipMat);
  ashCollar.position.y = stickLen + 0.004;
  stickPivot.add(ashCollar);

  // Glowing HDR orange-crimson ember cone tip (triggers authentic AgX micro-halation!)
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.88, 0.16) });
  const emberMesh = new THREE.Mesh(new THREE.ConeGeometry(0.0020, 0.0065, 10), emberMat);
  emberMesh.position.y = stickLen + 0.012;
  stickPivot.add(emberMesh);

  // Warm localized ember PointLight casting subtle orange glow onto the ash bed & smoke base
  const emberLight = new THREE.PointLight(0xff6a1f, 0.0, 0.65, 2.0);
  emberLight.position.set(0, stickLen + 0.016, 0);
  stickPivot.add(emberLight);

  // 3. 260-Particle Volumetric Curl-Noise Smoke Plume + Real-Time Swipeable Vortex Whorl Pool!
  const PARTICLE_COUNT = 260;
  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pVel = new Float32Array(PARTICLE_COUNT * 3);
  const pAge = new Float32Array(PARTICLE_COUNT);
  const pLife = new Float32Array(PARTICLE_COUNT);
  const pSize = new Float32Array(PARTICLE_COUNT);
  const pAlpha = new Float32Array(PARTICLE_COUNT);
  const pRot = new Float32Array(PARTICLE_COUNT);
  const pRotVel = new Float32Array(PARTICLE_COUNT);
  const pSeed = new Float32Array(PARTICLE_COUNT);
  const pVort = new Float32Array(PARTICLE_COUNT);

  const emberWorld = new THREE.Vector3();
  const MAX_VORTICES = 14;
  const vortices = []; // { pos: Vector3, axis: Vector3, dir: Vector3, strength: number, radius: number, life: number, maxLife: number }

  function respawnParticle(i, preAge = 0) {
    emberMesh.getWorldPosition(emberWorld);
    pPos[i * 3 + 0] = emberWorld.x + (Math.random() - 0.5) * 0.0025;
    pPos[i * 3 + 1] = emberWorld.y + 0.003 + preAge * 0.34;
    pPos[i * 3 + 2] = emberWorld.z + (Math.random() - 0.5) * 0.0025;
    pVel[i * 3 + 0] = (Math.random() - 0.5) * 0.006;
    pVel[i * 3 + 1] = 0.085 + Math.random() * 0.025;
    pVel[i * 3 + 2] = (Math.random() - 0.5) * 0.006;
    pLife[i] = 3.8 + Math.random() * 2.0;
    pAge[i] = preAge;
    pSize[i] = 0.014;
    pAlpha[i] = 0.0;
    pRot[i] = Math.random() * Math.PI * 2;
    pRotVel[i] = (Math.random() - 0.5) * 0.65;
    pSeed[i] = Math.random() * 100.0;
    pVort[i] = 0.0;
  }

  // Initialize particles smoothly staggered along the plume
  stickPivot.updateMatrixWorld(true);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    respawnParticle(i, i / PARTICLE_COUNT);
  }

  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
  smokeGeo.setAttribute('aRot', new THREE.BufferAttribute(pRot, 1));
  smokeGeo.setAttribute('aAge', new THREE.BufferAttribute(pAge, 1));
  smokeGeo.setAttribute('aVort', new THREE.BufferAttribute(pVort, 1));

  const smokeUniforms = {
    uSmokeTex: { value: createSmokePuffTexture() },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
    uGlobalAlpha: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
  };

  const smokeMat = new THREE.ShaderMaterial({
    vertexShader: SMOKE_VS,
    fragmentShader: SMOKE_FS,
    uniforms: smokeUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  smokePoints.renderOrder = 9;
  group.add(smokePoints);

  const tmpVec = new THREE.Vector3();
  const tmpSwirl = new THREE.Vector3();
  let swipeCooldown = 0;

  /**
   * Called when user drags/swipes across the smoke plume — injects a persistent 3D vortex whorl!
   */
  function injectSwipe(worldPos, deltaVec, viewDir) {
    const speed = deltaVec.length();
    if (speed < 0.0025) return;
    const dir = deltaVec.clone().normalize();
    // Swirl axis perpendicular to swipe direction & camera view ray -> creates visible curling whorls!
    const axis = new THREE.Vector3().crossVectors(dir, viewDir).normalize();
    if (axis.lengthSq() < 0.01) axis.set(0, 0, 1);

    if (swipeCooldown <= 0) {
      swipeCooldown = 0.045;
      // Spawn twin counter-rotating edge eddies (just like waving a hand through incense smoke!)
      const offset = axis.clone().multiplyScalar(0.032);
      for (const sign of [1, -1]) {
        vortices.push({
          pos: worldPos.clone().addScaledVector(offset, sign),
          axis: viewDir.clone().multiplyScalar(sign),
          dir: dir.clone(),
          strength: Math.min(2.6, 0.75 + speed * 14.0),
          radius: 0.145,
          life: 0,
          maxLife: 2.6 + Math.random() * 0.9,
        });
        if (vortices.length > MAX_VORTICES) vortices.shift();
      }
    }
  }

  function update(dt, time, presence, airflowParam, dayFactor, twilight) {
    group.visible = presence > 0.015;
    if (!group.visible) {
      emberLight.intensity = 0;
      return;
    }

    swipeCooldown = Math.max(0, swipeCooldown - dt);

    // Organic pulsing glowing ember tip (brightens slightly with airflow oxygen!)
    const emberPulse = 0.78 + 0.22 * Math.sin(time * 3.1) * Math.cos(time * 1.9 + 0.7) + airflowParam * 0.35;
    emberMat.color.setRGB(3.4 * emberPulse, 0.82 * emberPulse, 0.14 * emberPulse);
    emberLight.intensity = 0.24 * emberPulse * presence;

    smokeUniforms.uGlobalAlpha.value = presence;
    smokeUniforms.uDayFactor.value = dayFactor;
    smokeUniforms.uTwilight.value = twilight;
    smokeUniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2.0);

    // Advance & decay user-created 3D vortex whorls (drifting upward with the thermal column!)
    for (let v = vortices.length - 1; v >= 0; v--) {
      const vt = vortices[v];
      vt.life += dt;
      vt.pos.y += dt * 0.055;
      vt.pos.x += dt * airflowParam * 0.055;
      vt.radius += dt * 0.025;
      if (vt.life >= vt.maxLife) {
        vortices.splice(v, 1);
      }
    }

    // Advect all 260 smoke cells through laminar thread -> curl-noise Kelvin-Helmholtz -> user vortices!
    emberMesh.getWorldPosition(emberWorld);
    const draftX = airflowParam * 0.16;
    const draftZ = airflowParam * 0.035;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      pAge[i] += dt / pLife[i];
      if (pAge[i] >= 1.0) {
        respawnParticle(i, 0);
      }

      const age = pAge[i];
      const seed = pSeed[i];
      let x = pPos[i * 3 + 0];
      let y = pPos[i * 3 + 1];
      let z = pPos[i * 3 + 2];

      // Laminar transition factor: tightly coherent silk thread for first 14% of rise, then curls open!
      const turb = Math.max(0, Math.min(1, (age - 0.11) / 0.36));
      const turbSq = turb * turb;

      // Divergence-free 3D trigonometric curl-noise field (Kelvin-Helmholtz smoke ribbons!)
      const freq = 5.4;
      const sx = x * freq + time * 0.55;
      const sy = y * freq - time * 0.85;
      const sz = z * freq + time * 0.42;
      const curlX = Math.cos(sy * 1.15 + sz * 0.7 + seed * 0.05) * 0.052 + Math.sin(sy * 2.6 - time * 1.4) * 0.024;
      const curlZ = Math.sin(sy * 1.25 - sx * 0.8 + seed * 0.04) * 0.048 + Math.cos(sy * 2.3 + time * 1.1) * 0.022;
      const curlY = Math.sin(sx * 1.4 + sz * 1.3) * 0.018;

      // Target ambient velocity: thermal buoyancy + horizontal airflow draft + curl-noise
      const targetVx = draftX * (0.18 + 1.05 * turb) + curlX * (0.15 + 1.65 * turbSq);
      const targetVy = (0.095 - 0.032 * age) + curlY * turb;
      const targetVz = draftZ * (0.2 + 0.9 * turb) + curlZ * (0.15 + 1.65 * turbSq);

      const damp = Math.min(1, dt * 3.8);
      pVel[i * 3 + 0] += (targetVx - pVel[i * 3 + 0]) * damp;
      pVel[i * 3 + 1] += (targetVy - pVel[i * 3 + 1]) * damp;
      pVel[i * 3 + 2] += (targetVz - pVel[i * 3 + 2]) * damp;

      // Accumulate user-swiped 3D vortex ring whorls & eddies!
      let vortMag = 0;
      for (let v = 0; v < vortices.length; v++) {
        const vt = vortices[v];
        const fade = 1.0 - vt.life / vt.maxLife;
        tmpVec.set(x - vt.pos.x, y - vt.pos.y, z - vt.pos.z);
        const distSq = tmpVec.lengthSq();
        const r2 = vt.radius * vt.radius;
        if (distSq < r2 * 4.0) {
          const w = Math.exp(-distSq / (r2 * 0.72)) * fade * vt.strength;
          // Tangential curl spin (cross(axis, offset)) creates unmistakable swirling whorls!
          tmpSwirl.crossVectors(vt.axis, tmpVec);
          pVel[i * 3 + 0] += (tmpSwirl.x * 3.6 + vt.dir.x * 0.22) * w * dt * 7.5;
          pVel[i * 3 + 1] += (tmpSwirl.y * 3.6 + vt.dir.y * 0.22) * w * dt * 7.5;
          pVel[i * 3 + 2] += (tmpSwirl.z * 3.6 + vt.dir.z * 0.22) * w * dt * 7.5;
          vortMag += w;
        }
      }

      x += pVel[i * 3 + 0] * dt;
      y += pVel[i * 3 + 1] * dt;
      z += pVel[i * 3 + 2] * dt;
      pPos[i * 3 + 0] = x;
      pPos[i * 3 + 1] = y;
      pPos[i * 3 + 2] = z;

      pVort[i] += (vortMag - pVort[i]) * Math.min(1, dt * 6.0);
      pRot[i] += (pRotVel[i] + pVort[i] * 2.4) * dt;

      // Silky filament growth: razor-fine 1.4cm thread off ember -> 22cm gossamer curls high up!
      pSize[i] = 0.013 + Math.pow(age, 1.32) * 0.215 + Math.min(0.06, pVort[i] * 0.025);

      // Smooth fade-in right above ember & graceful upper-room dissipation
      const fadeIn = Math.min(1, age / 0.055);
      const fadeOut = Math.pow(Math.max(0, 1.0 - age), 1.45);
      // Higher opacity in tight laminar core, airy translucent wisps aloft!
      const coreBoost = 0.42 * (1.0 - turb * 0.58);
      pAlpha[i] = fadeIn * fadeOut * coreBoost;
    }

    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.aSize.needsUpdate = true;
    smokeGeo.attributes.aAlpha.needsUpdate = true;
    smokeGeo.attributes.aRot.needsUpdate = true;
    smokeGeo.attributes.aAge.needsUpdate = true;
    smokeGeo.attributes.aVort.needsUpdate = true;
  }

  return {
    group,
    emberWorld,
    injectSwipe,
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
