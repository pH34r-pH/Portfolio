import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { boatBeam, boatDeck, boatKeel, boatCanopy, BOAT_X, ROOF_HALF, ROOF_X, ROOF_Z } from './weirProfiles.js';

const point = (x, y, z) => new THREE.Vector3(x, y, z);
const pi = Math.PI;

// A single draw for the carving, including the open ends of the woven
// shelter. Each vertex carries cavity occlusion, a thin-edge scattering
// weight and the type of incised surface (plain, awning, planking or creel).
class Carving {
  positions = [];
  detail = [];
  indices = [];
  smoothNormals = [];

  append(geometry, shade, through, finish = 0) {
    const offset = this.positions.length / 3;
    this.smoothNormals.push([offset, geometry.attributes.normal.array]);
    this.positions.push(...geometry.attributes.position.array);
    for (let i = 0; i < geometry.attributes.position.count; i++) {
      this.detail.push(shade, through, finish);
    }
    for (const i of geometry.index.array) this.indices.push(i + offset);
  }

  // Sections have matching vertices running from the far rail around the
  // underside to the near rail. Share the junction at the first vertex.
  sweep(rows, section) {
    const first = this.positions.length / 3;
    for (let i = 0; i <= rows; i++) {
      const ring = section(i / rows);
      const n = ring.length;
      for (let j = 0; j < n; j++) {
        const [x, y, z, shade, through, finish = 0] = ring[j];
        this.positions.push(x, y, z);
        this.detail.push(shade, through, finish);
        if (i === 0) continue;
        const a = first + (i - 1) * n + j;
        const b = first + (i - 1) * n + ((j + 1) % n);
        this.indices.push(a, a + n, b, a + n, b + n, b);
      }
    }
  }

  cord(points, radius, shade = 1, segments = points.length + 1, sides = 6) {
    const path = new THREE.CatmullRomCurve3(points);
    this.append(new THREE.TubeGeometry(path, segments, radius, sides), shade, .84);
  }

  body(x, y, z, radii, shade, twist = 0, pitch = 0) {
    const geo = new THREE.SphereGeometry(1, 12, 7);
    geo.scale(...radii).rotateZ(pitch).rotateY(twist).translate(x, y, z);
    this.append(geo, shade, .74);
  }

  finish() {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    shape.setAttribute('aCarve', new THREE.Float32BufferAttribute(this.detail, 3));
    shape.setIndex(this.indices);
    shape.computeVertexNormals();
    // Keep the analytic normals at poles and wrap seams of turned parts.
    for (const [start, normals] of this.smoothNormals) {
      shape.attributes.normal.array.set(normals, start * 3);
    }
    shape.computeBoundingBox();
    shape.computeBoundingSphere();
    return shape;
  }
}

function gunwale(x, side) {
  const w = boatBeam(x);
  const y = boatDeck(x);
  const bevel = Math.min(.001, w * .18);
  const rim = (rise, inset, shade) =>
    [x, y + rise * bevel, side * (w - bevel * inset), shade, .65];
  return [
    rim(1.7, 0, .86), rim(2.5, .35, 1), rim(2.66, 1.2, 1.05), rim(2.3, 2, .94),
    rim(.5, 2, .65), rim(0, 2.36, .52),
  ];
}

function hull(t) {
  const x = -BOAT_X * Math.cos(t * pi);
  const y = boatDeck(x), w = boatBeam(x);
  const depth = y - boatKeel(x);
  const ring = [];
  for (let j = -10; j <= 10; j++) {
    const a = j * pi / 20;
    ring.push([x, y - depth * Math.cos(a), w * Math.sin(a), .94, .11 + .26 * Math.abs(x / BOAT_X)]);
  }
  ring.push(...gunwale(x, 1));
  const belowRoof = x > ROOF_X - ROOF_HALF && x < ROOF_X + ROOF_HALF;
  for (let j = 5; j >= -5; j--) {
    const z = (w - Math.min(.003, w * .56)) * j / 5;
    const occlusion = belowRoof && Math.abs(z) < ROOF_Z ? .37 : .88;
    ring.push([x, y, z, occlusion, .17, 2]);
  }
  ring.push(...gunwale(x, -1).reverse());
  return ring;
}

const arc = Math.asin(Math.sqrt(.96));

// A curved canopy worked from both ends, leaving the middle open. The
// rails below intersect its feet, the narrow cross ribs sit on its crown.
function arch(x, t, inside = false) {
  const z = ROOF_Z * Math.sin(t * arc) / Math.sqrt(.96);
  const y = boatCanopy(x, z);
  const r = inside ? .0017 : 0;
  return [x, y - r * Math.cos(t * arc), z - r * Math.sin(t * arc)];
}

function shelter(t) {
  const x = ROOF_X + (t * 2 - 1) * ROOF_HALF;
  const ring = [];
  const toe = boatDeck(x) - .00025;
  ring.push([x, toe, ROOF_Z, .52, .25]);
  for (let j = 12; j >= -12; j--) ring.push([...arch(x, j / 12), .94, .63, 1]);
  ring.push([x, toe, -ROOF_Z, .52, .25], [x, toe, -ROOF_Z + .00165, .42, .21]);
  for (let j = -12; j <= 12; j++) ring.push([...arch(x, j / 12, true), .42, .35]);
  ring.push([x, toe, ROOF_Z - .00165, .42, .21]);
  return ring;
}

function canopy(cut) {
  cut.sweep(10, shelter);
  for (let i = -3; i <= 3; i++) {
    const x = ROOF_X + ROOF_HALF * i / 3;
    const thick = Math.abs(i) === 3;
    const points = [point(x, boatDeck(x), -ROOF_Z)];
    for (let k = -10; k <= 10; k++) {
      const v = k / 10;
      const p = point(...arch(x, v));
      if (thick) {
        p.y -= .00075 * Math.cos(v * arc);
        p.z -= .00075 * Math.sin(v * arc);
      }
      points.push(p);
    }
    points.push(point(x, boatDeck(x), ROOF_Z));
    cut.cord(points, thick ? .00147 : .00061, thick ? 1.11 : .85, 28, 8);
  }
  for (const v of [-.94, 0, .94]) {
    const spine = [];
    for (let j = -4; j <= 4; j++) spine.push(point(...arch(ROOF_X + ROOF_HALF * j / 4, v)));
    cut.cord(spine, .00072, 1.04, 12);
  }
}

// The chine follows the same rising keel and elliptical cross-section
// as the moving obstacle in the water. Carve a narrow full-length bead.
function rubRails(cut) {
  for (const side of [-1, 1]) {
    for (const t of [.082, .197]) {
      const pts = [];
      for (let j = 0; j <= 36; j++) {
        const x = -.06495 * Math.cos(j * pi / 36);
        const y = boatDeck(x) * (1 - t) + t * boatKeel(x);
        const z = boatBeam(x) * Math.sqrt(1 - t * t) * side;
        pts.push(point(x, y, z));
      }
      cut.cord(pts, t > .1 ? .00046 : .00068, 1.08, 48);
    }
  }
}

function creel(cut) {
  const x = .019, y = boatDeck(x), z = -.0043;
  const lathe = [
    [0, -.001], [.007, -.001], [.008, .0012], [.0087, .0052],
    [.0077, .0093], [.0059, .0106], [.0064, .0117], [.0061, .0122],
    [.0052, .0122], [.0049, .0116], [.0052, .0107], [.0065, .008],
    [.0065, .005], [0, .003],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  const basket = new THREE.LatheGeometry(lathe, 24);
  basket.translate(x, y, z);
  cut.append(basket, .94, .53, 3);
  const handle = [];
  for (let i = 0; i <= 14; i++) {
    const a = i * pi / 14;
    handle.push(point(x - .003 * Math.sin(a), y + .008 + .009 * Math.sin(a), z + .0076 * Math.cos(a)));
  }
  cut.cord(handle, .00066, 1.14, 18);
  cut.body(x, y + .006, z, [.0066, .0016, .0066], .33);
}

function rigging(cut) {
  // A coiled mooring line around the forward bollard.
  const x = .041, z = -.002;
  const y = boatDeck(x);
  const coil = [];
  for (let j = 0; j <= 84; j++) {
    const r = .002 + .0044 * j / 84;
    const a = 6 * pi * j / 84;
    const xx = x + r * Math.cos(a);
    coil.push(point(xx, boatDeck(xx) + .00058, z + r * Math.sin(a)));
  }
  coil.push(point(.05, boatDeck(.05), .0004));
  cut.cord(coil, .00079, 1.12, 93);
  cut.body(x, y + .0017, z, [.00168, .0048, .00168], .88);
  cut.body(x, y + .0054, z, [.00225, .0011, .00225], 1.17);

  // A sculling oar resting diagonally across the near gunwale.
  cut.cord([
    point(-.05, .0125, .0175), point(-.035, .012, .0213),
    point(-.012, .0117, .0209), point(.012, .0126, .0167),
    point(.034, .0151, .0099),
  ], .00097, 1.06, 25, 8);
  cut.body(.0375, .0156, .0088, [.0111, .0012, .003], 1.12, .30, .13);
  cut.body(-.049, .0125, .0178, [.0038, .00155, .00155], 1.03, -.31);
}

// A conical hat with a rolled brim and a carved cord at the stern.
function hat(cut) {
  const lathe = [
    [0, -.0006], [.0101, -.0006], [.0107, 0], [.0106, .0007],
    [.0093, .001], [.003, .0053], [.0011, .006], [0, .0061],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  const cap = new THREE.LatheGeometry(lathe, 28);
  cap.rotateZ(-.2).translate(-.0505, .0125, -.003);
  cut.append(cap, 1.10, .66, 4);
  const cord = new THREE.TorusGeometry(.0032, .00055, 6, 18);
  cord.rotateX(pi/2).translate(0, .0052, 0).rotateZ(-.2).translate(-.0505, .0125, -.003);
  cut.append(cord, .74, .65);
}

export function carveSampan() {
  const cut = new Carving();
  cut.sweep(66, hull);
  canopy(cut);
  rubRails(cut);
  hat(cut);
  rigging(cut);
  creel(cut);
  return cut.finish();
}
