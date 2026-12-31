import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { veneer } from './casework.js';
import { DRAWER } from './drawerLayout.js';
import { fixedParts } from './fixedParts.js';
import { createBeveledBox } from './geoUtils.js';
import { coating, grip } from './hardwareFinish.js';
import { BOOKCASE, STAND } from './roomGeometrySpec.js';

// See design/sanctuary-hardware.md for manufacturers' section drawings.
// Dimensions are in metres. Keep all of the small, stationary parts in the
// same local frame as the object that moves or gets culled as a unit.
function fittings(materials, name) {
  const { add, finishMesh } = fixedParts(materials, name);
  function rail(finish, dims, position, bevel = 0) {
    const g = bevel ? createBeveledBox(...dims, bevel, 1) : new THREE.BoxGeometry(...dims);
    add(finish, g.translate(...position));
  }
  function pin(finish, radius, length, position, axis, taper = radius) {
    const g = new THREE.CylinderGeometry(taper, radius, length, 16);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    add(finish, g.translate(...position));
  }
  // Attach the batches directly. Room relighting and desk picks both
  // use the parent of the mesh to identify a fixture.
  function install(group) {
    for (const key of Object.keys(materials)) group.add(finishMesh(key));
  }
  return { rail, pin, install, add };
}

export function fitStand(stand, steel) {
  const { rail, pin, install } = fittings({ steel, pads: grip() }, 'Slate stand');
  const bottom = STAND.topY - STAND.top[1] / 2;
  const foot = .005, pad = .002, plate = .004;
  const height = bottom - foot - pad - plate;
  for (const x of [-.26, .26]) {
    for (const z of [-.2, .2]) {
      rail('pads', [.037, foot, .037], [x, foot / 2, z], .0009);
      rail('steel', [.036, height, .036], [x, foot + height / 2, z], .002);
      rail('steel', [.066, plate, .062], [x, bottom - pad - plate / 2, z], .0008);
      rail('pads', [.063, pad, .059], [x, bottom - pad / 2, z], .00035);
      for (const sign of [-1, 1]) {
        pin('steel', .004, .002, [x + sign * .025, bottom - pad - plate - .001, z], 'y');
      }
    }
  }
  install(stand);
}

// Häfele 282.11.501. The weight rests on the folded return. The pin
// centre is 6.5 mm ABOVE that surface, inside the upright.
function support({ add, pin }, side, inner, seat, z) {
  const angle = new THREE.Shape();
  angle.moveTo(0, .015);
  angle.lineTo(.0015, .015);
  angle.lineTo(.0015, .0008);
  angle.quadraticCurveTo(.0015, 0, .0023, 0);
  angle.lineTo(.0175, 0);
  angle.lineTo(.0175, -.0015);
  angle.lineTo(.0023, -.0015);
  angle.quadraticCurveTo(0, -.0015, 0, .0008);
  angle.closePath();
  const g = new THREE.ExtrudeGeometry(angle, { depth:.013, bevelEnabled:false, curveSegments:3 });
  g.translate(0, 0, -.0065);
  if (side > 0) g.rotateY(Math.PI);
  add('alloy', g.translate(inner, seat, z));
  const center = seat + .0065;
  pin('alloy', .0025, .008, [inner + side*.004, center, z], 'x');
  // Each bay has its own local 32 mm drill pattern. Dark ends indicate
  // unused holes without tessellating the full side of the case.
  for (const n of [1, 2, 3]) {
    pin('bore', .0025, .00035, [inner, center - n*.032, z], 'x');
  }
}

function shelfHardware(parts, span, y) {
  const { rail } = parts;
  const seat = y - .014;
  const front = BOOKCASE.depth / 2 - .037;
  const z = BOOKCASE.depth * .38;
  // KLUŚ MICRO-ALU A01888, surface-mounted. A 1 m length clears the
  // bracket tongues at both ends. Only the cover emits light.
  rail('alloy', [1, .001, .0112], [0, seat-.0005, z]);
  rail('led', [1, .0012, .0112], [0, seat-.0052, z]);
  for (const side of [-1, 1]) {
    rail('alloy', [1, .006, .002], [0, seat-.003, z + side*.0066], .0003);
    rail('alloy', [.002, .006, .0152], [side*.501, seat-.003, z], .0003);
    for (const row of [front, front - 7*.032]) support(parts, side, side*span/2, seat, row);
  }
}

export function fitBookcase(bc, shelfYs, walnut, led) {
  const alloy = new THREE.MeshStandardMaterial({
    color: 0x92836e, metalness: .73, roughness: .52, roughnessMap: coating,
  });
  walnut.vertexColors = true;
  const parts = fittings({ walnut, led, alloy, bore: grip() }, 'Library');
  const { width, height, depth } = BOOKCASE;
  const span = width - .072;
  let seed = 12;
  function blank(dims, position, grain, bevel, tone = 1) {
    const board = createBeveledBox(...dims, bevel, 2);
    parts.add('walnut', veneer(board, grain, ++seed, tone).translate(...position));
  }
  blank([span, height, .022], [0, height / 2, .011 - depth / 2], 'upright', .001, .76);
  for (const sign of [-1, 1]) {
    blank([.036, height, depth], [sign * (width / 2 - .018), height / 2, 0], 'upright', .002);
  }
  // Set back the toe kick. An eased solid lipping protects the veneered
  // ply, sitting just below the shelf surface so books can slide across.
  blank([span, BOOKCASE.toe, .018], [0, BOOKCASE.toe / 2, depth / 2 - .047], 'width', .0012, .62);
  for (const [i, y] of shelfYs.entries()) {
    // Two 1.5 mm bracket legs, plus sliding clearance on both sides.
    const cut = span - (i ? .0034 : .0015) - (i % 3) * .00017;
    blank([cut, .028, depth - .027], [0, y, .0085], 'width', .0007);
    blank([cut, .0275, .006], [0, y - .0001, depth / 2 - .002], 'width', .0011, 1.08);
    if (i) shelfHardware(parts, span, y);
  }
  parts.install(bc);
}

// A driver recess must interrupt the specular lobe as the camera moves.
// For the drawer put a combination cross/slot on a flanged M4 head.
function screw(parts, material, [x, y, z], angle, face) {
  const pull = face === 'drawer';
  const radius = pull ? .0041 : .0031;
  const profile = new THREE.Shape();
  profile.absarc(0, 0, radius, .12, Math.PI - .12);
  if (pull) {
    profile.lineTo(-.00053, .00049);
    profile.lineTo(-.00053, .00265);
    profile.lineTo(.00053, .00265);
    profile.lineTo(.00053, .00049);
  }
  profile.closePath();
  const orient = (geo) => {
    geo.rotateZ(angle);
    if (face === 'saddle') geo.rotateX(-Math.PI/2);
    else geo.rotateY(pull ? Math.PI : -Math.PI/2);
    return geo.translate(x, y, z);
  };
  const bed = new THREE.CircleGeometry(radius+.00005,16).translate(0,0,.00012);
  parts.add(pull ? 'lining' : 'seal',orient(bed));
  for (const turn of [0, Math.PI]) {
    const half = new THREE.ExtrudeGeometry(profile, {
      depth: pull ? .00115 : .00055, bevelSize:.0001, bevelThickness:.0001, bevelSegments:1, curveSegments:4,
    });
    parts.add(material,orient(half.rotateZ(turn).translate(0,0,.0001)));
  }
}

function trayBoards({ add, rail }) {
  const { boxWidth, faceWidth, faceHeight, base, backOfFace, rear, depth } = DRAWER;
  const centre = backOfFace - depth/2;
  const inner = boxWidth - .024;
  const floor = base + .010;
  const top = .057;
  let seed = 70;
  function board(size, origin, grain, tone, bevel, segments = 2) {
    const g = createBeveledBox(...size, bevel, segments);
    add('wood', veneer(g, grain, ++seed, tone).translate(...origin));
  }
  // The panel is proud of the case. Only the narrower box slides inside.
  board([faceWidth, faceHeight, .013], [0, 0, backOfFace + .0065], 'width', 1.13, .0024, 5);
  board([boxWidth, .010, depth], [0, base + .005, centre], 'width', .83, .001);
  board([inner, top-floor, .012], [0, (top+floor)/2, rear + .006], 'width', .89, .001);
  rail('lining', [inner-.002, DRAWER.lining-floor, depth-.014], [0, (floor+DRAWER.lining)/2, centre+.006], .0007);
  for (const sign of [-1, 1]) {
    const x = sign * (boxWidth/2 - .006);
    board([.012, top-floor, depth], [x, (top+floor)/2, centre], 'depth', .97, .001);
    rail('brass', [.004, .0015, depth-.012], [x, top+.00075, centre], .00025);
  }
}

export function fitTray(tray, wood, brass, lining) {
  const steel = new THREE.MeshStandardMaterial({
    color: 0xa4a6a2, metalness: .86, roughnessMap: coating, roughness: .43,
  });
  const walnut = wood.clone();
  walnut.vertexColors = true;
  // The frame is stained with the raised field. Keep it visibly lighter
  // than the stationary case even in the shadow of the worktop.
  walnut.color.setRGB(.58, .40, .28);
  walnut.roughness = .66;
  walnut.clearcoat = .055;
  const parts = fittings({ wood: walnut, brass, steel, lining }, 'Drawer');
  trayBoards(parts);
  for (const s of [-1, 1]) {
    // The 96 mm pattern spans the front and its 13 mm backer. The
    // supplied 25 mm screws would stop short, so use an M4 x 35.
    const x = s * .048;
    parts.pin('brass', .00965, .002, [x, 0, .020], 'z', .009);
    parts.pin('brass', .0082, .0026, [x, 0, .0223], 'z', .0068);
    parts.pin('brass', .0068, .0204, [x, 0, .0338], 'z', .0053);
    parts.pin('steel', .002, .035, [x, 0, .009], 'z');
    parts.pin('steel', .0049, .0006, [x, 0, -.0088], 'z');
    screw(parts, 'steel', [x, 0, -.0091], .37 + s*1.13, 'drawer');
  }
  parts.install(tray);
}

// PROSKIRTING LIST 80. The visible face folds back over the adhesive
// bed at the top. Cut each run from 2 m stock and stop at the jamb.
function skirting({ add, rail }, x, z) {
  const profile = new THREE.Shape([
    [0,.070], [0,.080], [.0096,.080], [.010,.0796], [.010,.0004],
    [.0096,0], [.0068,0], [.0068,.001], [.009,.001], [.009,.079],
    [.001,.079], [.001,.070],
  ].map(([d,h]) => new THREE.Vector2(d,h)));
  function run(side, a, b) {
    const length = b-a, center = (a+b)/2;
    const piece = new THREE.ExtrudeGeometry(profile, { depth:length, bevelEnabled:false });
    piece.translate(0,.0015,-length/2);
    if (side > 0) piece.rotateY(Math.PI);
    if (!side) piece.rotateY(Math.PI/2);
    add('trim',piece.translate(side ? side*x : center, 0, side ? center : z));
    // Recessed line where the carpet meets the underside of the fold.
    const bed = side ? [.008, .0015, length] : [length, .0015, .008];
    rail('seal',bed,side ? [side*(x-.004),.00075,center] : [center,.00075,z-.004]);
  }
  run(-1, .101-z, -.108);
  run(-1, -.1065, z-.011);
  run(0, -x, .108);
  run(0, .1095, x-.061);
  run(1, .101-z, -.445);
  run(1, .825, .869);
}

function hinges({ pin, rail }, x, edge) {
  const axis = x - .068;
  const pitch = .1143 / 5;
  for (const y of [.23, 1.08, 2.02]) {
    // Hager T1101. The barrel must clear the proud face of the jamb.
    // The flat portions sit in the mortises, with a 1.59 mm closed gap.
    for (const side of [-1, 1]) {
      rail('alloy', [.04763,.1143,.0034], [axis+.033335,y,edge+side*.002495]);
    }
    pin('alloy', .0031, .116, [axis, y, edge], 'y');
    for (let i = -2; i <= 2; i++) {
      const level = y + i*pitch;
      pin('alloy', .00774, pitch-.00035, [axis,level,edge], 'y');
      const side = i%2 ? -1 : 1;
      rail('alloy', [.004,pitch-.00035,.0034], [axis+.00752,level,edge+side*.002495]);
    }
  }
}

function saddle(parts, x, z, length) {
  // NGP 413DKB. Extrude the four flutes with the saddle so their
  // highlights follow its section all the way to the cut ends.
  const profile = [[-.0508,0],[-.0508,.0004],[-.041,.0029]];
  for (const dx of [-.035,-.016,.016,.035]) {
    const h = Math.abs(dx) > .02 ? .0048 : .00635;
    profile.push([dx-.003,h],[dx-.001,h-.0011],[dx+.001,h-.0011],[dx+.003,h]);
  }
  profile.push([.041,.0029],[.0508,.0004],[.0508,0]);
  const shape = new THREE.Shape(profile.map(([a,b]) => new THREE.Vector2(a,b)));
  const g = new THREE.ExtrudeGeometry(shape,{ depth:length, bevelEnabled:false });
  parts.add('trim',g.translate(x,0,z-length/2));
  for (const offset of [-.33,0,.33]) {
    screw(parts,'alloy',[x,.00635,z+offset],.5+offset,'saddle');
  }
}

export function fitEntry(room, materials, door) {
  const { x, z, doorZ, doorW, doorH, lockZ } = door;
  const parts = fittings({ ...materials, seal: grip() }, 'Office trim');
  const { rail, pin } = parts;
  skirting(parts, x, z);
  const latch = doorZ - doorW / 2, hinge = doorZ + doorW / 2;
  // A continuous recessed stop seals the jamb, head and undercut.
  rail('seal', [.006, doorH, doorW + .01], [x + .011, doorH / 2, doorZ]);
  for (const side of [latch - .03, hinge + .03]) {
    rail('walnut', [.081, doorH, .06], [x - .0195, doorH / 2, side], .0025);
  }
  rail('walnut', [.081, .05, doorW + .12], [x - .0195, doorH + .025, doorZ], .0025);
  saddle(parts, x-.043, doorZ, doorW-.002);
  hinges(parts, x, hinge - .0015);
  // GK002 plate and four-point fixing pattern. The 1 mm gasket beds
  // against the stile. A separate spindle bush meets the existing lever.
  rail('seal', [.001, .120, .043], [x-.0465, .98, lockZ]);
  rail('alloy', [.010, .118, .041], [x-.052, .98, lockZ], .0013);
  pin('alloy', .016, .005, [x-.0595, .98, lockZ], 'x');
  pin('seal', .0125, .001, [x-.0625, .98, lockZ], 'x');
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      screw(parts,'alloy',[x-.057, .98+s*.051, lockZ+t*.013],s*.59+t*.19,'door');
    }
  }
  parts.install(room);
}
