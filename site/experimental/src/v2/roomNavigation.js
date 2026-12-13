import * as THREE from 'three';
import { createTreeRoomShadow } from './treeRoomShadow.js';

// World-space low-poly collision hulls. Kept separate from the splat depth
// pass. Format: xmin, xmax, zmin, zmax, top, bottom (metres).
export const furniture = [
  [-0.78, 0.78, -0.99, -0.164, 0.43, 0],
  [1.51, 1.83, -1.68, -0.56, 2.48, 0],
  [-1.8, -0.85, -1.2, -0.35, 1.14, 0],
  [-1.61, -1.23, -0.34, 0.01, 1.35, 0],
  [0.36, 1.08, 0.76, 1.48, 0.402, 0],
  [-1.72, -0.64, 0.38, 1.7, 0.17, 0],
  [-1.54, -1.22, 1.14, 1.46, 0.58, 0],
  [-0.77, -0.54, -0.98, -0.77, 0.473, 0.42],
  [-0.56, -0.35, -0.95, -0.74, 0.58, 0.41],
  [0.35, 0.56, -0.95, -0.74, 0.58, 0.41],
  [-0.7, -0.58, -0.76, -0.64, 0.5, 0.41],
  [-1.745, -1.415, 0.049, 0.37, 0.885, 0],
];
// These narrow parts obstruct the lens only at their own height. The
// removable head is hidden within the docking radius at the desk.
export const tripodHulls = [
  [-0.567, -0.198, 0.929, 1.631, 0.17, 0, true],
  [-0.523, -0.217, 0.987, 1.573, 0.47, 0.17, true],
  [-0.436, -0.264, 1.114, 1.446, 0.78, 0.47, true],
  [-0.626, -0.15, 1.233, 1.327, 0.867, 0.773, true],
];
const fixed = furniture.concat(tripodHulls);
const empty = new THREE.Vector3();
function drawerHull({ group }) {
  const { x, y, z } = group.position;
  return [x - 0.184, x + 0.184, z - 0.48, z + 0.05, y + 0.063, y - 0.063];
}

// An overhead orbit can enter Walk inside overlapping objects. If sliding
// cannot separate them, project to the nearest clear boundary intersection.
function recoverOverlap(out, desired, hulls, radius, walk) {
  function clear(x, z) {
    if (Math.abs(x) > 1.65 || z < -1.54 || z > 1.63) return false;
    for (const [a, b, c, d, top, bottom, lensOnly] of hulls) {
      if (((!walk || lensOnly) && out.y >= top + radius) || out.y <= bottom - radius) continue;
      if (x > a - radius && x < b + radius && z > c - radius && z < d + radius) return false;
    }
    return true;
  }
  if (clear(out.x, out.z)) return;
  const xs = [out.x],
    zs = [out.z];
  for (const [a, b, c, d] of hulls) {
    xs.push(a - radius, b + radius);
    zs.push(c - radius, d + radius);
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

export function constrainCamera(prev, desired, walk, drawers = [], out = empty) {
  const hulls = drawers.length ? fixed.concat(drawers.map(drawerHull)) : fixed;
  const radius = walk ? 0.145 : 0.095;
  // Substep both walk and orbit so a fast swipe cannot tunnel through a side.
  const steps = Math.max(1, Math.ceil(prev.distanceTo(desired) / 0.04));
  const dx = (desired.x - prev.x) / steps,
    dz = (desired.z - prev.z) / steps;
  const dy = (desired.y - prev.y) / steps;
  out.copy(prev);
  function push(x0, x1, z0, z1, top, bottom, lensOnly) {
    if (((!walk || lensOnly) && out.y - radius > top) || out.y + radius < bottom) return;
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
      for (const box of hulls) push(...box);
      out.x = THREE.MathUtils.clamp(out.x, -1.65, 1.65);
      out.z = THREE.MathUtils.clamp(out.z, -1.54, 1.63);
      out.y = THREE.MathUtils.clamp(out.y, walk ? 0.55 : 0.24, walk ? 1.65 : 2.68);
    }
  }
  recoverOverlap(out, desired, hulls, radius, walk);
  return out;
}

// The overlapping thresholds prevent camera sway from alternating LODs.
// Finish in time even when the viewer stops halfway through the approach.
// Reversing midway retraces the same easing curve with no opacity jump.
export function createGroveTransition() {
  let close = false,
    previous,
    t = 0;
  return (distance, now) => {
    if (distance < 1.15) close = true;
    if (distance > 1.3) close = false;
    const dt = Math.min(60, now - (previous ?? now));
    previous = now;
    t = THREE.MathUtils.clamp(t + (close ? dt : -dt) / 220, 0, 1);
    return THREE.MathUtils.smoothstep(t, 0, 1);
  };
}

function updateTreeWeather(uniforms, lamp, air, day) {
  if (lamp) {
    uniforms.uGroveEnergy.value.y = lamp.intensity / 5.32;
    uniforms.uTreeLampAxis.value.subVectors(lamp.position, lamp.target.position).normalize();
    uniforms.uTreeLampProfile.value.set(
      Math.cos(lamp.angle),
      Math.cos(lamp.angle * (1 - lamp.penumbra)),
      lamp.decay
    );
  }
  uniforms.uTreeSky.value = air.sky ?? day;
  const wind = THREE.MathUtils.clamp(air.wind ?? 0, -7, 7);
  uniforms.uTreeAir.value.set((air.time ?? 0) % (20 * Math.PI), 0.00008 * wind);
}

async function prepareTree(renderer, group, camera, scene, target) {
  // Match the actual HDR render target. Restore the previous binding before
  // giving control back to the frame loop while linking finishes.
  const prior = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    return renderer.compileAsync(group, camera, scene);
  } finally {
    renderer.setRenderTarget(prior);
  }
}

function treeUniforms(lamp) {
  return {
    uCyclesDay: { value: 0 },
    uCyclesTwilight: { value: 0 },
    uCyclesLightning: { value: 0 },
    uGroveRing: { value: 0 },
    uGroveCoverage: { value: 0 },
    uGroveSun: { value: new THREE.Vector3(0.28, 0.53, -1).normalize() },
    uGroveEnergy: { value: new THREE.Vector2(1, 0.52) },
    uGroveDetail: { value: 1 },
    uTreeSky: { value: 1 },
    uTreeLampPosition: { value: lamp?.position ?? new THREE.Vector3(-1.24, 1.18, -0.18) },
    uTreeLampAxis: { value: new THREE.Vector3() },
    uTreeLampProfile: { value: new THREE.Vector3() },
    uTreeAir: { value: new THREE.Vector2() },
  };
}

export function createBotanicalDetail(scene, textures, sun, lamp, renderer, mobile = false) {
  const uniforms = treeUniforms(lamp);
  const fade = createGroveTransition();
  const castIntoRoom = createTreeRoomShadow(scene, renderer, sun, lamp, mobile, uniforms);
  let loading = false,
    compiling = false,
    ready = !renderer?.compileAsync,
    shadows,
    group;
  const center = new THREE.Vector3(-1.32, 0.57, -0.78);
  // The guard band starts the fetch just before the first branch enters
  // the image. Keep the splat until every replacement mesh is ready.
  const approach = new THREE.Box3(
    new THREE.Vector3(-1.84, 0.11, -1.23),
    new THREE.Vector3(-0.82, 1.23, -0.38)
  );
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4();
  function updateShadows(camera, target, coverage, inView) {
    if (sun) {
      uniforms.uGroveSun.value.subVectors(sun.position, sun.target.position).normalize();
      uniforms.uGroveEnergy.value.x = sun.intensity / 5.655;
    }
    shadows?.(coverage, inView);
    // The shadow pass binds receiver materials on first approach. Keep
    // showing the relightable splat until those final variants are ready.
    if (inView && !ready && !compiling) {
      compiling = true;
      prepareTree(renderer, group, camera, scene, target)
        .catch(error => console.warn('Tree finishes will compile on first draw', error))
        .finally(() => { ready = true; });
    }
  }
  return (camera, day, twilight, lightning, ring, detail = 1, air = {}) => {
    castIntoRoom();
    const distance = camera.position.distanceTo(center);
    if (!group && (loading || distance >= 1.52)) return 0;
    frustum.setFromProjectionMatrix(
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    if (!loading && frustum.intersectsBox(approach)) {
      loading = true;
      import('./botanicalDetail.js')
        .then(({ loadGrove }) => loadGrove(textures, uniforms))
        .then((detail) => {
          if (renderer) shadows = detail.userData.setupShadows({ scene, renderer, uniforms, mobile, lamp });
          group = detail;
          group.visible = false;
          scene.add(group);
        })
        .catch((err) => console.warn('Keeping the baked bonsai', err));
    }
    if (!group) return 0;
    const coverage = ready ? fade(distance, performance.now()) : 0;
    const inView = (coverage > 0 || distance < 1.52) && frustum.intersectsBox(approach);
    group.visible = coverage > 0 && inView;
    updateShadows(camera, air.target, coverage, inView);
    if (!group.visible) return coverage;
    updateTreeWeather(uniforms, lamp, air, day);
    uniforms.uGroveDetail.value = detail;
    uniforms.uGroveRing.value = ring;
    uniforms.uCyclesDay.value = day;
    uniforms.uCyclesTwilight.value = twilight;
    uniforms.uCyclesLightning.value = lightning;
    uniforms.uGroveCoverage.value = coverage;
    group.userData.updateView(camera, frustum, detail);
    return coverage;
  };
}
