import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { fixedParts } from './fixedParts.js';
import { createBeveledBox } from './geoUtils.js';

import { FEED_X, spoutParts } from './weirFaucet.js';
export { FEED_X };

// Millimetres from the centres of the four bends. The 6 mm inner radius
// puts the straight walls exactly at the solver's ±518 and ±76 mm planes.
// Traverse from the wet face over the rolled edge and back under the lip.
const foldedSection = [
  [6, -40], [6, 2.9], [6.12, 3.57], [6.48, 4.21], [7.03, 4.67], [7.66, 4.93],
  [8.12, 5], [8.74, 5], [8.89, 4.83], [9.12, 4.83], [9.29, 5], [12.66, 5],
  [13.06, 4.93], [13.53, 4.73], [14.42, 4.1], [14.68, 3.75], [14.8, 3.39],
  [14.8, 1.64], [14.72, 1.23], [14.52, .99], [14.22, .85], [8.08, .85],
  [7.69, .69], [7.5, .29], [7.5, -40],
];

// A thin compressed gasket with a tooled concave fillet at its outer edge.
// The last 1.6 mm is silicone on flat slate, clear of the 3 mm stone bevel.
const bedding = [
  [11.9, -.8], [11.9, .85], [14.22, .85], [14.52, .99], [14.72, 1.23],
  [14.8, 1.64], [14.93, 1.03], [15.21, .55], [15.7, .24], [16.35, .08], [16.5, -.12],
];

function bendPath(divisions) {
  const path = [];
  for (let corner = 0; corner < 4; corner++) {
    const x = corner === 0 || corner === 3 ? 512 : -512;
    const z = corner < 2 ? 70 : -70;
    for (let i = 0; i <= 8; i++) {
      const a = (corner + i / 8) * Math.PI / 2;
      path.push([x, z, Math.cos(a), Math.sin(a)]);
    }
    const [, , nx, nz] = path.at(-1);
    const n = corner % 2 ? Math.ceil(divisions / 6) : divisions;
    for (let j = 1; j < n; j++) {
      const t = 1 - 2 * j / n;
      path.push([corner % 2 ? x : x * t, corner % 2 ? z * t : z, nx, nz]);
    }
  }
  path.push(path[0]);
  return path;
}

// Interpolate unit tangents, independent of the length of the flat faces.
// UV distance follows the stock around all four corners and across each
// fold so the brushed grain never rotates across a mitre or pinches.
function sectionFrames(section) {
  let distance = 0;
  return section.map(([r, y], i) => {
    const [p, h] = section[Math.max(0, i - 1)];
    const [q, k] = section[Math.min(i + 1, section.length - 1)];
    const before = Math.hypot(r - p, y - h);
    const after = Math.hypot(q - r, k - y);
    const dr = (r - p) / (before || 1) + (q - r) / (after || 1);
    const dy = (y - h) / (before || 1) + (k - y) / (after || 1);
    const length = Math.hypot(dr, dy);
    distance += before;
    return { r, y, nr: -dy / length, ny: dr / length, v: distance / 68 };
  });
}

function formLip(section, seal = false) {
  const positions = [], normals = [], uv = [], faces = [];
  const profile = sectionFrames(section);
  const count = profile.length;
  let u = 0, last;
  for (const [x, z, nx, nz] of bendPath(seal ? 36 : 1)) {
    const point = [x + nx * 10, z + nz * 10];
    if (last) u += Math.hypot(point[0] - last[0], point[1] - last[1]) / 127;
    const pressure = .15 * Math.sin(x * .029 + z * .041) + .08 * Math.cos(z * .069 - x * .073);
    for (const { r, y, nr, ny, v } of profile) {
      const a = positions.length / 3;
      if (last && a % count) faces.push(a - count - 1, a - 1, a, a - count - 1, a, a - count);
      const spread = seal ? Math.max(0, r - 14.8) * pressure : 0;
      positions.push((x + nx * (r + spread)) / 1000, y / 1000, (z + nz * (r + spread)) / 1000);
      normals.push(nx * nr, ny, nz * nr);
      uv.push(u, v);
    }
    last = point;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(faces);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

// Tool marks are perpendicular to the spindle. Use distance along the
// profile for V so a fine retaining groove gets its share of the map.
export function turned(section, segments = 40) {
  const points = section.map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000));
  const geometry = new THREE.LatheGeometry(points, segments);
  const uv = geometry.attributes.uv;
  let v = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) v += points[i].distanceTo(points[i - 1]) / .068;
    for (let j = i; j < uv.count; j += points.length) uv.setY(j, v);
  }
  return geometry;
}

export function weirMount(titanium, brass) {
  const chrome=new THREE.MeshStandardMaterial({
    name:'Polished chrome spout',color:0xc2c4c7,roughness:.144,metalness:.99,
  });
  const insert=new THREE.MeshStandardMaterial({color:0x222426,roughness:.37,metalness:.35});
  const seal = new THREE.MeshStandardMaterial({ color: 0x262726, roughness: .71 });
  seal.name = 'Graphite silicone bedding';
  const { add, finish } = fixedParts({ titanium, seal, brass, chrome, insert }, 'Weir mounting');
  add('titanium', formLip(foldedSection));
  add('seal', formLip(bedding, true));
  // The 45 mm rubber washer sits in the underside groove. Clamp the
  // 48 mm stone from below with the shank, steel washer and hex nut.
  // The service gap above the sliding tray ends 89.5 mm below the top.
  const mount=(material,section,count)=>add(material,turned(section,count).translate(FEED_X,0,0));
  mount('seal',[[22.5,0],[22.5,.17],[22.4,.3],[16.4,.3],[16.4,0]]);
  mount('brass',[[7.2,-.8],[7.2,-71],[9.5,-71],[9.5,-4],[13.95,-3],[14,-2],[14,.22]]);
  mount('titanium',[[9.7,-50.4],[22,-50.4],[22.3,-50.1],[22.3,-48.3],[22,-48],[9.7,-48]]);
  mount('brass',[[9.6,-59],[13.6,-59],[14.9,-58],[14.9,-51.4],[13.6,-50.4],[9.6,-50.4]],6);
  spoutParts(add);
  return finish();
}

export function graduationPins(brass, min, max) {
  const scale = new THREE.Group();
  scale.name = 'Weir graduations';
  // Brass caps sit proud of individual dark ferrules. Two draws retain
  // the different widths and lengths without duplicating the stamp mesh.
  const ferrule = new THREE.MeshStandardMaterial({ color: 0x342a20, metalness: .68, roughness: .54 });
  ferrule.name = 'Oxidised brass ferrules';
  const matrix = new THREE.Matrix4();
  for (const metal of [ferrule, brass]) {
    const cap = metal === brass;
    const ticks = new THREE.InstancedMesh(createBeveledBox(.002, .0015, .01, .00026), metal, 51);
    ticks.name = cap ? 'Coined brass pins' : 'Graduation sockets';
    ticks.castShadow = ticks.receiveShadow = true;
    for (let i = 0; i <= 50; i++) {
      const major = i % 5 === 0;
      const length = i % 25 === 0 ? .016 : major ? .011 : .005;
      const width = major ? .0021 : .001;
      const edge = cap ? 0 : .00034;
      matrix.makeScale((width + edge) / .002, cap ? .4 : .156, (length + edge) / .01);
      const x = THREE.MathUtils.lerp(min, max, i / 50);
      ticks.setMatrixAt(i, matrix.setPosition(x, cap ? .000534 : .000117, .089 + length / 2));
    }
    scale.add(ticks);
  }
  return scale;
}
