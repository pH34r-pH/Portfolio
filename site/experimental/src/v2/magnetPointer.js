import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Evaluate the press and every subsequent move in the same plane. Otherwise
// the first movement jumps from the front of a click proxy into the fluid.
export function createMagnetPointer(camera, center) {
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const plane = new THREE.Plane();
  const target = new THREE.Vector3();
  const hit = { kind: 'hero', point: target };

  function aim(ray, pointerType, height, capture) {
    camera.getWorldDirection(forward);
    plane.setFromNormalAndCoplanarPoint(forward, center);
    const depth = offset.subVectors(center, camera.position).dot(forward);
    if (depth <= 0 || !ray.intersectPlane(plane, target)) return false;

    // CSS pixels keep the stand-off independent of the GPU quality tier.
    // Limit the empty-air catchment so a swipe elsewhere still orbits.
    const unit = (2 * depth) / (height * camera.projectionMatrix.elements[5]);
    const finger = pointerType === 'touch';
    const distance = target.distanceTo(center);
    const reach = THREE.MathUtils.clamp(.21 + (finger ? 66 : 44) * unit, .34, .46);
    if (capture && distance > reach) return false;
    if (finger) {
      // Lift a close pole above the fingertip. A distant pole should still
      // pull from the direction of approach, including from below.
      const lift = Math.min(.148, 40 * unit) * (1 - THREE.MathUtils.smoothstep(distance, .12, .39));
      target.addScaledVector(up.setFromMatrixColumn(camera.matrixWorld, 1), lift);
    }
    return true;
  }

  function pick(ray, pointerType, height) {
    return aim(ray, pointerType, height, true) ? hit : null;
  }
  function move(ray, pointerType, height, world) {
    // The capillary solver supplies inertia independent of pointer event rate.
    if (aim(ray, pointerType, height, false)) world.copy(target);
  }
  return { pick, move };
}
