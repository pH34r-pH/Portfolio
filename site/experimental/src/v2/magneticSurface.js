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
  vHeight = (length(p) - uPoolRadius) * length(modelMatrix[0].xyz);
  vNormal = normalize(mat3(modelMatrix) * cross(dx, dy));
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function generateShell(sites, N, connections) {
  const lattice = new THREE.IcosahedronGeometry(1, 2);
  const points = lattice.getAttribute('position');
  const count = ((N + 1) * (N + 2) * points.count) / 6;
  const positions = new Float32Array(count * 3);
  const centers = new Uint8Array(count * 3);
  const indices = new Uint16Array(points.count * N * N);
  let cursor = 0,
    index = 0;
  const powers = Array.from({ length: N + 1 }, (_, i) => i ** 1.25);
  function id(p) {
    const i = sites.findIndex((q) => q.distanceToSquared(p) < 1e-8);
    if (i !== -1) return i;
    sites.push(p);
    return sites.length - 1;
  }
  const p = new THREE.Vector3();
  for (let i = 0; i < points.count; i += 3) {
    const ids = [0, 1, 2].map((k) => id(new THREE.Vector3().fromBufferAttribute(points, i + k).normalize()));
    if (connections) {
      for (let k = 0; k < 3; k++) {
        const a = ids[k],
          b = ids[(k + 1) % 3];
        if (a < b) connections.push(a, b);
      }
    }
    const [a, b, c] = ids.map((k) => sites[k]);
    for (let row = 0; row <= N; row++) {
      for (let col = 0; col <= N - row; col++) {
        const j = cursor++;
        // Concentrate samples around spike tips without opening patch seams.
        p.copy(a)
          .multiplyScalar(powers[N - row - col])
          .addScaledVector(b, powers[col])
          .addScaledVector(c, powers[row])
          .normalize();
        p.toArray(positions, j * 3);
        centers.set(ids, j * 3);
        if (col === N - row) continue;
        const next = j + N - row + 1;
        indices[index++] = j;
        indices[index++] = j + 1;
        indices[index++] = next;
        if (col + 1 < N - row) {
          indices[index++] = j + 1;
          indices[index++] = next + 1;
          indices[index++] = next;
        }
      }
    }
  }
  lattice.dispose();
  if (sites.length !== SITE_COUNT) throw new Error('Unexpected magnetic lattice topology');
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSites', new THREE.BufferAttribute(centers, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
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
    // Compress the approach outside the cap so a magnet held off the
    // silhouette still acts on several neighbouring peaks. Farther out,
    // restore full travel for the dipole's inverse-cube decay on withdrawal.
    const radial = Math.sqrt(x2);
    const travel = 0.34 + 0.52 * THREE.MathUtils.smoothstep(radial, 0.39, 0.95);
    magnet.copy(pole).multiplyScalar(0.267 + Math.max(0, radial - 0.19) * travel);

    return magnet;
  };
}

// A crest accelerated by the magnet pulls on its first ring of neighbours,
// then the next. Equal and opposite exchanges along the 270 lattice edges
// propagate a disturbance without adding a net radial impulse to the pool.
function capillaryMotion(sites, edges, motion, seeds) {
  const speed = sites.map(() => new THREE.Vector3());
  const heights = new Float32Array(SITE_COUNT);
  const wave = new Float32Array(SITE_COUNT);
  const delta = new THREE.Vector3();
  const omega = seeds.map((seed) => 22 + seed * 7);
  const drag = new Float32Array(SITE_COUNT);
  let initialized = false;
  return (targets, dt) => {
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < SITE_COUNT; i++) {
      if (!initialized) motion[i].copy(targets[i]);
      drag[i] = Math.exp(-h * omega[i] * 0.96);
    }
    for (let step = 0; step < steps; step++) {
      wave.fill(0);
      for (let i = 0; i < SITE_COUNT; i++) heights[i] = motion[i].dot(sites[i]);
      for (let k = 0; k < edges.length; k += 2) {
        const a = edges[k],
          b = edges[k + 1];
        const tension = 18 * (heights[b] - heights[a]);
        wave[a] += tension;
        wave[b] -= tension;
      }
      for (let i = 0; i < SITE_COUNT; i++) {
        speed[i]
          .addScaledVector(delta.subVectors(targets[i], motion[i]), h * omega[i] * omega[i])
          .addScaledVector(sites[i], h * wave[i])
          .multiplyScalar(drag[i]);
        motion[i].addScaledVector(speed[i], h);
      }
    }
    initialized = true;
  };
}

function poolRadius(motion, sites) {
  // First three spherical integrals of the rounded peak profile.
  let displaced = 0;
  for (let i = 0; i < sites.length; i++) {
    const a = Math.max(0, motion[i].dot(sites[i]));
    displaced += SUPPORT * a * (0.0906 + (a / RADIUS) * (0.039 + (0.0076 * a) / RADIUS));
  }
  return RADIUS - displaced;
}

export function createMagneticSurface(uniforms) {
  const sites = [];
  const edges = [];
  const geometry = generateShell(sites, 12, edges);
  const shells = { 12: geometry };
  const motion = sites.map(() => new THREE.Vector3());
  const targets = sites.map(() => new THREE.Vector3());
  const seeds = sites.map((s, i) => Math.sin(i * 132.15 + s.z * 7.1) * 0.5 + 0.5);
  uniforms.uSite = { value: sites };
  uniforms.uMotion = { value: motion };
  uniforms.uPoolRadius = { value: RADIUS };
  const bias = new THREE.Vector3(),
    pole = new THREE.Vector3();
  const field = new THREE.Vector3(),
    delta = new THREE.Vector3();
  const advance = capillaryMotion(sites, edges, motion, seeds);
  const projectMagnet = makeMagnetProjection(uniforms, pole);

  function update(dt, camera, mesh) {
    const time = uniforms.uTime.value;
    const flux = THREE.MathUtils.clamp(uniforms.uFlux.value, 0, 1);
    const strength = THREE.MathUtils.clamp(uniforms.uMagnetStrength.value, 0, 1);
    bias.set(0.32 + 0.08 * Math.sin(0.43 * time), 0.9, 0.4 + 0.05 * Math.sin(0.54 * time)).normalize();
    const magnet = projectMagnet(camera, mesh);
    const level = uniforms.uDetail?.value ?? 0.5;
    const N = level > 0.75 ? 22 : level > 0.24 ? 16 : 12;
    mesh.geometry = shells[N] ??= generateShell(sites, N);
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
      targets[i]
        .copy(field)
        .multiplyScalar(Math.sign(normal) * 0.82)
        .clampLength(0, 0.24);
      targets[i].add(s).multiplyScalar(height);
    }
    advance(targets, Math.min(dt, 0.06));
    uniforms.uPoolRadius.value = poolRadius(motion, sites);
  }

  return { geometry, update };
}
