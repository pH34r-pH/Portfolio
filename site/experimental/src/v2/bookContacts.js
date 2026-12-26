import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Top-down millimetre coordinates, two mm per texel. The atlas stores
// footprint distance in R, the occupied vertical interval in GB and
// cosine-weighted sky access in A. All bays share a single sampler.
const width = 560;
export const floorRows = 150;
export const elevationRows = 96;
const height = floorRows + elevationRows;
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
    if (side === 0) profile(data, row, x, front, back, low, high);
    for (let z = 0; z < floorRows; z++) {
      const depth = z * 2 + 1;
      const end = Math.max(0, front - depth, depth - back);
      const distSq = side * side + end * end;
      if (distSq < spread * spread)
        stamp(data, 4 * (width * (row * height + z) + x), Math.sqrt(distSq), low, high);
    }
  }
}

// The second projection looks straight into a bay, at 2 x 4 mm. This
// preserves gaps underneath leaning books and between stepped spines.
// R is distance from the case lip. B is a rear shadow seed weighted by
// solid angle, so deeper books occlude more of the back panel.
function recordDepth(data, i, front, back) {
  const gap = Math.max(0, 278 - back);
  const strength = Math.round(255 / (1 + (gap / 150) ** 2));
  data[i] = Math.min(data[i], Math.round(front));
  data[i + 2] = Math.max(data[i + 2], strength);
}

function profile(data, row, x, front, back, low, high) {
  const start = (row * height + floorRows) * width + x;
  for (let y = Math.round(low / 4); y < Math.round(high / 4); y++) {
    const j = 4 * (start + y * width);
    recordDepth(data, j, front, back);
  }
}

// Orthographically project the real accent meshes. Keeping the full
// silhouette preserves the hole through the bronze ring and the narrow
// lip of the vase. Z measures distance into the case from its front.
function triangle(data, start, a, b, c) {
  const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
  const area = bx * cy - by * cx;
  if (Math.abs(area) < 1e-8) return;
  const xmin = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
  const xmax = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  const ymin = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)));
  const ymax = Math.min(elevationRows - 1, Math.floor(Math.max(a.y, b.y, c.y)));
  for (let y = ymin; y <= ymax; y++) {
    for (let x = xmin; x <= xmax; x++) {
      const v = ((x - a.x) * cy - (y - a.y) * cx) / area;
      const w = ((y - a.y) * bx - (x - a.x) * by) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      const depth = (1 - v - w) * a.z + v * b.z + w * c.z;
      recordDepth(data, 4 * (start + y * width + x), depth, depth);
    }
  }
}

function projectAccent(data, mesh, shelfYs) {
  const row = mesh.userData.libraryBay;
  if (row === undefined) return;
  const start = (row * height + floorRows) * width;
  const { index, attributes: { position } } = mesh.geometry;
  mesh.updateMatrix();
  const points = Array.from({ length: position.count }, (_, i) => {
    const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix);
    return p.set(width / 2 + p.x * 500 - .5, (p.y - shelfYs[row] - .014) * 250 - .5, 150 - p.z * 1000);
  });
  const at = (i) => points[index ? index.getX(i) : i];
  for (let i = 0; i < (index ? index.count : points.length); i += 3)
    triangle(data, start, at(i), at(i + 1), at(i + 2));
}

// Occlusion next to a spine depends on how far its neighbours project.
// The window side carries more weight. A recessed spine gets a longer
// shadow, whereas a protruding cover stays lit right to its shoulder.
function beside(data, i, sign) {
  const lip = data[i];
  const near = Math.max(0, lip - data[i + sign * 8]);
  const far = Math.max(0, lip - data[i + sign * 28]);
  return .64 * near / (near + 4) + .36 * far / (far + 14);
}

// Transpose each sliding sum so the following pass reads contiguous
// rows. Two passes per axis give a tent filter independent of radius.
function blur(input, output, w, h, radius) {
  for (let y = 0; y < h; y++) {
    const start = y * w;
    let total = radius * input[start];
    for (let i = 0; i < radius; i++) total += input[start + i];
    for (let x = 0; x < w; x++) {
      total += input[start + Math.min(w - 1, x + radius)];
      output[x * h + y] = total / (radius * 2 + 1);
      total -= input[start + Math.max(0, x - radius)];
    }
  }
}

function soften(input, scratch, radius) {
  for (let i = 0; i < 2; i++) {
    blur(input, scratch, width, elevationRows, 2 * radius);
    blur(scratch, input, elevationRows, width, radius);
  }
}

function panel(data, row) {
  const start = (row * height + floorRows) * width;
  const near = new Float32Array(width * elevationRows);
  const far = new Float32Array(near.length), scratch = new Float32Array(near.length);
  for (let j = 0; j < near.length; j++) {
    const i = 4 * (start + j);
    data[i + 1] = data[i] === 255 ? 255 : Math.round(255 * (1 - .58 * beside(data, i, -1) - .32 * beside(data, i, 1)));
    const strength = data[i + 2];
    // Blend from 24 mm for a binding close to the back, to 56 mm for
    // narrow books and ornaments sitting well forward of the panel.
    near[j] = strength * Math.max(0, Math.min(1, (strength - 115) / 120));
    far[j] = strength - near[j];
  }
  soften(near, scratch, 3);
  soften(far, scratch, 7);
  for (let j = 0; j < near.length; j++) data[4 * (start + j) + 3] = Math.min(255, Math.round(near[j] + far[j]));
}

// Sweep the book heights along rays from the left-hand window. Vary
// elevation and azimuth with each sample. The fractional depth step
// preserves the slope across the entire shelf, even at grazing angles.
function horizon(data, offset, hits, slope, rise) {
  for (let x = 18; x < width - 18; x++) {
    const shift = Math.round(slope * x) - Math.round(slope * (x - 1));
    const step = width * shift + 1;
    for (let z = 0; z < floorRows; z++) {
      const j = z * width + x;
      const i = offset + 4 * j;
      const incoming = z < shift ? 0 : x === 18 ? 225 : hits[j - step] - rise;
      hits[j] = Math.max(data[i] === 0 ? data[i + 2] : 0, incoming);
      if (incoming <= 0) data[i + 3] += 15;
    }
  }
}

function sky(data, count) {
  const hits = new Float32Array(width * floorRows);
  for (let sample = 0; sample < 17; sample++) {
    const phi = ((sample + 0.5) * 1.49) / 17;
    const elevation = (((sample * 7) % 17) + 0.5) / 17;
    const rise = (1.2 * Math.sqrt(elevation / (1 - elevation))) / Math.cos(phi);
    for (let row = 0; row < count; row++) {
      horizon(data, row * width * height * 4, hits, Math.tan(phi), rise);
    }
  }
}

export function shelfField(rows, contents = [], shelfYs = []) {
  const data = new Uint8Array(4 * width * height * rows.length);
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  rows.forEach((books, row) => {
    for (const book of books) expose(data, row, book);
  });
  if (rows.length > 1) {
    expose(data, 1, { x: 0, w: 175, h: 26, d: 108, lip: 54, angle: 0, soft: true });
  }
  for (const mesh of contents) projectAccent(data, mesh, shelfYs);
  for (let row = 0; row < rows.length; row++) panel(data, row);
  sky(data, rows.length);
  const map = new THREE.DataTexture(data, width, height * rows.length);
  map.name = 'Library / footprints, height ranges and window exposure';
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
