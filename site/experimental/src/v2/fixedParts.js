import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const up = new THREE.Vector3(0, 1, 0);

// Spreading a high-resolution part into push can exceed the browser's
// argument limit before the desk is even mounted.
function append(dst, data) {
  for (let i = 0; i < data.length; ++i) dst.push(data[i]);
}

// Accumulate stationary parts by finish. Preserve the index of each
// primitive and keep animated or separately culled pieces out of the batch.
export function fixedParts(materials, label) {
  const batches = new Map();
  function add(name, geometry, center, direction = up, tint) {
    if (center) {
      const q = new THREE.Quaternion().setFromUnitVectors(up, direction);
      geometry.applyQuaternion(q).translate(center.x, center.y, center.z);
    }
    if (!batches.has(name)) batches.set(name, { position: [], normal: [], uv: [], color: [], index: [] });
    const dst = batches.get(name);
    const base = dst.position.length / 3;
    const count = geometry.attributes.position.count;
    const index = geometry.index;
    for (let j = 0; j < (index ? index.count : count); j++) {
      dst.index.push(base + (index ? index.getX(j) : j));
    }
    for (const key of ['position', 'normal', 'uv']) append(dst[key], geometry.attributes[key].array);
    if (geometry.attributes.color) append(dst.color, geometry.attributes.color.array);
    else if (tint) {
      for (let j = 0; j < count; j++) dst.color.push(...tint(geometry.attributes.uv.getY(j)));
    }
    geometry.dispose();
  }

  function finishMesh(name) {
    const batch = batches.get(name);
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(batch.index);
    for (const key of ['position', 'normal', 'uv', 'color']) {
      if (!batch[key].length) continue;
      geometry.setAttribute(key, new THREE.Float32BufferAttribute(batch[key], key === 'uv' ? 2 : 3));
    }
    const mesh = new THREE.Mesh(geometry, materials[name]);
    mesh.name = label + ' / ' + name;
    mesh.castShadow = mesh.receiveShadow = !mesh.material.isMeshBasicMaterial;
    return mesh;
  }

  function finish() {
    const group = new THREE.Group();
    group.name = label;
    for (const name of batches.keys()) group.add(finishMesh(name));
    return group;
  }
  return { add, finish, finishMesh };
}
