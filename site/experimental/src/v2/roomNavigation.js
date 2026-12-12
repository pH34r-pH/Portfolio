import * as THREE from 'three';

// World-space low-poly collision hulls. Kept separate from the splat depth
// pass. Format: xmin, xmax, zmin, zmax, top, bottom (metres).
export const furniture = [
  [-0.78, 0.78, -0.99, -0.164, 0.43, 0],
  [1.51, 1.83, -1.68, -0.56, 2.48, 0],
  [-1.8, -0.85, -1.2, -0.35, 1.14, 0],
  [-1.61, -1.23, -0.34, 0.01, 1.35, 0],
  [0.36, 1.08, 0.76, 1.48, 0.402, 0],
  [-1.72, -0.64, 0.38, 1.7, 0.57, 0],
  [-0.56, -0.35, -0.95, -0.74, 0.58, 0.41],
  [0.35, 0.56, -0.95, -0.74, 0.58, 0.41],
  [-0.7, -0.58, -0.76, -0.64, 0.5, 0.41],
  [-1.745, -1.415, 0.08, 0.4, 0.885, 0],
];
const empty = new THREE.Vector3();
export function constrainCamera(prev, desired, walk, drawers = [], out = empty) {
  const radius = walk ? 0.145 : 0.095;
  // Substep both walk and orbit so a fast swipe cannot tunnel through a side.
  const steps = Math.max(1, Math.ceil(prev.distanceTo(desired) / 0.04));
  const dx = (desired.x - prev.x) / steps,
    dz = (desired.z - prev.z) / steps;
  const dy = (desired.y - prev.y) / steps;
  out.copy(prev);
  function push(x0, x1, z0, z1, top, bottom) {
    if ((!walk && out.y - radius > top) || out.y + radius < bottom) return;
    const left = out.x - (x0 - radius),
      right = x1 + radius - out.x;
    const back = out.z - (z0 - radius),
      front = z1 + radius - out.z;
    const depth = Math.min(left, right, back, front);
    if (depth <= 0) return;
    if (!walk && out.y > top && top + radius - out.y < depth) out.y = top + radius;
    else if (depth === left) out.x = x0 - radius;
    else if (depth === right) out.x = x1 + radius;
    else if (depth === back) out.z = z0 - radius;
    else out.z = z1 + radius;
  }
  for (let step = 0; step < steps; step++) {
    out.x += dx;
    out.z += dz;
    out.y += dy;
    for (let k = 0; k < 3; k++) {
      for (const box of furniture) push(...box);
      for (const drawer of drawers) {
        const { x, y, z } = drawer.group.position;
        push(x - 0.184, x + 0.184, z - 0.48, z + 0.05, y + 0.063, y - 0.063);
      }
      out.x = THREE.MathUtils.clamp(out.x, -1.65, 1.65);
      out.z = THREE.MathUtils.clamp(out.z, -1.54, 1.63);
      out.y = THREE.MathUtils.clamp(out.y, walk ? 0.55 : 0.24, walk ? 1.65 : 2.68);
    }
  }
  // Entering walk mode from an overhead orbit can put the body inside
  // overlapping furniture. Find the nearest clear boundary intersection
  // only if the local slide iterations could not separate the body.
  function clear(x, z) {
    if (Math.abs(x) > 1.65 || z < -1.54 || z > 1.63) return false;
    for (const [a, b, c, d, top, bottom] of furniture) {
      if ((!walk && out.y >= top + radius) || out.y <= bottom - radius) continue;
      if (x > a - radius && x < b + radius && z > c - radius && z < d + radius) return false;
    }
    for (const drawer of drawers) {
      const p = drawer.group.position;
      if ((!walk && out.y >= p.y + 0.063 + radius) || out.y <= p.y - 0.063 - radius) continue;
      if (
        x > p.x - 0.184 - radius &&
        x < p.x + 0.184 + radius &&
        z > p.z - 0.48 - radius &&
        z < p.z + 0.05 + radius
      )
        return false;
    }
    return true;
  }
  if (!clear(out.x, out.z)) {
    const xs = [out.x],
      zs = [out.z];
    for (const [a, b, c, d] of furniture) {
      xs.push(a - radius, b + radius);
      zs.push(c - radius, d + radius);
    }
    for (const drawer of drawers) {
      const p = drawer.group.position;
      xs.push(p.x - 0.184 - radius, p.x + 0.184 + radius);
      zs.push(p.z - 0.48 - radius, p.z + 0.05 + radius);
    }
    let best = Infinity;
    for (const x of xs)
      for (const z of zs) {
        const dist = (x - desired.x) ** 2 + (z - desired.z) ** 2;
        if (dist < best && clear(x, z)) {
          out.x = x;
          out.z = z;
          best = dist;
        }
      }
  }
  return out;
}

export function createBotanicalDetail(scene) {
  const group = new THREE.Group();
  const uniforms = {
    uCyclesDay: { value: 0 },
    uCyclesTwilight: { value: 0 },
    uCyclesLightning: { value: 0 },
  };
  scene.add(group);
  let loading = false;
  const center = new THREE.Vector3(-1.28, 0.57, -0.78);
  return (camera, day, twilight, lightning) => {
    const distance = camera.position.distanceTo(center);
    if (!loading && distance < 1.52) {
      loading = true;
      Promise.all([import('./kyotoMoss3D.js'), import('./redwoodFoliage3D.js')])
        .then(([a, b]) =>
          Promise.all([a.loadTrue3DKyotoMoss(uniforms), b.loadTrue3DRedwoodFoliage(uniforms)])
        )
        .then((parts) => {
          for (const part of parts) {
            part.traverse((m) => {
              m.castShadow = false;
            });
            group.add(part);
          }
        })
        .catch((err) => console.warn('Keeping the baked bonsai', err));
    }
    uniforms.uCyclesDay.value = day;
    uniforms.uCyclesTwilight.value = twilight;
    uniforms.uCyclesLightning.value = lightning;
    group.visible = distance < (group.visible ? 1.12 : 1.04);
  };
}
