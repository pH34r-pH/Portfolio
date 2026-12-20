// Display transform for the optical camera. The sensor saturates smoothly at
// its full well and the same AgX curve is normalised to that white point, so
// clipped highlights land on display white without a second post-curve boost.
const LUMA = [0.2126, 0.7152, 0.0722];

const AGX_IN = [
  [0.842479062253094, 0.0784335999999992, 0.0792237451477643],
  [0.0423282422610123, 0.878468636469772, 0.0791661274605434],
  [0.0423756549057051, 0.0784336, 0.879142973793104],
];
const AGX_OUT = [
  [1.19687900512017, -0.0980208811401368, -0.0990297440797205],
  [-0.0528968517574562, 1.15190312990417, -0.0989611768448433],
  [-0.0529716355144438, -0.0980434501171241, 1.15107367264116],
];
const MIN_EV = -12.47393;
const MAX_EV = 4.026069;
export const FULL_WELL = { live: 5.2, standard: 15.8 };
export const WELL_KNEE = 6;

const multiply = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function agxContrast(x) {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232
  );
}

/** JS mirror of agxToneMap() for calibration and tests. */
export function agxTone(rgb) {
  const encoded = multiply(AGX_IN, rgb.map((v) => Math.max(v, 1e-6))).map((v) => {
    const ev = clamp(Math.log2(v), MIN_EV, MAX_EV);
    return agxContrast((ev - MIN_EV) / (MAX_EV - MIN_EV));
  });
  return multiply(AGX_OUT, encoded).map((v) => clamp(v, 0, 1));
}

/** Per-channel smooth saturation at the sensor full well. Unit slope near zero. */
export function fullWell(charge, white) {
  const x = Math.max(charge, 0) / white;
  return (white * x) / (1 + x ** WELL_KNEE) ** (1 / WELL_KNEE);
}

/** Display response (0..1) of a neutral charge, normalised so a clipped well is white. */
export function displayWhite(white) {
  return agxTone([white, white, white])[1];
}

export function neutralResponse(charge, white) {
  const out = displayWhite(white);
  const tone = agxTone([1, 1, 1].map(() => fullWell(charge, white)))[1];
  return clamp(tone * (1 + (1 / out - 1) * smooth(0.35, out, tone)), 0, 1);
}

function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export const lumaOf = (rgb) => rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2];

export const toneGLSL = /* glsl */ `
// Blender 4 AgX filmic tone mapping (photographic highlight rolloff).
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

vec3 agxLog(vec3 col) {
  const mat3 agxMat = mat3(
    0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992,  0.878468636469772,  0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104
  );
  col = max(col, vec3(1e-6));
  col = agxMat * col;
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  col = clamp(log2(col), minEv, maxEv);
  return (col - minEv) / (maxEv - minEv);
}

vec3 agxToneMap(vec3 col) {
  const mat3 agxInvMat = mat3(
     1.19687900512017,  -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368,  1.15190312990417,  -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433,  1.15107367264116
  );
  col = agxDefaultContrastApprox(agxLog(col));
  col = agxInvMat * col;
  col = clamp(col, 0.0, 1.0);
  return col;
}

uniform float uWhite;
uniform float uWhiteOut;

// Finite full well. Channels saturate smoothly instead of hard clipping.
vec3 sensorWell(vec3 charge) {
  vec3 x = max(charge, vec3(0.)) / uWhite;
  return uWhite * x / pow(vec3(1.) + pow(x, vec3(${WELL_KNEE}.)), vec3(${(1 / WELL_KNEE).toFixed(7)}));
}

// Calibrated tone response. A saturated well maps to display white; mid-tones
// stay on the AgX curve.
vec3 displayResponse(vec3 charge, float punch, float gamma) {
  vec3 tone = agxToneMap(sensorWell(charge));
  float luma = dot(tone, vec3(.2126,.7152,.0722));
  float whiteGain = 1. + (1. / uWhiteOut - 1.) * smoothstep(.35, uWhiteOut, luma);
  tone *= whiteGain;
  float lumaOut = dot(tone, vec3(.2126,.7152,.0722));
  return pow(max(mix(vec3(lumaOut), tone, punch), vec3(0.)), vec3(gamma));
}
`;
