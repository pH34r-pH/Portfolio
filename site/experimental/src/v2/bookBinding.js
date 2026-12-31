import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// A hollow-backed case has rounded shoulders. A glued paperback has a
// nearly flat back with a tight fold at each side and a shallower lip.
export function caseSpine(add, b, shoulder, inset, white) {
  const { w, h, soft } = b;
  const bend = soft ? 0.18 : Math.min(0.8, shoulder * 0.32);
  const round = b.cloth ? 0.58 : 0.39;
  const arc = soft ? 0.22 : shoulder * (round + (b.seed % 6) * 0.035);
  const row = [0, bend, h - bend, h];
  const points = [-1, -0.977, -0.93, -0.83, -0.65, -0.4, -0.2, 0, 0.2, 0.4, 0.65, 0.83, 0.93, 0.977, 1];
  const curve = (u) => [(u * w) / 2, -arc * u * u - (shoulder - arc) * Math.abs(u) ** 20];
  const roll = [-0.82, 0, 0, 0.82];
  for (const [column, u] of points.entries()) {
    const [x, z] = curve(u);
    const angle = Math.atan((4 * arc * u + 40 * (shoulder - arc) * u ** 19) / w);
    for (const [j, y] of row.entries()) {
      const a = roll[j];
      const n = [Math.sin(angle) * Math.cos(a), Math.sin(a), Math.cos(angle) * Math.cos(a)];
      const id = add.vertex([x, y, z - Math.abs(a) * bend * (1 - Math.abs(u))], n, 0, white);
      if (j && column) add.indices.push(id - 5, id - 1, id, id - 5, id, id - 4);
    }
  }
  for (const sign of [-1, 1]) {
    const y = sign === 1 ? h : 0;
    // Turn the cloth back over the spine lining as far as the text block.
    const back = (x, drop) => add.vertex([x, y - sign * drop, -shoulder], [0, 0, -1], 1, add.dye);
    const a = back(-w / 2, 0), c = back(w / 2, 0);
    const b0 = back(-w / 2, inset), d = back(w / 2, inset);
    if (sign === 1) add.indices.push(a, c, d, a, d, b0);
    else add.indices.push(a, d, c, a, b0, d);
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

// Local +Z faces the reader. The tangent at each shoulder meets the
// linen boards and the return encloses the exposed ends of the binding.
export function bookBinding(width, height, depth, title, inset = 0.0025) {
  const position = [], normal = [], uv = [], indices = [];
  const col = title % 12, row = Math.floor((title % 24) / 12);
  const w = width * 1000, h = height * 1000;
  const shoulder = Math.min(2.4, 0.083 * w);
  const vertex = ([x, y, z], n, surface) => {
    // The spine alone carries the title. Sample the unprinted selvedge
    // across the folded ends without stretching the title onto the return.
    const u = 0.5 + x / w;
    const v = surface ? (y > h / 2 ? 1 : 0) : y / h;
    position.push(x / 1000, (y - h / 2) / 1000, depth / 2 + (z + shoulder) / 1000);
    normal.push(...n);
    uv.push(col / 12 + 0.002 + u * (1 / 12 - 0.004), (1 - row) * 0.5 + 0.004 + v * 0.492);
    return position.length / 3 - 1;
  };
  caseSpine({ vertex, indices }, { w, h, seed: title, cloth: true }, shoulder, inset * 1000);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  return geo;
}
