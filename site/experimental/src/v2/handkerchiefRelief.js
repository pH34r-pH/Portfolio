import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { N, COUNT, DS } from './handkerchiefDynamics.js';

const R = N * 2 - 1;
const ring = 4 * (R - 1);
const steps = 6;
const reach = 0.052;

// Approximate how much of each hemisphere is hidden by other folds.
// A solver particle represents a small patch of area DS². Account for
// foreshortening at both ends and fade out before leaving the neighbourhood.
const nodeNormal = Int32Array.from({ length: COUNT }, (_, i) => 6 * ((i % N) + R * Math.floor(i / N)));
function occlude(i, j, p, n, aux) {
  const a = i * 3;
  const b = j * 3;
  const x = p[b] - p[a],
    y = p[b + 1] - p[a + 1],
    z = p[b + 2] - p[a + 2];
  const d2 = x * x + y * y + z * z;
  if (d2 >= reach * reach || d2 < 1e-10) return;
  const m = nodeNormal[i],
    k = nodeNormal[j];
  const u = x * n[m] + y * n[m + 1] + z * n[m + 2];
  const v = x * n[k] + y * n[k + 1] + z * n[k + 2];
  const weight = ((1 - d2 / (reach * reach)) * DS * DS) / Math.PI;
  const area = (weight * Math.abs(u * v)) / (d2 * Math.max(d2, DS * DS * 0.67));
  aux[i * 4 + (u > 0 ? 2 : 3)] += area;
  aux[j * 4 + (v < 0 ? 2 : 3)] += area;
}

export function createFoldOcclusion() {
  const heads = new Int16Array(32768);
  const next = new Int16Array(COUNT);
  const scale = 0.5 / reach;
  // A bin twice the search radius means eight lookups cover the entire sphere.
  function bin(x, y, z) {
    return (x & 31) | ((y & 31) << 5) | ((z & 31) << 10);
  }
  return function update(p, n, aux) {
    heads.fill(-1);
    for (let i = 0; i < COUNT; i++) {
      aux[4 * i + 2] = aux[4 * i + 3] = 0;
      const x = p[3 * i] * scale,
        y = p[3 * i + 1] * scale,
        z = p[3 * i + 2] * scale;
      const a = Math.floor(x - 0.5),
        b = Math.floor(y - 0.5),
        c = Math.floor(z - 0.5);
      for (let u = 0; u < 8; u++) {
        const slot = bin(a + (u & 1), b + ((u >> 1) & 1), c + (u >> 2));
        for (let j = heads[slot]; j !== -1; j = next[j]) occlude(i, j, p, n, aux);
      }
      const slot = bin(Math.floor(x), Math.floor(y), Math.floor(z));
      next[i] = heads[slot];
      heads[slot] = i;
    }
  };
}

function edgeIndex(i) {
  const j = i % (R - 1);
  switch (Math.floor(i / (R - 1))) {
    case 0:
      return j;
    case 1:
      return R - 1 + j * R;
    case 2:
      return R * R - 1 - j;
    default:
      return (R - 1 - j) * R;
  }
}

function tubeGeometry() {
  const g = new THREE.BufferGeometry();
  const indices = [];
  for (const attr of ['position', 'normal', 'color']) {
    const a = new THREE.BufferAttribute(new Float32Array(ring * steps * 3), 3);
    g.setAttribute(attr, a.setUsage(THREE.DynamicDrawUsage));
  }
  for (let i = 0; i < ring; i++) {
    for (let j = 0; j < steps; j++) {
      const a = i * steps,
        b = ((i + 1) % ring) * steps;
      const k = (j + 1) % steps;
      indices.push(a + j, a + k, b + j, b + j, a + k, b + k);
    }
  }
  g.setIndex(indices);
  return g;
}

// A doubled-over binding must keep a silhouette when the observer sees
// the sheet edge-on. Sew a single reusable tube to the moving perimeter.
export function createBinding(sheet) {
  const geometry = tubeGeometry();
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true });
  const binding = new THREE.Mesh(geometry, material);
  binding.name = 'Turned flax hem';
  binding.receiveShadow = true;
  sheet.add(binding);
  const { position, normal, color } = geometry.attributes;
  const { position: grid, normal: normals, moistureFold } = sheet.geometry.attributes;
  const p = new THREE.Vector3(),
    n = p.clone(),
    outward = p.clone(),
    offset = p.clone();
  const edge = Uint16Array.from({ length: ring }, (_, i) => edgeIndex(i));
  const cos = Float32Array.from({ length: steps }, (_, i) => Math.cos((i * Math.PI * 2) / steps));
  const sin = Float32Array.from({ length: steps }, (_, i) => Math.sin((i * Math.PI * 2) / steps));
  function sew() {
    for (let i = 0; i < ring; i++) {
      const k = edge[i];
      p.fromBufferAttribute(grid, k);
      n.fromBufferAttribute(normals, k);
      offset.fromBufferAttribute(grid, edge[(i + ring - 1) % ring]);
      outward
        .fromBufferAttribute(grid, edge[(i + 1) % ring])
        .sub(offset)
        .cross(n)
        .normalize()
        .negate();
      const wet = Math.min(1, moistureFold.getX(k) * 2.3);
      const radius = 0.00092 + 0.00009 * Math.sin(i * 2.67);
      for (let j = 0; j < steps; j++) {
        offset.copy(n).multiplyScalar(sin[j]).addScaledVector(outward, cos[j]);
        const idx = steps * i + j;
        normal.setXYZ(idx, offset.x, offset.y, offset.z);
        position.setXYZ(idx, p.x + radius * offset.x, p.y + radius * offset.y, p.z + radius * offset.z);
        const shade = (0.33 + 0.056 * cos[j]) * (1 - wet * 0.45);
        color.setXYZ(idx, shade, shade * 0.94, shade * 0.87);
      }
    }
    position.needsUpdate = normal.needsUpdate = color.needsUpdate = true;
    geometry.computeBoundingSphere();
  }
  return { sew, material };
}
