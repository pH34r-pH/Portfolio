import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { withFibres } from './textileFinish.js';

// Cross-section through the rolled edge. Radius, height, unwrapped cloth
// distance, ambient visibility. Both recessed lips and the cord between
// them are part of the shell, with no coincident faces or separate draw.
const welt = [
  [0.93, 0.381, 0.933, 1],
  [0.958, 0.316, 0.968, 0.99],
  [0.975, 0.244, 0.995, 0.98],
  [0.981, 0.17, 1.018, 0.95],
  [0.978, 0.119, 1.033, 0.89],
  [0.968, 0.073, 1.049, 0.68],
  [0.969, 0.049, 1.056, 0.49],
  [0.982, 0.038, 1.07, 0.9],
  [0.991, 0.023, 1.08, 1.29],
  [0.994, 0.002, 1.087, 1.24],
  [0.992, -0.02, 1.08, 1.08],
  [0.985, -0.033, 1.07, 0.86],
  [0.969, -0.046, 1.053, 0.44],
  [0.966, -0.067, 1.046, 0.38],
  [0.974, -0.111, 1.03, 0.61],
  [0.978, -0.182, 1.009, 0.73],
  [0.968, -0.269, 0.981, 0.63],
  [0.945, -0.351, 0.949, 0.45],
  [0.902, -0.419, 0.9, 0.32],
  [0.838, -0.463, 0.834, 0.23],
  [0.768, -0.48, 0.763, 0.19],
  [0.49, -0.48, 0.49, 0.18],
];

const { cos, sin, exp, abs } = Math;

// Round the four corners on a superellipse. The little deviations in the
// seam follow the same line through every layer, including the underside.
function meridian(i, count) {
  const a = (2 * Math.PI * i) / count;
  const c = cos(a),
    s = sin(a);
  const scale = (abs(c) ** 7.5 + abs(s) ** 7.5) ** (-1 / 7.5);
  const x = c * scale,
    z = s * scale;
  const corner = (x * z) ** 4;
  // Batting migrates towards the loose side of the seam. A corner that
  // has less fill projects farther and lies closer to the carpet.
  const slack = 0.61 + 0.25 * sin(3 * a + 0.73) + 0.14 * cos(5 * a);
  const ripple = 0.014 * sin(7 * a + 0.4) + 0.006 * cos(13 * a - 1.2) + 0.004 * sin(29 * a);
  const seam = 0.044 * sin(5 * a + 0.9) + 0.032 * cos(11 * a) + 0.016 * sin(19 * a - 0.2);
  return { a, x, z, corner, ripple, seam, slack };
}

// A compressed channel has a narrow trough and two softer shoulders.
// The seam and the tie each pull on the surrounding panel at oblique angles.
function gather(d) {
  return (1.8 * d * d - 1) * exp(-d * d);
}

function crown(line, r) {
  const { a, x, z, corner, seam, slack } = line;
  const u = r * x,
    v = r * z;
  const dist = u * u + v * v;
  // Broad depression from sitting and the much tighter central binding.
  const seat = 0.16 * exp(-12 * dist) + 0.19 * exp(-3.8 * (u + 0.09) ** 2 - 5.2 * (v - 0.12) ** 2);
  const tuft = exp(-180 * dist);
  const pull = sin(2 * a + 0.4 * sin(3 * a) + 1.2 * r);
  const gathers = 0.067 * gather(10 * r * pull) * r * 8 * exp(-10 * dist);
  const fold = sin(9 * a + 2 * r + 0.82 * sin(4 * a + r)) + 0.29 * sin(16 * a - 6 * r);
  const pleat = 0.089 * gather(fold * 1.6) * slack * exp(-31 * (r - 0.771) ** 2);
  const drape = sin(7 * u + 4 * v) * cos(6 * v - 2 * u) * 0.039 * (1 - r ** 4);
  const h = 0.68 - 0.085 * r * r - 0.33 * r ** 8 + (seam - 0.38 * slack * corner) * r ** 4;
  const y = h + drape + gathers + pleat - seat - 0.14 * tuft;
  const shade = 1 - 0.49 * tuft - 0.46 * seat + 1.6 * (gathers + pleat);
  return [r, y, r, shade];
}

function edge(line, section) {
  const [r, y, uv, shade] = section;
  const flutter = line.seam * THREE.MathUtils.smoothstep(y, -0.42, -0.06);
  const pinch = line.corner * line.slack * 0.38 * THREE.MathUtils.smoothstep(y, -0.4, 0.41);
  return [r, y + flutter - pinch, uv, shade];
}

// Sitting flattens the nap around the centre. The gathered fabric, cord
// recess and tuft share the geometric exposure sewn into the vertex colour.
const seatFinish = /* glsl */ `
  float compressed = exp2(-23.*dot(panelUv,panelUv));
  float exposure = smoothstep(.35,1.,vColor.r);
  float raised = clamp((.81 - roughnessFactor)*6.,-.5,.5);
  float fibreReturn = (.42 + .19*raised + .12*compressed)*exposure + .21*stitch;
  float napReturn = yarnSheen * exposure * (1. - .39*compressed) * (1. + .39*raised);
  roughnessFactor = mix(roughness,roughnessFactor,.69) - .08*compressed - .09*stitch;
`;

// Use fabric coordinates so the small crossed linen threads stay anchored
// to the dimple. Fade the stitches out when they are smaller than a pixel.
function tieStitch(shader) {
  shader.uniforms.seatMetres = { value: this.userData.upholstery };
  shader.vertexShader =
    'varying vec2 panelUv;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n panelUv = uv - vec2(0.5);'
    );
  shader.fragmentShader =
    'varying vec2 panelUv;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 cord = abs(vec2(panelUv.x * .8 - panelUv.y * .6, panelUv.x * .6 + panelUv.y * .8));
      float aa = max(fwidth(panelUv.x), fwidth(panelUv.y));
      float stitch = 1. - smoothstep(.001, .002 + aa, min(cord.x, cord.y));
      stitch *= 1. - smoothstep(.010, .014 + aa, max(cord.x, cord.y));
      stitch *= 1. - smoothstep(.004, .012, aa);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36, .31, .224), stitch);
    `
    );
  shader.fragmentShader = 'uniform vec2 seatMetres;\n' +
    withFibres(shader.fragmentShader, 'panelUv * seatMetres', seatFinish);
}

function dyedLinen(material, width, depth) {
  const linen = material.clone();
  linen.name = 'Zabuton / woven slate indigo';
  linen.userData.upholstery = [width, depth];
  // The cushion scan is already dyed (mean sRGB 28, 33, 42). Balance it in
  // linear space before lighting and avoid tinting the shared kotatsu quilt.
  if (linen.map) linen.color.setRGB(8.4, 7.45, 5.55);
  else linen.color.setHex(0x535e6d);
  linen.vertexColors = true;
  linen.normalScale.set(0.84, 0.84);
  linen.roughness = 0.94;
  linen.sheen = 0.39;
  linen.sheenColor.setHex(0x8998a9);
  linen.sheenRoughness = 0.73;
  linen.onBeforeCompile = tieStitch;
  return linen;
}

function stitchRing(indices, start, count) {
  for (let i = 0; i < count; i++) {
    const a = start + i,
      b = start + ((i + 1) % count);
    if (start === 1) indices.push(0, b, a);
    else indices.push(a - count, b - count, a, b - count, b, a);
  }
}

function sewPanels(w, h, d) {
  const positions = [],
    colors = [],
    uvs = [],
    indices = [];
  const count = w > 0.5 ? 144 : 88;
  const rows = w > 0.5 ? 32 : 21;
  const lines = Array.from({ length: count }, (_, i) => meridian(i, count));
  function vertex(line, section) {
    const [r, y, uv, shade] = section;
    const width = r * (1 + line.ripple * r * r + 0.064 * line.corner * line.slack * r ** 4);
    positions.push((line.x * width * w) / 2, y * h, (line.z * width * d) / 2);
    colors.push(shade, shade, shade);
    uvs.push(0.5 + (line.x * uv) / 2, 0.5 - (line.z * uv) / 2);
  }
  vertex(lines[0], crown(lines[0], 0));
  for (let j = 1; j <= rows; j++) {
    stitchRing(indices, positions.length / 3, count);
    for (const line of lines) vertex(line, crown(line, (0.9 * j) / rows));
  }
  for (const section of welt) {
    stitchRing(indices, positions.length / 3, count);
    for (const line of lines) vertex(line, edge(line, section));
  }
  const bottom = positions.length / 3;
  vertex(lines[0], [0, -0.48, 0, 0.18]);
  for (let i = 0; i < count; i++) {
    indices.push(bottom, bottom - count + i, bottom - count + ((i + 1) % count));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Share the fallback lounge cushions' geometry and texture references.
const panels = new Map();
export function createZabutonMesh(w, h, d, material) {
  const key = [w, h, d].join('/');
  if (!panels.has(key)) panels.set(key, sewPanels(w, h, d));
  const cushion = new THREE.Mesh(panels.get(key), dyedLinen(material, w, d));
  cushion.name = 'Hand-tufted zabuton';
  cushion.castShadow = cushion.receiveShadow = true;
  return cushion;
}
