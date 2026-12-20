// Field-dependent optics evaluated in output sensor pixels: lateral colour,
// depth-aware defocus, broad-scatter mixing, anamorphic streak and the
// display-referred sharpening that closes the optical chain. JS mirrors of the
// GLSL constants keep the normalisation testable without a GPU.
export const OPTICS = {
  // Core PSF: per-axis weights (a, 1-2a, a) with spacing 1.7 sigma.
  coreEdge: 0.173,
  coreSpacing: 1.7,
  // Lateral colour falls off as r^2.5; `ca` converts the legacy lens value to
  // pixels at the corner. Normal viewing (r <= 0.7) then stays below 0.5 px.
  caExponent: 2.5,
  caToPixels: 140,
  caMaxPixels: 1.1,
  // Share of the displaced sample blended into the area-filtered base. The
  // red and blue centroids therefore move by caBlend * displacement.
  caBlend: 0.65,
  // Total scatter fraction ceiling: well inside the 0.5-2% design range.
  scatterMax: 0.03,
  ringScatter: 0.004,
};

/** Normalised 3x3 core PSF weights as [center, axis, corner] (per tap). */
export function coreWeights(a = OPTICS.coreEdge) {
  const b = 1 - 2 * a;
  return { center: b * b, axis: a * b, corner: a * a, sum: b * b + 4 * a * b + 4 * a * a };
}

/** Per-axis variance of the core in output pixels^2 for a given sigma. */
export function coreVariance(sigma, a = OPTICS.coreEdge) {
  const spacing = OPTICS.coreSpacing * sigma;
  return 2 * a * spacing * spacing;
}

/** Lateral chromatic displacement in output pixels at normalised radius rn (0..1 corner). */
export function lateralDisplacement(rn, cornerPixels) {
  return cornerPixels * Math.max(0, rn) ** OPTICS.caExponent;
}

/** Red-to-blue centroid separation in output pixels at normalised radius rn. */
export const channelSeparation = (rn, corner) => 2 * OPTICS.caBlend * lateralDisplacement(rn, corner);

export const cornerPixels = (ca) => Math.min(OPTICS.caMaxPixels, Math.max(0, ca) * OPTICS.caToPixels);

export function scatterFraction(scatter, ring) {
  return Math.min(OPTICS.scatterMax, Math.max(0, scatter + Math.max(0, ring) * OPTICS.ringScatter));
}

// Bake the aperture points when building the shader. The two sensor
// profiles share the same first six angles and use different radial scales.
const aperturePoints = Array.from({ length: 9 }, (_, i) => {
  const phase = i * 2.399963 + 0.21, r = Math.sqrt(i + 0.5);
  return `vec2(${(r * Math.cos(phase)).toFixed(9)}, ${(r * Math.sin(phase)).toFixed(9)})`;
});

export const opticsGLSL = /* glsl */ `
uniform float uFocusDist;
uniform float uAperture;
uniform float uLensCA;       // corner lateral colour displacement, output pixels
uniform float uLensDof;
uniform float uLensSharpen;
uniform float uAnamorphic;
uniform float uScatter;      // broad scatter fraction

const vec3 LUMA = vec3(.2126, .7152, .0722);

// Lateral colour grows toward the corners and stays below half a pixel in
// normal viewing. The area-filtered base is retained.
vec3 lateralColor(vec3 col, vec2 uv, vec2 centered, vec2 centerRB) {
  vec2 q = 2. * centered;
  float rn = length(q) * .70710678;
  float magnitude = uLensCA * pow(rn, ${OPTICS.caExponent.toFixed(1)});
  if (magnitude < .03) return col;
  vec2 offset = q / max(length(q), 1e-4) * magnitude / uRaster;
  col.rb += ${OPTICS.caBlend} * (vec2(texture(uSceneTex, uv + offset).r, texture(uSceneTex, uv - offset).b) - centerRB);
  return col;
}

// Defocus is proportional to the error in diopters. Hold an in-focus
// interval across the subject and stop down during room navigation. The
// radius is expressed in output pixels.
float defocusRadius(float z) {
  float powerError = abs(1. / max(z, .2) - 1. / uFocusDist);
  float radius = max(0., powerError - .095) * uLensDof * uAperture * min(10., .012 * uRaster.y);
  return min(radius, 3.8 * uAperture);
}

vec3 defocusBlend(vec3 col, vec2 uv, float z, float radius) {
  const vec2 points[9] = vec2[9](${aperturePoints.join(', ')});
  vec3 sum = col;
  float weight = 1.;
  int taps = uMobile > .5 ? 6 : 9;
  vec2 spacing = (radius * inversesqrt(float(taps))) / uRaster;
  for (int i = 0; i < 9; i++) {
    if (i >= taps) break;
    vec2 at = uv + points[i] * spacing;
    float neighbor = linearizeDepth(texture(uDepthTex, at).r);
    // Don't drag the skyline over foreground edges or leave dark halos.
    float w = 1. - smoothstep(.065, .24, abs(neighbor - z) / max(z, .3));
    sum += texture(uSceneTex, at).rgb * w;
    weight += w;
  }
  return mix(col, sum / weight, smoothstep(.44, 1.2, radius));
}

float scatterAmount() {
  return clamp(uScatter + uRingGlare * ${OPTICS.ringScatter}, 0., ${OPTICS.scatterMax});
}

// Horizontal anamorphic streak on strong highlights (Professional only).
vec3 anamorphicStreak(vec2 uv) {
  if (uAnamorphic <= .01) return vec3(0.);
  vec2 d = vec2(7.5 / uRaster.x, 0.);
  vec3 sL = texture(uSceneTex, clamp(uv - d, .001, .999)).rgb;
  vec3 sR = texture(uSceneTex, clamp(uv + d, .001, .999)).rgb;
  vec3 streak = sL * smoothstep(1.1, 2.2, dot(sL, LUMA)) + sR * smoothstep(1.1, 2.2, dot(sR, LUMA));
  return streak * vec3(.76, .88, 1.10) * uAnamorphic * .045;
}

// Display-referred sharpening from the tone-mapped centre and its surrounding
// mean. In the toe it softens instead, as an ISP noise filter would.
vec3 sharpenDisplay(vec3 shown, vec3 blurred, float signal) {
  vec3 band = shown - blurred;
  float light = dot(shown, LUMA);
  float acuity = smoothstep(.006, .076, signal);
  float edge = max(max(abs(band.r), abs(band.g)), abs(band.b)) / max(.02, light);
  float soften = (1. - smoothstep(.1, .45, edge)) * (1. - acuity);
  return shown + clamp(band, -.32 * shown, .32 * shown) * (uLensSharpen * .45 * acuity - .66 * soften);
}
`;
