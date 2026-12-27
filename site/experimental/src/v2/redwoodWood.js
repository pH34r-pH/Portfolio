// The stem and primary boughs have one cut surface. Lay out the openings
// in developed cylindrical coordinates before drawing any of the bark.
import * as THREE from 'three';
import { unit, leader, tiers, boleSection, plate, rind, stemSpan } from './domotoStudy.js';

const { sin, cos, exp, PI, max, min } = Math;
const TAU = PI * 2,
  sides = 104,
  step = TAU / sides;
const heightStep = unit * 1.75;
const start = 0.366 + (1045 - leader[0][1]) * unit;
const V = THREE.Vector3;
const wrap = (i) => (i + sides) % sides;
const point = ([x, y, z]) => new V(-1.32 + (x - 424) * unit, 0.366 + (1045 - y) * unit, -0.78 + z * unit);

function trunk() {
  const line = new THREE.CatmullRomCurve3(leader.map(point));
  const count = 24 * (leader.length - 1);
  const samples = line.getPoints(count);
  const widths = samples.map((_, i) => {
    const k = min(leader.length - 2, Math.floor(i / 24));
    return unit * THREE.MathUtils.lerp(leader[k][3], leader[k + 1][3], i / 24 - k);
  });
  const top = samples[count].y;
  const get = (j) => {
    const height = min(top, start + j * heightStep);
    const k = max(
      1,
      samples.findIndex((p) => p.y >= height)
    );
    const f = (height - samples[k - 1].y) / (samples[k].y - samples[k - 1].y);
    return {
      origin: samples[k - 1].clone().lerp(samples[k], f),
      radius: THREE.MathUtils.lerp(widths[k - 1], widths[k], f),
    };
  };
  return { get, rows: Math.ceil((top - start) / heightStep) };
}

function opening([y, r, path], get, index) {
  const joint = point([424, y, 0]);
  const base = (joint.y - start) / heightStep;
  const stem = get(base);
  const axis = point(path[0]).sub(stem.origin);
  const slope = axis.y / Math.hypot(axis.x, axis.z);
  const i = wrap(Math.round(Math.atan2(axis.x, axis.z) / step));
  const j = Math.round(base + (slope * stem.radius) / heightStep);
  const { radius, origin } = get(j);
  const size = min(r * unit, radius * 0.72);
  const wide = index < 2 ? 1.4 : 1.17;
  const w = max(3, Math.round((wide * size) / (radius * step)));
  const h = max(2, Math.round(((wide + 0.36) * size) / heightStep));
  return { i, j, w, h, angle: i * step, origin, radius, size, slope, index };
}

// Crowded upper whorls share little room. Contract the two facing
// margins rather than nesting collars or covering a neighbour's socket.
function separate(a, b) {
  const x = min(wrap(a.i - b.i), wrap(b.i - a.i)) - 1;
  const y = Math.abs(a.j - b.j) - 1;
  if (x >= a.w + b.w || y >= a.h + b.h) return;
  const across = x / (a.w + b.w) > y / (a.h + b.h) && x >= 6;
  const key = across ? 'w' : 'h';
  const space = across ? x : y;
  if (space < 2) throw new Error('Overlapping branch openings');
  const share = Math.round((space * a[key]) / (a[key] + b[key]));
  a[key] = share;
  b[key] = space - share;
}

function branchPath(b, controls) {
  const { angle, origin, radius, size, slope, index } = b;
  const out = new V(sin(angle), 0, cos(angle));
  const reach = radius + size * 1.18;
  const shoulder = origin.clone().addScaledVector(out, reach);
  shoulder.y += size * slope * 0.82;
  const turn = controls.map(point).filter((p) => p.clone().sub(origin).dot(out) > reach + 1.03 * size);
  // Follow the first free span into the bough. A short straight lead-in
  // on the pendant limb leaves an abrupt elbow at the end of its collar.
  const first = turn[0].clone().sub(shoulder);
  const tangent = out.clone();
  tangent.y = slope;
  tangent.normalize().lerp(first.clone().normalize(), 0.47).normalize();
  const launch = shoulder.clone().addScaledVector(tangent, first.length() * 0.36);
  const curve = new THREE.CatmullRomCurve3([shoulder, launch, ...turn]);
  const path = curve.getSpacedPoints(Math.max(18, turn.length * 7));
  const widths = path.map((p, i) => {
    const t = i / (path.length - 1);
    p.y += 0.0015 * sin(t * 29 + index) * sin(PI * t) * min(1, t * 5);
    p.z += 0.00186 * sin(t * 19 + index) * sin(PI * t);
    return (
      0.00033 +
      size * (index < 2 ? 0.86 : 0.74) * (1 - t) ** 1.18 * (1 + 0.071 * sin(t * 26) + 0.042 * sin(t * 49))
    );
  });
  return { path, widths };
}

function bridge(bark, last, row) {
  if (!last) return;
  for (let s = 1; s < row.length; s++) {
    bark.tri(last[s - 1], last[s], row[s - 1]);
    bark.tri(row[s - 1], last[s], row[s]);
  }
}

function woodRing(bark, p, basis, r, n, seed, d) {
  const { u, v } = basis;
  const row = [];
  for (let s = 0; s <= n; s++) {
    const t = s / n,
      a = TAU * t;
    const skin = plate(t + 0.021 * sin(d * 88 + seed) + 0.17 * seed, d * 45 + seed, n > 8 ? 10 : 5);
    const split = 0.032 * sin(5 * a + seed + d * 112) + 0.065 * skin.lift;
    const q = p
      .clone()
      .addScaledVector(u, r * cos(a) * (1 + split))
      .addScaledVector(v, r * sin(a) * (1 + split));
    const grey = 0.63 + 0.22 * skin.fleck + 0.07 * cos(a * 3 + seed + d * 54);
    const face = r > 0.0016 ? plate(t + 0.21 * seed, d * 91 + seed, 15) : skin;
    const pigment = rind(skin, face, grey * 1.15, 0, 0.31 + Math.min(0.58, r * 94));
    // Use arc length in both directions. A millimetre twig only
    // samples a narrow strip of the scan, with a seam on its underside.
    const grain = ((t - 0.5) * r * TAU) / 0.043 + 0.018 * sin(d * 102 + seed);
    row.push(bark.point(q.x, q.y, q.z, pigment, 0.5 * (seed + grain), 0.25 * (d / 0.054 + 0.79 * seed)));
  }
  bark.smooth(row[0], row[n]);
  return row;
}

export function grow(bark, points, radii, n, seed, attach) {
  let last,
    u,
    distance = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) distance += points[i].distanceTo(points[i - 1]);
    const axis = points[min(i + 1, points.length - 1)]
      .clone()
      .sub(points[max(0, i - 1)])
      .normalize();
    u ??= Math.abs(axis.y) < 0.91 ? new V(0, -1, 0) : new V(0, 0, 1);
    u.addScaledVector(axis, -axis.dot(u)).normalize();
    const v = new V().crossVectors(axis, u);
    const row = woodRing(bark, points[i], { u, v }, radii[i], n, seed, distance);
    if (i === 0 && attach) attach(row);
    bridge(bark, last, row);
    last = row;
  }
}

// Start at the underside and walk counterclockwise around the four
// borders. Each entry is an actual stem vertex shared by the shoulder.
function border(b, grid) {
  const { i, j, w, h } = b;
  const ring = [];
  function add(x, y) {
    let angle = Math.atan2(x / w, -y / h);
    if (angle < 0) angle += TAU;
    const id = grid[j + y][wrap(i + x)];
    ring.push({ id, a: angle });
  }
  for (let x = 0; x < w; x++) add(x, -h);
  for (let y = -h; y < h; y++) add(w, y);
  for (let x = w; x > -w; x--) add(x, h);
  for (let y = h; y > -h; y--) add(-w, y);
  for (let x = -w; x < 0; x++) add(x, -h);
  ring.push({ id: ring[0].id, a: TAU });
  return ring;
}

// Stitch unequal sampling densities in angular order without T-junctions.
function stitch(bark, outer, inner) {
  let i = 0,
    j = 0;
  const n = inner.length - 1;
  while (i + 1 < outer.length || j < n) {
    if (i + 1 < outer.length && outer[i + 1].a <= ((j + 1) * TAU) / n) {
      bark.tri(outer[i].id, outer[i + 1].id, inner[j]);
      i++;
    } else {
      bark.tri(inner[j], outer[i].id, inner[j + 1]);
      j++;
    }
  }
}

// The lips start on the irregular trunk surface. Roll a longer skirt
// into the underside, then turn the fibres out along the branch. The
// high bark ridge and sheltered cleft absorb the grain direction change.
function shoulder(bark, b, get, ends, s, n) {
  const { angle, j, w, h, size } = b;
  const t = (TAU * s) / n;
  const top = -cos(t),
    side = sin(t);
  const a = angle + step * w * side * 0.806;
  const { origin: p, radius } = get(j + h * top * 0.826);
  const base = boleSection(p, radius, [b])(a);
  const root = new V(base.x, base.y, base.z);
  const axis = new V(sin(angle), 0, cos(angle));
  const limb = bark.vertex(ends[s]);
  const reach = limb.clone().sub(root).dot(axis);
  const cntrl = limb.clone().addScaledVector(axis, -reach * 0.79);
  cntrl.lerp(root, 0.19 + 0.14 * top);
  const curve = new THREE.QuadraticBezierCurve3(root, cntrl, limb);
  const ridge = max(0, top) ** 2,
    flare = max(0, -top);
  const grain = 0.5 + 0.5 * sin(7 * t + 3 * angle + 0.7 * sin(4 * t));
  const rib = side ** 2 * 0.052 + 0.065 * ridge;
  const q = [];
  for (const f of [0, 0.19, 0.36, 0.52, 0.64, 0.74, 0.85]) {
    const u = f + 0.04 * sin(3 * t + angle) * sin(f * PI);
    const roll = exp(-(((u - 0.34 - 0.1 * flare) / 0.16) ** 2));
    const notch = exp(-(((u - 0.56 - 0.11 * flare) / 0.085) ** 2));
    const bulge = roll * (rib + 0.054 * grain) - 0.058 * notch + 0.044 * grain * sin(u * PI);
    const x = curve.getPoint(u);
    x.y += size * top * bulge;
    x.x += size * side * bulge * cos(angle);
    x.z -= size * side * bulge * sin(angle);
    const tone = (0.91 + 0.17 * grain + 0.13 * roll) * (1 - (0.23 + 0.33 * ridge) * notch);
    const rgb = base.rgb.map((v, k) => tone * THREE.MathUtils.lerp(v, [0.79, 0.68, 0.55][k], u));
    const uv = bark.uv(ends[s]);
    // Carry the stem chart around the expanding lip and change charts
    // at the narrow fissure. The two charts share position and normal.
    const scale = 1 - 0.59 * u;
    const pole = b.uv;
    const tex = [pole[0] + (base.uv[0] - pole[0]) * scale, pole[1] + (base.uv[1] - pole[1]) * scale];
    const arm = [uv[0], uv[1] - (1 - u) * size * 6.9];
    if (f <= 0.52) q.push(bark.point(x.x, x.y, x.z, rgb, ...tex));
    if (f >= 0.52) q.push(bark.point(x.x, x.y, x.z, rgb, ...arm));
  }
  bark.smooth(q[3], q[4]);
  return q;
}

function join(bark, b, get, grid, ends) {
  const n = ends.length - 1;
  b.uv = boleSection(b.origin, b.radius, [b])(b.angle).uv;
  const spokes = ends.map((_, s) => shoulder(bark, b, get, ends, s, n));
  const rings = spokes[0].map((_, j) => spokes.map((row) => row[j]));
  const edge = border(b, grid);
  stitch(bark, edge, rings[0]);
  for (let i = 0; i < rings.length; i++) {
    bark.smooth(rings[i][0], rings[i][n]);
    if (i !== 4) bridge(bark, rings[i - 1], rings[i]);
  }
  bridge(bark, rings.at(-1), ends);
}

function layout(get) {
  const joints = tiers.map((tier, i) => opening(tier, get, i));
  joints.forEach((a, i) => joints.slice(i + 1).forEach((b) => separate(a, b)));
  for (const b of joints) {
    b.size = min(b.size, b.h * heightStep * 0.9, b.w * step * b.radius * 1.1);
  }
  return joints;
}

// At the foot equally spaced angles can span very different lengths of
// bark. Develop each cross section by distance around its fluted surface,
// then ease back to the growth chart below the first lifted plate.
function rootChart(section, height) {
  if (height >= 0.45) return (i) => section(i * step);
  const ring = Array.from({ length: sides }, (_, i) => section(i * step));
  const arc = [0];
  for (let i = 0; i < sides; i++) {
    const a = ring[i],
      b = ring[wrap(i + 1)];
    arc.push(arc[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const blend = 0.88 * (1 - THREE.MathUtils.smoothstep(height, 0.381, 0.45));
  // Preserve the mean fibre direction instead of pinning the seam. A
  // steep ridge passing the seam must not twist the entire ring.
  const scale = stemSpan / arc[sides];
  const offset = ring.reduce((sum, p, i) => sum + p.uv[0] - scale * arc[i], 0) / sides;
  for (const [i, p] of ring.entries()) {
    p.uv[0] = THREE.MathUtils.lerp(p.uv[0], offset + scale * arc[i], blend);
  }
  return (i) => ring[i];
}

function trunkRow(bark, grid, j, section, holes) {
  const row = new Int32Array(sides).fill(-1);
  grid.push(row);
  for (let i = 0; i < sides; i++) {
    if (holes.some((b) => Math.abs(b.j - j) < b.h && min(wrap(i - b.i), wrap(b.i - i)) < b.w)) continue;
    const p = section(i);
    row[i] = bark.point(p.x, p.y, p.z, p.rgb, ...p.uv);
  }
  if (j === 0) return;
  const prev = grid[j - 1];
  for (let i = 0; i < sides; i++) {
    const k = wrap(i + 1);
    if (min(prev[i], prev[k], row[i], row[k]) < 0) continue;
    bark.tri(prev[i], prev[k], row[i]);
    bark.tri(row[i], prev[k], row[k]);
  }
}

// Slivers lift away from the outsides of the older flutes. Sample the
// actual triangles under each chip so its base dips into the wood, even
// on a scar. Avoid collars, where the fibres run in another direction.
function liftedBark(bark, grid) {
  let state = 60139;
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  for (let k = 0; k < 460; k++) {
    const i = Math.floor(rand() * sides);
    const j = 94 + Math.floor(rand() ** 1.46 * 333);
    const span = 3 + Math.floor(15 * rand() ** 2);
    const rows = grid.slice(j, j + span + 1);
    if (rows.some((row) => [-1, 0, 1].some((x) => row[wrap(i + x)] < 0))) continue;
    const side = rand() > 0.5 ? 1 : -1;
    const width = 0.29 + 0.65 * rand();
    const lift = 0.00021 + 0.00071 * rand() ** 2;
    const stagger = rand() - 0.5;
    const tone = 0.51 + 0.62 * rand();
    const base = bark.uv(rows[0][i]);
    const axis = new V(sin(i * step), 0, cos(i * step));
    let prev;
    for (const [m, row] of rows.entries()) {
      const t = m / span;
      const centre = bark.vertex(row[i]);
      const tear = t * t * (0.84 + 0.16 * sin(6 * t + k));
      const strip = [-1, 0, 1].map((u) => {
        const reach = u * width * (0.65 + 0.35 * rand()) * (1 - 0.68 * t ** 5);
        const p = centre.clone().lerp(bark.vertex(row[wrap(i + u)]), Math.abs(reach));
        const curl = 0.82 + 0.33 * side * u - 0.17 * u * u;
        p.addScaledVector(axis, lift * (tear * curl + 0.44 * sin(PI * t) - 0.33 * (1 - t) ** 4));
        p.y += heightStep * (0.18 * (rand() - 0.5) + stagger * u * t);
        const value = tone * (0.42 + 0.63 * t + 0.29 * tear) * (1 + 0.21 * u * side);
        return bark.point(
          p.x,
          p.y,
          p.z,
          [value, value * (0.73 + t * 0.31), value * (0.5 + t * 0.54)],
          base[0] + reach * stemSpan / sides,
          base[1] + m * heightStep * 7.25
        );
      });
      bridge(bark, prev, strip);
      prev = strip;
    }
  }
}

export async function buildLeader(bark, pause) {
  const { get, rows } = trunk();
  const joints = layout(get);
  const grid = [];
  for (let j = 0; j <= rows; j++) {
    const { origin, radius } = get(j);
    trunkRow(
      bark,
      grid,
      j,
      rootChart(boleSection(origin, radius, joints), origin.y),
      joints.filter((b) => Math.abs(b.j - j) <= b.h)
    );
    if (j % 30 === 0) await pause();
  }
  liftedBark(bark, grid);
  return (index, seed) => {
    const b = joints[index];
    const { path, widths } = branchPath(b, tiers[index][2]);
    grow(bark, path, widths, index < 14 ? 24 : 16, seed, (row) => join(bark, b, get, grid, row));
    return path;
  };
}
