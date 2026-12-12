import { createCanopyView } from './canopyView.js';
import { canopyMaterial, loadGroveVisibility } from './canopyLight.js';
import { unit, yaw, leader, tiers } from './domotoStudy.js';
import { potDisplay, mossCover, soilHeight } from './domotoPot.js';
import * as THREE from 'three';
import { makeSprigs } from './redwoodFoliage3D.js';
import { makeTufts } from './kyotoMoss3D.js';

const X = -1.32,
  Z = -0.78,
  TAU = Math.PI * 2;
const V = THREE.Vector3;
const { sin, cos, max, min, pow, exp } = Math;
const smooth = THREE.MathUtils.smoothstep;

function rootShade(x, z) {
  return 1 - 0.79 * exp(-(x * x + z * z) / 0.0028);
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

function barkCleft(a, t, phase) {
  const grain = 13 * a + phase + 1.2 * sin(13 * t + 4 * a) + 0.5 * sin(28 * t + 3 * a);
  const split = 0.5 + 0.5 * cos(6 * a - 34 * t + phase + 1.1 * sin(9 * a + 5 * t));
  const secondary = sin(2 * grain + 1.6 * sin(19 * a + t * 31));
  return (
    pow(0.5 + 0.5 * sin(grain), 5) * (0.47 + 0.56 * split) + 0.42 * split * pow(0.5 + 0.5 * secondary, 4)
  );
}

function branchBuilder(bark) {
  // Open tube bases terminate within another surface. Keep UVs unwrapped
  // across the seam so the bark grain runs along each stem.
  function* rings(points, radii, n, phase, lobes) {
    let last,
      tangent,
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
      // Parallel transport keeps a split from spinning around a vertical shoot.
      const u =
        tangent ?? new V().crossVectors(axis, Math.abs(axis.x) < 0.8 ? new V(1, 0, 0) : new V(0, 1, 0));
      u.addScaledVector(axis, -axis.dot(u)).normalize();
      tangent = u;
      const v = new V().crossVectors(axis, u);
      const row = [];
      for (let s = 0; s <= n; s++) {
        const a = (s * TAU) / n;
        const fissure = trunk
          ? 0.6 * sin(7 * (a + t * 1.65) + phase) + 0.4 * cos(13 * a + 17 * t + phase * 0.7)
          : 0;
        const flare = trunk
          ? exp(-t * 11.5) * (0.39 * pow(0.5 + 0.5 * sin(-a * lobes + phase + t * 1.4), 1.75) - 0.14)
          : 0;
        // Deeper, narrow longitudinal clefts have darker exposed fibres.
        // They twist slowly along the bole and split near the root crown.
        const split = trunk ? barkCleft(a, t, phase) : 0.5 * barkCleft(a, t * 0.2, phase);
        const r = radii[i] * (1 + 0.08 * fissure - 0.086 * split) * (1 + flare);
        const q = p
          .clone()
          .addScaledVector(u, r * cos(a))
          .addScaledVector(v, r * sin(a));
        const shade =
          (trunk ? 0.83 + 0.25 * smooth(t, 0.02, 0.48) : 0.69) *
          (0.9 + 0.35 * fissure + 0.12 * cos(19 * a + sin(5 * a + t * 14) * 2 + t * 4)) *
          max(0.035, 1 - 0.74 * split);
        row.push(
          bark.point(
            q.x,
            q.y,
            q.z,
            [shade, 0.81 * shade, 0.7 * shade],
            s / n + phase + 0.014 * sin(6 * a + 34 * t + phase),
            distance * 3.15 + phase * 0.3 + 0.023 * sin(a * 4 - 11 * t)
          )
        );
        if (last && s) {
          bark.tri(last[s - 1], last[s], row[s - 1]);
          bark.tri(row[s - 1], last[s], row[s]);
        }
      }
      last = row;
      if (trunk && i % 40 === 39) yield;
    }
  }
  // Small stems fit one task. Only the deeply tessellated leader
  // needs to hand control back to the animation loop between rings.
  function tube(points, radii, n, phase = 0) {
    rings(points, radii, n, phase, 0).next();
  }
  tube.leader = async (stem, widths) => {
    const chunks = rings(stem, widths, 96, 5.8, 8);
    while (!chunks.next().done) await yieldFrame();
  };
  return tube;
}

function rootFlares(tube) {
  for (let j = 0; j < 9; j++) {
    const path = [],
      widths = [];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14,
        a = 0.4 + (TAU * j) / 9 + 0.17 * sin(j * 4 + t * 3);
      const r = 0.004 + t * (0.077 + 0.02 * sin(j * 5));
      const x = r * cos(a),
        z = r * sin(a);
      const y = soilHeight(x, z) + (0.038 + 0.009 * cos(j * 2)) * (1 - t) ** 2.8 - 0.005 * t;
      path.push(new V(X + x, y, Z + z));
      widths.push(0.0004 + 0.014 * pow(1 - t, 1.35) * (1 + 0.26 * sin(8 * t + 4 * j)));
    }
    tube(path, widths, 14, j * 0.42);
  }
}

const point = ([x, y, z]) => new V(X + (x - 424) * unit, 0.366 + (1045 - y) * unit, Z + z * unit);
const axis = new V(0, 0, 1);
const up = new V(0, 1, 0);

function shoot(data, at, outward, elev, hue, rnd) {
  const a = outward + 3.65 * (rnd() - 0.5);
  const inclination = elev + rnd() * 0.93;
  const dir = new V(sin(a) * cos(inclination), sin(inclination), cos(a) * cos(inclination));
  const side = new V().crossVectors(up, dir).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(side, new V().crossVectors(dir, side), dir)
  );
  q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, (rnd() - 0.5) * 1.85));
  const scale = unit * (22 + 21 * rnd()),
    r = rnd();
  const kind = Number(r >= 0.44) + Number(r >= 0.67) + Number(r >= 0.92);
  data.push(
    at.x,
    at.y,
    at.z,
    q.x,
    q.y,
    q.z,
    q.w,
    scale * (0.75 + 0.39 * rnd()),
    scale,
    scale,
    0.77 + 0.23 * rnd(),
    hue * 0.55 + rnd() * 0.45,
    kind,
    rnd()
  );
}

// Shoot fans share a woody fork. Distribute them through the pad in
// depth, with upward new shoots at the ends and older, flatter ones below.
function fan(tube, data, path, pad, rnd) {
  const [x, y, z, w, h, d] = pad;
  const count = Math.round(3 + w * 0.1 + d * 0.041);
  const centre = point([x, y, z]);
  const heading = Math.atan2(x - 416, z);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + rnd() * 0.83;
    const r = Math.sqrt((i + rnd()) / count);
    const end = point([x + cos(a) * w * r, y + h * (0.7 + r * 0.5 - rnd() * 1.75), z + sin(a) * d * r]);
    const origin = path.reduce((p, q) => (q.distanceToSquared(end) < p.distanceToSquared(end) ? q : p));
    const fork = origin.clone().lerp(end, 0.4 + 0.28 * rnd());
    fork.y += unit * (5 - 12 * rnd());
    fork.z += unit * 24 * (rnd() - 0.5);
    const knuckle = origin.clone().lerp(fork, 0.52);
    knuckle.y += unit * (3 + 5 * sin(i + z));
    tube([origin, knuckle, fork, end], [0.00125, 0.0009, 0.00075, 0.00032], 5, a);
    const second = end.clone().lerp(centre, 0.23);
    second.x += unit * (rnd() - 0.5) * 35;
    second.y += unit * (rnd() - 0.6) * 21;
    second.z += unit * (rnd() - 0.5) * 49;
    tube([fork, second], [0.00086, 0.00027], 4, a);
    const hue = 0.21 + 0.68 * rnd();
    const lift = -0.11 + 0.29 * rnd() + (y < 180 ? 0.26 : 0);
    for (let k = 0; k < 5; k++)
      shoot(data, k < 3 ? end : k === 4 ? fork : second, heading + 0.55 * sin(a), lift, hue, rnd);
  }
}

function bough(tube, stem, data, tier, rnd) {
  const [y, r, path, ...pads] = tier;
  const height = point([424, y, 0]).y;
  const base = stem.reduce((p, q) => (Math.abs(q.y - height) < Math.abs(p.y - height) ? q : p));
  const curve = new THREE.CatmullRomCurve3([base, ...path.map(point)]);
  const joints = curve.getPoints(6 * path.length);
  const radii = joints.map((p, i) => {
    const t = i / (joints.length - 1);
    p.y += unit * 2.3 * sin(t * 35 + y) * sin(Math.PI * t);
    p.z += unit * 3 * sin(t * 18 + y);
    return (
      unit *
      (0.44 + r * (1 - t) ** 1.45 * (1 + 0.42 * exp(-t * 17) + 0.15 * sin(t * 19) + 0.071 * cos(t * 38)))
    );
  });
  tube(joints, radii, 13, rnd() * 5);
  for (const pad of pads) fan(tube, data, joints, pad, rnd);
}

async function woodyAxis(tube) {
  const line = new THREE.CatmullRomCurve3(leader.map(point));
  const samples = 9 * (leader.length - 1);
  const stem = line.getPoints(samples);
  const widths = stem.map((p, i) => {
    const j = Math.min(leader.length - 2, Math.floor(i / 9));
    return unit * THREE.MathUtils.lerp(leader[j][3], leader[j + 1][3], i / 9 - j);
  });
  await tube.leader(stem, widths);
  rootFlares(tube);
  // Small burls and healed cuts on the otherwise bare stretch of bole.
  for (const [x, y, z, r] of [
    [461, 999, 18, 22],
    [416, 1003, 36, 20],
    [426, 939, 20, 14],
    [445, 789, 12, 9],
    [411, 688, 12, 8],
    [409, 498, 14, 8],
  ]) {
    const path = [
      [428, y + 9, 0],
      [x, y, z],
      [x - 1, y - 4, z + r * 0.5],
      [x - 2, y - 5, z + r * 0.75],
      [x - 2, y - 5, z + r * 0.54],
    ];
    tube(
      path.map(point),
      [0.38, 1, 0.81, 0.55, 0.01].map((f) => f * r * unit),
      18,
      y
    );
  }
  return stem;
}

async function wood(textures, rnd) {
  const bark = batch(),
    data = [];
  const tube = branchBuilder(bark);
  const stem = await woodyAxis(tube);
  await yieldFrame();
  for (const [i, tier] of tiers.entries()) {
    bough(tube, stem, data, tier, rnd);
    if (i % 7 === 6) await yieldFrame();
  }
  await yieldFrame();
  const trunks = bark.finish('Redwood | trunks, roots and boughs', {
    ...textures.bark,
    normalScale: new THREE.Vector2(0.89, 0.89),
    roughness: 0.92,
  });
  return { trunks, layout: new Float32Array(data) };
}

function ground(rnd) {
  const data = [];
  for (let i = 0; i < 15800; i++) {
    const a = TAU * rnd(),
      r = Math.sqrt(rnd());
    const x = 0.162 * r * cos(a),
      z = 0.113 * r * sin(a);
    const density = mossCover(x, z);
    if (rnd() > density || x * x + z * z < 0.0013) continue;
    const y = soilHeight(x, z);
    const normal = new V(y - soilHeight(x + 0.001, z), 0.001, y - soilHeight(x, z + 0.001)).normalize();
    const scale = (0.0016 + 0.0033 * rnd()) * (0.65 + 0.55 * density);
    data.push(X + x, y - 0.00032, Z + z, ...normal.toArray(), scale, rnd());
  }
  return new Float32Array(data);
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
    const length = 0.006 + 0.002 * (1 + cos(i * 10.3));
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
function shadeGrove(moss, needles) {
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
  const m = moss.instanceMatrix.array,
    ao = moss.geometry.attributes.aTuftAO.array;
  for (let i = 0; i < moss.count; i++) {
    const x = m[16 * i + 12] - X,
      z = m[16 * i + 14] - Z;
    ao[i] = rootShade(x, z) * (0.66 + 0.34 * exp(-0.05 * canopy[index(m, i)]));
  }
}

// Modulate the scanned bark with irregular ridges, and the unglazed
// pottery with fine traces from the wheel. Resolve only marks wider
// than a pixel, keeping the rim free of moire during camera moves.
function surfaceGrain(mesh) {
  const mat = mesh.material;
  if (!mat.normalMap) return;
  const clay = mesh.name === 'Domoto | stoneware';
  if (!clay && !mesh.name.includes('trunks')) return;
  const variation = clay
    ? `
    vec2 st = vNormalMapUv;
    float grain = texture2D(normalMap,st*vec2(1.3,2.7)).g-.5;
    float wheel = st.y*730. + sin(13.*st.x) + 1.4*grain;
    float line = sin(wheel)*(1.-smoothstep(.65,2.3,fwidth(wheel)));
    diffuseColor.rgb *= 1.+grain*.88 + .042*line;
  `
    : `
    vec2 st = vMapUv;
    vec3 wood = texture2D(map, st*vec2(.56,.32)+.43).rgb;
    float vein = st.x*63.+.76*sin(st.x*21.+st.y*3.)+wood.r*10.;
    float split = pow(.5+.5*sin(vein),5.) * (1.-smoothstep(.85,3.5,fwidth(vein)));
    diffuseColor.rgb *= clamp(.47+wood.r*4.5,.54,1.7) * (1.-.47*split);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.36,.29,.20),.38*smoothstep(.19,.42,wood.g));
  `;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\n' + variation
    );
  };
  mat.customProgramCacheKey = () => (clay ? 'domoto-clay' : 'domoto-wood');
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
  let seed = 1391960;
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const { trunks, layout } = await wood(textures, rnd);
  await yieldFrame();
  const mossData = ground(rnd);
  await yieldFrame();
  const moss = await makeTufts(mossData, canopyMaterial(uniforms, true), yieldFrame);
  const needles = await makeSprigs(layout, canopyMaterial(uniforms), yieldFrame);
  await yieldFrame();
  const group = new THREE.Group();
  group.name = 'Redwood | near field';
  group.add(moss, needles, trunks, sporeStalks(moss));
  await yieldFrame();
  group.add(...(await potDisplay(textures, yieldFrame)));
  await yieldFrame();
  // Bake the orientation into world-space attributes: both the offline
  // visibility pass and the close-up view culler read those arrays directly.
  const turn = new THREE.Matrix4()
    .makeTranslation(X, 0, Z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw))
    .multiply(new THREE.Matrix4().makeTranslation(-X, 0, -Z));
  const m = new THREE.Matrix4();
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (!mesh.isInstancedMesh) return void mesh.geometry.applyMatrix4(turn);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      mesh.setMatrixAt(i, m.premultiply(turn));
    }
    mesh.computeBoundingSphere();
  });
  await yieldFrame();
  return { group, moss, needles, trunks };
}

export async function loadGrove(textures, uniforms) {
  const [{ group, moss, needles }, applyVisibility] = await Promise.all([
    buildGroveGeometry(textures, uniforms),
    loadGroveVisibility(),
  ]);
  applyVisibility(moss, needles, group);
  shadeGrove(moss, needles);
  await yieldFrame();
  const materials = new Set();
  group.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = false;
    m.frustumCulled = true;
    if (m.isInstancedMesh) m.boundingSphere.radius += 0.05;
    if (!m.material.isShaderMaterial) {
      surfaceGrain(m);
      materials.add(m.material);
    }
  });
  for (const mat of materials) fadeMaterial(mat, uniforms.uGroveCoverage);
  group.userData.updateView = createCanopyView(needles, moss);
  return group;
}
