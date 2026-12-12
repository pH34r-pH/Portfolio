import { edgeBedding } from './groveBedding.js';
import { staggerShoots, leader, addCrown } from './groveGrowth.js';
import { createCanopyView } from './canopyView.js';
import { canopyMaterial, loadGroveVisibility } from './canopyLight.js';
// Close-up surfaces for build_v4_cycles_room.py's Domoto redwood grove.
// All geometry is in Three.js metres. The binaries already use (X,Z,-Y)
// relative to Blender. Only the parametric surfaces need a table offset.
import * as THREE from 'three';
import { loadTrue3DRedwoodFoliage } from './redwoodFoliage3D.js';
import { loadTrue3DKyotoMoss } from './kyotoMoss3D.js';

const X = -1.32,
  Z = -0.78,
  TAU = Math.PI * 2;
const V = THREE.Vector3;
const { sin, cos, max, min, pow, exp } = Math;
const smooth = THREE.MathUtils.smoothstep;

// Root x/z, height, basal/apical radius, lean x/z, root count, twist,
// sway phase. Last two fields recovered by replaying the Python seed
// 1391960. Crown positions are checked against redwood_sprigs.bin.
const trees = [
  [-0.072, -0.012, 0.59, 0.0255, 0.0036, 0.012, 0.006, 7, 5.880984, 0.157379],
  [0.082, 0.024, 0.47, 0.0185, 0.0029, 0.018, 0.008, 6, 4.956438, 4.791602],
  [-0.158, 0.016, 0.41, 0.0148, 0.0026, -0.018, 0.006, 5, 6.23679, 3.422759],
  [0.014, -0.044, 0.4, 0.0138, 0.0025, 0.005, -0.008, 5, 5.763358, 0.283145],
  [-0.112, 0.068, 0.34, 0.0118, 0.0022, -0.01, 0.014, 5, 5.897829, 2.115486],
  [0.152, -0.008, 0.33, 0.0108, 0.002, 0.022, -0.004, 4, 3.251452, 1.997083],
  [-0.038, -0.086, 0.3, 0.009, 0.0018, -0.006, -0.012, 4, 0.460737, 0.539296],
  [0.094, -0.08, 0.27, 0.008, 0.0017, 0.01, -0.01, 4, 4.45176, 1.111643],
  [-0.198, -0.038, 0.25, 0.0074, 0.0016, -0.022, -0.006, 4, 1.215584, 6.235716],
];

function bed(x, z) {
  return 0.326 - x * Math.tan((6.8 * TAU) / 360) * 0.88 - z * Math.tan((4 * TAU) / 360) * 0.78;
}
function weight(x, z) {
  const left = ((x + 0.065) / 0.195) ** 2 + ((z + 0.005) / 0.145) ** 2;
  const right = ((x - 0.09) / 0.135) ** 2 + ((z - 0.012) / 0.115) ** 2;
  return max(0, 1 - min(left, right * 1.21));
}
function mossY(x, z) {
  const w = weight(x, z);
  const folds = 0.007 * sin(42 * x + 36 * z) + 0.004 * cos(78 * x - 65 * z) + 0.0025 * sin(130 * x + 115 * z);
  // Extend 1.2 mm above the tuft origins to cover interpolation error.
  return bed(x, z) + 0.046 * pow(w, 0.72) + w * folds - 0.0018;
}
function rootShade(x, z) {
  let shade = 1;
  for (const [tx, tz, , r] of trees) {
    const d2 = (x - tx) ** 2 + (z - tz) ** 2;
    shade *= 1 - 0.64 * exp(-d2 / (8 * r * r));
  }
  return max(0.26, shade);
}

// One indexed batch per material. No new texture downloads.
function batch() {
  const p = [],
    c = [],
    uv = [],
    indices = [];
  return {
    point(x, y, z, rgb, u, v) {
      p.push(x, y, z);
      c.push(...rgb);
      uv.push(u, v);
      return p.length / 3 - 1;
    },
    tri(a, b, d) {
      indices.push(a, b, d);
    },
    finish(name, material) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          ...material,
          vertexColors: true,
          envMapIntensity: 0.34,
        })
      );
      mesh.name = name;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}

function moundBoundary() {
  // Both elliptical lobes include the origin, so sampling their union
  // radially produces a continuous skirt, with no grid stair-stepping.
  const sides = 144,
    radii = [];
  for (let k = 0; k < sides; ++k) {
    const a = (TAU * k) / sides;
    let lo = 0,
      hi = 0.32;
    for (let i = 0; i < 15; i++) {
      const mid = (lo + hi) * 0.5;
      if (weight(mid * cos(a), mid * sin(a)) > 0) lo = mid;
      else hi = mid;
    }
    radii.push(lo);
  }
  return radii;
}

// A few spent redwood needles catch in low pockets of moss. Both
// ends follow the local slope, with one end lodged in the humus.
function castNeedles(soil) {
  for (let i = 0; i < 295; i++) {
    const x = -0.018 + 0.231 * sin(i * 41.43);
    const z = 0.136 * cos(i * 31.79);
    if (weight(x, z) < 0.04 || rootShade(x, z) < 0.32) continue;
    const angle = 0.13 * i + 1.7 * sin(84 * x + 32 * z);
    const ca = cos(angle), sa = sin(angle);
    const length = 0.014 + 0.007 * sin(i * 19.1);
    const width = 0.00072 + 0.00026 * cos(i * 17.3);
    const bend = 0.0014 * sin(1.3 * i);
    const tint = 0.78 + 0.38 * cos(2.4 * i);
    function point(u, v, lift, shade) {
      const px = x + u * length * ca - v * sa;
      const pz = z + u * length * sa + v * ca;
      const y = mossY(px, pz) + lift;
      const c = shade * tint;
      return soil.point(X + px, y, Z + pz, [0.145 * c, 0.057 * c, 0.012 * c], 0, 0);
    }
    const base = point(0, 0, -0.0007, 0.28);
    const left = point(0.45, bend + width, 0.0045, 0.71);
    const right = point(0.42, bend - width, 0.0043, 0.48);
    const ridge = point(0.55, bend, 0.0053, 1.1);
    const tip = point(1, 0, 0.002 + 0.002 * sin(i), 0.64);
    soil.tri(base, left, ridge);
    soil.tri(base, ridge, right);
    soil.tri(left, tip, ridge);
    soil.tri(ridge, tip, right);
  }
}

function cushionPoint(soil, x, z, drop = 0) {
  // Break up the smooth skirt between the rooted shoots. Small crumbs
  // deepen to umber on the dry fringe and olive inside the cushion.
  const fleck = sin(681 * x - 379 * z) * cos(276 * x + 745 * z);
  const patch = sin(101 * x - 58 * z) * cos(56 * x + 94 * z);
  const green = smooth(weight(x, z) + patch * 0.09, 0, 0.19);
  const shade = rootShade(x, z) * (0.87 + 0.31 * patch + 0.32 * fleck) * (drop ? 0.4 : 1);
  const c = [0.036 - 0.016 * green, 0.022 + 0.028 * green, 0.008 + 0.002 * green];
  const y = mossY(x, z) + 0.00072 * fleck - drop;
  return soil.point(X + x, y, Z + z, c.map((v) => shade * v), x, z);
}

async function ground(textures) {
  const soil = batch(),
    slate = batch();
  const radii = moundBoundary(),
    sides = radii.length;
  function connect(buf, inside, outside) {
    for (let k = 0; k < sides; ++k) {
      const next = (k + 1) % sides;
      if (inside.length === 1) buf.tri(inside[0], outside[next], outside[k]);
      else {
        buf.tri(inside[k], inside[next], outside[k]);
        buf.tri(outside[k], inside[next], outside[next]);
      }
    }
  }
  let prev = [cushionPoint(soil, 0, 0)];
  for (let i = 1; i <= 41; i++) {
    // Denser samples where the mound rounds over.
    const fraction = sin((min(i, 40) * Math.PI) / 80);
    const ring = radii.map((r, k) => {
      const a = (TAU * k) / sides;
      return cushionPoint(soil, r * fraction * cos(a), r * fraction * sin(a), i === 41 ? 0.007 : 0);
    });
    connect(soil, prev, ring);
    prev = ring;
    if (i % 12 === 0) await yieldFrame();
  }
  castNeedles(soil);
  edgeBedding(soil, radii, bed, X, Z);
  await yieldFrame();
  // Only the exposed cleft edge is needed, tucked under the organic
  // perimeter. The stand and bronze plaque have separate geometry.
  prev = [];
  const ledges = [
    [-0.009, -0.005],
    [0.017, -0.0055],
    [0.026, -0.0075],
    [0.021, -0.012],
    [0.03, -0.014],
    [0.024, -0.018],
    [0.028, -0.02],
    [0.015, -0.026],
    [0.01, -0.031],
  ];
  for (const [j, [margin, dy]] of ledges.entries()) {
    const ring = radii.map((r, k) => {
      const a = (TAU * k) / sides;
      const ridge =
        0.0042 * cos(7 * a + 0.4) + 0.0021 * sin(19 * a + j * 0.19) + 0.0016 * cos(39 * a - j * 0.35);
      const chip = (0.5 + 0.5 * sin(71 * a + 0.3 * j)) ** 4 * 0.0041;
      const width = r + margin + ridge - chip,
        x = width * cos(a),
        z = width * sin(a);
      const y = max(0.282, bed(x, z) + dy + 0.0009 * sin(18 * a + 0.25 * j));
      const shade =
        (j % 2 ? 0.28 : 0.47) *
        (0.83 + 0.14 * cos(9 * a) + 0.11 * sin(39 * a + j) - 82 * chip) *
        (j === 0 ? 0.33 : 1);
      return slate.point(X + x, y, Z + z, [0.86 * shade, 0.94 * shade, shade], 2 * x, 2 * z + 1.2 * y);
    });
    if (j) connect(slate, prev, ring);
    prev = ring;
  }
  return [
    soil.finish('Redwood | moss cushion', { roughness: 0.99 }),
    slate.finish('Redwood | cleft slate', {
      map: textures.granite.map,
      normalMap: textures.granite.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.79,
    }),
  ];
}

function barkCleft(a, t, phase) {
  const grain = 13 * a + phase + 1.2 * sin(13 * t + 4 * a) + 0.5 * sin(28 * t + 3 * a);
  const split = .5 + .5 * cos(6 * a - 34 * t + phase + 1.1 * sin(9 * a + 5 * t));
  const secondary = sin(2 * grain + 1.6 * sin(19 * a + t * 31));
  return pow(.5 + .5 * sin(grain), 5) * (.47 + .56 * split) + .42 * split * pow(.5 + .5 * secondary, 4);
}

function branchBuilder(bark) {
  // Open tube bases terminate within another surface. Keep UVs unwrapped
  // across the seam so the bark grain runs along each stem.
  function tube(points, radii, n, phase = 0, lobes = 0) {
    let last,
      distance = 0;
    const trunk = lobes > 0;
    for (let i = 0; i < points.length; ++i) {
      const p = points[i],
        t = i / (points.length - 1);
      if (i) distance += p.distanceTo(points[i - 1]);
      const axis = points[min(i + 1, points.length - 1)]
        .clone()
        .sub(points[max(0, i - 1)])
        .normalize();
      const u = new V().crossVectors(axis, trunk ? new V(1, 0, 0) : new V(0, 1, 0)).normalize();
      const v = new V().crossVectors(axis, u);
      const row = [];
      for (let s = 0; s <= n; s++) {
        const a = (s * TAU) / n;
        const fissure = trunk
          ? 0.6 * sin(7 * (a + t * 1.65) + phase) + 0.4 * cos(13 * a + 17 * t + phase * 0.7)
          : 0;
        const flare = trunk
          ? exp(-t * 11.5) * (0.86 * pow(0.5 + 0.5 * sin(-a * lobes + phase + t * 1.4), 1.75) - 0.14)
          : 0;
        // Deeper, narrow longitudinal clefts have darker exposed fibres.
        // They twist slowly along the bole and split near the root crown.
        const split = trunk ? barkCleft(a, t, phase) : 0.5 * barkCleft(a, t * 0.2, phase);
        const r = radii[i] * (1 + 0.15 * fissure - 0.096 * split) * (1 + flare);
        const q = p
          .clone()
          .addScaledVector(u, r * cos(a))
          .addScaledVector(v, r * sin(a));
        const shade =
          (trunk ? 0.64 + 0.26 * smooth(t, 0.02, 0.48) : 0.68) * (0.94 + 0.31 * fissure) * (1 - 0.59 * split);
        row.push(
          bark.point(
            q.x,
            q.y,
            q.z,
            [shade, 0.81 * shade, 0.7 * shade],
            s / n + phase + .014 * sin(6 * a + 34 * t + phase),
            distance * 3.15 + phase * 0.3 + .023 * sin(a * 4 - 11 * t)
          )
        );
        if (last && s) {
          bark.tri(last[s - 1], last[s], row[s - 1]);
          bark.tri(row[s - 1], last[s], row[s]);
        }
      }
      last = row;
    }
  }
  return tube;
}

function rootFlares(tube, x, z, r0, phase, roots) {
  // Splayed surface roots taper into the local moss instead of
  // following a flat plane. The shortest trees have buried roots.
  for (let j = 0; j < roots; j++) {
    const path = [],
      widths = [];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7,
        a = phase + (TAU * j) / roots + 0.16 * sin(j * 4 + t * 2);
      const length = r0 * (0.45 + t * (3.4 + 0.55 * sin(j * 5 + phase)));
      const px = x + cos(a) * length,
        pz = z + sin(a) * length;
      const py = mossY(px, pz) + r0 * 0.58 * (1 - t) ** 2 - 0.004 * t;
      path.push(new V(X + px, py, Z + pz));
      widths.push(0.0006 + r0 * 0.37 * pow(1 - t, 0.85));
    }
    tube(path, widths, 9, phase);
  }
}

async function wood(textures, layout) {
  const bark = batch();
  const tube = branchBuilder(bark);
  let offset = 0;
  for (const tree of trees) {
    const [x, z, h, r0, , , , roots, phase] = tree;
    const base = bed(x, z) + 0.042 * pow(weight(x, z), 0.72) - 0.008;
    const trunk = leader(tree, new V(X + x, base, Z + z));
    tube(trunk.stem, trunk.radii, h > 0.36 ? 56 : 34, phase, roots);
    if (h > 0.4) await yieldFrame();
    if (h > 0.33) rootFlares(tube, x, z, r0, phase, roots);
    offset = addCrown(tube, tree, trunk, layout, offset);
    await yieldFrame();
  }
  return bark.finish('Redwood | trunks, roots and boughs', {
    ...textures.bark,
    normalScale: new THREE.Vector2(0.87, 0.87),
    roughness: 0.92,
  });
}

// Sporophytes stand just above small patches of moss. Sample real tuft
// anchors so angled stalks remain rooted even on the flanks of the mound.
function sporeStalks(moss) {
  const fruit = batch();
  const src = moss.instanceMatrix.array;
  for (let i = 13; i < moss.count; i += 41) {
    const pivot = i * 16 + 12;
    const x = src[pivot],
      y = src[pivot + 1],
      z = src[pivot + 2];
    if (rootShade(x - X, z - Z) < 0.54 || sin(60 * x) + cos(88 * z) < 0.13) continue;
    const length = 0.012 + 0.005 * (1 + cos(i * 10.3));
    const phase = i * 2.39996;
    const shade = 0.64 + 0.25 * cos(i);
    const rows = [
      [0, 0.00021, [0.023, 0.015, 0.004]],
      [0.75, 0.00014, [0.17, 0.072, 0.014]],
      [0.86, 0.0005, [0.26, 0.11, 0.021]],
      [0.97, 0.00055, [0.39, 0.19, 0.046]],
      [1, 0.00003, [0.096, 0.049, 0.012]],
    ];
    let last;
    for (const [t, r, rgb] of rows) {
      const ring = [];
      for (let j = 0; j < 5; j++) {
        const bend = length * (0.17 * t + 0.13 * t ** 4);
        const px = x + bend * cos(phase) + r * cos((j * TAU) / 5);
        const pz = z + bend * sin(phase) + r * sin((j * TAU) / 5);
        ring.push(
          fruit.point(
            px,
            y + length * t,
            pz,
            rgb.map((c) => c * shade),
            0,
            0
          )
        );
      }
      if (last)
        for (let j = 0; j < 5; j++) {
          const k = (j + 1) % 5;
          fruit.tri(last[j], ring[j], last[k]);
          fruit.tri(last[k], ring[j], ring[k]);
        }
      last = ring;
    }
  }
  return fruit.finish('Redwood | moss sporophytes', { roughness: 0.62 });
}

// Estimate skylight shelter once at load, sampling local canopy columns.
// No additional texture sampling, lights or shadow-map draws per frame.
function shadeGrove(moss, needles, trunks) {
  const canopy = new Float32Array(32 * 32 * 32);
  const cell = (x) => min(31, max(0, Math.floor(x / 0.025)));
  function index(m, i) {
    const p = i * 16;
    return cell(m[p + 12] - X + 0.4) + 32 * cell(m[p + 14] - Z + 0.4) + 1024 * cell(m[p + 13] - 0.28);
  }
  for (const mesh of needles.children) {
    for (let i = 0; i < mesh.count; i++) {
      const k = index(mesh.instanceMatrix.array, i);
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) canopy[k + dx + 32 * dz] += 1 / (1 + dx * dx + dz * dz);
    }
  }
  for (let k = canopy.length - 1025; k >= 0; k--) canopy[k] += 0.87 * canopy[k + 1024];
  for (const mesh of needles.children) {
    const ao = mesh.geometry.attributes.aSprigAO.array;
    for (let i = 0; i < mesh.count; i++) {
      const above = index(mesh.instanceMatrix.array, i) + 1024;
      ao[i] *= 0.68 + 0.32 * exp(-0.058 * (canopy[above] || 0));
    }
  }
  shadeBark(trunks.geometry.attributes, canopy, cell);
  const m = moss.instanceMatrix.array,
    ao = moss.geometry.attributes.aTuftAO.array;
  for (let i = 0; i < moss.count; i++) {
    const x = m[16 * i + 12] - X,
      z = m[16 * i + 14] - Z;
    ao[i] = rootShade(x, z) * (0.66 + 0.34 * exp(-0.05 * canopy[index(m, i)]));
  }
}

// The close-up bark otherwise catches the desk lamp through every needle.
// Occlusion is constant in tree space, so compute it once per vertex.
function shadeBark({ position, color }, canopy, cell) {
  for (let i = 0; i < position.count; i++) {
    const col = cell(position.getX(i) - X + 0.4) + 32 * cell(position.getZ(i) - Z + 0.4);
    const k = col + 1024 * cell(position.getY(i) - 0.28);
    const sky = 0.24 + 0.43 * exp(-0.11 * canopy[k]);
    color.setXYZ(i, color.getX(i) * sky, color.getY(i) * sky, color.getZ(i) * sky);
  }
}

// Ordered coverage keeps the original opaque depth test. Premultiplied
// transparency over Spark would otherwise sort entire needle batches.
function fadeMaterial(mat, coverage) {
  const compile = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.uGroveCoverage = coverage;
    shader.fragmentShader =
      'uniform float uGroveCoverage;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
      if(uGroveCoverage < 1.0) {
        float threshold=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
        if(threshold >= uGroveCoverage) discard;
      }`
      );
  };
  mat.customProgramCacheKey = () => key + '-grove-coverage-v1';
}

// Spread cold CPU work over separate tasks before the distance fade starts.
function yieldFrame() {
  if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function buildGroveGeometry(textures, uniforms) {
  let layout;
  const [moss, needles] = await Promise.all([
    loadTrue3DKyotoMoss(uniforms, canopyMaterial(uniforms, true), yieldFrame),
    loadTrue3DRedwoodFoliage(
      uniforms,
      (data) => {
        staggerShoots(data, trees);
        layout = data;
      },
      canopyMaterial(uniforms),
      yieldFrame
    ),
  ]);
  await yieldFrame();
  const group = new THREE.Group();
  group.name = 'Redwood | near field';
  group.add(moss, needles, ...(await ground(textures)));
  await yieldFrame();
  // Let the caller keep the full splat if any part of this assembly fails.
  if (layout?.length !== 2633 * 14) throw new Error('Unexpected redwood sprig layout');
  const trunks = await wood(textures, layout);
  group.add(trunks, sporeStalks(moss));
  await yieldFrame();
  return { group, moss, needles, trunks };
}

export async function loadGrove(textures, uniforms) {
  const [{ group, moss, needles, trunks }, applyVisibility] = await Promise.all([
    buildGroveGeometry(textures, uniforms),
    loadGroveVisibility(),
  ]);
  applyVisibility(moss, needles);
  shadeGrove(moss, needles, trunks);
  await yieldFrame();
  const materials = new Set();
  group.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = false;
    m.frustumCulled = true;
    if (m.isInstancedMesh) m.boundingSphere.radius += 0.05;
    if (!m.material.isShaderMaterial) materials.add(m.material);
  });
  for (const mat of materials) fadeMaterial(mat, uniforms.uGroveCoverage);
  group.userData.updateView = createCanopyView(needles, moss);
  return group;
}
