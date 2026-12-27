// node scripts/bake-room-sources.mjs              (stationary visibility)
// node scripts/bake-room-sources.mjs --sun-bounce (directional sun bounce)
// Integrate stationary emitters once. Each sample rasterizes the union of
// blocker silhouettes into receiver coordinates. Project at the sampled
// emitter point, so blockers in contact stay sharp at every light size.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import * as THREE from 'three';
import { createZabutonMesh } from '../site/experimental/src/v2/zabuton.js';
import {
  BLOCKERS, KOTATSU, REFLECTANCE, SUN_SAMPLES, blockerCorners, luminance, majorSunShadow, solarDirection, windowSun,
} from '../site/experimental/src/v2/roomGeometrySpec.js';

const n = 256,
  samples = 1536;
const { cos, sin, abs, min, max, sqrt, PI } = Math;

// All blockers are convex parts in metres. Keep the room's animated
// subjects, the live redwood and the camera out of these stationary maps.
const solids = [];
const boxes = [];
function box(x, y, z, w, h, d, yaw = 0) {
  const entry = { centre: [x, y, z], size: [w, h, d], yaw };
  boxes.push(entry);
  solids.push(blockerCorners(entry));
}

// Sample support points of the actual rolled hem, shoulders and underside.
// A box here leaves a rectangular black patch under each rounded seat.
function cushion(entry) {
  const large = entry.id === 'zabuton';
  const { centre: [x, , z], yaw } = entry;
  const mesh = createZabutonMesh(...(large ? [.56, .075, .52] : [.42, .062, .4]), new THREE.MeshPhysicalMaterial());
  mesh.rotation.y = yaw;
  mesh.position.set(x, -mesh.geometry.boundingBox.min.y, z);
  mesh.updateMatrix();
  const { position } = mesh.geometry.attributes;
  const vertices = Array.from({length: position.count}, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix));
  const hull = new Set();
  for (const rise of [-8, -1, 0, 1, 8]) {
    for (let i = 0; i < 18; i++) {
      const a = i * PI / 9;
      const d = new THREE.Vector3(cos(a), rise, sin(a));
      hull.add(vertices.reduce((best, p) => p.dot(d) > best.dot(d) ? p : best));
    }
  }
  boxes.push(entry);
  solids.push(Array.from(hull, p => p.toArray()));
}

function furniture() {
  box(0, 0.396, -0.58, 1.55, 0.048, 0.82);
  box(0, 0.2, -0.911, 0.62, 0.284, 0.038);
  box(0, 0.357, -0.917, 0.62, 0.03, 0.055);
  box(0, 0.047, -0.917, 0.62, 0.022, 0.055);
  box(-0.65, 0.446, -0.878, 0.19, 0.052, 0.16, 0.08);
  for (const x of [-0.53, 0.53]) {
    box(x, 0.196, -0.58, 0.444, 0.352, 0.74);
    box(x, 0.018, -0.58, 0.48, 0.036, 0.78);
  }
  for (const entry of BLOCKERS) {
    if (entry.id === 'zabuton' || entry.id.startsWith('cushion-')) cushion(entry);
  }
  box(1.66, 1.258, -1.12, 0.3, 2.444, 1.12);
  for (const z of [-1.662, -0.578]) box(1.66, 0.025, z, 0.3, 0.05, 0.036);
  box(KOTATSU.x, KOTATSU.height / 2, KOTATSU.z, KOTATSU.size, KOTATSU.height, KOTATSU.size);
  box(0.72, 0.066, 1.12, 1.19, 0.132, 1.19);
  box(-1.815, 1.34, 0.92, 0.028, 0.68, 0.54);
  box(-1.58, 0.696, 0.209, 0.22, 0.36, 0.24, 0.44 * PI);
  box(-1.58, 0.018, 0.209, 0.26, 0.018, 0.28, 0.44 * PI);
  for (const z of [0.149, 0.269]) box(-1.58, 0.264, z, 0.03, 0.48, 0.03);
  box(-1.46, 0.21, -0.18, 0.26, 0.42, 0.26);
  box(-1.32, 0.26, -0.78, 0.64, 0.044, 0.5, 0.33);
  for (const x of [-0.26, 0.26]) {
    for (const z of [-0.2, 0.2]) {
      box(
        -1.32 + x * cos(0.33) + z * sin(0.33),
        0.12,
        -0.78 + z * cos(0.33) - x * sin(0.33),
        0.036,
        0.24,
        0.036,
        0.33
      );
    }
  }
}

function garden() {
  box(-1.32, 0.067, 0.86, 0.235, 0.134, 0.185, 0.6);
  box(-1.04, 0.045, 1.1, 0.17, 0.09, 0.15, -0.9);
  // Kasa and carved firebox platform. Integrate the wick between the six pillars.
  for (const [y0, r0, y1, r1] of [
    [0.008, 0.106, 0.085, 0.05],
    [0.085, 0.05, 0.266, 0.048],
    [0.266, 0.048, 0.314, 0.098],
    [0.314, 0.098, 0.336, 0.094],
    [0.432, 0.074, 0.45, 0.156],
    [0.45, 0.156, 0.52, 0.035],
  ]) {
    const points = [];
    for (let k = 0; k < 20; k++) {
      const u = cos((k * PI) / 10),
        v = sin((k * PI) / 10);
      points.push([-1.38 + u * r0, y0, 1.3 + v * r0], [-1.38 + u * r1, y1, 1.3 + v * r1]);
    }
    solids.push(points);
  }
  for (let k = 0; k < 6; k++) {
    const a = (k * PI) / 3;
    box(-1.38 + 0.058 * cos(a), 0.386, 1.3 + 0.058 * sin(a), 0.015, 0.104, 0.015, -a);
  }
}

// Planar coordinates in pixels and signed distance inward in metres.
const u = (x) => (x / 3.66 + 0.5) * n,
  v = (y) => (y / 2.95) * n;
const receivers = [
  ([x, y, z]) => [u(x), u(z), y],
  ([x, y, z]) => [u(z), v(y), x + 1.83],
  ([x, y, z]) => [u(x), v(y), 1.83 - z],
];

// Clip the convex shape at the source plane. Every edge crossing lies
// among the pairwise chords, so no mesh indices are needed for the hull.
function silhouette([x, y, h], vertices) {
  const front = [],
    back = [];
  for (const p of vertices) (h - p[2] > 0.0001 ? front : back).push(p);
  const projected = [];
  for (const p of front) {
    const scale = h / (h - p[2]);
    projected.push([x + (p[0] - x) * scale, y + (p[1] - y) * scale]);
    for (const q of back) {
      const t = (h - 0.0001 - p[2]) / (q[2] - p[2]);
      projected.push([
        x + (p[0] - x + t * (q[0] - p[0])) * h * 1e4,
        y + (p[1] - y + t * (q[1] - p[1])) * h * 1e4,
      ]);
    }
  }
  return projected;
}

function halfHull(sorted) {
  const hull = [];
  for (const p of sorted) {
    while (hull.length >= 2) {
      const a = hull.at(-2),
        b = hull.at(-1);
      if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
      hull.pop();
    }
    hull.push(p);
  }
  hull.pop();
  return hull;
}

const low = new Float64Array(n),
  high = new Float64Array(n);
function raster(mask, vertices) {
  if (vertices.length < 3) return;
  vertices.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (vertices[0][0] >= n || vertices.at(-1)[0] <= 0) return;
  const hull = halfHull(vertices).concat(halfHull(vertices.reverse()));
  let first = n,
    last = 0;
  for (let i = 0; i < hull.length; i++) {
    let a = hull[i],
      b = hull[(i + 1) % hull.length];
    const edge = a[1] > b[1] ? low : high;
    if (a[1] > b[1]) [a, b] = [b, a];
    const start = max(0, Math.ceil(a[1] - 0.5)),
      end = min(n, Math.ceil(b[1] - 0.5));
    first = min(first, start);
    last = max(last, end);
    const slope = (b[0] - a[0]) / (b[1] - a[1]);
    for (let j = start; j < end; j++) edge[j] = a[0] + slope * (j + 0.5 - a[1]);
  }
  for (let j = first; j < last; j++) {
    const start = max(0, Math.ceil(low[j] - 0.5)),
      end = min(n, Math.ceil(high[j] - 0.5));
    if (start < end) mask.fill(0, j * n + start, j * n + end);
  }
}

// Low discrepancy samples of the hallway pane, 20 cm task diffuser,
// lantern shade and three clear sections of the main window.
const axis = new THREE.Vector3(1.29, -0.82, -0.4).normalize();
const e1 = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
const e2 = axis.clone().cross(e1);
function emitter(channel, i) {
  const t = (i + 0.5) / samples,
    s = ((i + 0.5) * 0.6180339887498949) % 1;
  if (channel === 0) return [1.83, 0.04 + t * 2.87, 0.19 + (s - 0.5) * 1.16];
  const a = s * 2 * PI;
  if (channel === 1) {
    const r = 0.1 * sqrt(t);
    return new THREE.Vector3(-1.24, 1.18, -0.18)
      .addScaledVector(e1, r * cos(a))
      .addScaledVector(e2, r * sin(a))
      .toArray();
  }
  if (channel === 2) return [-1.38 + 0.005 * cos(a), 0.371 + 0.026 * t, 1.3 + 0.005 * sin(a)];
  let x = (s - 0.5) * (3.518 - 0.124);
  if (abs(x) > 1.129) x += 0.062 * Math.sign(x);
  return [x, 0.09 + t * 2.74, -1.83];
}

const pixels = n * n;
const sheet = Buffer.alloc(pixels * 12);
function expose(row, channel) {
  const local = receivers[row],
    shapes = solids.map((parts) => parts.map(local));
  const mask = new Uint8Array(pixels),
    exposure = new Float64Array(pixels);
  const unobstructed = new Float64Array(pixels);
  const unit = 3.66 / n,
    rise = row ? 2.95 / n : unit;
  for (let i = 0; i < samples; i++) {
    const origin = local(emitter(channel, i));
    mask.fill(1);
    for (const vertices of shapes) raster(mask, silhouette(origin, vertices));
    const [u, v, z] = origin;
    for (let j = 0, k = 0; j < n; j++) {
      const dy = (v - j - 0.5) * rise;
      for (let x = 0; x < n; x++, k++) {
        if (channel === 1 || channel === 2) {
          exposure[k] += mask[k];
          continue;
        }
        // Integrate projected solid angle of each large emitter. Bound
        // the kernel at the wall to keep sub-texel grazing rays stable.
        const dx = (u - x - 0.5) * unit;
        const r2 = max(0.015, dx * dx + dy * dy + z * z);
        const weight = (projectedDistance(channel, row, dx, dy, z) * z) / (r2 * r2);
        unobstructed[k] += weight;
        exposure[k] += mask[k] * weight;
      }
    }
  }
  const offset = channel === 3 ? 9 * pixels + row : 3 * pixels * row + channel;
  // Hallway attenuation already comes from the spill and spot lights.
  // Store the visible fraction there, absolute sky irradiance elsewhere.
  const normal = channel === 3 ? (samples * PI) / (3.394 * 2.74) : samples;
  for (let k = 0; k < pixels; k++) {
    const total = channel === 0 ? unobstructed[k] : normal;
    sheet[offset + 3 * k] = min(255, Math.round((exposure[k] * 255) / total));
  }
}

function projectedDistance(channel, row, dx, dy, z) {
  if (channel === 0) return row === 1 ? z : dx;
  if (row === 0) return -dy;
  return row === 1 ? -dx : z;
}

// The boxes rasterized by this bake, for the geometry agreement test
// against roomGeometrySpec.js (scripts/test-sanctuary-lighting.mjs).
export function visibilityBoxes() {
  solids.length = boxes.length = 0;
  furniture();
  garden();
  return boxes.slice();
}

// ---------------------------------------------------------------------------
// Directional sun bounce. The Cycles transport (bake_sanctuary_light.py) has
// one sun, at 13:00. For each SUN_SAMPLES direction and for that reference,
// find the sunlit patches through the window frame and the major blockers
// (the same windowSun and penumbra twins as the shaders), reflect them with
// the calibrated bake reflectance and gather one bounce onto the five
// transport islands. Store sample / reference, so the runtime keeps the
// Cycles calibration and only redistributes it as the sun moves. The bounce
// leg is unoccluded, which largely cancels in the ratio.
export const SUN_ISLAND = 80;
const SUN_GATHER = 40;
const CYCLES_SUN_HOUR = 13;
const RATIO_RANGE = 4;

const rho = (name) => luminance(REFLECTANCE[name].bake);
function sunPatches() {
  const patches = [];
  const step = 0.06;
  function plane(origin, a, b, spanA, spanB, normal, reflectance) {
    const na = Math.max(1, Math.round(spanA / step)),
      nb = Math.max(1, Math.round(spanB / step));
    const area = (spanA / na) * (spanB / nb);
    for (let i = 0; i < na; i++) {
      for (let j = 0; j < nb; j++) {
        const s = (i + 0.5) / na - 0.5,
          t = (j + 0.5) / nb - 0.5;
        const p = origin.map((o, k) => o + a[k] * s * spanA + b[k] * t * spanB);
        const r = typeof reflectance === 'function' ? reflectance(p) : reflectance;
        if (r > 0) patches.push({ p, n: normal, area, rho: r });
      }
    }
  }
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  plane([0, 0.001, 0], X, Z, 3.66, 3.66, Y, rho('carpet'));
  plane([0, 0.421, -0.58], X, Z, 1.55, 0.82, Y, rho('slate'));
  plane([KOTATSU.x, KOTATSU.height + .001, KOTATSU.z], X, Z, KOTATSU.size, KOTATSU.size, Y, rho('quilt'));
  plane([-1.829, 1.475, 0], Z, Y, 3.66, 2.95, X, rho('plaster'));
  plane([0, 1.475, 1.829], X, Y, 3.66, 2.95, [0, 0, -1], rho('plaster'));
  // East wall: walnut bookcase face, glass hall pane (no diffuse bounce).
  plane([1.829, 1.475, 0], Z, Y, 3.66, 2.95, [-1, 0, 0], ([, y, z]) =>
    z > -1.68 && z < -0.56 && y < 2.48 ? rho('walnut') : z > -0.42 && z < 0.8 ? 0 : rho('plaster'));
  return patches;
}

function sunlit(patches, toSun) {
  return patches
    .map((q) => {
      const cos = q.n[0] * toSun[0] + q.n[1] * toSun[1] + q.n[2] * toSun[2];
      if (cos <= 0) return null;
      const open = windowSun(q.p, toSun);
      if (open <= 0) return null;
      const [visible] = majorSunShadow(q.p, toSun);
      const radiosity = q.rho * cos * open * visible * q.area;
      return radiosity > 0 ? { p: q.p, n: q.n, w: radiosity } : null;
    })
    .filter(Boolean);
}

// Receiver point and normal for island `row` at island coordinates (u, v),
// matching indirectLight.js attachPlane() and the desk worktop mapping.
export function islandPoint(row, u, v) {
  if (row === 0) return [[(u - 0.5) * 3.66, 0, (v - 0.5) * 3.66], [0, 1, 0]];
  if (row === 1) return [[-1.83, v * 2.95, (u - 0.5) * 3.66], [1, 0, 0]];
  if (row === 2) return [[(u - 0.5) * 3.66, v * 2.95, 1.83], [0, 0, -1]];
  if (row === 3) return [[(u - 0.5) * 3.66, 2.95, (v - 0.5) * 3.66], [0, -1, 0]];
  return [[u * 1.55 - 0.775, 0.42, v * 0.82 - 0.99], [0, 1, 0]];
}

function gather(row, emitters) {
  const out = new Float64Array(SUN_GATHER * SUN_GATHER);
  for (let j = 0; j < SUN_GATHER; j++) {
    for (let i = 0; i < SUN_GATHER; i++) {
      const [P, N] = islandPoint(row, (i + 0.5) / SUN_GATHER, (j + 0.5) / SUN_GATHER);
      let E = 0;
      for (const { p, n, w } of emitters) {
        const dx = p[0] - P[0], dy = p[1] - P[1], dz = p[2] - P[2];
        const r2 = Math.max(0.01, dx * dx + dy * dy + dz * dz);
        const r = Math.sqrt(r2);
        const cr = (N[0] * dx + N[1] * dy + N[2] * dz) / r;
        const ce = -(n[0] * dx + n[1] * dy + n[2] * dz) / r;
        if (cr > 0 && ce > 0) E += (w * cr * ce) / (PI * r2);
      }
      out[j * SUN_GATHER + i] = E;
    }
  }
  return out;
}

function upsample(field, to) {
  const from = SUN_GATHER,
    out = new Float64Array(to * to);
  for (let j = 0; j < to; j++) {
    const y = Math.min(from - 1, Math.max(0, ((j + 0.5) * from) / to - 0.5));
    const y0 = Math.floor(y), y1 = Math.min(from - 1, y0 + 1), ty = y - y0;
    for (let i = 0; i < to; i++) {
      const x = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / to - 0.5));
      const x0 = Math.floor(x), x1 = Math.min(from - 1, x0 + 1), tx = x - x0;
      const a = field[y0 * from + x0] * (1 - tx) + field[y0 * from + x1] * tx;
      const b = field[y1 * from + x0] * (1 - tx) + field[y1 * from + x1] * tx;
      out[j * to + i] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

export function bakeSunBounce(size = SUN_ISLAND) {
  const patches = sunPatches();
  const reference = sunlit(patches, solarDirection(CYCLES_SUN_HOUR));
  const samples = SUN_SAMPLES.map(({ direction }) => sunlit(patches, direction));
  const bytes = new Uint8Array(5 * size * size * 4);
  const stats = [];
  for (let row = 0; row < 5; row++) {
    const ref = upsample(gather(row, reference), size);
    let mean = 0;
    for (const v of ref) mean += v / ref.length;
    const eps = 0.05 * mean + 1e-9;
    const ratios = samples.map((emitters) => upsample(gather(row, emitters), size));
    const island = row * size * size * 4;
    const rowStats = [0, 0, 0, 0];
    for (let k = 0; k < size * size; k++) {
      for (let c = 0; c < 4; c++) {
        const ratio = Math.min(RATIO_RANGE, Math.max(0, (ratios[c][k] + eps) / (ref[k] + eps)));
        bytes[island + 4 * k + c] = Math.min(255, Math.round((ratio / RATIO_RANGE) * 255));
        rowStats[c] += ratio / (size * size);
      }
    }
    stats.push(rowStats);
  }
  return { bytes, stats, sunlit: [reference.length, ...samples.map((s) => s.length)] };
}

const direct = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct && process.argv.includes('--sun-bounce')) {
  const { bytes, stats, sunlit: counts } = bakeSunBounce();
  const output = new URL('../site/experimental/assets/v4/indirect-sun.rgba', import.meta.url);
  writeFileSync(output, bytes);
  console.log('Sunlit patches (13:00 reference, then samples)', counts.join(' '));
  stats.forEach((row, i) => console.log('Island', i, 'mean ratio', row.map((v) => v.toFixed(3)).join(' ')));
  console.log('Directional sun bounce', bytes.length, 'bytes');
} else if (direct) {
  furniture();
  garden();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) expose(r, c);
  }
  const output = new URL('../site/experimental/assets/v4/room-sources.webp', import.meta.url);
  const info = await sharp(sheet, { raw: { width: n, height: 4 * n, channels: 3 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(fileURLToPath(output));
  console.log('Office visibility texture', info.size, 'bytes');
}
