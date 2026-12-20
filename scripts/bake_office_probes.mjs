// Extend the four light groups of bake_sanctuary_light.py across the room.
// Each grid cell holds the first four coefficients of diffuse irradiance.
// Keep this deterministic and CPU only. No Blender or browser is required.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { REFLECTANCE, luminance } from '../site/experimental/src/v2/roomGeometrySpec.js';

const root = new URL('../site/experimental/assets/v4/', import.meta.url);
const atlas = readFileSync(new URL('indirect.rgba', root));
const output = new URL('office-irradiance.rgba', root);
const [nx, ny, nz] = [16, 13, 16];
// The four original energy bands are followed by red and blue gains per
// light group. Green is reconstructed to conserve the measured luminance.
const bands = 6;
const buffer = Buffer.alloc(nx * ny * nz * bands * 4);
const samples = 1024;
// A single linear eight-bit texture can resolve the much dimmer lamp and
// secondary sun bounces by normalizing each light group separately.
const gains = [8, 1, 16, 4];
const { sqrt, sin, cos, PI, min, max, abs } = Math;

// Inward walls and stable occluders in metres. Reflectance is luminance,
// leaving the four source colours adjustable as weather and lamps change.
function box(centre, half, rho, finish, row = -2) {
  const lo = centre.map((v, k) => v - half[k]),
    hi = centre.map((v, k) => v + half[k]);
  return { lo, hi, rho, row, finish };
}
const furniture = [
  box([0, 0.396, -0.58], [0.78, 0.024, 0.41], 0.126, 'slate', 4),
  box([0, 0.2, -0.911], [0.31, 0.142, 0.019], 0.105, 'walnut'),
  box([-0.65, 0.446, -0.878], [0.095, 0.026, 0.08], 0.19, 'quilt'),
  box([-0.53, 0.185, -0.58], [0.24, 0.185, 0.39], 0.105, 'walnut'),
  box([0.53, 0.185, -0.58], [0.24, 0.185, 0.39], 0.105, 'walnut'),
  box([0.72, 0.19, 1.12], [0.525, 0.19, 0.525], 0.275, 'quilt'),
  box([1.66, 1.12, -1.12], [0.15, 1.12, 0.56], 0.09, 'walnut'),
  box([-1.32, 0.26, -0.78], [0.32, 0.022, 0.25], 0.08, 'slate'),
  box([-1.46, 0.21, -0.18], [0.13, 0.21, 0.13], 0.105, 'walnut'),
  box([-1.18, 0.06, 1.04], [0.535, 0.06, 0.665], 0.46, 'sand'),
];
const bounds = box([0, 1.475, 0], [1.83, 1.475, 1.83], 0.48);
const wallRows = [
  [1, -1],
  [0, 3],
  [-1, 2],
];
const lamp = [-1.24, 1.18, -0.18];
const axis = [1.29, -0.82, -0.4].map((x) => x / Math.hypot(1.29, 0.82, 0.4));

function hitBox(origin, dir, { lo, hi }, limit) {
  let enter = 0,
    exit = limit,
    side = 0;
  for (let j = 0; j < 3; j++) {
    const d1 = (lo[j] - origin[j]) / dir[j],
      d2 = (hi[j] - origin[j]) / dir[j];
    if (min(d1, d2) > enter) {
      enter = min(d1, d2);
      side = j;
    }
    exit = min(exit, max(d1, d2));
    if (enter >= exit) return null;
  }
  return enter > 0 ? { enter, side } : null;
}

function nearest(origin, dir, dest) {
  let t = Infinity,
    face = 0;
  for (let j = 0; j < 3; j++) {
    const d = ((dir[j] > 0 ? bounds.hi[j] : bounds.lo[j]) - origin[j]) / dir[j];
    if (d < t) {
      face = j;
      t = d;
    }
  }
  let row = wallRows[face][Number(dir[face] > 0)];
  let rho = row === 0 ? 0.19 : 0.49;
  let finish = row === 0 ? 'carpet' : row === 3 ? 'ceiling' : 'plaster';
  for (const shape of furniture) {
    const hit = hitBox(origin, dir, shape, t);
    if (!hit) continue;
    face = hit.side;
    t = hit.enter;
    rho = shape.rho;
    finish = shape.finish;
    row = face === 1 && dir[1] < 0 ? shape.row : -2;
  }
  for (let j = 0; j < 3; j++) dest[j] = origin[j] + t * dir[j];
  return { row, rho, face, finish };
}

function atlasBounce(point, row, energy) {
  const [x, y, z] = point;
  let u = (row === 1 ? z : x) / 3.66 + 0.5;
  let v = row === 1 || row === 2 ? y / 2.95 : z / 3.66 + 0.5;
  if (row === 4) {
    u = (x + 0.775) / 1.55;
    v = (z + 0.99) / 0.82;
  }
  const id = (t) => min(79, max(0, Math.floor(t * 80)));
  const index = 4 * ((80 * row + id(v)) * 80 + id(u));
  for (let k = 0; k < 4; k++) energy[k] = 2 * (atlas[index + k] / 255) ** 2;
}

function lampBounce(point, face, normal) {
  const x = point[0] - lamp[0],
    y = point[1] - lamp[1],
    z = point[2] - lamp[2];
  const distance = Math.hypot(x, y, z);
  const alignment = (axis[0] * x + axis[1] * y + axis[2] * z) / distance;
  const edge = cos(0.34 * PI),
    core = cos(0.34 * 0.2 * PI);
  const t = min(1, max(0, (alignment - edge) / (core - edge)));
  const cosine = max(0, (normal * (lamp[face] - point[face])) / distance);
  if (!cosine || !t) return 0;
  const ray = [x, y, z];
  for (const shape of furniture) {
    if (hitBox(lamp, ray, shape, 0.99999)) return 0;
  }
  return ((3 / PI) * cosine * t * t * (3 - 2 * t)) / max(0.024, distance ** 2);
}

// The directly visible window and frosted hallway act as extended
// sources. The plaster, slate and floor return broad diffuse bounce.
function radiance(origin, dir, point, energy) {
  const { row, rho, face, finish } = nearest(origin, dir, point);
  const normal = dir[face] > 0 ? -1 : 1;
  const [x, y, z] = point;
  energy.fill(0);
  if (row === -1 && z < -1.82) {
    if (abs(x) < 1.759 && abs(abs(x) - 1.16) > 0.031 && y > 0.09 && y < 2.83) energy[1] = 0.85;
    return neutral;
  }
  if (row === -1 && z > -0.42 && z < 0.8 && y > 0.04 && y < 2.91) {
    energy[3] = 0.44;
    return neutral;
  }
  if (row >= 0) atlasBounce(point, row, energy);
  // Approximate irradiance from the window solid angle at the hit.
  const dx = -x,
    dy = 1.46 - y,
    dz = -1.83 - z;
  const r2 = dx * dx + dy * dy + dz * dz;
  const toWindow = max(0, normal * [dx, dy, dz][face]);
  energy[1] += (0.85 * min(1, 9.7 / (PI * r2)) * toWindow) / sqrt(r2);
  energy[2] += lampBounce(point, face, normal);
  for (let k = 0; k < 4; k++) energy[k] *= rho;
  return tints[finish];
}

const neutral = [1, 1, 1];
const tints = Object.fromEntries(Object.entries(REFLECTANCE).map(([id, { measured }]) =>
  [id, measured.map(c => c / luminance(measured))]));

// Cosine-convolved zeroth and first angular moments. Store signed
// coefficients around 128 so filtering never crosses a sign boundary.
const directions = Array.from({ length: samples }, (_, i) => {
  const y = 1 - ((i + 0.5) * 2) / samples,
    r = sqrt(1 - y * y),
    a = (i + 0.5) * PI * (3 - sqrt(5));
  return [r * sin(a), y, r * cos(a)];
});
function irradiance(origin) {
  const result = new Float64Array(bands * 4),
    point = [0, 0, 0],
    energy = new Float64Array(4);
  for (const d of directions) {
    const tint = radiance(origin, d, point, energy);
    for (let k = 0; k < 4; k++) {
      result[k] += energy[k];
      result[16 + k] += tint[0] * energy[k];
      result[20 + k] += tint[2] * energy[k];
      for (let l = 0; l < 3; l++) result[k + (l + 1) * 4] += 2 * energy[k] * d[l];
    }
  }
  return result.map((value, i) => {
    if (i >= 16) {
      const total = result[i % 4];
      const gain = total > 1e-6 ? value / total : 1;
      return Math.min(255, Math.round(112 * gain));
    }
    const v = (value * gains[i % 4]) / samples;
    assert.ok(Math.abs(v) <= 1, 'Diffuse volume channel saturated');
    return min(255, max(0, Math.round(i < 4 ? 255 * v : 128 + 127 * v)));
  });
}

for (let z = 0; z < nz; z++)
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const p = [((x + 0.5) / nx - 0.5) * 3.66, ((y + 0.5) / ny) * 2.95, ((z + 0.5) / nz - 0.5) * 3.66];
      const values = irradiance(p);
      assert.ok(values.every(Number.isFinite));
      for (let j = 0; j < bands; j++) {
        const offset = 4 * (((z * ny + y) * bands + j) * nx + x);
        buffer.set(values.subarray(j * 4, j * 4 + 4), offset);
      }
    }
if (process.argv.includes('--check'))
  assert.ok(buffer.equals(readFileSync(output)), 'Regenerate office probes');
else writeFileSync(output, buffer);
console.log('Diffuse probe volume', buffer.length, 'bytes');
