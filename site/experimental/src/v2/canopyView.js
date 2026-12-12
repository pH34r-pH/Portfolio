import * as THREE from 'three';

// Keep immutable transform lists on the CPU. At each new viewpoint, compact
// visible plants into full and folded batches. The two share vertex buffers
// and only submit instances in the camera frustum with a small guard band.
function foliageBatch(source, light) {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(
    light ? new THREE.BufferAttribute(source.geometry.userData.folded, 1) : source.geometry.index
  );
  const attributes = [];
  for (const [name, attr] of Object.entries(source.geometry.attributes)) {
    if (!attr.isInstancedBufferAttribute) {
      geometry.setAttribute(name, attr);
      continue;
    }
    const copy = new THREE.InstancedBufferAttribute(new Float32Array(attr.count), 1);
    copy.setUsage(THREE.DynamicDrawUsage);
    attributes.push({ src: attr.array, dst: copy });
    geometry.setAttribute(name, copy);
  }
  const mesh = new THREE.InstancedMesh(geometry, source.material, source.count);
  mesh.name = source.name + (light ? ' | folded' : ' | solid');
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.boundingSphere = source.boundingSphere.clone();
  mesh.receiveShadow = true;
  mesh.count = 0;
  source.parent.add(mesh);
  const order = new Int32Array(source.count).fill(-1);
  let dirty = false;

  function add(i) {
    const n = mesh.count++;
    if (order[n] === i) return;
    order[n] = i;
    dirty = true;
    const dst = mesh.instanceMatrix.array;
    const src = source.instanceMatrix.array;
    for (let j = 0; j < 16; j++) dst[16 * n + j] = src[16 * i + j];
    for (let j = 0; j < attributes.length; j++) {
      const a = attributes[j];
      a.dst.array[n] = a.src[i];
    }
  }

  function flush() {
    mesh.visible = mesh.count > 0;
    if (!dirty) return;
    dirty = false;
    mesh.instanceMatrix.needsUpdate = true;
    for (const { dst } of attributes) dst.needsUpdate = true;
  }
  return { mesh, add, flush };
}

function compactPlants(source, moss) {
  const high = foliageBatch(source, false);
  const low = foliageBatch(source, true);
  source.removeFromParent();
  const m = source.instanceMatrix.array;
  const scale = new Float32Array(source.count);
  const solid = new Uint8Array(source.count);
  const bounds = new THREE.Sphere();
  for (let i = 0; i < source.count; i++) {
    const p = 16 * i;
    scale[i] = Math.max(
      Math.hypot(m[p], m[p + 1], m[p + 2]),
      Math.hypot(m[p + 4], m[p + 5], m[p + 6]),
      Math.hypot(m[p + 8], m[p + 9], m[p + 10])
    );
  }
  return (frustum, position, focal) => {
    high.mesh.count = low.mesh.count = 0;
    for (let i = 0; i < source.count; i++) {
      bounds.center.fromArray(m, i * 16 + 12);
      // Conservative allowance for bent shoots and sub-threshold lens movement.
      bounds.radius = 1.75 * scale[i] + 0.047;
      if (!frustum.intersectsSphere(bounds)) continue;
      // The solid cross-section uses four times the triangles of the
      // folded outline. Wait until the edge thickness can be resolved.
      const estimate = focal * scale[i] * (moss ? 5.25 : 0.74);
      const limit = estimate * (solid[i] ? 1.09 : 1);
      solid[i] = bounds.center.distanceToSquared(position) < limit * limit ? 1 : 0;
      (solid[i] ? high : low).add(i);
    }
    high.flush();
    low.flush();
  };
}

export function createCanopyView(needles, moss) {
  const compact = [...needles.children].map((source) => compactPlants(source, false));
  compact.push(compactPlants(moss, true));
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  let aspect,
    lastZoom = 0,
    lastFocal = 0;
  return (camera, frustum, detail) => {
    // Compare predicted blade width at this lens setting with the current
    // GPU budget. Hysteresis removes toggling at the ribbon threshold.
    const zoom = camera.projectionMatrix.elements[5];
    // The short Domoto sprays average 21 mm. Reserve solid blades for
    // close crops or enough GPU headroom to resolve their midribs.
    const focal = zoom * (3.85 + 17.5 * detail);
    if (
      aspect === camera.aspect &&
      Math.abs(zoom / lastZoom - 1) < 0.012 &&
      Math.abs(focal / lastFocal - 1) < 0.012 &&
      position.distanceToSquared(camera.position) < 0.0001 &&
      rotation.angleTo(camera.quaternion) < 0.011
    )
      return;
    aspect = camera.aspect;
    lastFocal = focal;
    lastZoom = zoom;
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    for (const update of compact) update(frustum, position, focal);
  };
}
