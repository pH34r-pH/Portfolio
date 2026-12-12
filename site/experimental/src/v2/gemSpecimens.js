import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Representative ordinary nD, red-violet spread (B–G), signed nE-nO, and fitted
// three-band optical depth per 25 cm of the enlarged display specimen.
// nD ranges: https://www.gemsociety.org/article/table-refractive-index-double-refraction-gems/
// Optic sign: https://digitalgemology.com/about/how-we-measure/refractometer
// Dispersion: https://www.gemselect.com/gem-info/dispersion-chart.php
// Moissanite: GIA Gems & Gemology, Winter 1997, p. 266. Optical depth is
// an art-directed specimen fit, not a measured universal color for a species.
const SAMPLES = [
  ['Moissanite', 2.648, 0.104, 0.043, [0.008, 0.01, 0.019]],
  ['Pyrope garnet', 1.744, 0.022, 0.0, [0.68, 4.19, 3.04]],
  ['Ruby', 1.770, 0.018, -0.008, [0.105, 3.95, 2.56]],
  ['Citrine', 1.544, 0.013, 0.009, [0.045, 0.73, 3.04]],
  ['Yellow sapphire', 1.770, 0.018, -0.008, [0.055, 0.21, 3.69]],
  ['Emerald', 1.583, 0.014, -0.006, [3.6, 0.39, 1.64]],
  ['Blue sapphire', 1.770, 0.018, -0.008, [3.88, 2.01, 0.19]],
  ['Tanzanite', 1.691, 0.03, 0.009, [1.73, 2.43, 0.26]],
  ['Amethyst', 1.544, 0.013, 0.009, [0.85, 2.98, 0.43]],
  ['Diamond', 2.417, 0.044, 0.0, [0.003, 0.004, 0.006]],
];

export const GEM_NAMES = SAMPLES.map((g) => g[0]);

export function applySpecimen(uniforms) {
  const phase = THREE.MathUtils.clamp(uniforms.uDispersion.value, 0, 1) * (SAMPLES.length - 1);
  const i = Math.floor(phase),
    j = Math.min(i + 1, SAMPLES.length - 1);
  const t = THREE.MathUtils.smoothstep(phase - i, 0, 1);
  const a = SAMPLES[i],
    b = SAMPLES[j];
  const index = THREE.MathUtils.lerp(a[1], b[1], t);
  const dispersion = THREE.MathUtils.lerp(a[2], b[2], t);
  // Three bands sampling a two-term Cauchy fit, referenced to sodium D.
  uniforms.uIndex.value.set(index - 0.094 * dispersion, index + 0.172 * dispersion, index + 0.618 * dispersion);
  uniforms.uSpecimen.value = i + t;
  uniforms.uSpan.value = dispersion;
  uniforms.uBirefringence.value = THREE.MathUtils.lerp(a[3], b[3], t);
  uniforms.uTanzanite.value = (i === 7 ? 1 - t : 0) + (j === 7 ? t : 0);
  for (let k = 0; k < 3; k++) {
    uniforms.uOpticalDepth.value.setComponent(k, THREE.MathUtils.lerp(a[4][k], b[4][k], t));
  }
}

// Two independently tilted slices through each specimen, read only where
// the refracted ray actually crosses them. R attenuates, G scatters light.
// The small masks stay registered in crystal space under rotation and zoom.
const SIZE = 128;

function slice(data, offset, seed) {
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cx = 43 + 42 * random();
  const cy = 45 + 38 * random();
  const angle = random() * Math.PI;
  function dot(x, y, radius, opacity, scatter) {
    const reach = Math.ceil(radius);
    for (let i = Math.floor(x) - reach; i <= x + reach; i++) {
      for (let j = Math.floor(y) - reach; j <= y + reach; j++) {
        if (i < 1 || j < 1 || i >= SIZE - 1 || j >= SIZE - 1) continue;
        const cover = Math.min(1, 0.5 + radius - Math.hypot(i - x, j - y));
        if (cover <= 0) continue;
        const k = offset + 2 * (i + SIZE * j);
        data[k] = Math.max(data[k], 255 * cover * opacity);
        data[k + 1] = Math.max(data[k + 1], 255 * cover * scatter);
      }
    }
  }
  function threads(count, scatter) {
    for (let k = 0; k < count; k++) {
      const a = angle + (k % 3) * Math.PI / 3;
      const x = cx + (random() - 0.5) * 36;
      const y = cy + (random() - 0.5) * 34;
      const length = 8 + 31 * random();
      for (let j = -length / 2; j < length / 2; j += 0.6) {
        dot(x + j * Math.cos(a), y + j * Math.sin(a), 0.44, 0.41, scatter * (0.3 + 0.7 * random()));
      }
    }
  }
  function fissure(length, branches, intensity) {
    function crack(x, y, heading, span, forks) {
      for (let j = 0; j < span; j++) {
        heading += (random() - 0.5) * 0.55;
        x += Math.cos(heading);
        y += Math.sin(heading);
        const width = 0.48 + 0.72 * random();
        dot(x, y, width, intensity * 0.85, intensity * random());
        if (forks && random() < 0.13) crack(x, y, heading + 0.89, span * 0.34, forks - 1);
      }
    }
    crack(cx - length * 0.4 * Math.cos(angle), cy - length * 0.4 * Math.sin(angle), angle, length, branches);
  }
  function specks(count, scale) {
    for (let j = 0; j < count; j++) {
      const x = cx + (random() - 0.5) * 32;
      const y = cy + (random() - 0.5) * 19;
      dot(x, y, scale * (0.6 + random()), 0.49, random() * 0.52);
    }
  }
  return { threads, fissure, specks };
}

// Representative habits, not a clarity grade. See GIA's Insights From
// Inclusions and Diamond Clarity Grading. Moissanite has no mask.
const habits = {
  'Pyrope garnet': (a, b) => { a.specks(4, 1.8); b.threads(3, 0.42); },
  Ruby: (a, b) => { a.threads(10, 0.68); b.specks(8, 0.88); },
  Citrine: (a, b) => { a.fissure(19, 1, 0.31); b.specks(7, 1.1); },
  'Yellow sapphire': (a, b) => { a.specks(3, 1.5); b.threads(6, 0.73); },
  Emerald: (a, b) => { a.fissure(48, 2, 0.73); b.fissure(36, 2, 0.58); b.specks(14, 1.4); },
  'Blue sapphire': (a, b) => { a.threads(8, 0.78); b.threads(5, 0.49); },
  Tanzanite: (a, b) => { a.specks(5, 1.5); b.fissure(12, 0, 0.4); },
  Amethyst: (a, b) => { a.threads(4, 0.065); b.fissure(22, 1, 0.38); },
  Diamond: (a, b) => { a.specks(4, 0.98); b.fissure(10, 1, 0.36); },
};

export function inclusionMasks(names) {
  const stride = SIZE * SIZE * 2;
  const data = new Uint8Array(names.length * 2 * stride);
  names.forEach((name, i) => {
    const layer = 2 * i;
    if (name !== 'Moissanite') {
      habits[name](slice(data, layer * stride, i * 719), slice(data, (layer + 1) * stride, i * 1823));
    }
  });
  const map = new THREE.DataArrayTexture(data, SIZE, SIZE, names.length * 2);
  map.format = THREE.RGFormat;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export const INCLUSIONS = /* glsl */ `
uniform highp sampler2DArray uInclusions;
uniform float uSpecimen;

vec2 sliceHit(vec3 p, vec3 d, float distanceToFace, float pixel,
              vec3 origin, vec3 right, vec3 up, float layer) {
  vec3 n = cross(right, up);
  float cosine = dot(d, n);
  if (abs(cosine) < .015) return vec2(0.);
  float t = dot(origin - p, n) / cosine;
  if (t < 0. || t > distanceToFace) return vec2(0.);
  vec3 q = p + d*t - origin;
  vec2 uv = vec2(dot(q, right), dot(q, up)) / .09 + .5;
  if (any(greaterThan(abs(uv - .5), vec2(.5)))) return vec2(0.);
  float lod = log2(pixel * ${SIZE}. / (.09 * sqrt(abs(cosine))));
  vec3 address = vec3(uv, floor(uSpecimen) * 2. + layer);
  vec2 a = textureLod(uInclusions, address, lod).rg;
  float blend = fract(uSpecimen);
  if (blend > .0) a = mix(a, textureLod(uInclusions, address + vec3(0.,0.,2.), lod).rg, blend);
  return a;
}

vec2 inclusions(vec3 p, vec3 d, float path, float pixel) {
  return sliceHit(p,d,path,pixel,vec3(.043,.036,.011),vec3(.8,-.6,0.),vec3(.48,.64,-.6),0.) +
         sliceHit(p,d,path,pixel,vec3(-.058,-.014,-.025),vec3(.6,.0,.8),vec3(.0,1.,.0),1.);
}
`;
