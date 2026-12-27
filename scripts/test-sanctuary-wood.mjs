import assert from 'node:assert/strict';
import { grove } from './grove_geometry.mjs';
import { soilHeight } from '../site/experimental/src/v2/domotoPot.js';
import { rind, tiers, yaw } from '../site/experimental/src/v2/domotoStudy.js';
import { barkSlope } from '../site/experimental/src/v2/finishMips.js';

const { trunks, group } = await grove();
const { position: p, uv, normal } = trunks.geometry.attributes;
const indices = trunks.geometry.index.array;

assert.deepEqual(trunks.material.normalScale.toArray(), [barkSlope, barkSlope]);
// A narrow rent crossing an already exposed split must not bake a
// second shadow into its pigment. The rind should still show warm fibre.
const intact = { crack: 0, fleck: 0.5, lip: 0 };
const fissure = { ...intact, crack: 1 };
const colour = (long, fine) => rind(long, fine, 1, 0, 1);
const deep = colour(fissure, intact);
assert.deepEqual(deep, colour(fissure, fissure));
assert(deep[0] > deep[1] && deep[1] > deep[2]);
assert(deep[0] < colour(intact, intact)[0]);

// A texture chart can duplicate an index along the back or at a lip.
// Weld only exact matching vertices, then follow each oriented edge.
function weldPositions() {
  const byPosition = new Map();
  return Uint32Array.from({ length: p.count }, (_, i) => {
    const k = [p.getX(i), p.getY(i), p.getZ(i)].join(',');
    if (!byPosition.has(k)) byPosition.set(k, i);
    const l = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
    assert(l > 0.99 && l < 1.01, 'unused bark vertex or collapsed face');
    return byPosition.get(k);
  });
}
const weld = weldPositions();
const primary = Uint32Array.from(weld);
function find(i, parents = primary) {
  while (parents[i] !== i) {
    parents[i] = parents[parents[i]];
    i = parents[i];
  }
  return i;
}

const edges = new Set();
const side = (a, b) => a * p.count + b;
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i],
    b = indices[i + 1],
    c = indices[i + 2];
  const area =
    (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) -
    (uv.getY(b) - uv.getY(a)) * (uv.getX(c) - uv.getX(a));
  assert(area > 1e-12, 'folded or collapsed bark texture');
  for (const [u, v] of [
    [weld[a], weld[b]],
    [weld[b], weld[c]],
    [weld[c], weld[a]],
  ]) {
    assert(u !== v && !edges.has(side(u, v)), 'overlapping edge or winding error');
    edges.add(side(u, v));
    primary[find(v)] = find(u);
  }
}

// An open ring at the foot and crown, plus one sub-millimetre end
// for every taper. A loose branch or a hole in a collar fails this test.
function checkBorders() {
  const border = new Map();
  for (const key of edges) {
    const a = Math.floor(key / p.count),
      b = key % p.count;
    if (find(a) !== find(0) || edges.has(side(b, a))) continue;
    assert(!border.has(a), 'split edge at the junction');
    border.set(a, b);
  }
  const loops = [];
  while (border.size) {
    const start = border.keys().next().value;
    let a = start,
      length = 0;
    do {
      const b = border.get(a);
      assert(border.delete(a), 'open boundary chain');
      length += Math.hypot(p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a));
      a = b;
    } while (a !== start);
    loops.push({ length, y: p.getY(start) });
  }
  assert.equal(loops.length, tiers.length + 2, 'every primary bough grows from the leader');
  const foot = loops.filter((r) => r.y < 0.35);
  const top = loops.filter((r) => r.y > 0.975);
  assert(foot.length === 1 && foot[0].length > 0.22, 'buried foot');
  assert(top.length === 1 && top[0].length < 0.006, 'crown');
  const tips = loops.filter((r) => r.y >= 0.35 && r.y <= 0.975);
  assert(
    tips.every((r) => r.length > 0.001 && r.length < 0.003),
    'no open seam behind a bough'
  );
}
checkBorders();

// Measure across the flutes on the furnished mesh, including the welded
// seam. Sparse horizontal UVs here smear the bark into long streaks.
function checkRootChart() {
  const widths = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1];
    if (p.getY(a) < 0.365 || p.getY(a) > 0.385 || p.getY(a) !== p.getY(b)) continue;
    const metres = Math.hypot(p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a));
    const repeats = 2 * Math.abs(uv.getX(b) - uv.getX(a));
    widths.push(metres / repeats);
  }
  assert(widths.length > 1000);
  assert(Math.min(...widths) > 0.03 && Math.max(...widths) < 0.095, 'root scan width in metres');
}
checkRootChart();
// Group the indexed pieces by connectivity, independent of submission order.
// Measure where each piece crosses the same grade used to grow the moss.
function groundContact(name) {
  const geo = group.getObjectByName('Domoto | ' + name).geometry;
  const { position, uv } = geo.attributes;
  assert(uv.array.every(Number.isFinite));
  const parents = Uint32Array.from({ length: position.count }, (_, i) => i);
  const indices = geo.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const a = find(indices[i], parents);
    parents[find(indices[i + 1], parents)] = a;
    parents[find(indices[i + 2], parents)] = a;
  }
  // The export bakes a Y rotation about the pot into world coordinates.
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const parts = new Map();
  for (let i = 0; i < position.count; i++) {
    const id = find(i, parents);
    const x = position.getX(i) + 1.32,
      z = position.getZ(i) + 0.78;
    const d = position.getY(i) - soilHeight(x * c - z * s, x * s + z * c);
    const part = parts.get(id) ?? { min: Infinity, max: -Infinity, tile: uv.getX(i) > 0.5, count: 0 };
    assert.equal(part.tile, uv.getX(i) > 0.5, 'triangle crosses material boundary');
    part.min = Math.min(part.min, d);
    part.max = Math.max(part.max, d);
    part.count++;
    parts.set(id, part);
  }
  return [...parts.values()];
}

const fern = groundContact('fern');
const stems = fern.filter((p) => !p.tile);
assert.equal(stems.length, 5);
assert(
  stems.every((p) => p.min < -0.002 && p.max > 0.02),
  'each frond emerges from below grade'
);
const blades = fern.filter((p) => p.tile);
assert.equal(blades.length, 120);
assert(
  blades.every((p) => p.min > 0),
  'no buried leaflets'
);
const soil = groundContact('soil');
const grains = soil.filter((p) => !p.tile && p.count < 20);
assert(grains.length > 1000 && grains.every((p) => p.min < 0), 'embedded aggregate');
const roots = soil.filter((p) => p.tile && p.min < -0.001 && p.max > 0.001);
assert.equal(roots.length, 8, 'seven exposed roots and a fork reenter the soil');

console.log(
  'PASS',
  tiers.length,
  'continuous primary junctions and',
  indices.length / 3,
  'oriented bark UV triangles'
);
