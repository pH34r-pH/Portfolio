import { Vector3 } from 'three';

// Keep a short virtual boom when returning from free-look. Rotating around
// a distant preset's focal point would sling the eye across the room.
export function freePose(camera, gyro) {
  const forward = camera.getWorldDirection(new Vector3());
  const distance = .65;
  return {
    yaw: Math.atan2(-forward.x, -forward.z) - (gyro?.yawSpring.value ?? 0),
    pitch: Math.asin(Math.max(-1, Math.min(1, forward.y))) + (gyro?.pitchSpring.value ?? 0),
    distance,
    aim: camera.position.clone().addScaledVector(forward, distance),
  };
}

// Integrate the walk response to a linearly moving joystick target, so
// starts and stops travel the same distance at 20, 60 or 120 Hz.
export function followWalk(eye, from, to, dt) {
  if (dt <= 0) return;
  const interval = 12 * dt, gain = -Math.expm1(-interval);
  eye.lerp(from, gain).addScaledVector(step.subVectors(to, from), 1 - gain / interval);
}

// Cast the eye against the room's axis-aligned, clearance-expanded hulls.
// The lens and walker each have a different footprint. Intersect the three
// open intervals of travel inside a hull, allowing motion along its face.
function slab(hit, axis, pos, step, min, max) {
  // Most frames move a few millimetres. Reject distant boxes before
  // dividing by the displacement or computing the remaining slabs.
  if ((pos <= min && pos + step <= min) || (pos >= max && pos + step >= max)) return false;
  if (step === 0) return true;
  const plane = step > 0 ? min : max;
  const enter = (plane - pos) / step;
  if (enter > hit.enter) {
    hit.enter = enter;
    hit.side = axis;
    hit.face = plane;
  }
  hit.exit = Math.min(hit.exit, ((step > 0 ? max : min) - pos) / step);
  return hit.enter < hit.exit;
}

function cast(hit, pos, step, hull, r, walk) {
  const [left, right, back, front, top, bottom, lensOnly] = hull;
  const ceiling = walk && !lensOnly ? Infinity : top + r;
  hit.enter = -Infinity;
  hit.exit = hit.time;
  if (!slab(hit, 'x', pos.x, step.x, left - r, right + r)) return;
  if (!slab(hit, 'z', pos.z, step.z, back - r, front + r)) return;
  if (!slab(hit, 'y', pos.y, step.y, bottom - r, ceiling)) return;
  if (hit.enter < 0) return;
  hit.time = hit.enter;
  hit.axis = hit.side;
  hit.plane = hit.face;
}

function wall(hit, axis, pos, step, min, max) {
  if (step === 0) return;
  const plane = step > 0 ? max : min;
  const time = (plane - pos) / step;
  if (time < hit.time) {
    hit.time = time;
    hit.axis = axis;
    hit.plane = plane;
  }
}

const step = new Vector3();
const hit = {};

export function slideCamera(pos, desired, hulls, radius, walk) {
  step.subVectors(desired, pos);
  // Each impact removes just the inward component. With axis-aligned
  // obstacles, at most three independent contacts can stop all motion.
  for (let pass = 0; pass < 3 && step.lengthSq() > 0; pass++) {
    hit.time = 1;
    wall(hit, 'x', pos.x, step.x, -1.65, 1.65);
    wall(hit, 'z', pos.z, step.z, -1.54, 1.63);
    wall(hit, 'y', pos.y, step.y, walk ? .55 : .24, walk ? 1.65 : 2.68);
    for (const box of hulls) cast(hit, pos, step, box, radius, walk);
    pos.addScaledVector(step, hit.time);
    if (hit.time === 1) break;
    // Snap to the exact face so the next frame can slide at zero clearance.
    pos[hit.axis] = hit.plane;
    step.multiplyScalar(1 - hit.time);
    step[hit.axis] = 0;
  }
  return pos;
}
