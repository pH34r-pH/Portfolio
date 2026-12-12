import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Top-down millimetre coordinates, two mm per texel. The atlas stores
// footprint distance in R, the occupied vertical interval in GB and
// cosine-weighted sky access in A. All bays share a single sampler.
const width = 560;
const height = 150;
const spread = 64;

// Intersect a vertical column with the rotated cross section of the
// binding. A ray can reach the board under a leaning or overhanging book.
function section(b, x, c, s) {
  if (b.angle === 0) return [0, b.h];
  if (b.angle > 1) return [b.y - b.w * 0.5, b.y + b.w * 0.5];
  const low = Math.max((-b.w * 0.5 - c * x) / s, (-b.h * 0.5 + s * x) / c);
  const high = Math.min((b.w * 0.5 - c * x) / s, (b.h * 0.5 + s * x) / c);
  return [Math.max(0, b.y + low), b.y + high];
}

function stamp(data, index, gap, low, high) {
  const distance = Math.round(gap * 4);
  const prior = data[index];
  if (distance > prior) return;
  data[index] = distance;
  // Carry the height of the nearest edge three texels beyond its foot.
  // Otherwise filtering lerps the top toward zero, producing stairs in
  // the shadow of a spine when it reaches the vertical back panel.
  if (gap > 6) return;
  const floor = Math.round(low * 0.6);
  const top = Math.round(high * 0.6);
  data[index + 1] = prior === 0 ? Math.min(floor, data[index + 1]) : floor;
  data[index + 2] = prior === 0 ? Math.max(top, data[index + 2]) : top;
}

function expose(data, row, b) {
  const c = Math.cos(b.angle),
    s = Math.sin(b.angle);
  const half = (b.w * c + b.h * s) / 2;
  const from = Math.max(0, Math.floor((b.x - half - spread + width) / 2));
  const to = Math.min(width, Math.ceil((b.x + half + spread + width) / 2));
  const shoulder = b.soft || b.angle ? 0 : 3.2 + b.w * 0.062;
  const back = b.lip + b.d;
  for (let x = from; x < to; x++) {
    const u = 2 * x + 1 - width - b.x;
    const side = Math.max(0, Math.abs(u) - half);
    const front = b.lip + shoulder * Math.min(1, (u / half) ** 2);
    const [low, high] = section(b, Math.max(-half, Math.min(u, half)), c, s);
    for (let z = 0; z < height; z++) {
      const depth = z * 2 + 1;
      const end = Math.max(0, front - depth, depth - back);
      const distSq = side * side + end * end;
      if (distSq < spread * spread)
        stamp(data, 4 * (width * (row * height + z) + x), Math.sqrt(distSq), low, high);
    }
  }
}

// Sweep the book heights along rays from the left-hand window. Vary
// elevation and azimuth with each sample. The fractional depth step
// preserves the slope across the entire shelf, even at grazing angles.
function horizon(data, offset, hits, slope, rise) {
  for (let x = 18; x < width - 18; x++) {
    const shift = Math.round(slope * x) - Math.round(slope * (x - 1));
    const step = width * shift + 1;
    for (let z = 0; z < height; z++) {
      const j = z * width + x;
      const i = offset + 4 * j;
      const incoming = z < shift ? 0 : x === 18 ? 225 : hits[j - step] - rise;
      hits[j] = Math.max(data[i] === 0 ? data[i + 2] : 0, incoming);
      if (incoming <= 0) data[i + 3] += 15;
    }
  }
}

function sky(data, count) {
  const hits = new Float32Array(width * height);
  for (let sample = 0; sample < 17; sample++) {
    const phi = ((sample + 0.5) * 1.49) / 17;
    const elevation = (((sample * 7) % 17) + 0.5) / 17;
    const rise = (1.2 * Math.sqrt(elevation / (1 - elevation))) / Math.cos(phi);
    for (let row = 0; row < count; row++) {
      horizon(data, row * width * height * 4, hits, Math.tan(phi), rise);
    }
  }
}

export function shelfField(rows) {
  const data = new Uint8Array(4 * width * height * rows.length);
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  rows.forEach((books, row) => {
    for (const book of books) expose(data, row, book);
  });
  if (rows.length > 1) {
    expose(data, 1, { x: 0, w: 175, h: 26, d: 108, lip: 54, angle: 0, soft: true });
  }
  sky(data, rows.length);
  const map = new THREE.DataTexture(data, width, height * rows.length);
  map.name = 'Library / footprints, height ranges and window exposure';
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
