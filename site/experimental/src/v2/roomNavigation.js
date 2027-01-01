import { instrumentHull } from './instrumentLayout.js';
import { slideCamera } from './cameraMotion.js';
import { DRAWER } from './drawerLayout.js';
import { teaSetting } from './teaSetting.js';
import { nativeGroveView } from './nativeGrove.js';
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
  instrumentHull(-1, 0.42),
  instrumentHull(1, 0.42),
  [0.533, 0.757, -0.970, -0.792, 0.650, 0.42],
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

// Walking is already stopped by the whole kotatsu. For elevated orbits
// also protect the lid, high arch of the handle and projecting spout.
const cx = .72 + teaSetting.x, cz = 1.12 + teaSetting.z;
const foot = .355 + teaSetting.y;
const teaHull = [cx-.058, cx+.084, cz-.058, cz+.058, foot+teaSetting.height, foot, true];
const fixed = furniture.concat(tripodHulls, [teaHull]);
const empty = new THREE.Vector3();

// Refresh the moving boxes in place, including partially open drawers.
const boxes = fixed.slice();
function cameraHulls(drawers) {
  boxes.length = fixed.length + drawers.length;
  const w = DRAWER.faceWidth / 2, h = DRAWER.faceHeight / 2;
  for (let i = 0; i < drawers.length; i++) {
    const { x, y, z } = drawers[i].group.position;
    const box = boxes[fixed.length + i] ??= [];
    box[0] = x - w;
    box[1] = x + w;
    box[2] = z + DRAWER.rear;
    box[3] = z + DRAWER.pullTip;
    box[4] = y + h;
    box[5] = y - h;
  }
  return boxes;
}

// An overhead orbit can enter Walk inside overlapping objects. Project the
// starting eye to the nearest clear intersection before the first sweep.
function recoverOverlap(out, hulls, radius, walk) {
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
      const dist = (x - xs[0]) ** 2 + (z - zs[0]) ** 2;
      if (dist < best && clear(x, z)) {
        out.x = x;
        out.z = z;
        best = dist;
      }
    }
}

export function constrainCamera(prev, desired, walk, drawers = [], out = empty) {
  const hulls = drawers.length ? cameraHulls(drawers) : fixed;
  const radius = walk ? 0.145 : 0.095;
  out.copy(prev);
  out.x = THREE.MathUtils.clamp(out.x, -1.65, 1.65);
  out.z = THREE.MathUtils.clamp(out.z, -1.54, 1.63);
  out.y = THREE.MathUtils.clamp(out.y, walk ? 0.55 : 0.24, walk ? 1.65 : 2.68);
  // Resolve a mode change or moving drawer before casting from the eye.
  recoverOverlap(out, hulls, radius, walk);
  return slideCamera(out, desired, hulls, radius, walk);
}

// Blend the eye independently of the turning orbit so a half-turn cannot
// whip it through the furniture. Match the orbit springs' time-step cap.
export function returnFromWalk(eye, aim, from, progress, dt) {
  const t = Math.min(1, progress + Math.min(dt, .033) / .78);
  if (t >= 1) return 1;
  aim.sub(eye);
  eye.lerp(from, 1 - t * t * (3 - 2 * t));
  aim.add(eye);
  // A low seat behind the docking rail needs a short lift to clear it
  // before descending to the desk or the tree. Leave open aisles level.
  const rail = tripodHulls.at(-1);
  if (from.z > tripodHulls[0][2] - .095 && from.x < rail[1] + .095) {
    eye.y += Math.max(0, rail[4] + .21 - from.y) * Math.sin(t * Math.PI) ** 2;
  }
  return t;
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

export function isSweptApproachImminent(camera, prevState, center, sweptBox, frustum) {
  const distance = camera.position.distanceTo(center);
  if (!prevState.initialized) {
    prevState.initialized = true;
    prevState.pos.copy(camera.position);
    prevState.distance = distance;
    return false;
  }
  const closing = prevState.distance - distance;
  const stepDist = prevState.pos.distanceTo(camera.position);
  prevState.pos.copy(camera.position);
  prevState.distance = distance;
  // Require genuine continuous walk progress (not an instant teleport or distant view)
  // while facing toward the bonsai quadrant so backward/distant poses stay quiet.
  if (distance >= 2.35 || closing < 0.002 || stepDist > 0.65) return false;
  camera.getWorldDirection(prevState.fwd);
  prevState.toCenter.subVectors(center, camera.position).normalize();
  if (prevState.fwd.dot(prevState.toCenter) < 0.35) return false;
  return frustum.intersectsBox(sweptBox);
}

function approachTest() {
  const center = new THREE.Vector3(-1.32, 0.57, -0.78);
  const approach = new THREE.Box3(
    new THREE.Vector3(-1.84, 0.11, -1.23),
    new THREE.Vector3(-0.82, 1.23, -0.38)
  );
  const sweptApproach = new THREE.Box3(
    new THREE.Vector3(-2.05, 0.0, -1.45),
    new THREE.Vector3(-0.58, 1.45, -0.12)
  );
  const prevState = {
    initialized: false,
    pos: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    toCenter: new THREE.Vector3(),
    distance: Infinity,
  };
  const frustum = new THREE.Frustum();
  const vp = new THREE.Matrix4();

  return function evaluate(camera) {
    const distance = camera.position.distanceTo(center);
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const imminent = isSweptApproachImminent(camera, prevState, center, sweptApproach, frustum);
    const visible = frustum.intersectsBox(approach);
    return { distance, imminent, visible, frustum, start: imminent || (distance < 1.52 && visible) };
  };
}

function updateSoil(group,uniforms,mobile,camera,height) {
  const data = group.userData;
  if (!group.visible || !height || camera.fov>=31) return data.field?.hide?.();
  if (!data.field) {
    data.field = { stats:{backend:'loading'} };
    import('./soilField.js').then(({createSoilField})=>{
      data.field = createSoilField(group,uniforms,mobile);
    }).catch(error=>{
      data.field = { stats:{backend:'mesh'} };
      console.warn('Keeping mesh soil',error);
    });
  }
  data.field.update?.(camera,height);
}

function presentMacro(group,camera,rt,enabled) {
  const field=group?.userData.field;
  if (!enabled || !group?.visible) return field?.hide?.();
  return field?.present?.(camera,rt.width,rt.height);
}

function setGroveLight(uniforms,detail,ring,day,twilight,lightning) {
  uniforms.uGroveDetail.value = detail;
  uniforms.uGroveRing.value = ring;
  uniforms.uCyclesDay.value = day;
  uniforms.uCyclesTwilight.value = twilight;
  uniforms.uCyclesLightning.value = lightning;
}

function viewCoverage(air,view,walkWarm,group,ready,fade) {
  const {distance,imminent,visible,frustum}=view;
  const coverage=group && (ready || air.native)?fade(distance,performance.now()):0;
  return {visible,coverage,frustum,inView:(coverage>0 || distance<1.52) && visible,preload:imminent || walkWarm};
}

export function createBotanicalDetail(scene, textures, sun, lamp, renderer, mobile = false) {
  const uniforms = treeUniforms(lamp);
  const fade = createGroveTransition();
  const castIntoRoom = createTreeRoomShadow(scene, renderer, sun, lamp, mobile, uniforms);
  let revision = 0, loading = false,
    compiling = false,
    ready = !renderer?.compileAsync,
    shadows,
    group;
  const approach = approachTest(), capture = nativeGroveView(scene, sun);

  function updateShadowsAndWarm(air, coverage, inView, imminent) {
    if (sun) {
      uniforms.uGroveSun.value.subVectors(sun.position, sun.target.position).normalize();
      uniforms.uGroveEnergy.value.x = sun.intensity / 5.655;
    }
    // Compile private caster shaders asynchronously and capture depth maps
    // across staggered frames before enumerating/warming receiver shaders.
    if(air.native) return;
    const shadowsReady = shadows ? shadows(coverage, inView || imminent || !ready) : true;
    if (!shadowsReady || ready || compiling || !air.prepareView) return;
    compiling = true;
    const token = revision;
    const stand = scene.getObjectByName('Redwood display stand');
    air.prepareView.prioritize([group, stand]).then(() => {
      if (token === revision) ready = true;
    }).catch(error => {
      if (token === revision) console.warn('Keeping the baked bonsai', error);
    });
  }

  function startLoading(air) {
    loading = true;
    textures.prioritize?.('botany');
    const start = performance.now();
    import('./botanicalDetail.js')
      .then(({ loadGrove }) => loadGrove(textures, uniforms))
      .then(built => {
        air.instrumentation?.recordGroveLoad(performance.now() - start);
        if (renderer) shadows = built.userData.setupShadows({ scene, renderer, uniforms, mobile, lamp });
        group = built;
        group.visible = false;
        scene.add(group);
      })
      .catch(err => console.warn('Keeping the baked bonsai', err));
  }

  function useCapture(air, visible, coverage, camera) {
    if (!capture(air.native, visible, coverage >= .5, camera)) return false;
    if (group) group.visible = false;
    return true;
  }

  function stepBotanical(camera, day, twilight, lightning, ring, detail = 1, air = {}) {
    if(!air.native) castIntoRoom();
    const view = approach(camera), walkWarm=Boolean(air.walkMode && !mobile);
    if (!loading && (view.start || walkWarm)) startLoading(air);
    const { visible,coverage,frustum,inView,preload } = viewCoverage(air,view,walkWarm,group,ready,fade);
    // Native depth writes replace the distant capture at the midpoint.
    // Spark on the legacy path still blends continuously over 220 ms.
    if (useCapture(air, visible, coverage, camera)) return 1;
    if (!group) return 0;
    group.visible = coverage > 0 && inView;
    updateShadowsAndWarm(air, coverage, inView, preload);
    uniforms.uGroveCoverage.value = coverage;
    updateSoil(group,uniforms,mobile,camera,air.height);
    if (!group.visible) return coverage;
    updateTreeWeather(uniforms, lamp, air, day);
    setGroveLight(uniforms,detail,ring,day,twilight,lightning);
    group.userData.updateView(camera, frustum, detail, air.rasterHeight, air.mirrorZ);
    return coverage;
  }

  stepBotanical.present = (camera,rt,enabled) =>
    presentMacro(group,camera,rt,enabled && uniforms.uGroveCoverage.value>=.99);
  stepBotanical.status = () => group?.userData.field?.stats;
  stepBotanical.invalidate = () => {
    group?.userData.field?.hide?.();
    revision++;
    ready = !renderer?.compileAsync;
    compiling = false;
  };

  return stepBotanical;
}
