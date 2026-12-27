import * as THREE from 'three';
import { BLOCKERS } from './roomGeometrySpec.js';

// The low-poly tree shares landmarks with the splats and the close-up geometry.
// It stays in the scene when hidden, so picking never visits individual needles.
export function createTreePicker(tree) {
  tree.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(tree);
  const local = new THREE.Ray(), entry = new THREE.Vector3();
  const blockers = BLOCKERS.filter(b => b.visibility).map(({ centre, size, yaw }) => ({
    inverse: new THREE.Matrix4().makeRotationY(yaw).setPosition(...centre).invert(),
    box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...size)),
  }));
  function obscured(ray, distance) {
    for (const { inverse, box } of blockers) {
      local.copy(ray).applyMatrix4(inverse);
      if (local.intersectBox(box, entry) && local.origin.distanceTo(entry) < distance) return true;
    }
    return false;
  }
  return function pickTree(raycaster, inspecting) {
    if (!raycaster.ray.intersectsBox(bounds)) return null;
    const hit = raycaster.intersectObject(tree, true)[0];
    if (!hit || obscured(raycaster.ray, hit.distance)) return null;
    // In the tree view, only the pot, exposed roots and plinth open the macro lens.
    if (inspecting && hit.point.y > 0.39) return null;
    return { kind: inspecting ? 'soil' : 'bonsai', point: hit.point, distance: hit.distance };
  };
}

// Orbit and tap share the same surface. Track displacement from the initial
// press, so even a slow drag made of one-pixel moves cannot activate a lens.
export function createInspectionTap(actions) {
  let tap = null;
  function cancel() {
    tap = null;
  }
  function accepts(kind) {
    return Object.hasOwn(actions, kind);
  }
  function begin(event, kind) {
    tap = event.button === 0 && accepts(kind)
      ? { id: event.pointerId, kind, x: event.clientX, y: event.clientY } : null;
  }
  function move(event) {
    if (!tap || tap.id !== event.pointerId) return false;
    if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 7) cancel();
    return !!tap;
  }
  function finish(event, target) {
    move(event);
    const press = tap;
    cancel();
    if (!press || press.id !== event.pointerId || event.type !== 'pointerup') return;
    if (target(event) === press.kind) actions[press.kind]();
  }
  return { accepts, begin, move, finish, cancel };
}
