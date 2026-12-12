import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// A geodesic lattice fixes the capillary wavelength on the levitated pool.
// The original icosahedron has 20 faces, and each edge is split in thirds.
// Every rendered triangle needs only its three nearest potential crests.
const SITE_COUNT = 92;
const RADIUS = 0.142;
const SUPPORT = 0.038;
const SMOOTH = 0.0025;

export const MAGNETIC_VERTEX = /* glsl */ `
in vec3 aSites;
uniform vec3 uSite[${SITE_COUNT}];
uniform vec3 uMotion[${SITE_COUNT}];
uniform float uPoolRadius;
out vec3 vWorldPos;
out vec3 vNormal;
out float vHeight;

void main() {
  vec3 n = normalize(position);
  vec3 t = normalize(cross(abs(n.y) > 0.9 ? vec3(1,0,0) : vec3(0,1,0), n));
  vec3 b = cross(n, t);
  vec3 p = n * uPoolRadius;
  vec3 dx = t * uPoolRadius;
  vec3 dy = b * uPoolRadius;
  for (int k = 0; k < 3; k++) {
    int i = int(aSites[k]);
    vec3 s = uSite[i];
    vec3 movement = uMotion[i];
    // Rounded conical peak with zero value and slope at the boundary.
    float r = sqrt(max(0.0, 1.0 - dot(n, s)) / ${SUPPORT} + ${SMOOTH});
    float f = max(1.0 - r, 0.0) / 0.95;
    vec3 slope = movement * f / (${SUPPORT} * 0.95 * r);
    p += movement * (f * f);
    dx += slope * dot(t, s);
    dy += slope * dot(b, s);
  }
  vHeight = length(p) - uPoolRadius;
  vNormal = normalize(mat3(modelMatrix) * cross(dx, dy));
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function generateShell(sites) {
  const lattice = new THREE.IcosahedronGeometry(1, 2);
  const points = lattice.getAttribute('position');
  const positions = [],
    centers = [],
    indices = [];
  const N = 16;
  function id(p) {
    const i = sites.findIndex((q) => q.distanceToSquared(p) < 1e-8);
    if (i !== -1) return i;
    sites.push(p);
    return sites.length - 1;
  }
  const p = new THREE.Vector3();
  for (let i = 0; i < points.count; i += 3) {
    const ids = [0, 1, 2].map((k) => id(new THREE.Vector3().fromBufferAttribute(points, i + k).normalize()));
    const [a, b, c] = ids.map((k) => sites[k]);
    for (let row = 0; row <= N; row++) {
      for (let col = 0; col <= N - row; col++) {
        const j = positions.length / 3;
        // Concentrate samples around spike tips without opening patch seams.
        p.copy(a)
          .multiplyScalar((N - row - col) ** 1.25)
          .addScaledVector(b, col ** 1.25)
          .addScaledVector(c, row ** 1.25)
          .normalize();
        positions.push(p.x, p.y, p.z);
        centers.push(...ids);
        if (col === N - row) continue;
        const next = j + N - row + 1;
        indices.push(j, j + 1, next);
        if (col + 1 < N - row) indices.push(j + 1, next + 1, next);
      }
    }
  }
  lattice.dispose();
  if (sites.length !== SITE_COUNT) throw new Error('Unexpected magnetic lattice topology');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aSites', new THREE.Uint8BufferAttribute(centers, 3));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.249);
  return geo;
}

function makeMagnetProjection(uniforms, pole) {
  const view = new THREE.Vector3(),
    magnet = new THREE.Vector3();
  return function project(camera, mesh) {
    // Project the finger onto the camera-facing cap. A stand-off keeps the
    // finite magnet outside the fluid, even for a touch near the center.
    view.subVectors(camera.position, mesh.position).normalize();
    magnet.subVectors(uniforms.uMagnetWorld.value, mesh.position);
    magnet.addScaledVector(view, -magnet.dot(view));
    const x2 = magnet.lengthSq();
    magnet.addScaledVector(view, Math.sqrt(Math.max(0.002, 0.041 - x2)));
    pole.copy(magnet).normalize();
    magnet.copy(pole).multiplyScalar(0.267 + Math.max(0, Math.sqrt(x2) - 0.19) * 0.86);

    return magnet;
  };
}

export function createMagneticSurface(uniforms) {
  const sites = [];
  const geometry = generateShell(sites);
  const motion = sites.map(() => new THREE.Vector3());
  const speed = sites.map(() => new THREE.Vector3());
  const seeds = sites.map((s, i) => Math.sin(i * 132.15 + s.z * 7.1) * 0.5 + 0.5);
  uniforms.uSite = { value: sites };
  uniforms.uMotion = { value: motion };
  uniforms.uPoolRadius = { value: RADIUS };
  const bias = new THREE.Vector3(),
    pole = new THREE.Vector3();
  const field = new THREE.Vector3(),
    delta = new THREE.Vector3(),
    target = new THREE.Vector3();
  const projectMagnet = makeMagnetProjection(uniforms, pole);
  let initialized = false;

  function update(dt, camera, mesh) {
    const time = uniforms.uTime.value;
    const flux = THREE.MathUtils.clamp(uniforms.uFlux.value, 0, 1);
    const strength = THREE.MathUtils.clamp(uniforms.uMagnetStrength.value, 0, 1);
    bias.set(0.32 + 0.08 * Math.sin(0.43 * time), 0.9, 0.4 + 0.05 * Math.sin(0.54 * time)).normalize();
    const magnet = projectMagnet(camera, mesh);
    const elapsed = Math.min(dt, 0.06);
    const steps = Math.max(1, Math.ceil(elapsed * 120));
    const h = elapsed / steps;
    let displaced = 0;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      const axial = s.dot(bias);
      // Axial bias + the normal and tangential components of a second dipole.
      field
        .copy(bias)
        .addScaledVector(s, -3 * axial)
        .multiplyScalar(-0.17);
      delta.copy(magnet).addScaledVector(s, -RADIUS);
      const distance = delta.length();
      delta.multiplyScalar(1 / distance);
      const power = strength * (0.187 / distance) ** 3;
      field.addScaledVector(delta, 1.5 * power * delta.dot(pole)).addScaledVector(pole, -0.5 * power);
      const normal = s.dot(field);
      const load = Math.abs(normal) + 0.22 * power + 0.73 * flux;
      const onset = 0.235 + 0.13 * seeds[i];
      const gain = Math.max(0, load - onset);
      const height = 0.094 * (1 - Math.exp(-1.66 * gain)) * (1 - 0.1 * seeds[i]);
      // Tilt neighboring crests independently. Off-axis fields first bend
      // the local peaks, then excite formerly quiet sites around the pole.
      field.addScaledVector(s, -normal);
      target
        .copy(field)
        .multiplyScalar(Math.sign(normal) * 0.82)
        .clampLength(0, 0.24);
      target.add(s).multiplyScalar(height);
      const pos = motion[i],
        velocity = speed[i];
      if (!initialized) pos.copy(target);
      for (let step = 0; step < steps; step++) {
        const omega = 22 + seeds[i] * 7;
        velocity
          .addScaledVector(delta.subVectors(target, pos), h * omega * omega)
          .multiplyScalar(Math.exp(-h * omega * 1.12));
        pos.addScaledVector(velocity, h);
      }
      // Approximate volume correction from the first three spherical
      // integrals of the rounded peak profile. Inactive sites drain back.
      const a = Math.max(0, pos.dot(s));
      displaced += SUPPORT * a * (0.0906 + (a / RADIUS) * (0.039 + (0.0076 * a) / RADIUS));
    }
    uniforms.uPoolRadius.value = RADIUS - displaced;
    initialized = true;
  }

  return { geometry, update };
}
