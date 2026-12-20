import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { toCreasedNormals, mergeVertices } from '../../../assets/vendor/three@0.186.1/BufferGeometryUtils.js';
import { fixedParts } from './fixedParts.js';

// Weems & Plath Atlantis 101B, 9.5 × 4.2 × 4 in. Profile traced from
// https://www.weems-plath.com/Products/Wood-Instrument-Bases-and-Plaques-1/Wood-Clock-Base_2.html
// Millimetres relative to the shaft. The shoulders support the 118 mm
// barrel between the flanges, with a felt pad on either side of the cut.
const endAngle = 0.43, divisions = 16, relief = 0.7;

function saddle() {
  const path = new THREE.Shape();
  path.moveTo(-96.5, -92.1);
  path.lineTo(-96.5, -79.8);
  path.bezierCurveTo(-80, -58, -76, -42, -73, -26);
  path.bezierCurveTo(-69, -6.19, -60.5, -11.69, -61 * Math.cos(endAngle), -61 * Math.sin(endAngle));
  path.absarc(0, 0, 61, Math.PI + endAngle, 2 * Math.PI - endAngle);
  path.bezierCurveTo(60.5, -11.69, 69, -6.19, 73, -26);
  path.bezierCurveTo(76, -42, 80, -58, 96.5, -79.8);
  path.lineTo(96.5, -92.1);
  path.closePath();
  const wood = new THREE.ExtrudeGeometry(path, {
    depth: 37.6, curveSegments: divisions, bevelSegments: 3, bevelSize: relief, bevelThickness: relief,
  });
  return wood.translate(0, 0, -27.3);
}

function pad(side) {
  // Nest the felt on the same chord stations as the relieved cut. The
  // inner surface is sampled more finely to follow the brass barrel.
  const path = new THREE.Shape();
  const step = (Math.PI / 2 - endAngle) / divisions;
  const r = 61 - relief / Math.cos(step / 2);
  const start = 1.5 * Math.PI + (side < 0 ? -14 : 7) * step;
  for (let i = 0; i <= 7; ++i) {
    const a = start + i * step;
    const x = r * Math.cos(a), y = r * Math.sin(a);
    if (i) path.lineTo(x, y);
    else path.moveTo(x, y);
  }
  path.absarc(0, 0, 59.01, start + 7 * step, start, true);
  path.closePath();
  const felt = new THREE.ExtrudeGeometry(path, { depth: 37, curveSegments: 9, bevelEnabled: false });
  return mergeVertices(toCreasedNormals(felt)).translate(0, 0, -27).scale(0.001, 0.001, 0.001);
}

// Ogee router pass around the full board. Each station gives the setback
// and height above the 1.2 mm felt underlay. Round the plan corners too.
function plinth() {
  const section = [
    [0.6,0], [0.2,0.12], [0,0.6], [0,7.3], [0.13,7.73], [0.6,8.05],
    [2.2,8.5], [3.9,9.45], [5.3,10.8], [6.3,12.5], [7.7,16.1],
    [8.5,17.7], [9.6,18.85], [11,19.64], [12.5,19.97], [13.2,20],
  ];
  const vertices = [], indices = [];
  const count = 20;
  for (const [inset, height] of section) {
    const start = vertices.length / 3;
    for (let i = 0; i < count; ++i) {
      const q = Math.floor(i / 5);
      const a = (q + (i % 5) / 4) * Math.PI / 2;
      const x = (q === 0 || q === 3 ? 1 : -1) * (119.25 - inset);
      const z = (q < 2 ? 1 : -1) * (51.95 - inset);
      vertices.push(x + 1.4 * Math.cos(a), height - 112.8, z + 1.4 * Math.sin(a));
      if (!start) continue;
      const j = start + i, k = start + (i + 1) % count;
      indices.push(j - count, j, k, k, k - count, j - count);
    }
  }
  const top = vertices.length / 3 - count;
  for (let i = 1; i < count - 1; i++) {
    indices.push(0, i, i + 1, top, top + i + 1, top + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  return geometry;
}

// One continuous grain projection around the routed edges. The upright
// and base are separate stock, with darker end grain and softer arrises.
function stain(stock, offset, upright = false) {
  const geometry = toCreasedNormals(stock);
  const { position, normal } = geometry.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (upright && (z >= 10.999 || z <= -27.999)) normal.setXYZ(i, 0, 0, Math.sign(z));
    if (!upright && (y >= -92.801 || y <= -112.799)) normal.setXYZ(i, 0, Math.sign(y+100), 0);
    const origin = i - i % 3;
    const squareEnd = position.getX(origin) === position.getX(origin + 1)
      && position.getX(origin) === position.getX(origin + 2);
    if (squareEnd) uv.setXY(i, 0.36 + z * 0.0018, offset + y * 0.0022);
    else uv.setXY(i, 0.35 + x * 0.0018, offset + y * 0.0022 - z * 0.0013);
    const end = Math.abs(normal.getX(i));
    const gloss = 1 - Math.max(end, Math.abs(normal.getY(i)), Math.abs(normal.getZ(i)));
    // The rim overhangs both shoulders, with a second narrow shadow
    // where the upright is seated on the routed board.
    const recess = Math.max(0, Math.hypot(x, y) - 60);
    const lip = upright ? 1 - 0.57 * Math.exp(-recess / 10) : 1;
    const seam = upright ? 1 - 0.49 * Math.exp(-(y + 92.8) / 3.1) : 1;
    const tint = lip * seam * (1 - 0.3 * end) * (1 + 0.7 * gloss);
    color.setXYZ(i, tint, tint, tint);
  }
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('color', color);
  return mergeVertices(geometry, 1e-5).scale(0.001, 0.001, 0.001);
}

export function createCradle(textures, grainOffset = 0) {
  const mahogany = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map, normalMap: textures.wood.normalMap, roughnessMap: textures.wood.roughnessMap,
    normalScale: new THREE.Vector2(0.11, 0.11), vertexColors: true, color: 0xa9594c,
    roughness: 0.39, clearcoat: 0.35, clearcoatRoughness: 0.25,
  });
  mahogany.name = 'Mahogany-stained hardwood';
  const felt = new THREE.MeshStandardMaterial({ color: 0x37272a, roughness: 0.97 });
  felt.name = 'Wool lining';
  const { add, finish } = fixedParts({ mahogany, felt }, 'Mahogany instrument cradle');
  add('mahogany', stain(plinth(), 0.37 + grainOffset));
  add('mahogany', stain(saddle(), 0.7 + grainOffset, true));
  add('felt', new THREE.BoxGeometry(0.235, 0.0012, 0.101).translate(0, -0.1134, 0));
  add('felt', pad(-1));
  add('felt', pad(1));
  return finish();
}
