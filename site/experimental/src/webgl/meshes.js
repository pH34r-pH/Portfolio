/**
 * Procedural 3D meshes for the Zen Cyberpunk Corpo sanctuary.
 * Zero external .glb/.obj downloads — all geometry is generated in < 3 ms.
 */

export function createClothGrid(w = 64, h = 64) {
  const count = w * h;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const normals = new Float32Array(count * 3);
  const indices = new Uint16Array((w - 1) * (h - 1) * 6);

  let p = 0, t = 0;
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      positions[p] = (u - 0.5) * 2.6;
      positions[p + 1] = 1.3;
      positions[p + 2] = (v - 0.5) * 2.6;
      normals[p] = 0;
      normals[p + 1] = 1;
      normals[p + 2] = 0;
      p += 3;
      uvs[t] = u;
      uvs[t + 1] = v;
      t += 2;
    }
  }

  let idx = 0;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = y * w + x;
      const b = a + 1;
      const c = a + w;
      const d = c + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }
  return { positions, normals, uvs, indices };
}

/**
 * Executive carved dark basalt desk slab with a real physical beveled back edge (z = -1.78)
 * overlooking the floor-to-ceiling high-rise window, sunken front water channel, and central dais.
 */
export function createBasaltDeck(nx = 104, nz = 78, width = 7.6, depth = 4.6) {
  const count = nx * nz;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = new Uint32Array((nx - 1) * (nz - 1) * 6);

  function deckHeight(x, z) {
    // Carved water trough in front of the central plinth
    const cx = Math.abs(x) - 1.54;
    const cz = Math.abs(z - 1.26) - 0.23;
    const dOut = Math.hypot(Math.max(cx, 0), Math.max(cz, 0)) + Math.min(Math.max(cx, cz), 0);
    const channelT = smoothstep(-0.02, 0.10, -dOut);
    let y = -0.22 * channelT;

    // Central zen sanctuary dais
    const rCenter = Math.hypot(x, z + 0.18);
    const dais = smoothstep(1.14, 0.88, rCenter);
    y += 0.068 * dais;
    const ringDist = Math.abs(rCenter - 0.68);
    y -= 0.018 * smoothstep(0.07, 0.0, ringDist);

    // Physical architectural chamfered back edge of the executive desk at z = -1.72
    const backDrop = smoothstep(-1.58, -1.78, z);
    y -= backDrop * 0.42;

    // Subtle honed basalt surface micro-undulation
    const organic =
      Math.sin(x * 1.9 + z * 1.3) * 0.0025 +
      Math.cos(x * 4.3 - z * 3.7) * 0.0012;
    y += organic * (1.0 - 0.65 * channelT) * (1.0 - backDrop);
    return y;
  }

  let p = 0, t = 0;
  for (let iz = 0; iz < nz; iz++) {
    const v = iz / (nz - 1);
    // Map z from -1.80 (physical desk back drop edge) to +2.80 (foreground under camera)
    const z = -1.80 + v * depth;
    for (let ix = 0; ix < nx; ix++) {
      const u = ix / (nx - 1);
      const x = (u - 0.5) * width;
      const y = deckHeight(x, z);
      positions[p] = x;
      positions[p + 1] = y;
      positions[p + 2] = z;
      p += 3;
      uvs[t] = u;
      uvs[t + 1] = v;
      t += 2;
    }
  }

  // Analytical finite-difference normals
  const eps = 0.02;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    const hL = deckHeight(x - eps, z);
    const hR = deckHeight(x + eps, z);
    const hD = deckHeight(x, z - eps);
    const hU = deckHeight(x, z + eps);
    let nxv = hL - hR;
    let nyv = 2 * eps;
    let nzv = hD - hU;
    const len = Math.hypot(nxv, nyv, nzv) || 1;
    normals[i * 3] = nxv / len;
    normals[i * 3 + 1] = nyv / len;
    normals[i * 3 + 2] = nzv / len;
  }

  let idx = 0;
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }
  return { positions, normals, uvs, indices };
}

/**
 * Water surface mesh filling the carved basalt channel.
 */
export function createWaterChannelMesh(nx = 96, nz = 24) {
  const minX = -1.58, maxX = 1.58;
  const minZ = 1.01, maxZ = 1.51;
  const count = nx * nz;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = new Uint16Array((nx - 1) * (nz - 1) * 6);

  let p = 0, t = 0;
  for (let iz = 0; iz < nz; iz++) {
    const v = iz / (nz - 1);
    const z = minZ + v * (maxZ - minZ);
    for (let ix = 0; ix < nx; ix++) {
      const u = ix / (nx - 1);
      const x = minX + u * (maxX - minX);
      positions[p] = x;
      positions[p + 1] = -0.045;
      positions[p + 2] = z;
      normals[p] = 0; normals[p + 1] = 1; normals[p + 2] = 0;
      p += 3;
      uvs[t] = u; uvs[t + 1] = v;
      t += 2;
    }
  }

  let idx = 0;
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }
  return { positions, normals, uvs, indices, bounds: { minX, maxX, minZ, maxZ } };
}

/**
 * Sculpted organic Zen river stone (smooth harmonic deformation + flat base).
 */
export function createRiverStone(seed = 1.0, rx = 0.24, ry = 0.11, rz = 0.20, segU = 36, segV = 24) {
  const count = (segU + 1) * (segV + 1);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = new Uint16Array(segU * segV * 6);

  function stonePoint(theta, phi) {
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const ct = Math.cos(theta), st = Math.sin(theta);
    let dx = sp * ct, dy = cp, dz = sp * st;

    // Gentle organic river-worn asymmetry
    const n1 = Math.sin(dx * 3.1 + seed * 4.2) * Math.cos(dz * 2.7 - seed * 2.1);
    const n2 = Math.cos(dy * 3.8 + dx * 2.4 + seed * 7.3) * Math.sin(dz * 3.4 + seed);
    const n3 = Math.sin((dx + dz) * 5.2 + seed * 1.7) * 0.04;
    const scale = 1.0 + 0.11 * n1 + 0.06 * n2 + n3;

    // Slightly flatten bottom so stones sit naturally on basalt
    let yScale = dy < 0 ? 0.65 : 1.0;
    return [dx * rx * scale, dy * ry * scale * yScale, dz * rz * scale];
  }

  let p = 0, t = 0;
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = v * Math.PI;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const pt = stonePoint(theta, phi);
      positions[p] = pt[0];
      positions[p + 1] = pt[1];
      positions[p + 2] = pt[2];
      p += 3;
      uvs[t] = u; uvs[t + 1] = v;
      t += 2;
    }
  }

  let idx = 0;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }

  computeSmoothNormals(positions, indices, normals);
  return { positions, normals, uvs, indices };
}

/**
 * Faceted obsidian architectural monolith core (revealed beneath silk veil).
 */
export function createMonolithCore(radius = 0.36, height = 0.72, sides = 8) {
  const verts = [];
  const uvs = [];
  const indices = [];

  // Ring heights: base, lower-mid, upper-mid, crown tip
  const rings = [
    { y: 0.0, r: radius * 0.82 },
    { y: height * 0.28, r: radius * 1.0 },
    { y: height * 0.78, r: radius * 0.74 },
    { y: height * 1.0, r: 0.001 },
  ];

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const twist = rIdx * 0.14;
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2 + twist;
      verts.push(Math.cos(a) * ring.r, ring.y, Math.sin(a) * ring.r);
      uvs.push(s / sides, rIdx / (rings.length - 1));
    }
  }

  const stride = sides + 1;
  for (let rIdx = 0; rIdx < rings.length - 1; rIdx++) {
    for (let s = 0; s < sides; s++) {
      const a = rIdx * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const positions = new Float32Array(verts);
  const idxArr = new Uint16Array(indices);
  const normals = new Float32Array(positions.length);
  computeSmoothNormals(positions, idxArr, normals);
  return { positions, normals, uvs: new Float32Array(uvs), indices: idxArr };
}

/**
 * Faceted glacial hexagonal prism (Demo III — Optic Caustic Prism).
 * Uses flat-shaded duplicate vertices per face for razor-sharp crystal reflections.
 */
export function createCrystalPrism(radius = 0.34, height = 1.05, sides = 6) {
  const posList = [];
  const normList = [];
  const uvList = [];

  const ring = (y, r, rot = 0) => {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + rot;
      pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return pts;
  };

  const botTip = [0, -height * 0.52, 0];
  const botRing = ring(-height * 0.28, radius * 0.92, 0.0);
  const topRing = ring(height * 0.28, radius * 1.0, 0.08);
  const topTip = [0, height * 0.56, 0];

  function pushTri(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const pt of [a, b, c]) {
      posList.push(pt[0], pt[1], pt[2]);
      normList.push(nx, ny, nz);
      uvList.push(pt[0] * 0.5 + 0.5, pt[1] * 0.5 + 0.5);
    }
  }

  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushTri(botTip, botRing[j], botRing[i]);
    pushTri(botRing[i], botRing[j], topRing[j]);
    pushTri(botRing[i], topRing[j], topRing[i]);
    pushTri(topRing[i], topRing[j], topTip);
  }

  return {
    positions: new Float32Array(posList),
    normals: new Float32Array(normList),
    uvs: new Float32Array(uvList),
    indices: null,
  };
}

/**
 * Unit proxy cube for 3D SDF raymarching (Demo II — Ferrofluid).
 */
export function createProxyBox(size = 1.6) {
  const s = size * 0.5;
  const positions = new Float32Array([
    -s, -s,  s,   s, -s,  s,   s,  s,  s,  -s,  s,  s,
    -s, -s, -s,  -s,  s, -s,   s,  s, -s,   s, -s, -s,
    -s,  s, -s,  -s,  s,  s,   s,  s,  s,   s,  s, -s,
    -s, -s, -s,   s, -s, -s,   s, -s,  s,  -s, -s,  s,
     s, -s, -s,   s,  s, -s,   s,  s,  s,   s, -s,  s,
    -s, -s, -s,  -s, -s,  s,  -s,  s,  s,  -s,  s, -s,
  ]);
  const indices = new Uint16Array([
    0,1,2, 0,2,3,  4,5,6, 4,6,7,  8,9,10, 8,10,11,
    12,13,14, 12,14,15,  16,17,18, 16,18,19,  20,21,22, 20,22,23,
  ]);
  return { positions, normals: null, uvs: null, indices };
}

/**
 * Minimalist Executive Desk Clock — machined dark titanium cylindrical housing
 * + separate flat circular dial disc (for procedural glowing analog hands & ticks).
 */
export function createDeskClock(radius = 0.20, depth = 0.095, segs = 40) {
  // 1. Cylindrical outer brushed-titanium bezel housing
  const bPos = [], bNorm = [], bUv = [], bIdx = [];
  const halfD = depth * 0.5;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    // Front rim & back rim
    bPos.push(ca * radius, sa * radius, halfD);
    bNorm.push(ca, sa, 0.18);
    bUv.push(i / segs, 1);

    bPos.push(ca * radius, sa * radius, -halfD);
    bNorm.push(ca, sa, -0.18);
    bUv.push(i / segs, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    bIdx.push(a, b, c, b, d, c);
  }
  // Back cap
  const backCenter = bPos.length / 3;
  bPos.push(0, 0, -halfD);
  bNorm.push(0, 0, -1);
  bUv.push(0.5, 0.5);
  for (let i = 0; i < segs; i++) {
    bIdx.push(backCenter, (i + 1) * 2 + 1, i * 2 + 1);
  }

  // 2. Front circular dial face (slightly inset inside the titanium bezel)
  const fPos = [0, 0, halfD - 0.008];
  const fNorm = [0, 0, 1];
  const fUv = [0.5, 0.5];
  const fIdx = [];
  const faceR = radius * 0.90;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    fPos.push(ca * faceR, sa * faceR, halfD - 0.008);
    fNorm.push(0, 0, 1);
    fUv.push(0.5 + ca * 0.5, 0.5 + sa * 0.5);
  }
  for (let i = 1; i <= segs; i++) {
    fIdx.push(0, i, i + 1);
  }

  return {
    body: {
      positions: new Float32Array(bPos),
      normals: new Float32Array(bNorm),
      uvs: new Float32Array(bUv),
      indices: new Uint16Array(bIdx),
    },
    face: {
      positions: new Float32Array(fPos),
      normals: new Float32Array(fNorm),
      uvs: new Float32Array(fUv),
      indices: new Uint16Array(fIdx),
    },
  };
}

function computeSmoothNormals(positions, indices, outNormals) {
  outNormals.fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3, ib = indices[i + 1] * 3, ic = indices[i + 2] * 3;
    const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2];
    const ux = positions[ib] - ax, uy = positions[ib + 1] - ay, uz = positions[ib + 2] - az;
    const vx = positions[ic] - ax, vy = positions[ic + 1] - ay, vz = positions[ic + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    outNormals[ia] += nx; outNormals[ia + 1] += ny; outNormals[ia + 2] += nz;
    outNormals[ib] += nx; outNormals[ib + 1] += ny; outNormals[ib + 2] += nz;
    outNormals[ic] += nx; outNormals[ic + 1] += ny; outNormals[ic + 2] += nz;
  }
  for (let i = 0; i < outNormals.length; i += 3) {
    const len = Math.hypot(outNormals[i], outNormals[i + 1], outNormals[i + 2]) || 1;
    outNormals[i] /= len;
    outNormals[i + 1] /= len;
    outNormals[i + 2] /= len;
  }
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
