// Path tracer behind bake-room-bounce.mjs. Plain JavaScript over a triangle
// soup, so the bake needs neither Blender nor a particular GPU. The seed of
// each probe is fixed, so the result does not depend on the worker count.
import { LAMP, WINDOW } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { BOUNCE_SOURCES, BOUNCE_SUN } from '../site/experimental/src/v2/bounceVolume.js';

const LEAF = 4, BINS = 12, EPSILON = 2e-4;
export const SOURCES = BOUNCE_SOURCES.length;
const SKY = 0, SUN = 1, LAMP_ID = SUN + BOUNCE_SUN.length, HALL = LAMP_ID + 1, TRIM = HALL + 1;
const LEFT = BOUNCE_SOURCES.indexOf('skyLeft'), RIGHT = BOUNCE_SOURCES.indexOf('skyRight');
const CITY = BOUNCE_SOURCES.indexOf('city');
function skySector([x, y]) {
  if (y <= 0) return CITY;
  if (y >= .52) return SKY;
  return x < 0 ? LEFT : RIGHT;
}
export const PANE_KIND = 1, FITTING_KIND = 2;

// ---------------------------------------------------------------------------
// Bounding volume hierarchy, split by the surface-area heuristic
// ---------------------------------------------------------------------------
const emptyBox = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
function grow(box, lo, hi, i) {
  for (let a = 0; a < 3; a++) {
    box[a] = Math.min(box[a], lo[3 * i + a]);
    box[3 + a] = Math.max(box[3 + a], hi[3 * i + a]);
  }
}
function join(box, other) {
  for (let a = 0; a < 3; a++) {
    box[a] = Math.min(box[a], other[a]);
    box[3 + a] = Math.max(box[3 + a], other[3 + a]);
  }
}
function halfArea(box) {
  const [x, y, z] = [0, 1, 2].map((a) => Math.max(0, box[3 + a] - box[a]));
  return x * y + y * z + z * x;
}

function triangleBounds(points, count) {
  const centre = new Float32Array(3 * count), lo = new Float32Array(3 * count), hi = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < 3; a++) {
      const v = [points[9 * i + a], points[9 * i + 3 + a], points[9 * i + 6 + a]];
      lo[3 * i + a] = Math.min(...v);
      hi[3 * i + a] = Math.max(...v);
      centre[3 * i + a] = (v[0] + v[1] + v[2]) / 3;
    }
  }
  return { centre, lo, hi };
}

function fillBins(axis, items, bounds, extent) {
  const bins = Array.from({ length: BINS }, () => ({ count: 0, box: emptyBox() }));
  const width = extent[3 + axis] - extent[axis];
  for (const i of items) {
    const bin = bins[Math.min(BINS - 1, Math.floor(((bounds.centre[3 * i + axis] - extent[axis]) / width) * BINS))];
    bin.count++;
    grow(bin.box, bounds.lo, bounds.hi, i);
  }
  return bins;
}
function cheapestSplit(axis, items, bounds, extent) {
  const width = extent[3 + axis] - extent[axis];
  if (width < 1e-7) return null;
  const bins = fillBins(axis, items, bounds, extent), right = new Float64Array(BINS);
  let box = emptyBox(), count = 0;
  for (let b = BINS - 1; b > 0; b--) {
    count += bins[b].count;
    join(box, bins[b].box);
    right[b] = count ? count * halfArea(box) : 0;
  }
  let best = null;
  box = emptyBox();
  count = 0;
  for (let b = 0; b < BINS - 1; b++) {
    count += bins[b].count;
    join(box, bins[b].box);
    if (!count || count === items.length) continue;
    const cost = count * halfArea(box) + right[b + 1];
    if (!best || cost < best.cost) best = { cost, axis, at: extent[axis] + (width * (b + 1)) / BINS };
  }
  return best;
}

function partition(order, [start, end], centre, split) {
  let middle = start;
  if (split) {
    for (let k = start; k < end; k++) {
      if (centre[3 * order[k] + split.axis] >= split.at) continue;
      [order[k], order[middle]] = [order[middle], order[k]];
      middle++;
    }
  }
  return middle === start || middle === end ? (start + end) >> 1 : middle;
}

const shared = (Type, length) => new Type(new SharedArrayBuffer(length * Type.BYTES_PER_ELEMENT));
export function share(source) {
  const copy = shared(source.constructor, source.length);
  copy.set(source);
  return copy;
}

export function buildTree(points) {
  const count = points.length / 9, bounds = triangleBounds(points, count);
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  const boxes = [], links = [], stack = [[0, count, -1]];
  while (stack.length) {
    const [start, end, parent] = stack.pop(), id = links.length;
    const box = emptyBox(), extent = emptyBox();
    for (let k = start; k < end; k++) {
      grow(box, bounds.lo, bounds.hi, order[k]);
      grow(extent, bounds.centre, bounds.centre, order[k]);
    }
    boxes.push(box);
    links.push(end - start <= LEAF ? [-(start + 1), end - start] : [0, 0]);
    if (parent >= 0) links[parent][1] = id;
    if (end - start <= LEAF) continue;
    const items = order.subarray(start, end);
    const splits = [0, 1, 2].map((axis) => cheapestSplit(axis, items, bounds, extent)).filter(Boolean);
    const middle = partition(order, [start, end], bounds.centre, splits.sort((a, b) => a.cost - b.cost)[0]);
    // The left child always follows its parent.
    stack.push([middle, end, id], [start, middle, -1]);
  }
  const tree = { box: shared(Float32Array, 6 * boxes.length), link: shared(Int32Array, 2 * links.length),
    order: share(order), triangles: shared(Float32Array, 9 * count) };
  boxes.forEach((box, i) => tree.box.set(box, 6 * i));
  links.forEach((link, i) => tree.link.set(link, 2 * i));
  for (let k = 0; k < count; k++) {
    for (let a = 0; a < 3; a++) {
      const base = points[9 * order[k] + a];
      tree.triangles[9 * k + a] = base;
      tree.triangles[9 * k + 3 + a] = points[9 * order[k] + 3 + a] - base;
      tree.triangles[9 * k + 6 + a] = points[9 * order[k] + 6 + a] - base;
    }
  }
  return tree;
}

// ---------------------------------------------------------------------------
// Intersection
// ---------------------------------------------------------------------------
export function createCaster({ box, link, triangles }) {
  const stack = new Int32Array(128);
  const hit = { distance: 0, slot: -1 };
  // Slab test. Returns whether the ray meets node n before `limit`.
  function enters(n, o, inverse, limit) {
    let near = 0, far = limit;
    for (let a = 0; a < 3; a++) {
      const t1 = (box[6 * n + a] - o[a]) * inverse[a], t2 = (box[6 * n + 3 + a] - o[a]) * inverse[a];
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    return near <= far;
  }
  // Moller-Trumbore. Returns the distance or Infinity.
  function meets(slot, o, d) {
    const q = 9 * slot;
    const ax = triangles[q + 3], ay = triangles[q + 4], az = triangles[q + 5];
    const bx = triangles[q + 6], by = triangles[q + 7], bz = triangles[q + 8];
    const px = d[1] * bz - d[2] * by, py = d[2] * bx - d[0] * bz, pz = d[0] * by - d[1] * bx;
    const det = ax * px + ay * py + az * pz;
    if (Math.abs(det) < 1e-14) return Infinity;
    const tx = o[0] - triangles[q], ty = o[1] - triangles[q + 1], tz = o[2] - triangles[q + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return Infinity;
    const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) return Infinity;
    const t = (bx * qx + by * qy + bz * qz) / det;
    return t > 1e-5 ? t : Infinity;
  }
  // Nearest hit, or with `any` the first one found within `limit`.
  return function cast(o, d, limit = Infinity, any = false) {
    const inverse = d.map((v) => 1 / (v || 1e-12));
    let top = 0;
    stack[top++] = 0;
    hit.distance = limit;
    hit.slot = -1;
    while (top) {
      const n = stack[--top];
      if (!enters(n, o, inverse, hit.distance)) continue;
      const first = link[2 * n], second = link[2 * n + 1];
      if (first >= 0) {
        stack[top++] = second;
        stack[top++] = n + 1;
        continue;
      }
      for (let slot = -first - 1; slot < -first - 1 + second; slot++) {
        const t = meets(slot, o, d);
        if (t >= hit.distance) continue;
        hit.distance = t;
        hit.slot = slot;
        if (any) return hit;
      }
    }
    return hit;
  };
}

// ---------------------------------------------------------------------------
// Sources and paths
// ---------------------------------------------------------------------------
function createRandom() {
  let state = 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  next.seed = (value) => {
    state = (value * 2654435761 + 1013904223) | 0 || 1;
    for (let i = 0; i < 4; i++) next();
  };
  return next;
}

// Whether a ray leaves through clear glass between the mullions.
function throughWindow(p, d) {
  if (d[2] >= -1e-4) return false;
  const t = (WINDOW.glassZ - p[2]) / d[2];
  const x = Math.abs(p[0] + t * d[0]), y = Math.abs(p[1] + t * d[1] - WINDOW.centreY);
  return x < WINDOW.halfWidth && y < WINDOW.halfHeight && Math.abs(x - WINDOW.mullionX) > WINDOW.mullionHalf;
}

// Clear noon relative to the sky factor of sourceBalance.js: a pale band at
// the horizon, a deep zenith and the sunlit city below. Thin cloud whitens it.
export function skyRadiance(y) {
  if (y <= 0) return [0.29, 0.31, 0.33];
  const s = Math.min(1, y / 0.93), k = (s * s * (3 - 2 * s)) ** 0.3;
  const clear = [1.09, 1.4, 1.76].map((horizon, c) => horizon * (1 - k) + [0.05, 0.26, 0.88][c] * k + 0.05);
  const grey = 0.2126 * clear[0] + 0.7152 * clear[1] + 0.0722 * clear[2];
  return clear.map((v) => 0.35 * v + 0.65 * grey);
}

const unit = (v) => v.map((x) => x / Math.hypot(...v));
const lampAxis = unit(LAMP.target.map((v, k) => v - LAMP.position[k]));
const lampEdge = Math.cos(LAMP.angle), lampCore = Math.cos(LAMP.angle * (1 - LAMP.penumbra));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Cosine-weighted direction about n.
function scatter(n, random) {
  const angle = 2 * Math.PI * random(), v = random(), r = Math.sqrt(v), up = Math.sqrt(1 - v);
  const sign = n[2] < 0 ? -1 : 1, a = -1 / (sign + n[2]), b = n[0] * n[1] * a;
  const x = r * Math.cos(angle), y = r * Math.sin(angle);
  return [
    x * (1 + sign * n[0] * n[0] * a) + y * b + up * n[0],
    x * sign * b + y * (sign + n[1] * n[1] * a) + up * n[1],
    -x * sign * n[0] - y * n[1] + up * n[2],
  ];
}

export function createTracer({ tree, albedo, emission, kind }, sunSamples = BOUNCE_SUN, localLight = null) {
  const cast = createCaster(tree), random = createRandom();
  const { triangles, order } = tree;
  const throughput = [1, 1, 1];
  const deposit = (sum, source, gain, rgb) => {
    for (let c = 0; c < 3; c++) sum[3 * source + c] += throughput[c] * gain * rgb[c];
  };
  const white = [1, 1, 1];

  function surface(slot, d) {
    const q = 9 * slot;
    const n = unit([
      triangles[q + 4] * triangles[q + 8] - triangles[q + 5] * triangles[q + 7],
      triangles[q + 5] * triangles[q + 6] - triangles[q + 3] * triangles[q + 8],
      triangles[q + 3] * triangles[q + 7] - triangles[q + 4] * triangles[q + 6],
    ]);
    const behind = dot(n, d) > 0;
    return { n: behind ? n.map((v) => -v) : n, behind };
  }
  // Direct sun and lamp on a surface, as radiant exitance over pi.
  function illuminate(p, n, sum) {
    sunSamples.forEach(({ direction }, i) => {
      const cosine = dot(n, direction);
      if (cosine <= 0 || !throughWindow(p, direction) || cast(p, direction, Infinity, true).slot >= 0) return;
      deposit(sum, SUN + i, cosine / Math.PI, white);
    });
    // The reference camera can request a separate, switchable local source.
    // Static probe bakes leave this out so a flame cannot get baked in.
    if (localLight) {
      const q = localLight.map((v, k) => v - p[k]), r = Math.hypot(...q);
      const dir = q.map(v => v / r), nl = dot(n, dir);
      if (nl > 0 && cast(p, dir, r - .003, true).slot < 0) {
        deposit(sum, SOURCES, nl / (Math.PI * Math.max(.003, r * r)), white);
      }
    }
    const ray = LAMP.position.map((v, k) => v - p[k]), distance = Math.hypot(...ray), l = ray.map((v) => v / distance);
    const cosine = dot(n, l), t = Math.min(1, Math.max(0, (-dot(l, lampAxis) - lampEdge) / (lampCore - lampEdge)));
    if (cosine <= 0 || t <= 0 || cast(p, l, distance - 0.14, true).slot >= 0) return;
    deposit(sum, LAMP_ID, (cosine * t * t * (3 - 2 * t)) / Math.max(0.018, distance ** 2) / Math.PI, white);
  }
  // Follow one path and add what arrives along its first segment to `sum`.
  // Returns whether that segment met the back of a surface.
  function trace(origin, direction, sum) {
    let p = origin, d = direction, buried = false;
    throughput.fill(1);
    for (let depth = 0; depth < 7; depth++) {
      const { slot, distance } = cast(p, d);
      if (slot < 0) {
        if (throughWindow(p, d)) deposit(sum, skySector(d), 1, skyRadiance(d[1]));
        break;
      }
      const { n, behind } = surface(slot, d), i = order[slot];
      if (!depth) buried = behind;
      if (kind[i]) deposit(sum, kind[i] === PANE_KIND ? HALL : TRIM, 1, emission.subarray(3 * i, 3 * i + 3));
      if (kind[i] === FITTING_KIND) break;
      p = p.map((v, k) => v + distance * d[k] + EPSILON * n[k]);
      for (let c = 0; c < 3; c++) throughput[c] *= albedo[3 * i + c];
      illuminate(p, n, sum);
      if (!survives(depth)) break;
      d = scatter(n, random);
    }
    return buried;
  }
  // Russian roulette after the second bounce.
  function survives(depth) {
    const most = Math.max(...throughput);
    if (most < 1e-4) return false;
    if (depth < 2) return true;
    const chance = Math.min(0.95, Math.max(0.1, 4 * most));
    if (random() > chance) return false;
    for (let c = 0; c < 3; c++) throughput[c] /= chance;
    return true;
  }
  return { trace, random };
}

// Mean radiance and first moment of every source at one point. The last
// value is the share of rays that met the back of a surface.
export function traceProbe(tracer, point, rays, seed) {
  const out = new Float64Array(SOURCES * 12 + 1), sum = new Float64Array(SOURCES * 3);
  tracer.random.seed(seed);
  const turn = tracer.random();
  for (let i = 0; i < rays; i++) {
    const y = 1 - (2 * (i + 0.5)) / rays, r = Math.sqrt(1 - y * y), a = 2 * Math.PI * ((i * 0.6180339887 + turn) % 1);
    const d = [r * Math.cos(a), y, r * Math.sin(a)];
    sum.fill(0);
    if (tracer.trace(point, d, sum)) out[SOURCES * 12]++;
    for (let k = 0; k < sum.length; k++) {
      if (!sum[k]) continue;
      const at = 4 * k;
      out[at] += sum[k];
      for (let a3 = 0; a3 < 3; a3++) out[at + 1 + a3] += sum[k] * d[a3];
    }
  }
  return out.map((v) => v / rays);
}

// Reference value: exitance over pi of every source on a surface at `point`.
export function traceSurface(tracer, point, n, rays, seed) {
  const sum = new Float64Array(SOURCES * 3), start = point.map((v, k) => v + 1e-3 * n[k]);
  tracer.random.seed(seed);
  for (let i = 0; i < rays; i++) tracer.trace(start, scatter(n, tracer.random), sum);
  return sum.map((v) => v / rays);
}
