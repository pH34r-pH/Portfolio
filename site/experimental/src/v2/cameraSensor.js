// Charge-space sensor model. Noise is evaluated on the final exposed image
// after temporal reconstruction, so it never enters (or smears through) the
// HDR history. The exposure index comes from the meter's ISO estimate.
export const NOISE = {
  // Shared luminance component between channels (demosaic and ISP correlation).
  correlation: 0.32,
  // Photo-response non-uniformity, peak-to-peak fraction of the signal.
  prnu: 0.006,
  // Column offset, in units of the read-noise sigma.
  columnPattern: 0.45,
  // ISO index mapping: scale = base + slope * iso.
  shotBase: 0.4,
  shotSlope: 2.2,
  readBase: 0.45,
  readSlope: 1.1,
};

export const isoShot = (iso) => NOISE.shotBase + NOISE.shotSlope * iso;
export const isoRead = (iso) => (NOISE.readBase + NOISE.readSlope * iso) ** 2;

/** Variance of one channel in scene-linear charge. */
export function chargeVariance(charge, shotScale, readVariance, iso = 0.55) {
  return Math.max(charge, 0) * shotScale * isoShot(iso) + readVariance * isoRead(iso);
}

export const chargeSigma = (charge, shotScale, readVariance, iso) =>
  Math.sqrt(chargeVariance(charge, shotScale, readVariance, iso));

/** Mixing weights for independent (per channel) and shared (luminance) components. */
export function noiseMix(rho = NOISE.correlation) {
  return { independent: Math.sqrt(1 - rho), shared: Math.sqrt(rho) };
}

/**
 * Per-profile sensor constants from the lens grain strength.
 * `grain` is the display-level grain amplitude carried by the lens profile.
 */
export function sensorModel(grain, live) {
  const g = grain * (live ? 0.72 : 0.32);
  return {
    shotScale: 0.35 * g * g,
    readVariance: (live ? 6e-7 : 2e-7) * Math.min(4, (g / 0.0094) ** 2 + 0.2),
  };
}

// Generate independent integer streams for the four Gaussian inputs. A
// fractional xy dot product left correlated diagonal bands on even tones
// (most visible on the ivory dial). Keep subpixel sites and exposure IDs.
const pixelStream = /* glsl */ `
vec4 hash44(vec4 p) {
  uvec4 s = uvec4(p * 256.) * uvec4(1597334677u,3812015801u,2798796415u,1979697957u);
  uvec4 q = uvec4(s.x ^ s.y ^ s.z ^ s.w) + uvec4(0u,1u,2u,3u);
  q = (q ^ (q >> uvec4(16u))) * 0x7feb352du;
  q = (q ^ (q >> uvec4(15u))) * 0x846ca68bu;
  return vec4(q >> uvec4(8u)) * (1. / 16777216.);
}
`;
export const pixelStreamWGSL = pixelStream
  .replace('vec4 hash44(vec4 p)', 'fn hash44(p:vec4f)->vec4f')
  .replace('uvec4 s =', 'let s =')
  .replace('uvec4 q =', 'var q =')
  .replaceAll('uvec4(', 'vec4u(')
  .replace('vec4(', 'vec4f(');

export const sensorGLSL = /* glsl */ `
uniform float uShotScale;
uniform float uReadVar;
uniform float uNoiseSeed;
uniform float uIsoNoise;

${pixelStream}

vec4 gaussian4(vec4 u) {
  vec2 radius = sqrt(-2. * log(max(u.xz, vec2(1e-5))));
  vec2 angle = 6.2831853 * u.yw;
  return vec4(radius.x * cos(angle.x), radius.x * sin(angle.x),
              radius.y * cos(angle.y), radius.y * sin(angle.y));
}

// Persistent response of this physical pixel. It does not depend on the seed.
vec3 sensorPattern(vec2 site, float readSigma) {
  vec4 h = hash44(vec4(site * .731, 3.7, 9.1));
  float column = hash44(vec4(site.x, 11.3, 5.9, 1.7)).x - .5;
  return vec3(1. + ${NOISE.prnu.toFixed(4)} * (h.x - .5), column * ${NOISE.columnPattern.toFixed(3)} * readSigma, 0.);
}

vec3 addSensorNoise(vec3 charge, vec2 site) {
  float shotScale = uShotScale * (${NOISE.shotBase} + ${NOISE.shotSlope} * uIsoNoise);
  float readScale = ${NOISE.readBase} + ${NOISE.readSlope} * uIsoNoise;
  float readVariance = uReadVar * readScale * readScale;
  vec3 pattern = sensorPattern(site, sqrt(readVariance));
  charge = charge * pattern.x + pattern.y;
  vec3 sigma = sqrt(max(charge, vec3(0.)) * shotScale + vec3(readVariance));
  vec4 g = gaussian4(hash44(vec4(site, mod(uNoiseSeed, 1024.) * .7311, .37)));
  vec3 z = ${Math.sqrt(1 - NOISE.correlation).toFixed(5)} * g.xyz + ${Math.sqrt(NOISE.correlation).toFixed(5)} * g.w;
  return charge + sigma * z;
}

// One display level of triangular dither. It is seeded per exposure.
float displayDither(vec2 site) {
  vec4 h = hash44(vec4(site, mod(uNoiseSeed, 1024.) * .7311 + .5, 2.1));
  return (h.x + h.y - 1.) / 255.;
}
`;
