// node scripts/export_redwood_master.mjs <fresh scratch folder>
// Expand all solid plant instances once, before frustum or LOD selection.
// Cycles receives albedo, never the phone shader's estimated light or occlusion.
import { mkdirSync, writeFileSync } from 'node:fs';
import { endianness } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { MathUtils } from 'three';
import { grove, geometry } from './grove_geometry.mjs';

const folder = process.argv[2];
assert(folder && endianness() === 'LE', 'Specify an output folder on a little-endian machine');
const { smoothstep, lerp } = MathUtils;
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

// Match the two surfaces of a needle in canopyLight.js. The pale
// underside is a wax bloom on living tissue, absent on a dry tip.
function leaf(r, g, b, h) {
  const fresh = smoothstep(r, 0.14, 1);
  const base = mix([0.009, 0.032, 0.012], [0.123, 0.243, 0.034], fresh);
  const tint = mix([0.7, 0.79, 1], [1.22, 1.12, 0.8], h);
  const bloom = 1 - smoothstep(g, 0.55, 0.83);
  const color = mix(
    base.map((v, i) => v * tint[i]),
    [0.147, 0.213, 0.134],
    0.39 * bloom
  );
  const live = r >= 1.05 ? [0.142, 0.056, 0.015] : color;
  return mix(live, [0.096, 0.055, 0.024], b).map((v) => v * lerp(0.76, 1.02, g));
}

function cushion(r, g, h) {
  const base = mix([0.017, 0.032, 0.012], [0.041, 0.105, 0.027], smoothstep(r, 0, 0.62));
  const tint = mix([0.075, 0.2, 0.046], [0.3, 0.365, 0.08], h);
  const tip = mix(tint, [0.276, 0.158, 0.044], smoothstep(h, 0.82, 1));
  return mix(base, tip, smoothstep(r, 0.4, 1)).map((v) => v * lerp(0.55, 1.14, g));
}

function pigment(kind, attr, j, i) {
  const r = attr.color.getX(j),
    g = attr.color.getY(j),
    b = attr.color.getZ(j);
  if (kind === 'moss') return cushion(r, g, attr.aTuftHue.getX(i));
  if (kind === 'needles') return leaf(r, g, b, attr.aSprigHue.getX(i));
  // Representative linear base colours for the scanned bark and stone.
  if (kind === 'bark') return [0.148 * r, 0.112 * g, 0.092 * b];
  if (kind === 'slate') return [0.104 * r, 0.098 * g, 0.089 * b];
  return [r, g, b];
}

function material(mesh) {
  const { attributes } = mesh.geometry;
  if (attributes.aBlade) return 'needles';
  if (attributes.aTuftHue) return 'moss';
  if (mesh.name.includes('trunks')) return 'bark';
  if (mesh.name.includes('slate')) return 'slate';
  if (mesh.name.includes('sporophytes')) return 'spores';
  for (const part of ['stoneware', 'fern', 'soil']) if (mesh.name.endsWith(part)) return part;
  throw new Error('Missing master material for ' + mesh.name);
}

function writeMesh(mesh, n) {
  const kind = material(mesh);
  const { attr, xyz, count, stride, index } = geometry(mesh);
  const vertices = count * stride;
  const rgb = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const indices = new Uint32Array(index.length * count);
  for (let i = 0; i < count; i++) {
    const offset = i * stride;
    for (let j = 0; j < stride; j++) {
      const vertex = j + offset;
      rgb.set(pigment(kind, attr, j, i), vertex * 3);
      const tex = attr.uv || attr.aBlade;
      if (tex) {
        uv[vertex * 2] = tex.getX(j);
        uv[vertex * 2 + 1] = tex.getY(j);
      }
    }
    for (let j = 0; j < index.length; j++) indices[i * index.length + j] = offset + index[j];
  }
  const file = n + '-' + kind + '.bin';
  assert(indices.every((v) => v < vertices) && indices.length % 3 === 0);
  const buffers = [xyz, rgb, uv, indices].map((a) => {
    assert(a.every(Number.isFinite), file);
    return Buffer.from(a.buffer);
  });
  writeFileSync(join(folder, file), Buffer.concat(buffers));
  const mean = rgb.reduce((a, b) => a + b, 0) / rgb.length;
  console.log(file, vertices, indices.length / 3, mean.toFixed(4));
  return { name: mesh.name, kind, file, vertices, triangles: indices.length / 3 };
}

const { group } = await grove();
mkdirSync(folder);
const manifest = [];
group.traverse((mesh) => {
  if (mesh.isMesh) manifest.push(writeMesh(mesh, manifest.length));
});
writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2));
