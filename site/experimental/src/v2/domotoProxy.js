// The temporary silhouette covers the first Spark sort and offline
// failures. It shares landmarks with the trained and live representations.
import * as THREE from 'three';
import { leader, tiers, unit, yaw } from './domotoStudy.js';

const at = ([x, y, z]) => new THREE.Vector3((x - 424) * unit, 0.366 + (1045 - y) * unit, z * unit);

function canopy() {
  const pads = tiers.flatMap((t) => t.slice(3));
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(position, i);
    v.multiplyScalar(1 + 0.13 * Math.sin(v.x * 26 + v.z * 31 + v.y * 42));
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  const cover = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ roughness: 0.91 }),
    pads.length
  );
  pads.forEach((p, i) => {
    const m = new THREE.Matrix4().makeScale((p[3] + 18) * unit, (p[4] + 10) * unit, (p[5] + 15) * unit);
    cover.setMatrixAt(i, m.setPosition(at(p)));
    cover.setColorAt(i, new THREE.Color(0x42552a).multiplyScalar(0.71 + 0.32 * Math.sin(i * 67)));
  });
  return cover;
}

function limbs() {
  const paths = [leader, ...tiers.map(([y, r, p]) => [[425, y, 0, r], ...p])];
  const geometry = new THREE.CylinderGeometry(0.68, 1, 1, 7);
  const count = paths.reduce((n, p) => n + p.length - 1, 0);
  const wood = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: 0x4b342a }),
    count
  );
  let index = 0;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const a = at(path[i - 1]),
        b = at(path[i]);
      const r = unit * (path[i - 1][3] ?? path[0][3] * (1 - i / path.length));
      const q = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        b.clone().sub(a).normalize()
      );
      const scale = new THREE.Vector3(r, a.distanceTo(b) + 0.6 * r, r);
      wood.setMatrixAt(index++, new THREE.Matrix4().compose(a.lerp(b, 0.5), q, scale));
    }
  }
  return wood;
}

export function interimRedwood(origin) {
  const group = new THREE.Group();
  group.position.copy(origin);
  group.rotation.y = yaw;
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.177, 0.164, 0.06, 40),
    new THREE.MeshStandardMaterial({ color: 0x553b30 })
  );
  pot.scale.z = 0.72;
  pot.position.y = 0.325;
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.013, 0.294),
    new THREE.MeshStandardMaterial({ color: 0x414446 })
  );
  base.position.y = 0.2885;
  group.add(base, pot, limbs(), canopy());
  for (const part of group.children) part.castShadow = part.receiveShadow = true;
  return group;
}
