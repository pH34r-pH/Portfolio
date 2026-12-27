import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Local positions in millimetres. +Z is the spine and the pages run
// toward -Z. A bound volume, including its endpapers, fits inside its
// measured trim box even when tipped against the previous volume.
const cube = new THREE.BoxGeometry();
const leaves = [0xeee3ca, 0xe3c99f, 0xd9c7a3, 0xece6d6, 0xffebbe].map((c) => new THREE.Color(c));
const flags = [0xbc543f, 0xc9ab60, 0x4b8981].map((c) => new THREE.Color(c));
const white = new THREE.Color();

// Encode stock in the integer part and finish roughness in the fraction.
// A folded jacket keeps the same lamination across its spine and boards.
function coverFinish(book) {
  if (book.cloth) return 2.68;
  const stock = book.soft ? 0 : 1;
  if (book.style === 'paper') return stock + 0.73;
  if (['jacket', 'grid', 'orbit'].includes(book.style)) return stock + 0.33;
  return stock + (book.soft ? 0.58 : 0.5);
}

function compositor(b, data, size) {
  const { w, h, d, angle, lip, left, right, bottom, seed } = b;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const finish = coverFinish(b);
  return function vertex(point, normal, surface, color) {
    const [x, y, z] = point;
    const [nx, ny, nz] = normal;
    const count = data.position.length / 3;
    data.position.push(
      0.001 * (b.x + c * x - s * (y - h / 2)),
      0.001 * (b.y + c * (y - h / 2) + s * x),
      0.001 * (150 - lip + z)
    );
    data.normal.push(c * nx - s * ny, c * ny + s * nx, nz);
    const jacket = b.jacket;
    if (surface === 1 && jacket && nx === jacket.direction && nx * x > 0) {
      const u = nx > 0 ? -z / d : 1 + z / d;
      data.uv.push(
        (jacket.left + (jacket.right - jacket.left) * u) / size.width,
        1 - (jacket.top + (jacket.bottom - jacket.top) * (1 - y / h)) / size.height
      );
      data.color.push(1, 1, 1);
      surface = 5;
    } else {
      data.color.push(color.r, color.g, color.b);
      const line = 4 + (bottom - 4) * Math.max(0, 1 - y / h);
      data.uv.push((left + (right - left) * (0.5 + x / w)) / size.width, 1 - line / size.height);
    }
    data.binding.push(x, y, z, surface);
    // Preserve the board depth alongside the integer edition seed. All
    // depths fit in nine bits and remain exact in a float32 attribute.
    data.trim.push(w, h, finish, seed + d / 512);
    return count;
  };
}

function solid(add, origin, dimensions, surface, tint) {
  const [x, y, z] = origin;
  const [width, height, depth] = dimensions;
  const { position: p, normal: n } = cube.attributes;
  let first;
  for (let i = 0; i < p.count; i++) {
    const v = [x + p.getX(i) * width, y + p.getY(i) * height, z + p.getZ(i) * depth];
    const index = add.vertex(v, [n.getX(i), n.getY(i), n.getZ(i)], surface, tint);
    first ??= index;
  }
  for (const i of cube.index.array) add.indices.push(first + i);
}

// A hollow-backed case has rounded shoulders. A glued paperback has a
// nearly flat back with a tight fold at each side and a shallower lip.
function spine(add, b, shoulder) {
  const { w, h, soft } = b;
  const bend = soft ? 0.22 : 0.86;
  const arc = soft ? 0.22 : shoulder - 1.45;
  const row = [0, bend, h - bend, h];
  const points = [-1, -0.977, -0.93, -0.83, -0.65, -0.4, -0.2, 0, 0.2, 0.4, 0.65, 0.83, 0.93, 0.977, 1];
  const curve = (u) => [(u * w) / 2, -arc * u * u - (shoulder - arc) * Math.abs(u) ** 20];
  const front = [];
  for (const u of points) {
    const [x, z] = curve(u);
    const angle = Math.atan((4 * arc * u + 40 * (shoulder - arc) * u ** 19) / w);
    for (const [j, y] of row.entries()) {
      const a = j === 0 ? -0.82 : j === 3 ? 0.82 : 0;
      const n = [Math.sin(angle) * Math.cos(a), Math.sin(a), Math.cos(angle) * Math.cos(a)];
      const id = add.vertex([x, y, z - Math.abs(a) * bend * (1 - Math.abs(u))], n, 0, white);
      front.push(id);
      if (j && front.length > 4) add.indices.push(id - 5, id - 1, id, id - 5, id, id - 4);
    }
  }
  for (const sign of [-1, 1]) {
    const y = sign === 1 ? h : 0;
    const flat = (x, z) => add.vertex([x, y, z], [0, sign, 0], 1, add.dye);
    const center = flat(0, -shoulder);
    let last;
    for (const u of points) {
      const [x, z] = curve(u);
      const id = flat(x, z - 0.82 * bend * (1 - Math.abs(u)));
      if (last !== undefined) {
        if (sign === 1) add.indices.push(center, last, id);
        else add.indices.push(center, id, last);
      }
      last = id;
    }
  }
}

function bind(b, data, size) {
  const add = { vertex: compositor(b, data, size), indices: data.indices, dye: new THREE.Color(b.dye) };
  const { w, h, d, seed, soft } = b;
  const thickness = soft ? 0.48 : b.cloth ? 2.5 : 1.85;
  const shoulder = soft ? 1.1 : 3.2 + w * 0.062;
  const inset = soft ? 0.36 : 2.75;
  const paperDepth = d - shoulder - inset * 1.3;
  for (const face of [-1, 1]) {
    solid(
      add,
      [(face * (w - thickness)) / 2, h / 2, -(d + shoulder) / 2],
      [thickness, h, d - shoulder],
      1,
      add.dye
    );
  }
  const stock = leaves[soft ? seed % leaves.length : b.cloth ? 2 : 3];
  solid(
    add,
    [0, h / 2, -shoulder - paperDepth / 2],
    [w - 2 * thickness, h - 2 * inset, paperDepth],
    2,
    stock
  );
  spine(add, b, shoulder);
  if (!soft) {
    const head = new THREE.Color(b.trim);
    solid(add, [0, h - inset + 0.56, -shoulder - 1.12], [w - 2 * thickness, 1.12, 2.24], 3, head);
  }
  if (seed % 11 === 5 && b.angle === 0) {
    const z = -d * (0.28 + (seed % 5) * 0.105);
    solid(add, [w * 0.1, h - inset + 4, z], [0.32, 8, 16], 4, flags[seed % 3]);
  }
}

export function boundBooks(books, size) {
  const data = { position: [], normal: [], uv: [], color: [], binding: [], trim: [], indices: [] };
  for (const book of books) bind(book, data, size);
  const geometry = new THREE.BufferGeometry();
  for (const [key, n] of Object.entries({ position: 3, normal: 3, color: 3, uv: 2, binding: 4, trim: 4 })) {
    geometry.setAttribute(key, new THREE.Float32BufferAttribute(data[key], n));
  }
  geometry.setIndex(data.indices);
  geometry.computeBoundingBox();
  return geometry;
}
