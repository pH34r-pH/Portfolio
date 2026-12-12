// node scripts/bake_grove_visibility.mjs [--check]
// Trace the actual solid foliage and branch silhouettes in light space.
// The phone needs only six four-bit visibility values per sample.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { geometry, grove } from './grove_geometry.mjs';
import { Vector3 } from 'three';

const output = new URL('../site/experimental/assets/v17_splats/domoto-visibility.bin', import.meta.url);
const size = 2048;
const center = new Vector3(-1.32, 0.62, -0.78);
const lamp = new Vector3(-1.24, 1.18, -0.18);

function view(hour, direction) {
  const azimuth = (hour - 11) * 0.207;
  const elevation = ((hour - 5.5) * Math.PI) / 14.5;
  const sun = new Vector3(4.86 * Math.sin(azimuth) + 0.15, 0.83 + 2.24 * Math.sin(elevation), -4.67);
  const forward = direction ?? (hour ? sun : lamp.clone().sub(center)).normalize();
  const right = new Vector3(forward.z, 0, -forward.x).normalize();
  const up = new Vector3().crossVectors(forward, right);
  const distance = lamp.distanceTo(center);
  const p = new Vector3();
  return ({ xyz, screen }) => {
    for (let k = 0; k < xyz.length; k += 3) {
      p.fromArray(xyz, k).sub(center);
      const d = p.dot(forward);
      const scale = hour ? size / 0.96 : (size * distance) / (1.36 * (distance - d));
      screen[k] = size / 2 + p.dot(right) * scale;
      screen[k + 1] = size / 2 + p.dot(up) * scale;
      screen[k + 2] = d;
      assert(screen[k] >= 0 && screen[k] < size - 1 && screen[k + 1] >= 0 && screen[k + 1] < size - 1);
    }
  };
}

function triangle(depth, points, a, b, c) {
  const ax = points[a],
    ay = points[a + 1],
    az = points[a + 2];
  const bx = points[b] - ax,
    by = points[b + 1] - ay,
    bz = points[b + 2] - az;
  const cx = points[c] - ax,
    cy = points[c + 1] - ay,
    cz = points[c + 2] - az;
  const det = bx * cy - by * cx;
  if (Math.abs(det) < 0.00001) return;
  const left = Math.ceil(ax + Math.min(0, bx, cx)),
    right = ax + Math.max(0, bx, cx);
  const top = Math.ceil(ay + Math.min(0, by, cy)),
    bottom = ay + Math.max(0, by, cy);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const u = ((x - ax) * cy - (y - ay) * cx) / det;
      const v = ((y - ay) * bx - (x - ax) * by) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const k = y * size + x;
      depth[k] = Math.max(depth[k], az + u * bz + v * cz);
    }
  }
}

function rasterize(depth, { screen, count, stride, index }) {
  for (let i = 0; i < count; i++) {
    const base = i * stride;
    for (let j = 0; j < index.length; j += 3)
      triangle(depth, screen, 3 * (base + index[j]), 3 * (base + index[j + 1]), 3 * (base + index[j + 2]));
  }
}

function measure(depth, { screen, count, stride, attr }, tip) {
  const light = new Float32Array(count);
  const samples = [];
  for (let i = 0; i < stride; ++i) {
    if (attr.aBlade && attr.position.getZ(i) >= 0.54 !== tip) continue;
    if (attr.aTuftHue && attr.position.getY(i) < 0.54) continue;
    samples.push(3 * i);
  }
  for (let i = 0; i < count; ++i) {
    let visible = 0;
    for (const sample of samples) {
      const p = 3 * i * stride + sample;
      const k = Math.round(screen[p]) + size * Math.round(screen[p + 1]);
      if (screen[p + 2] + 0.0012 >= depth[k]) visible++;
    }
    light[i] = Math.round((visible / samples.length) * 15);
  }
  return light;
}

// Cosine-weighted ambient visibility on the fixed surfaces. Integrate
// once over the same foliage silhouettes as the moving-light samples.
// The lower hemisphere receives only weak bounce light from the stand.
function accumulate(mesh, dir, depth, hits, weights, base) {
  const { screen, attr, stride } = mesh;
  const n = new Vector3();
  for (let i = 0; i < stride; i++) {
    n.fromBufferAttribute(attr.normal, i);
    const cosine = n.dot(dir);
    if (cosine <= 0) continue;
    const weight = cosine * (0.22 + 0.78 * Math.max(0, dir.y));
    weights[base + i] += weight;
    const p = 3 * i;
    const k = Math.round(screen[p]) + size * Math.round(screen[p + 1]);
    if (screen[p + 2] + 0.00042 / Math.max(0.25, cosine) >= depth[k]) hits[base + i] += weight;
  }
}

function ambient(scene, solids, depth) {
  const samples = 56;
  const count = solids.reduce((n, mesh) => n + mesh.stride, 0);
  const hits = new Float32Array(count),
    weights = new Float32Array(count);
  for (let i = 0; i < samples; i++) {
    const y = 1 - (2 * (i + 0.5)) / samples;
    const r = Math.sqrt(1 - y * y),
      a = i * Math.PI * (3 - Math.sqrt(5));
    const dir = new Vector3(r * Math.cos(a), y, r * Math.sin(a));
    scene.forEach(view(12, dir));
    depth.fill(-Infinity);
    for (const mesh of scene) rasterize(depth, mesh);
    let offset = 0;
    for (const mesh of solids) {
      accumulate(mesh, dir, depth, hits, weights, offset);
      offset += mesh.stride;
    }
  }
  const result = Buffer.alloc(count);
  for (let i = 0; i < count; i++) result[i] = Math.round((255 * hits[i]) / (weights[i] || 1));
  return result;
}

async function bake() {
  const { moss, needles, group } = await grove();
  const plants = [...needles.children, moss].map(geometry);
  const solids = group.children.filter((m) => m.isMesh && !m.isInstancedMesh).map(geometry);
  const scene = [...plants, ...solids];
  const depth = new Float32Array(size * size);
  const result = Buffer.alloc(3 * (moss.count + needles.children.reduce((n, m) => n + 2 * m.count, 0)));
  for (const [angle, hour] of [6.5, 9, 11, 13, 17.5, 0].entries()) {
    scene.forEach(view(hour));
    depth.fill(-Infinity);
    for (const mesh of scene) rasterize(depth, mesh);
    let pos = angle >> 1;
    for (const plant of plants) {
      for (const tip of plant.attr.aBlade ? [false, true] : [false]) {
        const values = measure(depth, plant, tip);
        for (const v of values) {
          result[pos] |= v << ((angle & 1) * 4);
          pos += 3;
        }
      }
    }
  }
  return Buffer.concat([result, ambient(scene, solids, depth)]);
}

const visibility = await bake();
if (process.argv.includes('--check')) {
  assert(visibility.equals(readFileSync(output)), 'Regenerate the committed light transport bake');
} else {
  writeFileSync(output, visibility);
}
console.log('Grove visibility', visibility.length, 'bytes');
