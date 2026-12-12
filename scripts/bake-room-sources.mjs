// node scripts/bake-room-sources.mjs
// Integrate stationary emitters once. Each sample rasterizes the union of
// blocker silhouettes into receiver coordinates. Project at the sampled
// emitter point, so blockers in contact stay sharp at every light size.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as THREE from 'three';

const n = 256,
  samples = 1536;
const { cos, sin, abs, min, max, sqrt, PI } = Math;

// All blockers are convex parts in metres. Keep the room's animated
// subjects, the live redwood and the camera out of these stationary maps.
const solids = [];
function box(x, y, z, w, h, d, yaw = 0) {
  const points = [];
  for (const a of [-w / 2, w / 2]) {
    for (const b of [-d / 2, d / 2]) {
      const u = x + a * cos(yaw) + b * sin(yaw),
        v = z + b * cos(yaw) - a * sin(yaw);
      points.push([u, y - h / 2, v], [u, y + h / 2, v]);
    }
  }
  solids.push(points);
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
  box(0, 0.045, 0.14, 0.51, 0.09, 0.47, 0.04);
  box(1.66, 1.258, -1.12, 0.3, 2.428, 1.12);
  for (const z of [-1.662, -0.578]) box(1.66, 0.025, z, 0.3, 0.05, 0.036);
  box(0.72, 0.19, 1.12, 1.044, 0.38, 1.044);
  box(0.72, 0.066, 1.12, 1.19, 0.132, 1.19);
  for (const [x, z, yaw] of [
    [0.1, 1.12, 0.14],
    [0.74, 0.52, 0.05],
    [1.3, 1.16, -0.12],
  ]) {
    box(x, 0.035, z, 0.43, 0.07, 0.4, yaw);
  }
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
