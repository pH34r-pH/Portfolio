/**
 * GLSL 300 es Shaders — High-Rise Executive Zen Sanctuary (Linear HDR + Refraction + HD Camera Post).
 *
 * Lighting model:
 *  - Panoramic high-rise window daylight (cool white noon / golden-amber dawn & dusk / dark metropolis night)
 *  - Warm off-camera executive desk lamp (~3000K tungsten amber projecting from upper-left onto the desk)
 *  - Restrained electric-blue (#1496ff) accent seams & dais conduit
 *  - Physically grounded natural materials: variegated brown hemp, inky black ferrofluid,
 *    transparent refractive crystal prism, dark charcoal basalt, slow clear water.
 */

const COMMON_PBR = /* glsl */ `
const float PI = 3.14159265359;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

// Fast 2-octave value noise (3x faster than 4-octave FBM, crisp micro-detail)
float fbmFast(vec2 p) {
  float v = 0.62 * noise2(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.13 + vec2(11.7, 23.4);
  v += 0.38 * noise2(p);
  return v;
}

// Fine-scale dual-layer optical water caustics (delicate sunlit/lamplit filaments, 2x faster)
float causticsPattern(vec2 p, float t) {
  vec2 q1 = p * 9.5 + vec2(t * 0.22, t * 0.06);
  vec2 q2 = mat2(0.82, -0.57, 0.57, 0.82) * p * 12.8 - vec2(t * 0.16, -t * 0.09);
  float w1 = abs(sin(q1.x + sin(q1.y * 1.15 + t * 0.35)) + cos(q1.y + sin(q1.x * 0.9 - t * 0.28)));
  float w2 = abs(sin(q2.x - cos(q2.y * 1.1 - t * 0.31)) + cos(q2.y + sin(q2.x * 1.05 + t * 0.24)));
  float c1 = pow(clamp(1.0 - w1 * 0.62, 0.0, 1.0), 4.2);
  float c2 = pow(clamp(1.0 - w2 * 0.62, 0.0, 1.0), 4.2);
  return clamp((c1 + c2 * 0.85) * 0.72, 0.0, 1.0);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

float distributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-5);
}

float geometrySchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 1e-5);
}

/**
 * Physically grounded High-Rise Executive Office Environment IBL:
 * Reflects the panoramic city window (-Z), warm off-camera desk lamp (-X/+Y/+Z),
 * dark acoustic office ceiling (+Y), and restrained electric-blue dais accent.
 */
vec3 sampleOfficeEnv(vec3 R, float rough, float dayFactor, float twilight) {
  vec3 dir = normalize(R);
  float y = clamp(dir.y, -1.0, 1.0);

  // Dark interior executive office base (stays rich obsidian charcoal even in daylight!)
  vec3 ceiling = mix(vec3(0.011, 0.012, 0.015), vec3(0.055, 0.062, 0.075), dayFactor);
  vec3 floorBounce = mix(vec3(0.008, 0.008, 0.010), vec3(0.024, 0.026, 0.030), dayFactor);
  vec3 env = y > 0.0 ? mix(floorBounce, ceiling, pow(y, 0.55)) : floorBounce;

  // Panoramic window light pane in the -Z direction (daylight white / twilight gold / dark night city)
  float winMask = smoothstep(0.08, 0.64, -dir.z) * smoothstep(-0.18, 0.08, dir.y) * smoothstep(0.80, 0.30, dir.y);
  vec3 nightWin = vec3(0.018, 0.026, 0.044) + vec3(0.042, 0.028, 0.016) * smoothstep(0.08, -0.08, dir.y);
  vec3 twilightWin = mix(vec3(0.68, 0.34, 0.14), vec3(0.12, 0.22, 0.44), clamp(dir.y * 2.2, 0.0, 1.0));
  vec3 dayWin = mix(vec3(0.92, 0.95, 1.0), vec3(0.36, 0.56, 0.86), clamp(dir.y * 1.4, 0.0, 1.0)) * 1.35;
  vec3 winCol = mix(nightWin, dayWin, dayFactor);
  winCol = mix(winCol, twilightWin * 1.25, twilight * 0.75);
  env += winCol * winMask * (1.0 - rough * 0.58);

  // Warm off-camera executive desk lamp reflection (upper-left-front ~3000K tungsten)
  vec3 lampDir = normalize(vec3(-0.72, 0.56, 0.40));
  float lampDot = max(dot(dir, lampDir), 0.0);
  float lampSpec = pow(lampDot, mix(76.0, 7.0, rough));
  float lampPower = mix(2.3, 0.42, dayFactor);
  env += vec3(1.0, 0.68, 0.36) * lampSpec * lampPower;

  // Subtle recessed office ceiling downlight (tight specular, never washing surfaces milky grey!)
  vec3 stripDir = normalize(vec3(0.08, 0.97, 0.20));
  float stripSpec = pow(max(dot(dir, stripDir), 0.0), mix(110.0, 14.0, rough));
  env += vec3(0.76, 0.79, 0.84) * stripSpec * mix(0.16, 0.34, dayFactor);

  // Whisper-subtle electric-blue bounce only from below
  float blueRim = pow(max(dot(dir, normalize(vec3(0.0, -0.85, -0.15))), 0.0), 5.5);
  env += vec3(0.04, 0.42, 0.95) * blueRim * 0.075;

  return env;
}

/**
 * Multi-source realistic office lighting:
 *  1) Panoramic window directional light (crisp white daylight / warm twilight)
 *  2) Off-camera warm tungsten desk lamp (spot-attenuated warm pool on desk)
 *  3) Subtle electric-blue dais accent point light
 */
vec3 evalOfficePBR(
  vec3 P,
  vec3 N,
  vec3 V,
  vec3 albedo,
  float metallic,
  float roughness,
  float dayFactor,
  float twilight,
  float winShadow,
  float lampShadow,
  float accentBoost
) {
  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  vec3 Lo = vec3(0.0);
  float NdotV = max(dot(N, V), 0.001);

  // 1. Panoramic Window Daylight (from -Z high-rise window direction — crisp key light without blowing out dark basalt)
  vec3 winDir = normalize(vec3(0.16, 0.52 + 0.18 * dayFactor, -0.84));
  vec3 winLightCol = mix(vec3(0.14, 0.22, 0.38) * 0.38, vec3(1.0, 0.99, 0.96) * 1.75, dayFactor);
  winLightCol = mix(winLightCol, vec3(1.15, 0.60, 0.30) * 1.35, twilight * 0.82);
  {
    vec3 L = winDir;
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    float D = distributionGGX(N, H, roughness);
    float G = geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    Lo += (kD * albedo / PI + spec) * winLightCol * NdotL * winShadow;
  }

  // 2. Warm Off-Camera Executive Desk Lamp (upper-left projecting warm amber cone onto desk)
  vec3 lampPos = vec3(-2.55, 2.05, 1.35);
  vec3 toLamp = lampPos - P;
  float lampDist = length(toLamp);
  vec3 Ll = toLamp / max(lampDist, 0.001);
  // Soft directional desk-lamp shade cone aimed toward the center-left desk
  vec3 lampAim = normalize(vec3(0.25, 0.10, 0.15) - lampPos);
  float cone = smoothstep(0.32, 0.88, dot(-Ll, lampAim));
  float lampAtten = (1.0 / (1.0 + 0.18 * lampDist + 0.09 * lampDist * lampDist)) * (0.35 + 0.65 * cone);
  float lampStrength = mix(5.8, 1.65, dayFactor);
  vec3 lampCol = vec3(1.0, 0.68, 0.36) * lampStrength * lampAtten;
  {
    vec3 H = normalize(V + Ll);
    float NdotL = max(dot(N, Ll), 0.0);
    float D = distributionGGX(N, H, roughness);
    float G = geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    Lo += (kD * albedo / PI + spec) * lampCol * NdotL * lampShadow;
  }

  // 3. Restrained Electric-Blue Dais Accent Light (tight localized glow)
  vec3 bluePos = vec3(0.0, 0.28, -0.18);
  vec3 toBlue = bluePos - P;
  float bDist = length(toBlue);
  vec3 Lb = toBlue / max(bDist, 0.001);
  float bAtten = 1.0 / (1.0 + 1.4 * bDist + 1.65 * bDist * bDist);
  {
    vec3 H = normalize(V + Lb);
    float NdotL = max(dot(N, Lb), 0.0);
    float D = distributionGGX(N, H, roughness);
    float G = geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    Lo += (kD * albedo / PI + spec) * vec3(0.06, 0.58, 1.0) * (1.55 * accentBoost * bAtten) * NdotL;
  }

  // 4. Environment IBL reflections & ambient fill
  vec3 R = reflect(-V, N);
  vec3 Fenv = fresnelSchlick(NdotV, F0);
  vec3 envSpec = sampleOfficeEnv(R, roughness, dayFactor, twilight) * Fenv * (1.0 - roughness * 0.5);
  vec3 envDiff = sampleOfficeEnv(N, 0.88, dayFactor, twilight) * albedo * (1.0 - metallic) * 0.45;

  return Lo + envSpec + envDiff;
}
`;

/* ============================================================================
 * 0. HIGH-RISE OFFICE PANORAMIC CITY VISTA (Sky + Towers + Street + AV Traffic)
 * ============================================================================ */

export const CITY_SKY_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
`;

export const CITY_SKY_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec2 vNdc;

uniform mat4 uInvViewProj;
uniform vec3 uEyePos;
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uNightFactor;
uniform int uCameraShape;     // 0=HD Camcorder, 1=Galaxy S26 Ultra, 2=iPhone Pro, 3=Pixel Pro
uniform vec2 uReflOffset;

out vec4 fragColor;

float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdRoundBox2(vec2 p, vec2 b, float r) {
  return sdBox2(p, b - vec2(r)) - r;
}

float sdSeg2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

/**
 * Evaluates subtle, photographic double-pane architectural window reflection at night:
 * soft warm lamp glare, faint interior office horizon, and a delicate ghosted
 * reflection of the viewer's physical camera/phone mounted on a slim tripod.
 * Returns vec4(additiveReflRGB, glassTintAttenuation).
 */
vec4 evalWindowInteriorReflection(float az, float el, float frameMask, float nightVis) {
  if (nightVis < 0.08 || frameMask > 0.85) return vec4(0.0);

  vec3 refl = vec3(0.0);
  float glassVis = (1.0 - frameMask) * smoothstep(0.08, 0.96, nightVis);

  // 1. Subtle architectural double-pane glass glare from warm off-camera tungsten desk lamp
  float lampGlare = exp(-pow(az + 0.48, 2.0) * 3.4 - pow(el - 0.14, 2.0) * 10.0);
  float diagSheen = exp(-pow((az * 0.65 + el * 1.35 - 0.10), 2.0) * 8.5) * 0.12;
  refl += vec3(0.32, 0.20, 0.095) * (lampGlare * 0.22 + diagSheen * 0.18);

  // 2. Soft recessed warm office ceiling linear cove reflections (smooth Gaussian ovals, no stars)
  float coveL = exp(-pow((az + 0.24) * 5.2, 2.0) - pow((el - 0.14) * 42.0, 2.0));
  float coveR = exp(-pow((az - 0.24) * 5.2, 2.0) - pow((el - 0.14) * 42.0, 2.0));
  refl += vec3(0.30, 0.20, 0.11) * (coveL + coveR) * 0.14;

  // 3. Faint reflected electric-blue dais oval & desk horizon in the lower glass
  vec2 rDesk = vec2(az - uReflOffset.x * 0.35, (el - 0.025) * 2.8);
  float daisOval = exp(-pow(abs(length(rDesk * vec2(1.4, 2.5)) - 0.22), 2.0) * 160.0);
  refl += vec3(0.05, 0.48, 1.05) * daisOval * 0.11;

  // 4. Photographic ghost reflection of Camera / Auto-Detected Phone on a slim carbon tripod
  // Double-pane glass offset creates authentic subtle architectural ghosting!
  vec2 p = vec2(az - uReflOffset.x * 0.40, el - (-0.010 - uReflOffset.y * 0.18));
  vec2 c = p * vec2(2.05, 2.05);

  float occ = 0.0;
  for (int pane = 0; pane < 2; pane++) {
    vec2 cp = c - (pane == 0 ? vec2(0.0) : vec2(0.0042, -0.0022));
    float pWeight = pane == 0 ? 1.0 : 0.32;

    // Slim matte-carbon tripod legs descending from low-profile ball-head
    vec2 mount = vec2(0.0, -0.044);
    float dLegL = sdSeg2(cp, mount, vec2(-0.064, -0.21)) - 0.0014;
    float dLegC = sdSeg2(cp, mount, vec2( 0.000, -0.22)) - 0.0012;
    float dLegR = sdSeg2(cp, mount, vec2( 0.064, -0.21)) - 0.0014;
    float dHead = sdRoundBox2(cp - vec2(0.0, -0.036), vec2(0.011, 0.007), 0.0022);
    float dTripod = min(min(dLegL, dLegR), min(dLegC, dHead));
    float tripodMask = smoothstep(0.0032, -0.0005, dTripod);
    float tripodRim = smoothstep(0.0030, 0.0004, abs(dTripod));

    // Directional left-warm / right-cool rim light on the tripod legs (never chalky white)
    vec3 legLit = mix(vec3(0.28, 0.18, 0.10), vec3(0.07, 0.18, 0.32), smoothstep(-0.02, 0.03, cp.x));
    refl += (vec3(0.015, 0.017, 0.022) * tripodMask + legLit * tripodRim * 0.16) * pWeight * 0.55;
    occ = max(occ, tripodMask * 0.24 * pWeight);

    // Physical device body silhouette (0=HD Camcorder, 1=S26 Ultra, 2=iPhone Pro, 3=Pixel Pro)
    float bodyMask = 0.0;
    float bodyEdge = 0.0;
    vec3 details = vec3(0.0);

    if (uCameraShape == 0) {
      // 0: PRO HD CAMCORDER ON TRIPOD
      float dBody = sdRoundBox2(cp - vec2(0.004, 0.002), vec2(0.033, 0.022), 0.005);
      float dLens = length(cp - vec2(0.006, 0.003)) - 0.0145;
      float dLcd  = sdRoundBox2(cp - vec2(-0.042, 0.004), vec2(0.013, 0.011), 0.002);
      bodyMask = smoothstep(0.0032, -0.0005, min(dBody, dLcd));
      bodyEdge = smoothstep(0.0028, 0.0004, abs(dBody));

      float lensRing = smoothstep(0.0025, 0.0004, abs(dLens));
      float lensCoat = smoothstep(0.013, 0.003, length(cp - vec2(0.006, 0.003)));
      details += vec3(0.16, 0.36, 0.62) * lensRing * 0.36 + vec3(0.04, 0.09, 0.18) * lensCoat * 0.28;
      // Authentic soft warm-red tally LED reflected in glass
      float recLed = exp(-dot(cp - vec2(0.025, 0.014), cp - vec2(0.025, 0.014)) * 22000.0);
      float recPulse = 0.55 + 0.45 * sin(uTime * 3.0);
      details += vec3(1.15, 0.10, 0.06) * recLed * recPulse * 0.52;
      float lcdGlow = smoothstep(0.002, -0.002, dLcd);
      details += vec3(0.09, 0.22, 0.36) * lcdGlow * 0.22;
    } else if (uCameraShape == 1) {
      // 1: SAMSUNG GALAXY S26 ULTRA (Sharp titanium slab + vertical quad-lens floating rings)
      float dPhone = sdRoundBox2(cp - vec2(0.0, 0.015), vec2(0.022, 0.044), 0.0022);
      bodyMask = smoothstep(0.0032, -0.0005, dPhone);
      bodyEdge = smoothstep(0.0026, 0.0004, abs(dPhone));

      vec2 lenses[5];
      lenses[0] = vec2(-0.0095, 0.044);
      lenses[1] = vec2(-0.0095, 0.029);
      lenses[2] = vec2(-0.0095, 0.014);
      lenses[3] = vec2( 0.0040, 0.036);
      lenses[4] = vec2( 0.0040, 0.021);
      for (int i = 0; i < 5; i++) {
        float rad = i < 3 ? 0.0050 : 0.0029;
        float dl = length(cp - lenses[i]) - rad;
        float ring = smoothstep(0.0020, 0.0003, abs(dl));
        float glint = exp(-dot(cp - (lenses[i] + vec2(-0.001, 0.001)), cp - (lenses[i] + vec2(-0.001, 0.001))) * 85000.0);
        details += vec3(0.22, 0.38, 0.62) * ring * 0.34 + vec3(0.85, 0.68, 0.48) * glint * 0.42;
      }
    } else if (uCameraShape == 2) {
      // 2: IPHONE PRO (Rounded titanium frame + triangular triple-lens plateau)
      float dPhone = sdRoundBox2(cp - vec2(0.0, 0.014), vec2(0.021, 0.042), 0.0072);
      float dPlat  = sdRoundBox2(cp - vec2(-0.006, 0.035), vec2(0.0115, 0.0125), 0.0030);
      bodyMask = smoothstep(0.0032, -0.0005, dPhone);
      bodyEdge = smoothstep(0.0026, 0.0004, abs(dPhone)) + smoothstep(0.0018, 0.0003, abs(dPlat)) * 0.4;

      vec2 lenses[3];
      lenses[0] = vec2(-0.0105, 0.041);
      lenses[1] = vec2(-0.0105, 0.029);
      lenses[2] = vec2(-0.0010, 0.035);
      for (int i = 0; i < 3; i++) {
        float dl = length(cp - lenses[i]) - 0.0046;
        float glint = exp(-dot(cp - (lenses[i] + vec2(-0.001, 0.001)), cp - (lenses[i] + vec2(-0.001, 0.001))) * 85000.0);
        details += vec3(0.24, 0.38, 0.58) * smoothstep(0.0020, 0.0003, abs(dl)) * 0.38 + vec3(0.85, 0.68, 0.48) * glint * 0.38;
      }
    } else {
      // 3: PIXEL PRO (Signature horizontal camera bar visor)
      float dPhone = sdRoundBox2(cp - vec2(0.0, 0.014), vec2(0.021, 0.042), 0.0062);
      float dVisor = sdRoundBox2(cp - vec2(0.0, 0.035), vec2(0.0205, 0.0070), 0.0042);
      bodyMask = smoothstep(0.0032, -0.0005, dPhone);
      bodyEdge = smoothstep(0.0026, 0.0004, abs(dPhone));
      details += vec3(0.30, 0.35, 0.42) * smoothstep(0.0018, 0.0002, abs(dVisor)) * 0.42;
      float dLensL = length(cp - vec2(-0.007, 0.035)) - 0.0036;
      float dLensR = length(cp - vec2( 0.006, 0.035)) - 0.0036;
      details += vec3(0.20, 0.40, 0.66) * (smoothstep(0.0018, 0.0003, abs(dLensL)) + smoothstep(0.0018, 0.0003, abs(dLensR))) * 0.40;
    }

    // Subtle left-warm / right-cool satin titanium edge catch on reflected device
    vec3 bevelCol = mix(vec3(0.42, 0.27, 0.14), vec3(0.14, 0.32, 0.56), smoothstep(-0.018, 0.022, cp.x));
    vec3 camRefl = vec3(0.020, 0.024, 0.032) * bodyMask + bevelCol * bodyEdge * 0.22 + details;
    refl += camRefl * pWeight * 0.42;
    occ = max(occ, bodyMask * 0.32 * pWeight);
  }

  return vec4(refl * glassVis, occ * glassVis);
}

vec3 renderSkyAndClouds(vec3 rd) {
  float el = clamp(rd.y, -0.35, 1.0);

  // Night, twilight, and crisp daylight sky gradients
  vec3 nightZen = vec3(0.008, 0.012, 0.024);
  vec3 nightHor = vec3(0.028, 0.044, 0.078);
  vec3 nightSky = mix(nightHor, nightZen, smoothstep(-0.02, 0.45, el));

  vec3 twiZen = vec3(0.06, 0.12, 0.28);
  vec3 twiHor = vec3(0.88, 0.42, 0.22);
  vec3 twiSky = mix(twiHor, twiZen, smoothstep(-0.02, 0.34, el));

  vec3 dayZen = vec3(0.14, 0.36, 0.72);
  vec3 dayHor = vec3(0.70, 0.80, 0.92);
  vec3 daySky = mix(dayHor, dayZen, smoothstep(-0.04, 0.46, el));

  vec3 sky = mix(nightSky, daySky, uDayFactor);
  sky = mix(sky, twiSky, uTwilight * 0.82);

  // Sun disc / soft daylight glow behind the distant skyline
  vec3 sunDir = normalize(vec3(0.22, 0.24 + 0.14 * uDayFactor - 0.14 * uTwilight, -0.92));
  float sunDot = max(dot(rd, sunDir), 0.0);
  vec3 sunCol = mix(vec3(1.1, 0.52, 0.22), vec3(1.3, 1.28, 1.22), uDayFactor);
  sky += sunCol * (pow(sunDot, 22.0) * 0.45 + pow(sunDot, 240.0) * 1.8) * (uDayFactor * 0.9 + uTwilight * 0.8);

  // High-altitude drifting clouds
  if (el > 0.01) {
    vec2 cloudUv = rd.xz / (el + 0.16) * 0.45 + vec2(uTime * 0.006, 0.0);
    float c = fbm2(cloudUv * 2.2);
    float cMask = smoothstep(0.46, 0.78, c) * smoothstep(0.01, 0.16, el) * smoothstep(0.85, 0.28, el);
    vec3 cloudDay = vec3(1.05, 1.06, 1.08);
    vec3 cloudTwi = vec3(0.92, 0.48, 0.30);
    vec3 cloudNight = vec3(0.04, 0.055, 0.085);
    vec3 cloudCol = mix(cloudNight, cloudDay, uDayFactor);
    cloudCol = mix(cloudCol, cloudTwi, uTwilight * 0.75);
    sky = mix(sky, cloudCol, cMask * 0.65);
  }

  return sky;
}

// Render one architectural skyscraper silhouette layer with parallax, lit windows, and beacons
void renderCityLayer(
  inout vec3 col,
  float az,
  float el,
  float scaleX,
  float baseEl,
  float maxH,
  float depthFade,
  float seedOffset,
  float nightVis
) {
  float x = az * scaleX + seedOffset;
  float colId = floor(x);
  float localX = fract(x);

  float r1 = hash11(colId * 1.37 + seedOffset * 11.3);
  float r2 = hash11(colId * 2.91 + seedOffset * 7.1);
  float r3 = hash11(colId * 5.13 + seedOffset * 3.7);

  // Architectural skyscraper silhouette calibrated to the high-rise camera view frustum
  float widthPad = 0.14 + 0.22 * r3;
  if (localX < widthPad || localX > 1.0 - widthPad) return;

  float bx = (localX - widthPad) / max(1.0 - 2.0 * widthPad, 0.05);
  // Varied skyline heights leaving generous open sky above the towers!
  float topEl = baseEl + (0.12 + 0.88 * pow(r1, 1.85)) * maxH;

  if (r2 > 0.58 && abs(bx - 0.5) > 0.26) {
    topEl -= 0.12 * maxH;
  }

  // Slender rooftop spire & blinking aviation beacon on hero towers
  float spireH = (r1 > 0.76) ? 0.032 : 0.0;
  if (el > topEl && el < topEl + spireH && abs(bx - 0.5) < 0.022) {
    col = mix(vec3(0.03, 0.035, 0.045), vec3(0.42, 0.46, 0.52), uDayFactor);
    float tipD = abs(el - (topEl + spireH * 0.92));
    if (tipD < 0.0032) {
      float blink = 0.25 + 0.75 * pow(sin(uTime * 2.1 + colId * 3.1) * 0.5 + 0.5, 5.0);
      col += vec3(1.5, 0.10, 0.06) * blink * (0.3 + 0.9 * nightVis);
    }
    return;
  }

  if (el > topEl) return;

  // Architectural glass-curtain-wall facade (crisp dark-tinted glass in daylight + moody slate at night)
  float sideShade = smoothstep(0.60, 0.64, bx);
  vec3 dayFacade = mix(vec3(0.18, 0.24, 0.32), vec3(0.075, 0.10, 0.15), sideShade);
  vec3 nightFacade = mix(vec3(0.015, 0.019, 0.028), vec3(0.008, 0.010, 0.016), sideShade);
  vec3 facade = mix(nightFacade, dayFacade, uDayFactor);

  // Fine, photorealistic tiny architectural window panes (visible both as tinted daylight curtain wall & night offices!)
  float winCols = 14.0 + floor(r2 * 12.0);
  float winRows = 95.0 + floor(r3 * 55.0);
  vec2 wCell = vec2(bx * winCols, (topEl - el) * winRows * 4.5);
  vec2 wId = floor(wCell);
  vec2 wF = fract(wCell);
  float inPane = step(0.22, wF.x) * step(wF.x, 0.78) * step(0.28, wF.y) * step(wF.y, 0.76);

  // Daytime architectural curtain-wall glass reflection & sunlit structural spandrel contrast
  float spandrel = 1.0 - step(0.26, wF.y) * step(wF.y, 0.78);
  float skyBand = smoothstep(0.15, 0.88, sin(bx * 11.0 + r2 * 6.28) * 0.5 + 0.5) * (0.45 + 0.55 * hash21(wId * 0.25 + colId));
  vec3 dayGlassRefl = mix(vec3(0.32, 0.48, 0.70), vec3(0.72, 0.82, 0.94), skyBand);
  facade = mix(facade, dayGlassRefl * (1.0 - sideShade * 0.55), inPane * uDayFactor * 0.52);
  facade = mix(facade, mix(vec3(0.40, 0.43, 0.48), vec3(0.12, 0.14, 0.18), sideShade), spandrel * uDayFactor * 0.38);

  // Nighttime lit office clusters
  float floorLit = hash21(vec2(colId * 3.1, wId.y * 1.7 + seedOffset));
  float cluster = hash21(vec2(floor(wId.x * 0.35) + colId * 7.0, wId.y * 2.3 + seedOffset));
  float paneRand = hash21(vec2(wId.x + colId * 13.0, wId.y * 3.1 + seedOffset));
  float litMask = inPane * step(0.58, floorLit) * step(0.46, cluster) * step(0.32, paneRand);

  float huePick = hash21(wId + vec2(colId, seedOffset));
  vec3 winLight = huePick < 0.68
    ? vec3(1.05, 0.76, 0.44)
    : (huePick < 0.92 ? vec3(0.84, 0.89, 0.98) : vec3(0.12, 0.62, 1.35));
  facade += winLight * litMask * (0.45 + 0.55 * (1.0 - sideShade)) * nightVis * 0.85;

  // Rare crisp rooftop aviation/corporate accent hairline
  if (r2 > 0.82 && (topEl - el) < 0.0028) {
    facade += vec3(0.08, 0.62, 1.35) * (0.20 + 0.85 * nightVis);
  }

  // Realistic urban atmospheric perspective (restrained in daylight so glass facades stay crisp!)
  vec3 hazeCol = mix(vec3(0.020, 0.028, 0.048), vec3(0.62, 0.74, 0.88), uDayFactor);
  hazeCol = mix(hazeCol, vec3(0.62, 0.34, 0.20), uTwilight * 0.65);
  float baseMist = smoothstep(baseEl + 0.06, baseEl - 0.04, el) * mix(0.48, 0.28, uDayFactor);
  float atmFade = depthFade * mix(0.95, 0.58, uDayFactor) + baseMist;
  col = mix(facade, hazeCol, clamp(atmFade, 0.0, 0.78));
}

void main() {
  vec4 target = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 rd = normalize(target.xyz / target.w - uEyePos);

  float az = atan(rd.x, -rd.z);
  float el = rd.y;
  float nightVis = clamp(uNightFactor + uTwilight * 0.72, 0.04, 1.0);

  vec3 col = renderSkyAndClouds(rd);

  // Subtle city horizon skyglow right behind the skyline
  float horGlow = exp(-pow(el + 0.08, 2.0) * 45.0);
  col += mix(vec3(0.06, 0.045, 0.035), vec3(0.02, 0.03, 0.05), 0.5) * horGlow * nightVis;

  // Distant street-level urban canyon & moving avenue traffic far below (el < -0.07)
  if (el < -0.05) {
    float streetDepth = smoothstep(-0.05, -0.14, el);
    vec3 canyonBase = mix(vec3(0.012, 0.016, 0.024), vec3(0.24, 0.28, 0.34), uDayFactor);
    col = mix(col, canyonBase, streetDepth * 0.85);

    // Perspective-foreshortened distant street avenues & moving car lights
    float perspZ = 1.0 / max(-el - 0.04, 0.015);
    float roadY = fract(perspZ * 0.55);
    float roadBand = smoothstep(0.14, 0.0, abs(roadY - 0.5));
    float rowId = floor(perspZ * 0.55);
    float laneDir = step(0.5, hash11(rowId * 7.3)) * 2.0 - 1.0;
    float carStream = fract(az * 34.0 + uTime * 0.16 * laneDir + hash11(rowId) * 5.0);
    float carDot = smoothstep(0.045, 0.0, abs(carStream - 0.5)) * roadBand * streetDepth;
    vec3 carCol = laneDir > 0.0 ? vec3(1.15, 0.88, 0.58) : vec3(1.35, 0.16, 0.10);
    float lampGrid = smoothstep(0.05, 0.0, abs(fract(az * 58.0) - 0.5)) * roadBand * streetDepth;
    col += (carCol * carDot * 1.15 + vec3(1.0, 0.68, 0.34) * lampGrid * 0.28) * nightVis;
  }

  // Three calibrated skyline tiers leaving real open sky above!
  renderCityLayer(col, az + uEyePos.x * 0.006, el, 10.5, -0.16, 0.21, 0.58, 11.2, nightVis);
  renderCityLayer(col, az + uEyePos.x * 0.014, el,  7.2, -0.18, 0.20, 0.34, 27.6, nightVis);

  // Delicate high-altitude AV traffic gliding smoothly across the open sky & between spires
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float laneEl = -0.06 + fi * 0.042 + sin(az * 1.2 + fi * 2.1) * 0.005;
    float dirSign = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
    float spd = (0.032 + 0.018 * hash11(fi * 4.7)) * dirSign;
    float spacing = 4.2 + fi * 0.9;
    float cell = (az + uEyePos.x * 0.020) * spacing - uTime * spd * spacing + fi * 1.9;
    float avId = floor(cell);
    float avX = fract(cell) - 0.5;
    float avY = (el - laneEl) * 195.0;

    if (hash11(avId * 3.9 + fi * 17.0) > 0.48) {
      float bodyGlow = exp(-(avX * avX * 4200.0 + avY * avY * 1.9));
      float behind = -avX * dirSign;
      float trail = smoothstep(0.0, 0.006, behind) * exp(-behind * 28.0) * exp(-avY * avY * 3.5);
      vec3 avHead = dirSign > 0.0 ? vec3(1.35, 1.30, 1.20) : vec3(1.45, 0.18, 0.12);
      vec3 avTrail = mix(vec3(0.08, 0.58, 1.3), avHead * 0.5, 0.45);
      float avVis = mix(1.05, 0.28, uDayFactor);
      col += (avHead * bodyGlow * 1.35 + avTrail * trail * 0.32) * avVis;
    }
  }

  // Flanking foreground executive towers on far left & right edges
  renderCityLayer(col, az + uEyePos.x * 0.026, el, 4.8, -0.20, 0.19, 0.14, 53.4, nightVis);

  // Sleek symmetrical high-rise architectural window mullions framing the panoramic glass (never bisecting the hero!)
  float mullionDist = abs(abs(az) - 0.54);
  float vMullion = smoothstep(0.013, 0.0085, mullionDist);
  float vEdgeHighlight = smoothstep(0.0135, 0.0110, mullionDist) * smoothstep(0.0085, 0.0110, mullionDist);
  float hTransom = smoothstep(0.008, 0.004, abs(el - 0.23));
  float frameMask = clamp(vMullion + hTransom, 0.0, 1.0);
  vec3 frameCol = mix(vec3(0.008, 0.009, 0.012), vec3(0.055, 0.062, 0.072), uDayFactor);
  frameCol += vec3(0.18, 0.12, 0.06) * vEdgeHighlight * nightVis;
  col = mix(col, frameCol, frameMask * 0.94);

  // Subtle nighttime window glare + reflected office scene + camera/phone-on-tripod ghost reflection
  vec4 winRefl = evalWindowInteriorReflection(az, el, frameMask, nightVis);
  col = col * (1.0 - winRefl.a) + winRefl.rgb;

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
 * 1. GEOMETRY VIDEO CLOTH SHADER (Selectable Variegated Hemp / Silk / Linen / Titanium)
 * ============================================================================ */

export const CLOTH_VAT_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DArray;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;

uniform mat4 uViewProj;
uniform sampler2DArray uGeomFrames;
uniform float uFrameA;
uniform float uFrameB;
uniform float uFrameBlend;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform vec2 uGridSize;
uniform float uTime;
uniform vec3 uCursorWorld;
uniform float uCursorInfluence;
uniform float uClothScale;
uniform vec3 uClothOffset;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;

vec3 sampleGeomPos(vec2 uv, float layer) {
  vec2 texel = vec2(0.5) + clamp(uv, vec2(0.0), vec2(1.0)) * (uGridSize - vec2(1.0));
  float inv3W = 1.0 / (uGridSize.x * 3.0);
  float vCoord = texel.y / uGridSize.y;
  float x = texture(uGeomFrames, vec3(texel.x * inv3W, vCoord, layer)).r;
  float y = texture(uGeomFrames, vec3((texel.x + uGridSize.x) * inv3W, vCoord, layer)).r;
  float z = texture(uGeomFrames, vec3((texel.x + uGridSize.x * 2.0) * inv3W, vCoord, layer)).r;
  return mix(uBoundsMin, uBoundsMax, vec3(x, y, z));
}

vec3 evalPos(vec2 uv) {
  vec3 pA = sampleGeomPos(uv, uFrameA);
  vec3 pB = sampleGeomPos(uv, uFrameB);
  vec3 p = mix(pA, pB, uFrameBlend);

  p = p * uClothScale + uClothOffset;

  // Gentle ambient architectural air breath
  float breath = sin(uv.x * 8.0 + uTime * 1.1) * cos(uv.y * 7.0 - uTime * 0.9) * 0.010;
  p.y += breath;

  // Live cursor wind / magnetic touch ripple layered on top of Geometry Video
  vec3 toC = p - uCursorWorld;
  float d = length(toC);
  float push = exp(-d * d * 2.3) * uCursorInfluence;
  p.y += push * 0.13;
  p.xz += normalize(toC.xz + vec2(1e-4)) * push * 0.05 * sin(d * 7.0 - uTime * 4.0);
  return p;
}

void main() {
  vUv = aUv;
  vec2 du = vec2(1.0 / (uGridSize.x - 1.0), 0.0);
  vec2 dv = vec2(0.0, 1.0 / (uGridSize.y - 1.0));

  vec3 P = evalPos(aUv);
  vec3 pL = evalPos(aUv - du);
  vec3 pR = evalPos(aUv + du);
  vec3 pD = evalPos(aUv - dv);
  vec3 pU = evalPos(aUv + dv);
  vec3 pL2 = evalPos(aUv - du * 2.0);
  vec3 pR2 = evalPos(aUv + du * 2.0);
  vec3 pD2 = evalPos(aUv - dv * 2.0);
  vec3 pU2 = evalPos(aUv + dv * 2.0);

  vec3 dPdu = (pR - pL) * 0.65 + (pR2 - pL2) * 0.175;
  vec3 dPdv = (pU - pD) * 0.65 + (pU2 - pD2) * 0.175;

  vNormal = normalize(cross(dPdv, dPdu) + vec3(0.0, 1e-5, 0.0));
  vWorldPos = P;
  gl_Position = uViewProj * vec4(P, 1.0);
}
`;

export const CLOTH_VAT_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;

uniform vec3 uEyePos;
uniform float uTime;
uniform float uOpacity;
uniform float uInspectMode;
uniform float uDayFactor;
uniform float uTwilight;
uniform int uFabricFinish; // 0 = Raw Brown Hemp, 1 = Obsidian Silk, 2 = Indigo Linen, 3 = Titanium Mesh

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  // Anti-aliased, mip-band-limited woven warp & weft yarns (ZERO moire/sparkle at any distance!)
  vec2 yarnUv = vUv * 88.0;
  vec2 fw = fwidth(yarnUv);
  float aa = smoothstep(0.55, 0.08, max(fw.x, fw.y));

  float warpPhase = yarnUv.x * PI;
  float weftPhase = yarnUv.y * PI;
  float warp = sin(warpPhase) * 0.5 + 0.5;
  float weft = sin(weftPhase) * 0.5 + 0.5;
  float checker = step(0.5, fract((floor(yarnUv.x) + floor(yarnUv.y)) * 0.5));
  float weaveHeight = mix(0.5, mix(warp, weft, checker), aa);

  // Natural slubbing (uneven organic yarn thickness & variegated botanical dyeing along threads)
  float warpSlub = fbmFast(vec2(vUv.x * 24.0, vUv.y * 4.5));
  float weftSlub = fbmFast(vec2(vUv.x * 4.5, vUv.y * 26.0));
  float macroVariegation = fbmFast(vUv * 5.8);
  float slub = mix(warpSlub, weftSlub, 0.5);

  // Smooth analytic tangent frame from low-frequency mesh derivatives (never aliases!)
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  vec2 duvdx = dFdx(vUv);
  vec2 duvdy = dFdy(vUv);
  vec3 T = normalize(dpdx * duvdy.y - dpdy * duvdx.y + vec3(1e-5, 0.0, 0.0));
  T = normalize(T - N * dot(N, T));
  vec3 B = cross(N, T);

  // Analytic woven yarn slope attenuated smoothly by mip-band-limit factor aa
  float dWeaveU = mix(cos(warpPhase), 0.0, checker) * 0.24 * aa + (warpSlub - 0.5) * 0.12;
  float dWeaveV = mix(0.0, cos(weftPhase), checker) * 0.24 * aa + (weftSlub - 0.5) * 0.12;
  vec3 microN = normalize(N - T * dWeaveU - B * dWeaveV);

  // Soft fold self-occlusion inside deep drapery valleys
  float foldAO = 0.62 + 0.38 * smoothstep(-0.25, 0.70, N.y);

  vec3 albedo;
  float metallic = 0.02;
  float roughness = 0.78;
  vec3 sheenColor;
  float sheenAmt = 0.24;

  // Selvedge stitched border along cloth perimeter
  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float borderBand = smoothstep(0.020, 0.011, edgeDist) * smoothstep(0.002, 0.008, edgeDist);

  if (uFabricFinish == 0) {
    // 0: VARIEGATED NATURAL BROWN HEMP (Default!)
    vec3 darkUmber = vec3(0.095, 0.064, 0.040);
    vec3 rawHemp   = vec3(0.245, 0.172, 0.108);
    vec3 oatFlax   = vec3(0.420, 0.320, 0.215);
    albedo = mix(darkUmber, rawHemp, clamp(slub * 0.75 + weaveHeight * 0.35, 0.0, 1.0));
    albedo = mix(albedo, oatFlax, smoothstep(0.50, 0.85, macroVariegation * 0.65 + warpSlub * 0.45));
    // Dark brown woven hem + subtle woven gold/hemp stitch
    albedo = mix(albedo, vec3(0.06, 0.042, 0.028), borderBand * 0.7);
    roughness = 0.84 - weaveHeight * 0.10;
    sheenColor = mix(vec3(0.55, 0.42, 0.28), vec3(0.75, 0.68, 0.58), uDayFactor);
    sheenAmt = 0.22;
  } else if (uFabricFinish == 1) {
    // 1: OBSIDIAN ARCHITECTURAL SILK
    albedo = mix(vec3(0.018, 0.020, 0.026), vec3(0.050, 0.056, 0.068), weaveHeight * 0.6 + slub * 0.3);
    albedo = mix(albedo, vec3(0.08, 0.55, 0.98), borderBand * 0.85);
    metallic = 0.08 + borderBand * 0.55;
    roughness = 0.46 - borderBand * 0.20;
    sheenColor = vec3(0.32, 0.42, 0.58);
    sheenAmt = 0.30;
  } else if (uFabricFinish == 2) {
    // 2: JAPANESE AIZOME INDIGO LINEN
    vec3 deepIndigo = vec3(0.024, 0.042, 0.082);
    vec3 slateBlue  = vec3(0.068, 0.115, 0.195);
    albedo = mix(deepIndigo, slateBlue, clamp(slub * 0.65 + macroVariegation * 0.45, 0.0, 1.0));
    albedo = mix(albedo, vec3(0.18, 0.38, 0.62), borderBand * 0.6);
    roughness = 0.74 - weaveHeight * 0.10;
    sheenColor = vec3(0.28, 0.48, 0.78);
    sheenAmt = 0.25;
  } else {
    // 3: BRUSHED TITANIUM ACOUSTIC MESH
    albedo = mix(vec3(0.22, 0.24, 0.28), vec3(0.42, 0.46, 0.52), weaveHeight * 0.7 + slub * 0.25);
    metallic = 0.82;
    roughness = 0.30 + (1.0 - weaveHeight) * 0.18;
    sheenColor = vec3(0.65, 0.78, 0.94);
    sheenAmt = 0.18;
  }

  vec3 col = evalOfficePBR(vWorldPos, microN, V, albedo, metallic, roughness, uDayFactor, uTwilight, 1.0, 1.0, 0.80) * foldAO;

  // Natural Charlie-style cloth fiber grazing fuzz sheen
  float NdotV = max(dot(microN, V), 0.0);
  float sheen = pow(1.0 - NdotV, 3.4);
  col += sheenColor * sheen * sheenAmt * (0.55 + 0.45 * weaveHeight) * foldAO;

  // Subtle translucent back-lighting through natural woven cloth when backlit by window daylight
  vec3 winDir = normalize(vec3(0.16, 0.56, -0.84));
  float backLight = pow(max(dot(V, -winDir), 0.0), 3.0) * (1.0 - metallic);
  col += albedo * vec3(1.0, 0.92, 0.80) * backLight * (0.24 * uDayFactor + 0.09);

  // Optional Geometry Video UV grid inspection overlay
  if (uInspectMode > 0.01) {
    vec2 grid = abs(fract(vUv * 32.0 - 0.5) - 0.5) / fwidth(vUv * 32.0);
    float line = 1.0 - min(min(grid.x, grid.y), 1.0);
    vec3 uvViz = vec3(0.08, 0.68, 1.0) * line * 1.1;
    col = mix(col, col * 0.55 + uvViz, uInspectMode * 0.85);
  }

  fragColor = vec4(col, uOpacity);
}
`;

/* ============================================================================
 * 2. EXECUTIVE BASALT DESK + REAL SHADOWS + ELECTRIC-BLUE ACCENT SEAMS
 * ============================================================================ */

export const BASALT_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;

uniform mat4 uViewProj;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;

void main() {
  vWorldPos = aPos;
  vNormal = aNorm;
  vUv = aUv;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const BASALT_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;

uniform vec3 uEyePos;
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uWeirX;
uniform float uWeirParam;
uniform vec3 uActiveStonePos;
uniform float uPulseTime;
uniform vec3 uStonePositions[4];
uniform vec3 uClockPos;
uniform float uCenterShadowRadius;

out vec4 fragColor;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

// Soft analytic shadow projection onto desk plane y ~ 0 from an occluder sphere/blob
float softSphereShadow(vec3 P, vec3 center, float radius, vec3 L) {
  vec3 oc = P - center;
  float t = dot(-oc, L);
  if (t < 0.0) return 1.0;
  vec3 closest = oc + L * t;
  float d = length(closest);
  float penumbra = radius * (0.45 + 0.25 * t);
  return smoothstep(radius * 0.48, radius + penumbra, d);
}

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec2 xz = vWorldPos.xz;

  // Natural volcanic charcoal basalt grain (fast 2-octave noise + honed slate micro-relief)
  float grain = fbmFast(xz * 6.8);
  float fine = noise2(xz * 48.0);
  float rCenter = length(xz - vec2(0.0, -0.18));
  float inDais = smoothstep(1.20, 0.88, rCenter);
  float raked = sin(rCenter * 44.0) * 0.5 + 0.5;

  vec3 N = normalize(vNormal + vec3((grain - 0.5) * 0.11 + (fine - 0.5) * 0.05, 0.0, (fine - 0.5) * 0.09));

  // Wetness along the carved water channel
  float inChannelX = smoothstep(1.74, 1.48, abs(xz.x));
  float inChannelZ = smoothstep(0.38, 0.21, abs(xz.y - 1.26));
  float wetness = clamp(inChannelX * inChannelZ + smoothstep(-0.02, -0.15, vWorldPos.y), 0.0, 1.0);

  vec3 dryBasalt = mix(vec3(0.022, 0.023, 0.026), vec3(0.044, 0.046, 0.050), grain * 0.7 + fine * 0.3);
  dryBasalt = mix(dryBasalt, dryBasalt * (0.94 + 0.10 * raked), inDais * 0.60);
  vec3 albedo = mix(dryBasalt, dryBasalt * 0.28, wetness);
  float roughness = mix(0.64 - grain * 0.12, 0.14, wetness);
  float metallic = 0.025;

  // Dark brushed anodized-titanium chamfer trim framing the water channel
  float chEdgeX = abs(abs(xz.x) - 1.58);
  float chEdgeZ = abs(abs(xz.y - 1.26) - 0.26);
  float onChannelRim =
    (smoothstep(0.024, 0.008, chEdgeZ) * smoothstep(1.62, 1.56, abs(xz.x))) +
    (smoothstep(0.024, 0.008, chEdgeX) * smoothstep(0.29, 0.24, abs(xz.y - 1.26)));
  onChannelRim = clamp(onChannelRim, 0.0, 1.0);
  albedo = mix(albedo, vec3(0.20, 0.22, 0.25), onChannelRim);
  metallic = mix(metallic, 0.86, onChannelRim);
  roughness = mix(roughness, 0.26, onChannelRim);

  // Compute real-time directional shadows cast by central demonstration & river stones
  vec3 winDir = normalize(vec3(0.16, 0.52 + 0.18 * uDayFactor, -0.84));
  vec3 lampPos = vec3(-2.55, 2.05, 1.35);
  vec3 lampDir = normalize(lampPos - vWorldPos);

  float winShadow = 1.0;
  float lampShadow = 1.0;
  float contactAO = 1.0;

  // Central object shadow on the dais
  vec3 centerOcc = vec3(0.0, 0.72, -0.18);
  winShadow *= mix(0.28, 1.0, softSphereShadow(vWorldPos, centerOcc, uCenterShadowRadius, winDir));
  lampShadow *= mix(0.34, 1.0, softSphereShadow(vWorldPos, centerOcc, uCenterShadowRadius, lampDir));
  contactAO *= mix(0.52, 1.0, smoothstep(0.18, 0.85, rCenter));

  // River stone shadows + ambient occlusion
  for (int i = 0; i < 4; i++) {
    vec3 sp = uStonePositions[i];
    winShadow *= mix(0.22, 1.0, softSphereShadow(vWorldPos, sp + vec3(0.0, 0.05, 0.0), 0.20, winDir));
    lampShadow *= mix(0.25, 1.0, softSphereShadow(vWorldPos, sp + vec3(0.0, 0.05, 0.0), 0.20, lampDir));
    contactAO *= mix(0.34, 1.0, smoothstep(0.12, 0.36, length(xz - sp.xz)));
  }
  float dWeir = length(xz - vec2(uWeirX, 1.28));
  contactAO *= mix(0.32, 1.0, smoothstep(0.08, 0.28, dWeir));

  // Executive Desk Clock contact shadow & occlusion
  winShadow *= mix(0.28, 1.0, softSphereShadow(vWorldPos, uClockPos, 0.22, winDir));
  lampShadow *= mix(0.30, 1.0, softSphereShadow(vWorldPos, uClockPos, 0.22, lampDir));
  contactAO *= mix(0.30, 1.0, smoothstep(0.11, 0.34, length(xz - uClockPos.xz)));

  vec3 col = evalOfficePBR(
    vWorldPos, N, V, albedo, metallic, roughness,
    uDayFactor, uTwilight, winShadow, lampShadow, 0.72
  ) * contactAO;

  // Delicate, fine-scale underwater optical caustics on the dark wet basalt basin floor
  float submerged = smoothstep(-0.04, -0.15, vWorldPos.y);
  if (submerged > 0.01) {
    float slowShift = uTime * (0.09 + 0.12 * uWeirParam);
    float c = causticsPattern(vec2(xz.x * 1.0 - slowShift, xz.y * 1.15), uTime * 0.45);
    vec3 caustTint = mix(vec3(0.42, 0.58, 0.78), vec3(0.88, 0.92, 0.98), uDayFactor);
    // Warm tungsten lamp accent on left-side basin caustics
    caustTint = mix(caustTint, vec3(0.95, 0.68, 0.38), smoothstep(0.3, -1.4, xz.x) * (1.0 - uDayFactor * 0.65) * 0.55);
    col += caustTint * c * submerged * (0.11 + 0.14 * uDayFactor);
  }

  // Restrained, crisp ELECTRIC-BLUE architectural accent seams (kintsugi conduit + dais hairline)
  vec3 electricBlue = vec3(0.06, 0.64, 1.35);
  float ringGlow = smoothstep(0.011, 0.0015, abs(rCenter - 0.56));
  float outerRing = smoothstep(0.007, 0.001, abs(rCenter - 0.76)) * 0.20;
  col += electricBlue * (ringGlow * 0.65 + outerRing);

  // Glowing electric-blue conduit connecting active river stone to central dais
  vec2 coreXZ = vec2(0.0, -0.18);
  vec2 stoneXZ = uActiveStonePos.xz;
  vec2 midXZ = mix(stoneXZ, coreXZ, 0.5) + vec2(0.0, 0.10);
  float dSeam = min(sdSegment(xz, stoneXZ, midXZ), sdSegment(xz, midXZ, coreXZ));
  float seamMask = smoothstep(0.010, 0.0015, dSeam) *
                   smoothstep(0.18, 0.24, length(xz - stoneXZ)) *
                   smoothstep(0.54, 0.64, rCenter);
  float distFromStone = length(xz - stoneXZ);
  float pulseWave = exp(-pow(distFromStone - uPulseTime * 3.4, 2.0) * 14.0);
  float steadyFlow = 0.52 + 0.48 * sin(distFromStone * 7.5 - uTime * 2.6);
  col += electricBlue * seamMask * (0.48 * steadyFlow + 1.8 * pulseWave);

  // Tight non-overlapping engraved stone-pad rings (never intersect on mobile portrait!)
  for (int i = 0; i < 4; i++) {
    float rPad = length(xz - uStonePositions[i].xz);
    float padRing = smoothstep(0.008, 0.0015, abs(rPad - 0.205));
    float isAct = step(length(uStonePositions[i].xz - stoneXZ), 0.05);
    col += electricBlue * padRing * (0.12 + 0.80 * isAct);
  }

  // Subtle precision ruler ticks etched along the titanium weir rim
  float ticks = smoothstep(0.009, 0.002, abs(fract((xz.x + 1.5) * 4.0) - 0.5) * 0.25) *
                smoothstep(0.028, 0.008, abs(xz.y - 1.59)) *
                smoothstep(1.56, 1.48, abs(xz.x));
  col += electricBlue * ticks * 0.42;

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
 * 3. SLOW CRYSTAL-CLEAR WATER STREAM (True Screen-Space Refraction of Riverbed!)
 * ============================================================================ */

export const WATER_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;

uniform mat4 uViewProj;
uniform sampler2D uWaterTex;
uniform float uTime;
uniform float uWeirX;
uniform float uWeirParam;

out vec3 vWorldPos;
out vec2 vUv;
out float vHeight;
out vec3 vNormal;

float sampleH(vec2 uv) {
  float h = texture(uWaterTex, clamp(uv, 0.005, 0.995)).r * 2.0 - 1.0;
  // Very slow, calm laminar capillary ripples
  float slowFlow = sin(uv.x * 24.0 - uTime * (0.75 + 0.55 * uWeirParam) + sin(uv.y * 8.0)) * 0.0016;
  slowFlow += cos(uv.x * 42.0 - uTime * 1.15 - uv.y * 12.0) * 0.0009;
  return h * 0.032 + slowFlow;
}

void main() {
  vUv = aUv;
  vec2 eps = vec2(1.0 / 128.0, 1.0 / 32.0);
  float hC = sampleH(aUv);
  float hL = sampleH(aUv - vec2(eps.x, 0.0));
  float hR = sampleH(aUv + vec2(eps.x, 0.0));
  float hD = sampleH(aUv - vec2(0.0, eps.y));
  float hU = sampleH(aUv + vec2(0.0, eps.y));

  vec3 pos = aPos;
  // Subtle tranquil water level rise upstream of the weir stone
  float upstreamRise = smoothstep(uWeirX + 0.16, uWeirX - 0.24, pos.x) * 0.008 * (0.4 + 0.6 * uWeirParam);
  pos.y += hC + upstreamRise;

  vHeight = hC;
  vNormal = normalize(vec3((hL - hR) * 11.0, 1.0, (hD - hU) * 5.5));
  vWorldPos = pos;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const WATER_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec2 vUv;
in float vHeight;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uWeirX;
uniform float uWeirParam;
uniform sampler2D uRefractTex;
uniform vec2 uResolution;

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec2 xz = vWorldPos.xz;

  // Slow, fine capillary surface ripples (fast 2-octave noise)
  float slowSpeed = 0.14 + 0.16 * uWeirParam;
  float n1 = fbmFast(vec2(xz.x * 6.0 - uTime * slowSpeed, xz.y * 8.5));
  float n2 = noise2(vec2(xz.x * 13.0 - uTime * slowSpeed * 1.3, xz.y * 15.0 + 4.3));
  vec3 N = normalize(vNormal + vec3((n1 - 0.5) * 0.065, 0.0, (n2 - 0.5) * 0.065));

  // True screen-space refraction of the dark wet basalt riverbed & delicate optical caustics
  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec2 refrOffset = N.xz * 0.012;
  vec3 refrBed = texture(uRefractTex, clamp(screenUv + refrOffset, 0.002, 0.998)).rgb;
  // Physical Beer-Lambert shallow-water darkening over dark volcanic stone
  refrBed *= vec3(0.62, 0.70, 0.78);
  float fillMask = smoothstep(uWeirX + 0.12, uWeirX - 0.16, xz.x);
  refrBed += vec3(0.004, 0.042, 0.105) * fillMask * 0.30;

  // Physical clear-water Fresnel reflection (dark mirror pool reflecting window & lamp!)
  float NdotV = max(dot(N, V), 0.001);
  vec3 F = fresnelSchlick(NdotV, vec3(0.02));
  vec3 R = reflect(-V, N);
  vec3 refl = sampleOfficeEnv(R, 0.025, uDayFactor, uTwilight) * 0.55;

  float dWeir = length((xz - vec2(uWeirX, 1.26)) * vec2(1.0, 1.2));
  float meniscus = smoothstep(0.19, 0.145, dWeir) * smoothstep(0.11, 0.145, dWeir) * 0.16;

  vec3 winDir = normalize(vec3(0.16, 0.52 + 0.18 * uDayFactor, -0.84));
  vec3 lampDir = normalize(vec3(-2.55, 2.05, 1.35) - vWorldPos);
  float winSpec = pow(max(dot(N, normalize(V + winDir)), 0.0), 320.0) * (0.18 + 0.95 * uDayFactor);
  float lampSpec = pow(max(dot(N, normalize(V + lampDir)), 0.0), 260.0) * mix(1.05, 0.25, uDayFactor);

  vec3 col = mix(refrBed, refl, clamp(F.r * 1.10 + 0.03, 0.0, 0.72));
  col += vec3(1.0, 0.99, 0.96) * winSpec + vec3(1.0, 0.70, 0.38) * lampSpec;
  col += vec3(0.45, 0.60, 0.76) * meniscus;

  float edgeFade = smoothstep(0.0, 0.035, vUv.x) * smoothstep(1.0, 0.965, vUv.x) *
                   smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
  fragColor = vec4(col, 0.92 * edgeFade);
}
`;

/* ============================================================================
 * 4. NATURAL DARK RIVER STONES (Warm/Cool Lit Granite + Electric-Blue Inlay)
 * ============================================================================ */

export const STONE_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;

void main() {
  vLocalPos = aPos;
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  gl_Position = uViewProj * wp;
}
`;

export const STONE_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uHover;
uniform float uActive;
uniform float uWetLine;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uTime;

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  // Authentic dark Kyoto river-worn volcanic basalt (smooth honed mineral grain, zero patchy white glare!)
  float strata = fbmFast(vLocalPos.xz * 12.0 + vec2(vLocalPos.y * 18.0));
  float micro = noise2(vLocalPos.xz * 64.0 + vLocalPos.y * 36.0);
  float pores = noise2(vLocalPos.xz * 140.0 - vLocalPos.y * 85.0);

  // Subtle organic honed stone micro-normal (prevents lumpy specular blobs while keeping mineral grit)
  vec3 N = normalize(vNormal + vec3(
    (strata - 0.5) * 0.075 + (micro - 0.5) * 0.055 + (pores - 0.5) * 0.035,
    (micro - 0.5) * 0.03,
    (micro - 0.5) * 0.065 + (pores - 0.5) * 0.035
  ));

  float wet = smoothstep(uWetLine + 0.030, uWetLine - 0.022, vWorldPos.y);
  vec3 dryRock = mix(vec3(0.018, 0.019, 0.021), vec3(0.052, 0.050, 0.048), strata * 0.65 + micro * 0.35);
  float mica = smoothstep(0.86, 0.97, pores) * 0.045;
  dryRock += vec3(mica);
  vec3 stoneBase = mix(dryRock, dryRock * 0.38, wet);

  // Natural satin-honed dry basalt (0.64), dark sleek wet stone below waterline (0.24)
  float roughness = mix(0.66 - strata * 0.09 - mica * 1.1, 0.24 + (pores - 0.5) * 0.06, wet);
  vec3 col = evalOfficePBR(vWorldPos, N, V, stoneBase, 0.02, roughness, uDayFactor, uTwilight, 1.0, 1.0, 0.18);

  // Razor-thin engraved electric-blue hairline inlay in a recessed stone groove (active/hover only)
  vec3 electricBlue = vec3(0.06, 0.65, 1.45);
  float crownBand = smoothstep(0.007, 0.0012, abs(vLocalPos.z)) * smoothstep(0.03, 0.07, vLocalPos.y);
  col += electricBlue * crownBand * (0.04 + uHover * 0.45 + uActive * 1.15);

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
 * 5. OBSIDIAN MONOLITH CORE (Revealed Beneath Hemp Veil in Demo I)
 * ============================================================================ */

export const MONOLITH_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uTime;
uniform float uReveal;
uniform float uDayFactor;
uniform float uTwilight;

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 N = normalize(vNormal);

  // Deep polished volcanic black obsidian
  vec3 albedo = vec3(0.010, 0.011, 0.014);
  vec3 col = evalOfficePBR(vWorldPos, N, V, albedo, 0.12, 0.14, uDayFactor, uTwilight, 1.0, 1.0, 0.75);

  // Fine laser-etched electric-blue rings
  float rings = smoothstep(0.012, 0.0015, abs(fract(vLocalPos.y * 8.5 - uTime * 0.18) - 0.5) * 0.22);
  float pulse = 0.65 + 0.35 * sin(uTime * 2.0 + vLocalPos.y * 6.0);
  col += vec3(0.06, 0.65, 1.45) * rings * pulse * (0.35 + 0.95 * uReveal);

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
 * 6. PHOTOREALISTIC DEEP INKY-BLACK FERROFLUID (Demo II — Pure 3D SDF!)
 * ============================================================================ */

export const FERRO_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;

uniform mat4 uViewProj;
uniform vec3 uCenter;

out vec3 vWorldPos;

void main() {
  vec3 wp = aPos + uCenter;
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const FERRO_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;

uniform vec3 uEyePos;
uniform vec3 uCenter;
uniform float uTime;
uniform float uParam;
uniform vec3 uCursorWorld;
uniform float uAlpha;
uniform float uDayFactor;
uniform float uTwilight;

out vec4 fragColor;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float mapFerro(vec3 p) {
  vec3 q = p - uCenter;
  float r = length(q);

  float a = uTime * 0.32;
  mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 rq = q;
  rq.xz = rot * rq.xz;

  float baseR = 0.39 + 0.016 * sin(uTime * 1.4 + rq.y * 4.0);
  float d = r - baseR;

  // Authentic glossy Rosensweig magnetic spikes driven smoothly by weir flux
  vec3 dir = rq / max(r, 1e-4);
  float freq = 5.6 + 2.8 * uParam;
  float spikes =
    sin(dir.x * freq + uTime * 0.85) *
    sin(dir.y * freq - uTime * 0.65) *
    sin(dir.z * freq + uTime * 0.72);
  float sharpSpike = pow(max(spikes * 0.5 + 0.5, 0.0), 2.8) * (0.03 + 0.25 * uParam);
  d -= sharpSpike;

  // Orbiting ferro-ink satellite droplets merging smoothly via metaball smin
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float ang = uTime * (0.65 + fi * 0.24) + fi * 2.094;
    float orbitR = 0.45 + 0.13 * uParam + 0.04 * sin(uTime * 1.2 + fi);
    vec3 orbPos = vec3(cos(ang) * orbitR, sin(ang * 1.2 + fi) * 0.16, sin(ang) * orbitR);
    float dOrb = length(q - orbPos) - (0.068 + 0.028 * uParam);
    d = smin(d, dOrb, 0.15);
  }

  // Subtle magnetic pull toward cursor
  vec3 toC = uCursorWorld - uCenter;
  vec3 cDir = normalize(toC + vec3(1e-4));
  d -= pow(max(dot(dir, cDir), 0.0), 5.0) * 0.055;

  return d * 0.66;
}

vec3 calcNormal(vec3 p) {
  const float e = 0.0022;
  return normalize(vec3(
    mapFerro(p + vec3(e, 0, 0)) - mapFerro(p - vec3(e, 0, 0)),
    mapFerro(p + vec3(0, e, 0)) - mapFerro(p - vec3(0, e, 0)),
    mapFerro(p + vec3(0, 0, e)) - mapFerro(p - vec3(0, 0, e))
  ));
}

void main() {
  vec3 ro = uEyePos;
  vec3 rd = normalize(vWorldPos - uEyePos);

  vec3 oc = ro - uCenter;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - 0.82 * 0.82;
  float h = b * b - c;
  if (h < 0.0) discard;
  float t = max(0.0, -b - sqrt(h));
  float tMax = -b + sqrt(h);

  bool hit = false;
  for (int i = 0; i < 52; i++) {
    vec3 p = ro + rd * t;
    float d = mapFerro(p);
    if (d < 0.0022) { hit = true; break; }
    t += d;
    if (t > tMax) break;
  }
  if (!hit) discard;

  vec3 P = ro + rd * t;
  vec3 N = calcNormal(P);
  vec3 V = -rd;

  // Photorealistic DEEP INKY PITCH-BLACK oily liquid (carrier oil F0 ~0.055, ultra-smooth specular!)
  vec3 inkAlbedo = vec3(0.0020, 0.0020, 0.0026);
  float NdotV = max(dot(N, V), 0.001);
  vec3 F = fresnelSchlick(NdotV, vec3(0.058));

  // Mirror-sharp reflection of the real high-rise window sky, warm off-camera desk lamp, & subtle blue dais
  vec3 R = reflect(-V, N);
  vec3 envRefl = sampleOfficeEnv(R, 0.025, uDayFactor, uTwilight);

  // Direct crisp glossy highlights from the window daylight and warm off-camera lamp
  vec3 winDir = normalize(vec3(0.16, 0.52 + 0.18 * uDayFactor, -0.84));
  vec3 lampDir = normalize(vec3(-2.55, 2.05, 1.35) - P);
  vec3 blueDir = normalize(vec3(0.0, 0.20, -0.18) - P);

  float specWin = pow(max(dot(N, normalize(V + winDir)), 0.0), 220.0) * (0.28 + 1.85 * uDayFactor);
  float specLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 170.0) * mix(2.2, 0.55, uDayFactor);
  float specBlue = pow(max(dot(N, normalize(V + blueDir)), 0.0), 72.0) * 0.42;

  vec3 col = inkAlbedo + envRefl * F * 1.15;
  col += vec3(1.0, 0.99, 0.97) * specWin + vec3(1.0, 0.70, 0.38) * specLamp + vec3(0.08, 0.62, 1.35) * specBlue;

  fragColor = vec4(col, uAlpha);
}
`;

/* ============================================================================
 * 7. TRULY TRANSPARENT REFRACTIVE OPTIC PRISM (Demo III — Real RGB Dispersion!)
 * ============================================================================ */

export const PRISM_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uTime;
uniform float uParam;
uniform float uAlpha;
uniform float uDayFactor;
uniform float uTwilight;
uniform sampler2D uRefractTex;
uniform vec2 uResolution;

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  float NdotV = max(dot(N, V), 0.001);
  // Real optical flint crystal glass Fresnel (IOR ~1.62 -> F0 = 0.056)
  vec3 F = fresnelSchlick(NdotV, vec3(0.056));

  // Project surface normal into screen-space refraction offsets with vivid physical RGB chromatic dispersion!
  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec3 viewRight = normalize(cross(vec3(0.0, 1.0, 0.0), V));
  vec3 viewUp = cross(V, viewRight);
  vec2 nScreen = vec2(dot(N, viewRight), dot(N, viewUp));

  float faceSign = gl_FrontFacing ? 1.0 : -0.65;
  float baseRefract = (0.072 + 0.045 * uParam) * faceSign;
  float dispersion = (0.014 + 0.032 * uParam) * faceSign;

  vec2 uvR = clamp(screenUv - nScreen * (baseRefract - dispersion), 0.002, 0.998);
  vec2 uvG = clamp(screenUv - nScreen * baseRefract, 0.002, 0.998);
  vec2 uvB = clamp(screenUv - nScreen * (baseRefract + dispersion), 0.002, 0.998);

  // Sample the ACTUAL rendered city skyline, warm lamp, and basalt desk refracted through the prism!
  vec3 refrScene = vec3(
    texture(uRefractTex, uvR).r,
    texture(uRefractTex, uvG).g,
    texture(uRefractTex, uvB).b
  );
  // Crystal clarity boost + subtle internal caustic luminance so refracted city lights pop even at night
  refrScene *= vec3(1.04, 1.08, 1.14);

  // Crisp mirror Fresnel reflection + total-internal-reflection (TIR) facet bounce
  vec3 R = reflect(-V, N);
  vec3 reflEnv = sampleOfficeEnv(R, 0.015, uDayFactor, uTwilight);
  vec3 tirEnv = sampleOfficeEnv(refract(-V, N, 0.62), 0.04, uDayFactor, uTwilight);

  // Direct sharp optical specular glints from window, warm desk lamp, and electric-blue dais
  vec3 winDir = normalize(vec3(0.16, 0.52 + 0.18 * uDayFactor, -0.84));
  vec3 lampDir = normalize(vec3(-2.55, 2.05, 1.35) - vWorldPos);
  vec3 blueDir = normalize(vec3(0.0, 0.15, -0.18) - vWorldPos);
  float winGlint = pow(max(dot(N, normalize(V + winDir)), 0.0), 320.0) * (0.45 + 2.1 * uDayFactor);
  float lampGlint = pow(max(dot(N, normalize(V + lampDir)), 0.0), 220.0) * mix(2.6, 0.70, uDayFactor);
  float blueGlint = pow(max(dot(N, normalize(V + blueDir)), 0.0), 96.0) * 0.95;

  // Razor-sharp machined optical facet ridge highlights + rainbow spectral dispersion along grazing angles
  float edgeRidge = clamp(length(fwidth(N)) * 2.2, 0.0, 1.0);
  float bevel = pow(1.0 - NdotV, 3.2);
  float specPhase = NdotV * 8.5 + vLocalPos.y * 5.0 + uParam * 4.5;
  vec3 rainbow = 0.5 + 0.5 * cos(specPhase + vec3(0.0, 2.094, 4.188));
  vec3 specEdge = mix(vec3(0.68, 0.88, 1.08), rainbow * 1.25, 0.45 + 0.40 * uParam);

  vec3 col = mix(refrScene, reflEnv + tirEnv * 0.28, clamp(F.r * 1.25 + 0.06, 0.06, 0.88));
  col += vec3(1.0, 0.99, 0.96) * winGlint + vec3(1.0, 0.74, 0.44) * lampGlint + vec3(0.10, 0.68, 1.45) * blueGlint;
  col += specEdge * (bevel * 0.55 + edgeRidge * 0.34);

  // Back-face pass renders subtler internal refraction; front-face pass renders crisp crystal exterior
  float passAlpha = gl_FrontFacing ? uAlpha : uAlpha * 0.48;
  fragColor = vec4(col, passAlpha);
}
`;

/* ============================================================================
 * 8. AMBIENT OFFICE DUST MOTES (Sun-Lit / Lamp-Lit Atmospheric Motes)
 * ============================================================================ */

export const MOTES_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aSeed;

uniform mat4 uViewProj;
uniform float uTime;
uniform vec3 uCursorWorld;
uniform float uDpr;

out float vAlpha;
out float vWarmth;

void main() {
  float t = uTime * 0.16 + aSeed.x * 6.283;
  vec3 p;
  p.x = (aSeed.x - 0.5) * 5.6 + sin(t * 1.1 + aSeed.y * 12.0) * 0.28;
  p.y = 0.24 + fract(aSeed.y + uTime * (0.008 + 0.012 * aSeed.z)) * 2.2;
  p.z = (aSeed.z - 0.5) * 4.4 + cos(t * 0.9 + aSeed.x * 10.0) * 0.28;

  vec3 toC = p - uCursorWorld;
  float d = length(toC);
  p += normalize(toC + vec3(1e-4)) * exp(-d * d * 2.5) * 0.18;

  gl_Position = uViewProj * vec4(p, 1.0);
  float dist = max(gl_Position.w, 0.5);
  gl_PointSize = clamp((7.5 * uDpr) / dist * (0.5 + 0.65 * aSeed.z), 1.2, 6.5);
  vAlpha = sin(fract(aSeed.y + uTime * 0.01) * 3.14159) * (0.18 + 0.36 * aSeed.x);
  // Dust near the warm off-camera lamp (-X) catches warm golden light
  vWarmth = smoothstep(0.6, -1.8, p.x);
}
`;

export const MOTES_FS = /* glsl */ `#version 300 es
precision highp float;
in float vAlpha;
in float vWarmth;
uniform float uDayFactor;
out vec4 fragColor;

void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  if (d > 0.5) discard;
  float glow = exp(-d * d * 16.0);
  vec3 warmCol = vec3(1.0, 0.78, 0.52);
  vec3 coolCol = mix(vec3(0.28, 0.68, 1.0), vec3(0.95, 0.97, 1.0), uDayFactor);
  vec3 col = mix(coolCol, warmCol, vWarmth * (1.0 - uDayFactor * 0.45));
  fragColor = vec4(col, glow * vAlpha * 0.55);
}
`;

/* ============================================================================
 * 8B. INTERACTIVE EXECUTIVE DESK CLOCK (Titanium Housing + Analog/Solar Dial)
 * ============================================================================ */

export const CLOCK_BODY_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uHover;
uniform float uDragging;
uniform float uDayFactor;
uniform float uTwilight;

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 N = normalize(vNormal);
  float brush = noise2(vec2(atan(vLocalPos.y, vLocalPos.x) * 28.0, vLocalPos.z * 80.0));
  vec3 albedo = mix(vec3(0.09, 0.10, 0.115), vec3(0.16, 0.17, 0.19), brush);
  vec3 col = evalOfficePBR(vWorldPos, N, V, albedo, 0.86, 0.28, uDayFactor, uTwilight, 1.0, 1.0, 0.55);

  // Subtle electric-blue bezel ring when hovered or scrubbing time
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += vec3(0.08, 0.68, 1.45) * rim * (0.06 + 0.45 * uHover + 0.85 * uDragging);
  fragColor = vec4(col, 1.0);
}
`;

export const CLOCK_FACE_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON_PBR}

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;

uniform vec3 uEyePos;
uniform float uClockHour; // 0..24 continuous hours
uniform float uHover;
uniform float uDragging;
uniform float uDayFactor;
uniform float uTwilight;

float sdHand(vec2 p, float angle, float len, float width) {
  vec2 dir = vec2(sin(angle), cos(angle));
  float h = clamp(dot(p, dir), -0.08, len);
  return length(p - dir * h) - width;
}

out vec4 fragColor;

void main() {
  vec3 V = normalize(uEyePos - vWorldPos);
  vec3 N = normalize(vNormal);

  // Dial coordinates in [-1, 1] on the clock face (radius = 0.18)
  vec2 d = vLocalPos.xy / 0.18;
  float r = length(d);
  float ang = atan(d.x, d.y); // 0 at 12 o'clock, clockwise positive

  // Brushed dark obsidian watch dial
  float radialGrain = noise2(vec2(ang * 12.0, r * 45.0));
  vec3 dialCol = mix(vec3(0.015, 0.018, 0.024), vec3(0.032, 0.036, 0.044), radialGrain);
  vec3 col = evalOfficePBR(vWorldPos, N, V, dialCol, 0.18, 0.35, uDayFactor, uTwilight, 1.0, 1.0, 0.4);

  // 12 precision hour ticks (cardinal 12/3/6/9 accented in electric blue)
  float sector = mod(ang + PI / 12.0, PI / 6.0) - PI / 12.0;
  float tickX = abs(sector) * max(r, 0.1);
  float isCardinal = step(abs(mod(ang + PI / 4.0, PI * 0.5) - PI / 4.0), 0.08);
  float tickMask = smoothstep(0.018, 0.008, tickX) *
                   smoothstep(0.68 - isCardinal * 0.08, 0.72 - isCardinal * 0.08, r) *
                   smoothstep(0.92, 0.88, r);
  vec3 tickCol = mix(vec3(0.75, 0.80, 0.86), vec3(0.16, 0.74, 1.45), isCardinal);
  col += tickCol * tickMask * (0.75 + 0.45 * uHover + 0.55 * uDragging);

  // Subtle 24-hour solar arc dot at 6 o'clock (warm gold by day, electric blue at night)
  float dSolar = length(d - vec2(0.0, -0.44));
  vec3 solarCol = mix(vec3(0.10, 0.68, 1.45), vec3(1.15, 0.76, 0.36), uDayFactor);
  col += solarCol * smoothstep(0.11, 0.05, dSolar) * 1.1;

  // Real analog Hour & Minute hands driven by uClockHour (0..24)
  float hourAngle = (mod(uClockHour, 12.0) / 12.0) * 2.0 * PI;
  float minAngle  = fract(uClockHour) * 2.0 * PI;

  float dHourHand = sdHand(d, hourAngle, 0.48, 0.036);
  float dMinHand  = sdHand(d, minAngle,  0.74, 0.022);
  float dPin      = r - 0.065;

  col = mix(col, vec3(0.92, 0.95, 1.0), smoothstep(0.015, 0.0, dHourHand));
  col = mix(col, vec3(0.28, 0.82, 1.45), smoothstep(0.012, 0.0, dMinHand));
  col = mix(col, vec3(0.75, 0.82, 0.90), smoothstep(0.012, 0.0, dPin));

  // Sapphire crystal cover glass reflection
  vec3 F = fresnelSchlick(max(dot(N, V), 0.0), vec3(0.05));
  col += sampleOfficeEnv(reflect(-V, N), 0.04, uDayFactor, uTwilight) * F * 0.85;

  // Subtle active electric-blue outer rim glow
  col += vec3(0.08, 0.68, 1.45) * smoothstep(0.88, 0.98, r) * (0.12 + 0.45 * uHover + 0.75 * uDragging);

  fragColor = vec4(col, 1.0);
}
`;

/* ============================================================================
 * 9. CAMERA-MATCHED POST-PROCESSING (HD Camcorder vs Galaxy S26 Ultra / iPhone / Pixel)
 * ============================================================================ */

export const POST_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const POST_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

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

out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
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

  // 1. Camera-matched optical corner chromatic aberration
  vec2 caOffset = centered * r2 * uLensCA;
  vec3 col;
  col.r = texture(uSceneTex, clamp(vUv + caOffset, 0.001, 0.999)).r;
  col.g = texture(uSceneTex, vUv).g;
  col.b = texture(uSceneTex, clamp(vUv - caOffset, 0.001, 0.999)).b;

  // 2. Neighbor sample for either flagship computational sharpening (S26 Ultra) or distant lens DoF
  vec3 nAvg = (
    texture(uSceneTex, vUv + texel * vec2(1.2, 0.0)).rgb +
    texture(uSceneTex, vUv + texel * vec2(-1.2, 0.0)).rgb +
    texture(uSceneTex, vUv + texel * vec2(0.0, 1.2)).rgb +
    texture(uSceneTex, vUv + texel * vec2(0.0, -1.2)).rgb
  ) * 0.25;

  // Unsharp micro-contrast clarity on foreground desk (strongest on Galaxy S26 Ultra!)
  float fgMask = 1.0 - smoothstep(0.55, 0.85, vUv.y);
  col += (col - nAvg) * uLensSharpen * fgMask;

  // Subtle distant-skyline prime-lens softness (strongest on HD Camcorder!)
  float farSoft = smoothstep(0.64, 0.96, vUv.y) * uLensDof;
  col = mix(col, nAvg, farSoft);

  // 3. Clean isotropic 8-tap optical halation bloom (ZERO X-shaped star artifacts on point lights!)
  vec3 bloom = vec3(0.0);
  vec2 offs[8];
  offs[0] = vec2( 1.5,  0.0); offs[1] = vec2(-1.5,  0.0);
  offs[2] = vec2( 0.0,  1.5); offs[3] = vec2( 0.0, -1.5);
  offs[4] = vec2( 2.2,  2.2); offs[5] = vec2(-2.2,  2.2);
  offs[6] = vec2( 2.2, -2.2); offs[7] = vec2(-2.2, -2.2);
  for (int i = 0; i < 8; i++) {
    vec3 s = texture(uSceneTex, clamp(vUv + offs[i] * texel, 0.001, 0.999)).rgb;
    float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
    float w = i < 4 ? 0.16 : 0.09;
    bloom += s * smoothstep(0.92, 2.0, lum) * w;
  }
  col += bloom * uLensBloom;

  if (uAnamorphic > 0.01) {
    vec3 sL1 = texture(uSceneTex, clamp(vUv - vec2(4.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR1 = texture(uSceneTex, clamp(vUv + vec2(4.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sL2 = texture(uSceneTex, clamp(vUv - vec2(9.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR2 = texture(uSceneTex, clamp(vUv + vec2(9.5 * texel.x, 0.0), 0.001, 0.999)).rgb;
    vec3 streak = (sL1 * smoothstep(1.15, 2.2, dot(sL1, vec3(0.21, 0.72, 0.07)))
                 + sR1 * smoothstep(1.15, 2.2, dot(sR1, vec3(0.21, 0.72, 0.07)))) * 0.65
                + (sL2 * smoothstep(1.15, 2.2, dot(sL2, vec3(0.21, 0.72, 0.07)))
                 + sR2 * smoothstep(1.15, 2.2, dot(sR2, vec3(0.21, 0.72, 0.07)))) * 0.35;
    col += streak * vec3(0.75, 0.88, 1.12) * uAnamorphic * 0.14;
  }

  // 4. Subtle camera white-balance / color science tilt
  col *= vec3(1.0 + uLensWarmth, 1.0, 1.0 - uLensWarmth * 0.9);

  // 5. Optical lens vignette
  float vig = 1.0 - r2 * uLensVig;
  col *= clamp(vig, 0.56, 1.0);

  // 6. ACES Filmic tone mapping + sRGB gamma
  col = acesFilm(col * uLensExposure);
  col = pow(col, vec3(1.0 / 2.2));

  // 7. Camera-matched CMOS sensor micro-grain
  float grain = hashGrain(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5;
  float grainStrength = uLensGrain * (1.0 - dot(col, vec3(0.33)) * 0.45);
  col = clamp(col + vec3(grain * grainStrength), 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;
