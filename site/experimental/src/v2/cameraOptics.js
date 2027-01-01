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

// Symmetric rings keep the optical centre fixed even on a phone. The
// third quartet fills the diagonal gaps of the outer ring on desktop.
const aperturePoints = Array.from({ length: 12 }, (_, i) => {
  const phase = i * Math.PI / 2 + (i < 4 || i >= 8 ? Math.PI / 4 : 0);
  const r = i < 4 ? .46 : .82;
  return `vec3(${(r * Math.cos(phase)).toFixed(9)}, ${(r * Math.sin(phase)).toFixed(9)}, ${r})`;
});

// Phone profiles tune the small, near-field blur disk to keep tactile
// details readable. Outside the room, let the pupil open gradually into
// its background calibration. The signed optical power still determines
// whether there is any defocus. A lens with a zero aperture stays sharp.
export const distantPupil = /* glsl */ `
float subjectPupil(float z,float lens) {
  float background = min(3.*lens,.38+.5*lens);
  return mix(lens,background,smoothstep(5.,22.,z));
}
`;

export const opticsGLSL = /* glsl */ `
${distantPupil}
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
  float radius = max(0., powerError - .095) * subjectPupil(z,uLensDof) * uAperture * min(10., .012 * uRaster.y);
  return min(radius, 3.8 * uAperture);
}

// A nearer object can cover a focused background pixel. Search only
// when the near limit of this lens can exceed the local footprint.
float apertureReach(vec2 uv, float z, float radius) {
  float limit = defocusRadius(.2);
  if (limit <= max(.75, radius)) return radius;
  vec2 stepUV = vec2(.72 * limit) / uRaster;
  vec2 x = vec2(stepUV.x, 0.), y = vec2(0., stepUV.y);
  float d = min(min(textureLod(uDepthTex, uv+x, 0.).r, textureLod(uDepthTex, uv-x, 0.).r),
                min(textureLod(uDepthTex, uv+y, 0.).r, textureLod(uDepthTex, uv-y, 0.).r));
  float nearest = linearizeDepth(d);
  return nearest < z ? max(radius, defocusRadius(nearest)) : radius;
}

vec3 defocusBlend(vec3 col, vec2 uv, float z, float radius, inout vec3 ring) {
  float reach = apertureReach(uv, z, radius);
  if (reach <= .44) return col;
  const vec3 points[12] = vec3[12](${aperturePoints.join(', ')});
  vec4 field = vec4(col, 1.), front = vec4(0.);
  int taps = uMobile > .5 ? 8 : 12;
  for (int i = 0; i < 12; i++) {
    if (i >= taps) break;
    vec2 at = uv + points[i].xy * reach / uRaster;
    float neighbor = linearizeDepth(textureLod(uDepthTex, at, 0.).r);
    float separation = abs(neighbor - z) / max(.3, min(z, neighbor));
    float nearer = neighbor < z ? smoothstep(.035, .14, separation) : 0.;
    float offsetPx = points[i].z * reach;
    vec4 light = vec4(textureLod(uSceneTex, at, 0.).rgb, 1.);
    // The closer surface owns the boundary. A focused foreground clips the
    // distant disk. A soft one covers only its fraction of the aperture.
    float other = defocusRadius(neighbor);
    float spill = nearer * smoothstep(.44, 1.2, other);
    // Recheck coverage at the nearer surface's own blur radius.
    if (spill > 0. && other < reach - .04) {
      vec2 hit = uv + points[i].xy * other / uRaster;
      float frontZ = linearizeDepth(textureLod(uDepthTex, hit, 0.).r);
      float visible = smoothstep(.035, .14, (z - frontZ) / max(.3, frontZ));
      front += vec4(textureLod(uSceneTex, hit, 0.).rgb, 1.) * (spill * visible);
    } else {
      front += light * spill;
    }
    float inside = smoothstep(offsetPx-.55, min(offsetPx+.55, reach), radius);
    field += light * ((1. - nearer) * inside);
  }
  float blur = smoothstep(.44, 1.2, radius);
  vec3 behind = mix(col, field.rgb / field.a, blur);
  vec3 result = behind + (front.rgb - behind * front.a) / float(taps + 1);
  ring = mix(ring, result, max(blur, min(1., front.a)));
  return result;
}

float scatterAmount() {
  return clamp(uScatter + uRingGlare * ${OPTICS.ringScatter}, 0., ${OPTICS.scatterMax});
}

// Binomial horizontal wing on the prefiltered HDR field. Linear filtering
// pairs the 4:1 shoulders. Transfer a fraction of the core into this lobe
// so even a bright white wall keeps its luminance.
vec3 anamorphicStreak(vec2 uv,vec3 core) {
  if (uAnamorphic <= .01) return vec3(0.);
  vec2 d = vec2(1.2 / float(textureSize(uScatter2,0).x), 0.);
  vec3 side = texture(uScatter2,uv-d).rgb + texture(uScatter2,uv+d).rgb;
  vec3 wing = .375*texture(uScatter2,uv).rgb + .3125*side;
  float gain = smoothstep(1.1,2.2,dot(max(wing,core),LUMA));
  return (wing-core)*vec3(.76,.88,1.1)*(.09*uAnamorphic*gain);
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
