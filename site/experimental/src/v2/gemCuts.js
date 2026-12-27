import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Generate the visible facets and the optical boundary from exactly the same
// half-spaces. Each plane is outward facing and dot(normal, point) <= distance.
export const CUT_NAMES = ['Crystal rod', 'Princess', 'Pixel', 'Round', 'Oval', 'Emerald'];
export const MAX_BATCHES = 23; // 57 brilliant facets plus a 32-panel girdle
const v = (x, y, z) => new THREE.Vector3(x, y, z);

// GIA round brilliant anatomy. In units of girdle radius, a 56% table,
// 50% stars and 78% lower halves fix the meeting points of the facets.
// Scale the same construction along the second axis for the oval.
function brilliant(face, width, length) {
  const half = Math.PI / 8;
  const bisector = Math.cos(half / 2);
  const table = 0.56;
  const bezel = Math.tan(34.5 * Math.PI / 180);
  const pavilion = Math.tan(40.8 * Math.PI / 180);
  const crown = (1 - table) * bezel;
  const star = (1 + table * Math.cos(half)) / 2;
  const shoulder = (1 - star * Math.cos(half)) * bezel;
  const starSlope = (crown - shoulder) / (star - table * Math.cos(half));
  const upper = shoulder / ((1 - star) * bisector);
  const lower = pavilion * (1 - 0.22 * Math.cos(half)) / (0.78 * bisector);
  // Move the girdle toward the crown to keep the stone centred as it spins.
  const top = 0.29, bottom = 0.225;
  function radial(angle, slope, side, offset) {
    face(slope * Math.cos(angle), slope * Math.sin(angle) * width / length, side, width * offset);
  }
  face(0, 0, 1, width * (top + crown));
  for (let k = 0; k < 8; k++) {
    const axis = 2 * k * half;
    radial(axis, bezel, 1, top + bezel);
    radial(axis + half, starSlope, 1, top + shoulder + star * starSlope);
    radial(axis, pavilion, -1, pavilion - bottom);
    for (const a of [axis - half / 2, axis + half / 2]) {
      radial(a, upper, 1, top + bisector * upper);
      radial(a, lower, -1, bisector * lower - bottom);
    }
  }
  // A finer girdle keeps the silhouette smooth at loupe distance. Group
  // these faces last so most internal rays can skip them as one block.
  for (let k = 0; k < 32; k++) radial((k + 0.5) * half / 2, 1, 0, Math.cos(half / 4));
  return new THREE.Vector2(1 / width, 1 / length).divideScalar(Math.cos(half / 4));
}

// Concentric octagons. The short bevels taper to zero at a straight keel.
function stepCut(face) {
  const width = 0.142;
  function tier(slope, side, height, inset) {
    for (const sign of [-1, 1]) {
      face(sign * slope, 0, side, width * (height + (1 - inset) * slope));
      face(0, sign * slope, side, width * (height + (1.4 - inset) * slope));
      for (const other of [-1, 1]) {
        const bevel = slope / 1.72;
        face(sign * bevel, other * bevel, side, width * (height + (2.12 - 1.72 * inset) * bevel));
      }
    }
  }
  tier(1, 0, 0, 0);
  function stairs(side, height, steps) {
    let inset = 0;
    for (const [end, slope] of steps) {
      tier(slope, side, height, inset);
      height += slope * (end - inset);
      inset = end;
    }
    if (side === 1) face(0, 0, 1, width * height);
  }
  stairs(1, 0.31, [[0.075, 1.14], [0.2, 0.81], [0.34, 0.49]]);
  stairs(-1, -0.25, [[0.17, 1.49], [0.43, 1.08], [0.75, 0.845], [1, 0.59]]);
}

// Opposed bar construction (https://usfacetersguild.org/faceting-diagram/smithsonian-bar/). The
// pavilion is a stepped roof mirror. Near normal incidence a ray reflects
// off both sides of its keel, then exits through a perpendicular crown bar.
// The crossed rows of images form the pixels inside the stone.
function opposedBar(face) {
  const x = 0.134, y = 0.192;
  const slope = (degrees) => Math.tan(degrees * Math.PI / 180);
  const top = 0.041;
  const bottom = top - 0.007;
  for (const sign of [-1, 1]) {
    face(sign, 0, 0, x);
    face(0, sign, 0, y);
    face(sign * slope(74), 0, 1, top + slope(74) * x);
    face(0, sign * slope(73), -1, slope(73) * y - bottom);
    for (const corner of [-1, 1]) {
      const edge = x + y - 0.024;
      face(sign, corner, 0, edge);
      face(sign, corner, 1.16, edge + 1.16 * top);
      face(sign, corner, -0.84, edge - 0.84 * bottom);
    }
    let z = bottom;
    for (const [i, angle] of [49.4, 46.6, 43.8, 41].entries()) {
      const s = slope(angle);
      face(sign * s, 0, -1, (1 - i / 4) * x * s - z);
      z -= x * s / 4;
    }
    z = top;
    for (const [i, angle] of [31, 22, 15, 7.5].entries()) {
      const s = slope(angle);
      face(0, sign * s, 1, (1 - 2 * i / 9) * y * s + z);
      z += 2 * y * s / 9;
    }
    if (sign === 1) face(0, 0, 1, z);
  }
}

function design(index) {
  const planes = [];
  let girdle = null;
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
  } else if (index === 2) opposedBar(face);
  else if (index === 3) girdle = brilliant(face, 0.176, 0.176);
  else if (index === 4) girdle = brilliant(face, 0.145, 0.204);
  else if (index === 5) stepCut(face);
  else throw new RangeError('Unknown gemstone cut');
  return { bounds: planes, girdle };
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
  const { bounds, girdle } = design(index);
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
  return { geometry, packed, batches, girdle };
}

// Shared by the camera rays, projected light and transmission shadows.
export const BOUNDARY = /* glsl */ `
uniform mat4 uToWorld;
uniform mat3 uRotation;
uniform mat4 uViewProjection;
uniform mat4 uPlanes[${MAX_BATCHES}];
uniform int uBatches;
uniform vec2 uGirdle;
uniform vec3 uIndex;
uniform float uBirefringence;
uniform vec3 uOpticalDepth;
uniform float uTanzanite;
uniform float uDetail;
uniform float uSpan;

// First-order uniaxial approximation along the internal ray. The optical
// axis lies along local Y. Both polarization modes coincide along that axis.
float crystalSplit(vec3 incident, vec3 n) {
  float axis = refract(incident,n,1./uIndex.g).y;
  return .5*uBirefringence*(1.-axis*axis);
}

// Exact average of the s and p polarization reflectances at a dielectric
// interface. The air-side cosine is the transmitted one for escaping rays.
float dielectric(float air, float stone, float eta) {
  vec2 a = vec2(air, eta * air);
  vec2 b = vec2(eta * stone, stone);
  vec2 r = (a - b) / max(a + b, vec2(.00001));
  return .5 * dot(r, r);
}

// The ray starts inside the convex solid. Its exit is the earliest positive
// outward plane crossing. The same geometry drives both the raster and rays.
float exitFace(vec3 p, vec3 dir, out vec3 normal) {
  float t = 100.0;
  normal = vec3(0.,0.,1.);
  for (int i = 0; i < uBatches; i++) {
    // For brilliants the first 15 batches contain all 57 crown and pavilion
    // facets. An exit inside the inscribed ellipse cannot cross the girdle.
    if (i == 15 && uGirdle.x > 0.) {
      vec2 q = (p.xy + dir.xy * t) * uGirdle;
      if (dot(q, q) < .99999) break;
    }
    mat4 f = uPlanes[i];
    vec4 denom = f * vec4(dir, 0.);
    // Reject receding planes and whole four-plane groups behind a closer exit.
    vec4 distances = max(f * vec4(-p, 1.), vec4(0.));
    if (!any(lessThan(distances, denom * t))) continue;
    vec4 h = distances / max(denom, vec4(0.000001));
    h = mix(vec4(100.), h, greaterThan(denom, vec4(0.000001)));
    float m = min(min(h.x,h.y), min(h.z,h.w));
    if (m < t) {
      t = m;
      int k = m == h.x ? 0 : (m == h.y ? 1 : (m == h.z ? 2 : 3));
      normal = vec3(f[0][k], f[1][k], f[2][k]);
    }
  }
  return min(t, 1.0);
}

`;
