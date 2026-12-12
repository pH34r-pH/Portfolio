import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Generate the visible facets and the optical boundary from exactly the same
// half-spaces. Each plane is outward facing and dot(normal, point) <= distance.
export const CUT_NAMES = ['Crystal rod', 'Princess', 'Pixel'];
export const MAX_BATCHES = 16;
const v = (x, y, z) => new THREE.Vector3(x, y, z);

function design(index) {
  const planes = [];
  function face(x, y, z, d) {
    const n = v(x, y, z);
    planes.push({ normal: n.clone().normalize(), distance: d / n.length() });
  }
  function four(x, y, z, d) {
    face(x, y, z, d);
    face(-y, x, z, d);
    face(-x, -y, z, d);
    face(y, -x, z, d);
  }
  if (index === 0) {
    // A double-terminated hexagonal rod, 30% larger than the original.
    const a = 0.1495 * Math.cos(Math.PI / 6);
    const slope = a / (0.234 - 0.131);
    for (let i = 0; i < 6; i++) {
      const phi = ((i + 0.5) * Math.PI) / 3;
      const x = Math.cos(phi),
        z = Math.sin(phi);
      face(x, 0, z, a);
      face(x, slope, z, 0.234 * slope);
      face(x, -slope, z, 0.234 * slope);
    }
  } else if (index === 1) {
    // Square brilliant. Split crown and pavilion mains with diagonal and
    // scissor facets. The narrow girdle and clipped corners catch rim light.
    four(1, 0, 0, 0.155);
    four(1, 1, 0, 0.302);
    face(0, 0, 1, 0.106);
    four(0.74, 0, 1, 0.163);
    four(0.53, 0.22, 1, 0.151);
    four(0.53, -0.22, 1, 0.151);
    four(0.32, 0.32, 1, 0.136);
    four(1.12, 0, -1, 0.134);
    four(0.91, 0.31, -1, 0.141);
    four(0.91, -0.31, -1, 0.141);
    four(0.72, 0.54, -1, 0.148);
    four(0.72, -0.54, -1, 0.148);
    four(0.78, 0.78, -1, 0.185);
  } else {
    // The sum of two convex, piecewise-linear profiles creates a true
    // checkerboard of square facets, with a steeper pavilion underneath.
    four(1, 0, 0, 0.157);
    four(1, 1, 0, 0.293);
    for (const [side, depth, slope] of [
      [1, 0.08, 0.175],
      [-1, 0.121, 0.292],
    ]) {
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          face(i * slope, j * slope, side, depth + (i * i + j * j) * slope * 0.0314);
        }
      }
    }
  }
  return planes;
}

function polygon(plane, bounds) {
  const n = plane.normal;
  const p = n.clone().multiplyScalar(plane.distance);
  const x = v(0, 1, 0);
  if (Math.abs(n.y) > 0.9) x.set(1, 0, 0);
  x.cross(n).normalize();
  const y = n.clone().cross(x);
  let poly = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, w]) => p.clone().addScaledVector(x, u).addScaledVector(y, w));
  for (const edge of bounds) {
    if (edge === plane || !poly.length) continue;
    const next = [];
    let a = poly[poly.length - 1];
    let da = edge.normal.dot(a) - edge.distance;
    for (const b of poly) {
      const db = edge.normal.dot(b) - edge.distance;
      if (da > 1e-9 !== db > 1e-9) next.push(a.clone().lerp(b, da / (da - db)));
      if (db <= 1e-9) next.push(b);
      a = b;
      da = db;
    }
    poly = next;
  }
  return poly;
}

// Split around the polygon centre so the shader gets a distance to a real
// junction, never to a triangulation line. Both sides use the same bisector.
// The underlying solid remains exactly coincident with the optical planes.
function polishFace(face, bounds, { vertices, normals, polish }) {
  const poly = polygon(face, bounds);
  if (poly.length < 3) return false;
  const center = poly.reduce((c, p) => c.add(p), v()).divideScalar(poly.length);
  let added = false;
  for (let j = 0; j < poly.length; j++) {
    const a = poly[j];
    const b = poly[(j + 1) % poly.length];
    const edge = b.clone().sub(a);
    if (edge.lengthSq() < 1e-14) continue;
    const height = edge.normalize().cross(center.clone().sub(a)).length();
    if (height < 1e-7) continue;
    const mid = a.clone().lerp(b, 0.5);
    const neighbor = bounds.find(
      (other) => other !== face && Math.abs(other.normal.dot(mid) - other.distance) < 1e-8
    );
    if (!neighbor) throw new Error('Missing facet neighbor');
    const seam = face.normal.clone().add(neighbor.normal).normalize();
    for (const p of [center, a, b]) {
      vertices.push(p.x, p.y, p.z);
      normals.push(face.normal.x, face.normal.y, face.normal.z);
      polish.push(seam.x, seam.y, seam.z, p === center ? height : 0);
    }
    added = true;
  }
  return added;
}

export function createCut(index) {
  const bounds = design(index);
  const data = { vertices: [], normals: [], polish: [] };
  const planes = bounds.filter((face) => polishFace(face, bounds, data));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute('aPolish', new THREE.Float32BufferAttribute(data.polish, 4));
  geometry.computeBoundingSphere();

  // Transposed blocks let the fragment shader intersect four planes at once.
  const batches = Math.ceil(planes.length / 4);
  if (batches > MAX_BATCHES) throw new Error('Gemstone exceeds the facet budget');
  const packed = new Float32Array(MAX_BATCHES * 16);
  for (let i = 0; i < batches * 4; i++) {
    const { normal, distance } = planes[Math.min(i, planes.length - 1)];
    const start = (i >> 2) * 16 + (i % 4);
    packed[start] = normal.x;
    packed[start + 4] = normal.y;
    packed[start + 8] = normal.z;
    packed[start + 12] = distance;
  }
  return { geometry, packed, batches };
}
