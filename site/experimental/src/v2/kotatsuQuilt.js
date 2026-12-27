import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { KOTATSU } from './roomGeometrySpec.js';
import { withFibres } from './textileFinish.js';
import { createZabutonMesh } from './zabuton.js';

const { sin, cos, abs, exp, PI } = Math;
const { smoothstep, smootherstep } = THREE.MathUtils;
const { x: centerX, z: centerZ } = KOTATSU;
const rimSamples = 256;
const rows = 42;
const cushionHeight = 0.062;

// Same world-space footprints as the contact patches in roomLighting.js.
const seats = [
  [0.1, 1.12, 0.14],
  [0.74, 0.52, 0.05],
  [1.3, 1.16, -0.12],
].map(([x, z, yaw]) => ({
  x: x - centerX,
  z: z - centerZ,
  yaw,
  c: cos(yaw),
  s: sin(yaw),
}));

// A quilt bridges the small dimple and wrinkles in the seat below it. The
// shoulder extends past the actual cushion to leave room for the batting.
function supportHeight(x, z) {
  let support = 0;
  for (const seat of seats) {
    const dx = x - seat.x,
      dz = z - seat.z;
    const u = abs(dx * seat.c - dz * seat.s) / 0.21;
    const v = abs(dx * seat.s + dz * seat.c) / 0.2;
    if (u > 1.33 || v > 1.33) continue;
    const r = (u ** 7.5 + v ** 7.5) ** (1 / 7.5);
    const crown = 0.074 - 0.015 * exp(-7 * r * r);
    support = Math.max(support, crown * (1 - smootherstep(r, 0.84, 1.31)));
  }
  return support;
}

function drapeHeight(air, support) {
  // Smooth maximum at the cushion. Preserve the slim pocket of air where
  // a sloping fold turns into a horizontal patch resting on the fabric.
  const thickness = 0.013 + support;
  const blend = Math.max(0, 0.042 - abs(air - thickness));
  return Math.max(air, thickness) + (blend * blend) / 0.168;
}

function spoke(i) {
  const angle = (2 * PI * i) / rimSamples;
  const x = cos(angle),
    z = sin(angle);
  const radius = (x ** 14 + z ** 14) ** (-1 / 14);
  const corner = (x * z * radius * radius) ** 4;
  const slack = 0.67 + 0.24 * sin(5 * angle + 1.4) + 0.18 * cos(7 * angle);
  // One side has been pulled towards the west seat. The extra fabric
  // slides under the table top without moving its pinned boundary.
  const skew = -0.031 * x - 0.014 * z + 0.019 * sin(3 * angle - 0.21);
  return { x: x * radius, z: z * radius, angle, corner, slack, skew };
}

// Fold amplitudes change along the drop, but each valley runs continuously
// from the pinch under the wood to the same point on the hem.
function folds(line, t) {
  const a = line.angle;
  const twist = 1.03 * sin(3 * a + 2 * t) + 0.66 * sin(7 * a - t);
  const gather = sin(12 * a + twist) + 0.38 * cos(23 * a + 1.2 * twist + t);
  // Sharp inward tucks, broad outward ridges. A looser corner can take
  // a second tuck as the fabric turns the edge of the wooden top.
  const tuck = sin(7 * a + 0.59 * twist + 1.3 * t);
  const cornerPleat = cos(32 * a + 0.6 * sin(5 * a) - 1.3 * t);
  const crease = line.slack * (0.89 * gather - 0.83 * exp(-11 * tuck * tuck))
    + line.corner * (1.48 * cornerPleat - 0.2);
  const release = smoothstep(t, 0.04, 0.52);
  const depth = 0.035 * release * (1 - 0.36 * smoothstep(t, 0.59, 1));
  const shift = depth * crease + line.skew * t + 0.009 * t * sin(8 * a);
  // Accumulated slack rolls back over itself where the skirt meets a
  // cushion. The roll dies down at the binding, which rests on the seat.
  const pool = 0.008 + 0.013 * line.slack * (1 + sin(13 * a - 5 * t + twist));
  const shade = 1 + 0.146 * crease * release;
  return { shift, pool, shade, crease };
}

// Panel UVs are distances on the unfolded blanket. Their spacing grows
// with the vertical drop instead of compressing the yarn on near-steep folds.
function section(line, t) {
  const { shift, pool, shade, crease } = folds(line, t);
  const uv = 0.324 + 0.469 * t + line.skew * t;
  const u = line.x * uv,
    v = line.z * uv;
  const loft = sin((u + v) * 19) ** 2 * sin((u - v) * 19) ** 2;
  const bulk = loft * smoothstep(t, 0.06, 0.24) * (1 - smoothstep(t, 0.9, 1));
  const r = 0.324 + 0.304 * t + shift + bulk * 0.004;
  const x = line.x * r,
    z = line.z * r;
  const support = supportHeight(x, z);
  const sag = 0.057 * line.corner - 0.05 * crease + 0.022 * cos(5 * line.angle);
  const fall = smootherstep(t + sag * sin(PI * t), 0.025, 0.935);
  const air = 0.337 - fall * 0.331 + bulk * 0.003;
  const roll = t - (0.877 - 1.03 * support + 0.043 * crease);
  const y = Math.min(0.337, drapeHeight(air, support) + pool * exp(-109 * roll * roll));
  const shadow =
    (0.48 + 0.52 * smoothstep(t, 0.04, 0.24)) * (0.8 + 0.2 * smoothstep(y - support, 0.017, 0.11));
  return { x, y, z, u, v, hem: 0.469 * (1 - t), shade: shade * shadow * (0.95 + 0.05 * loft) };
}

// Roll the bound edge back under the cover. The inner lip is tucked into
// the contact shadow and follows the supporting pads independently.
function turnedHem(line, edge, angle) {
  const apron = 0.008 * sin(angle);
  const x = edge.x + line.x * apron,
    z = edge.z + line.z * apron;
  const support = supportHeight(x, z);
  const y = THREE.MathUtils.lerp(edge.y, support + 0.001, 0.5 - 0.5 * cos(angle));
  const cloth = 0.008 * angle;
  return {
    x,
    y,
    z,
    u: edge.u + line.x * cloth,
    v: edge.v + line.z * cloth,
    hem: -cloth,
    shade: edge.shade * (0.61 + 0.39 * cos(angle)),
  };
}

function quiltGeometry() {
  const positions = [0, 0.337, 0],
    colors = [0.3, 0.3, 0.3],
    uvs = [0, 0],
    margins = [0.8],
    indices = [];
  const lines = Array.from({ length: rimSamples }, (_, i) => spoke(i));
  const edge = lines.map((line) => section(line, 1));
  function ring(profile) {
    const start = positions.length / 3;
    for (let i = 0; i < rimSamples; i++) {
      const { x, y, z, u, v, shade, hem } = profile(lines[i], i);
      positions.push(x, y, z);
      colors.push(shade, shade, shade);
      uvs.push(u, -v);
      margins.push(hem);
      const a = start + i,
        b = start + ((i + 1) % rimSamples);
      if (start === 1) indices.push(0, b, a);
      else indices.push(a - rimSamples, b - rimSamples, a, b - rimSamples, b, a);
    }
  }
  for (let j = 0; j <= rows; j++) ring((line) => section(line, j / rows));
  for (let j = 1; j <= 5; j++) ring((line, i) => turnedHem(line, edge[i], (j * PI) / 5));

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('margin', new THREE.Float32BufferAttribute(margins, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

const quilting = /* glsl */ `
  // Each stitch line compresses the batting. Its two shoulders catch
  // opposing lights, while the recessed thread sits below the nap.
  vec2 channel = exp2(-98. * valleys * valleys) * (1.-border) * contrast;
  vec2 tilt = -1.85 * channel * pitch * cos(stitchAxis*19.);
  normal = normalize(normal + tbn * vec3(tilt.x+tilt.y,tilt.x-tilt.y,0.));
  float sink = max(channel.x,channel.y);
  float piping = thread * needle * contrast;
  float fibreReturn = (.41 + .14*crownReturn)*(1.-.51*sink) + .19*piping;
  float napReturn = yarnSheen * (1.-.62*sink) * (1.-.16*border);
  roughnessFactor = mix(roughness,roughnessFactor,.47) + .043*sink - .087*piping;
`;

function stitchedCover(shader) {
  shader.vertexShader =
    'attribute float margin; varying vec3 panel;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n panel = vec3(uv,margin);'
    );
  shader.fragmentShader =
    'varying vec3 panel;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 stitchAxis = vec2(panel.x + panel.y, panel.x - panel.y);
      vec2 pitch = sin(stitchAxis * 19.);
      vec2 valleys = abs(pitch);
      float band = min(valleys.x, valleys.y);
      float grain = max(fwidth(panel.x), fwidth(panel.y));
      float seam = 1. - smoothstep(.015, .055 + grain * 19., band);
      float contrast = 1. - smoothstep(.001, .005, grain);
      float border = 1. - smoothstep(.016 - grain, .017 + grain, panel.z);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.56, .62, .67), border);
      diffuseColor.rgb *= 1. - .155 * seam * (1. - border) * contrast;
      float needle = 1. - smoothstep(.00042, .00086 + grain, abs(panel.z - .011));
      float thread = smoothstep(-.45, .28, sin(stitchAxis.x * 1070.));
      thread = mix(.53, thread, 1. - smoothstep(.001, .0029, fwidth(stitchAxis.x)));
      diffuseColor.rgb += vec3(.122,.111,.089) * thread * needle * contrast;
    `
    );
  shader.fragmentShader = withFibres(shader.fragmentShader, 'panel.xy', quilting);
}

function coverMaterial(textures, cushionMat) {
  const linen = cushionMat.clone();
  linen.name = 'Kotatsu / stone-blue quilted linen';
  // Zero marks a panel whose UVs already give distances in metres.
  linen.userData.upholstery = [0, 0];
  linen.vertexColors = true;
  linen.map = textures.hemp.map;
  linen.normalMap = textures.hemp.normalMap;
  linen.roughnessMap = textures.hemp.roughnessMap;
  linen.normalScale.set(0.74, 0.74);
  linen.color.setRGB(0.85, 1.08, 1.42);
  linen.sheen = 0.43;
  linen.sheenRoughness = 0.78;
  linen.sheenColor.setHex(0x9aabbc);
  linen.roughness = 0.95;
  linen.onBeforeCompile = stitchedCover;
  return linen;
}

export function addKotatsuQuilt(room, textures, cushionMat) {
  const lounge = new THREE.Group();
  lounge.name = 'Kotatsu / quilt and floor seating';
  lounge.position.set(centerX, 0, centerZ);
  const quilt = new THREE.Mesh(quiltGeometry(), coverMaterial(textures, cushionMat));
  quilt.castShadow = quilt.receiveShadow = true;
  quilt.name = 'Kotatsu / hanging cover';
  lounge.add(quilt);
  for (const { x, z, yaw } of seats) {
    const cushion = createZabutonMesh(0.42, cushionHeight, 0.4, cushionMat);
    cushion.position.set(x, -cushion.geometry.boundingBox.min.y, z);
    cushion.rotation.y = yaw;
    lounge.add(cushion);
  }
  // The slab masks this emitter analytically in WebGL and via the baked
  // depth mask in WebGPU. Keep its reach just inside the hem.
  const heater = new THREE.PointLight(0xff7d3a, 0.3, 0.7, 2);
  heater.position.y = KOTATSU.heaterY;
  lounge.add(heater);
  room.add(lounge);
  return lounge;
}
