import * as THREE from 'three';
import { mossInspectionGeometry } from './kyotoMoss3D.js';

// The wood is built from the root flare up to the highest shoots. A
// narrow lens often sees only a short run of that index buffer. Search
// inwards from both ends, keeping one contiguous draw and the same VBO.
// The shadow casters share this geometry and need the entire crown.
export function cropWood(mesh) {
  const {geometry}=mesh;
  const indices=geometry.index.array, position=geometry.attributes.position;
  const batch=3*512, boxes=[];
  const point=new THREE.Vector3();
  for (let first=0; first<indices.length; first+=batch) {
    const b=new THREE.Box3();
    const end=Math.min(first+batch,indices.length);
    for (let j=first; j<end; j++) b.expandByPoint(point.fromBufferAttribute(position,indices[j]));
    boxes.push(b.expandByScalar(.001));
  }
  const frustum=new THREE.Frustum(), projection=new THREE.Matrix4();
  const previous={start:0,count:0};
  mesh.onBeforeRender=(_renderer,_scene,camera)=>{
    Object.assign(previous,geometry.drawRange);
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(projection);
    let first=0,last=boxes.length;
    while (first<last && !frustum.intersectsBox(boxes[first])) first++;
    while (last>first && !frustum.intersectsBox(boxes[last-1])) last--;
    const start=Math.min(first*batch,indices.length);
    geometry.setDrawRange(start,Math.min(indices.length,last*batch)-start);
  };
  mesh.onAfterRender=()=>geometry.setDrawRange(previous.start,previous.count);
}

// Keep immutable transform lists on the CPU. At each new viewpoint, compact
// visible plants into full and folded batches sharing their vertex buffers.
// A narrow crop can substitute a curved moss crown at the same socket.
function foliageBatch(source, light, macro = false) {
  const geometry = macro ? mossInspectionGeometry() : new THREE.BufferGeometry();
  if (!macro) geometry.setIndex(
    light ? new THREE.BufferAttribute(source.geometry.userData.folded, 1) : source.geometry.index
  );
  const attributes = [];
  for (const [name, attr] of Object.entries(source.geometry.attributes)) {
    if (!attr.isInstancedBufferAttribute) {
      if (!macro) geometry.setAttribute(name, attr);
      continue;
    }
    const copy = new THREE.InstancedBufferAttribute(new Float32Array(attr.count), 1);
    copy.setUsage(THREE.DynamicDrawUsage);
    attributes.push({ src: attr.array, dst: copy });
    geometry.setAttribute(name, copy);
  }
  const mesh = new THREE.InstancedMesh(geometry, source.material, source.count);
  mesh.name = source.name + (macro ? ' | inspection' : light ? ' | folded' : ' | solid');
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

// Keep shoots outside the main eye when the virtual eye can see them.
// These use the folded profile and sit after the primary instances in
// the same allocation, so no second copy of the vertex data is needed.
function reflectedPlants(low,capacity) {
  const extra=new Uint32Array(capacity);
  let count=0;
  return {
    consider(i,frustum,bounds,mirrorZ) {
      if(mirrorZ===undefined) return;
      bounds.center.z=2*mirrorZ-bounds.center.z;
      if(frustum.intersectsSphere(bounds)) extra[count++]=i;
    },
    append() {
      low.mesh.userData.primaryPlants=low.mesh.count;
      for(let i=0;i<count;i++) low.add(extra[i]);
      count=0;
    },
  };
}

function compactPlants(source, moss) {
  const high = foliageBatch(source, false);
  const low = foliageBatch(source, true);
  const inspection = moss ? foliageBatch(source, false, true) : null;
  const reflected = reflectedPlants(low,source.count);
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
  return (frustum, position, solidDistance, magnification, mirrorZ) => {
    const macro = moss && magnification;
    high.mesh.count = low.mesh.count = 0;
    if (inspection) inspection.mesh.count = 0;
    for (let i = 0; i < source.count; i++) {
      bounds.center.fromArray(m, i * 16 + 12);
      // Conservative allowance for bent shoots and sub-threshold lens movement.
      bounds.radius = macro ? 2.15 * scale[i] + 0.014 : 1.75 * scale[i] + 0.047;
      if (!frustum.intersectsSphere(bounds)) {
        reflected.consider(i,frustum,bounds,mirrorZ);
        continue;
      }
      const d2 = bounds.center.distanceToSquared(position);
      if (macro && d2 < (macro * scale[i] * (solid[i] === 2 ? 1.12 : 1)) ** 2) {
        solid[i] = 2;
        inspection.add(i);
        continue;
      }
      // The solid cross-section uses four times the triangles of the
      // folded outline. Wait until the edge thickness can be resolved.
      const estimate = solidDistance * scale[i];
      const limit = estimate * (solid[i] ? 1.09 : 1);
      solid[i] = d2 < limit * limit ? 1 : 0;
      (solid[i] ? high : low).add(i);
    }
    reflected.append();
    high.flush();
    low.flush();
    inspection?.flush();
  };
}

export function createCanopyView(needles, moss) {
  const compact = [...needles.children].map((source) => compactPlants(source, false));
  const ground = compactPlants(moss, true);
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  let aspect, lastHeight, lastPane,
    lastZoom = 0,
    lastFocal = 0;
  return (camera, frustum, detail, heightPx = 1200, mirrorZ) => {
    // Compare predicted blade width at this lens setting with the current
    // GPU budget. Hysteresis removes toggling at the ribbon threshold.
    const zoom = camera.projectionMatrix.elements[5];
    const focal = zoom * (3.85 + 17.5 * detail);
    // Use actual raster pixels. The dense inspection leaves cover about
    // one tenth of the shoot length. Keep the folded model while the
    // margins of those leaves would land on the same few pixels.
    const focalPx = .5 * Math.max(1,heightPx) * zoom;
    const threshold = 30 - 11 * detail;
    const macro = focalPx * THREE.MathUtils.smoothstep(zoom,2.8,6.5) / threshold;
    if (
      aspect === camera.aspect && heightPx === lastHeight && mirrorZ === lastPane &&
      Math.abs(zoom / lastZoom - 1) < 0.012 &&
      Math.abs(focal / lastFocal - 1) < 0.012 &&
      position.distanceToSquared(camera.position) < (macro ? 0.000009 : 0.0001) &&
      rotation.angleTo(camera.quaternion) < (macro ? 0.004 : 0.011)
    )
      return;
    aspect = camera.aspect;
    lastHeight = heightPx;
    lastPane = mirrorZ;
    lastFocal = focal;
    lastZoom = zoom;
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    // At 38 pixels per spray the typical 1.5%-thick blade spans about
    // half a pixel. Fold unresolved blades without losing a single tip.
    // Limit the extra geometry on tall displays and when GPU time is tight.
    const spray = Math.min(focalPx, 900 * zoom) * (.18 + .82 * detail) / 38;
    for (const update of compact) update(frustum, position, spray, 0, mirrorZ);
    ground(frustum, position, 5.25 * focal, macro, mirrorZ);
  };
}
