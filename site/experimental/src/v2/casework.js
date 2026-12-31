import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { fixedParts } from './fixedParts.js';
import { DRAWER } from './drawerLayout.js';

// Cut boards at a common scale. The scan runs along U, so turn the figure
// up each leg and across each rail. Cut ends expose the short grain.
export function veneer(geometry, grain, seed, tone = 1) {
  const { position, uv, normal } = geometry.attributes;
  const colours = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const offset = (seed * 0.61803399) % 1;
  const dye = tone * (0.93 + 0.14 * offset);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const nx = Math.abs(normal.getX(i)),
      ny = Math.abs(normal.getY(i)),
      nz = Math.abs(normal.getZ(i));
    const u = grain === 'upright' ? y : grain === 'depth' ? z : x;
    const end = grain === 'upright' ? ny : grain === 'depth' ? nz : nx;
    const cross = grain === 'width' ? z : x;
    const v = grain === 'upright' ? (nx > nz ? z : x) : ny > 0.7 ? cross : y;
    const a = end > 0.94 ? cross : u;
    const b = end > 0.94 ? (grain === 'upright' ? z : y) : v;
    uv.setXY(i, a * 1.16 + 0.38 + offset, b * 1.43 + seed * 0.187);
    // Rubbing softens stain on the arrises. The variation is attached to
    // the chamfer vertices, so it vanishes naturally at distance.
    const lip = (1 - Math.max(nx, ny, nz)) * (0.94 + 0.86 * offset);
    const value = dye * (1 + lip - 0.31 * end);
    colours.setXYZ(i, value * (1 + 0.22 * lip), value, value * (1 - 0.12 * lip));
  }
  geometry.setAttribute('color', colours);
  return geometry;
}

// Splice the stationary stock into a single shadow caster. Drawer trays
// are independent of this batch and still travel between the two uprights.
function cabinetStock(material) {
  const walnut = material.clone();
  walnut.vertexColors = true;
  // The large fixed boards have a satin oil finish. The drawer fronts,
  // which see regular handling, retain their brighter rubbed finish.
  walnut.color.multiplyScalar(0.77);
  walnut.roughness = 0.63;
  walnut.clearcoat = 0.075;
  const { add, finishMesh } = fixedParts({ walnut }, 'Walnut pedestal joinery');
  let cut = 0;
  function board(centre, size, grain, tone = 1, bevel = 0.002, side = false) {
    const [w, h, d] = size;
    const blank = side
      ? createBeveledBox(d, h, w, bevel).rotateY(Math.PI / 2)
      : createBeveledBox(w, h, d, bevel);
    add('walnut', veneer(blank, grain, ++cut, tone).translate(...centre));
  }
  return { board, finishMesh };
}

// A pair of raised fields sits in a rebate between three stiles. The dark
// strips represent recessed grooves and the wood behind the panel gap.
function frameSide(board, px, side) {
  const at = (x, y, z) => [px + side * x, y, z];
  // Stop the case at z=.360, 1.5 mm behind the closed overlay.
  board(at(DRAWER.opening / 2 + .011, .194, .005), [.022, .316, .71], 'upright', .38, .0013, true);
  for (const z of [-.329, .005, .339]) {
    board(at(0.215, 0.194, z), [0.01, 0.316, 0.042], 'upright', 0.86, 0.0019, true);
  }
  for (const z of [-.162, .172]) {
    for (const y of [0.0535, 0.3345])
      board(at(0.215, y, z), [0.01, 0.035, 0.292], 'depth', 0.96, 0.0019, true);
    board(at(0.2118, 0.194, z), [0.0036, 0.238, 0.284], 'depth', 0.66, 0.0007, true);
    board(at(0.2157, 0.194, z), [0.0042, 0.224, 0.270], 'depth', 0.94, 0.0008, true);
    // Narrow beads run along the grain on each side of the mitre.
    for (const sign of [-1, 1]) {
      board(at(0.2158, 0.194 + 0.118 * sign, z), [0.0044, 0.004, 0.283], 'depth', 1.09, 0.0008, true);
      board(at(0.2158, 0.194, z + 0.1395 * sign), [0.0044, 0.232, 0.004], 'upright', 1.09, 0.0008, true);
    }
  }
}

function drawerBays(board, x) {
  // Two 132 mm clear openings. Leave room for the water fitting above.
  for (const [y, h] of [[.044,.016], [.193,.018], [.341,.014]]) {
    board([x, y, .005], [DRAWER.opening, h, .71], 'width', .78);
  }
  // Waxed hardwood runners carry the box along its side walls. The
  // shoulders behind them stop the drawer just shy of the case face.
  const stop = DRAWER.closedZ + DRAWER.rear;
  const length = .355 - stop;
  for (const y of DRAWER.levels) {
    const bottom = y + DRAWER.base - DRAWER.runner;
    for (const side of [-1, 1]) {
      const at = x + side * (DRAWER.opening / 2 - .011);
      board([at, bottom + DRAWER.runner/2, stop + length/2], [.022,DRAWER.runner,length], 'depth', 1.1, .0007, true);
      board([at, bottom + .013, stop - .008], [.022,.026,.016], 'width', .67, .001);
    }
  }
  // Small lips on cap and plinth leave the same 3 mm reveal as the sides.
  board([x, .03875, .369], [.44,.0055,.018], 'width', .71, .0008);
  board([x, .34825, .369], [.44,.0075,.018], 'width', .71, .0008);
}

export function pedestalJoinery(material) {
  const { board, finishMesh } = cabinetStock(material);
  for (const side of [-1, 1]) {
    const x = side * DRAWER.pedestalX;
    for (const s of [-1, 1]) frameSide(board, x, s);
    board([x, 0.194, -0.36], [0.44, 0.316, 0.02], 'width', 0.8);
    drawerBays(board, x);
    // A stepped plinth sits on a recessed, dark sole. The bearing area
    // and the top of the cap stay within the original collision envelope.
    board([x, 0.005, 0], [0.447, 0.01, 0.742], 'width', 0.29, 0.001);
    board([x, 0.019, 0], [0.48, 0.018, 0.78], 'width', 0.85, 0.0035);
    board([x, 0.032, 0], [0.46, 0.008, 0.758], 'width', 0.61, 0.0015);
    board([x, 0.357, 0], [0.45, 0.01, 0.756], 'width', 0.65, 0.0018);
    board([x, 0.367, 0], [0.46, 0.01, 0.77], 'width', 0.83, 0.0017);
  }
  board([0, 0.364, 0.39], [1.531, 0.016, 0.01], 'width', 0.72, 0.0019);
  return finishMesh('walnut');
}
