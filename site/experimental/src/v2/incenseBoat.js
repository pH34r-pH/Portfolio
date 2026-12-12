import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
const HALF_LENGTH = 0.155;

// The same carved channel supports the resting ash and the moving flakes.
export function trayHeight(x, z) {
  const t = x / HALF_LENGTH;
  const s = z / (0.036 * (1 - 0.64 * t * t));
  return 0.01 + 0.022 * t ** 4 + 0.012 * s ** 2;
}

function makeTrayGeometry() {
  // Cross-section runs from the channel over a rolled edge to the underside.
  const section = [];
  for (let i = -16; i <= 16; i++) section.push([i / 16, 1, 0]);
  section.push(
    [1.04, 1, -0.002],
    [1.02, 0.74, 0],
    [0.89, 0.74, 0],
    [0.86, 0.67, 0],
    [0.96, 0.58, 0],
    [0.68, 0, 0],
    [-0.68, 0, 0],
    [-0.96, 0.58, 0],
    [-0.86, 0.67, 0],
    [-0.89, 0.74, 0],
    [-1.02, 0.74, 0],
    [-1.04, 1, -0.002]
  );
  const n = section.length,
    count = 80;
  const pos = [],
    uv = [],
    indices = [],
    colors = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * 2 - 1;
    const x = HALF_LENGTH * t;
    const width = 0.036 * (1 - 0.64 * t * t);
    for (let j = 0; j < n; j++) {
      const [s, v, offset] = section[j];
      const z = s * width;
      const y = THREE.MathUtils.lerp(0.012 * t ** 4, trayHeight(x, z), v) + offset;
      const patina = 0.79 - (v === 0.67 ? 0.38 : 0.0) - 0.445 * Math.exp(-s * s * 13) * (1.0 - t * t);
      pos.push(x - 0.008 * t ** 5 * s * s, y, z);
      uv.push((t + 1) * 0.42, 0.45 + z * 1.25 + y * .45);
      colors.push(patina, patina * 0.87, patina * 0.74);
      if (i === 0) continue;
      const a = (i - 1) * n + j,
        b = (i - 1) * n + ((j + 1) % n);
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }
  // Fan from just inside each floor, below the concave upper profile.
  for (const end of [0, count]) {
    const center = pos.length / 3;
    pos.push(end === 0 ? -HALF_LENGTH : HALF_LENGTH, 0.025, 0);
    colors.push(0.6, 0.5, 0.45);
    uv.push(end === 0 ? 0 : 0.84, 0.5);
    for (let j = 0; j < n; j++) {
      const a = end * n + j,
        b = end * n + ((j + 1) % n);
      if (end) indices.push(center, a, b);
      else indices.push(center, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function makeBoat(textures) {
  const geometry = makeTrayGeometry();
  const boat = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      map: textures.wood.map,
      normalMap: textures.wood.normalMap,
      normalScale: new THREE.Vector2(0.44, 0.44),
      roughnessMap: textures.wood.roughnessMap,
      roughness: 0.83,
      color: 0x855737,
      vertexColors: true,
    })
  );
  boat.name = 'Carved walnut incense boat';
  boat.castShadow = boat.receiveShadow = true;
  const bronze = new THREE.MeshStandardMaterial({ color: 0xb89052, metalness: 0.83, roughness: 0.29 });
  for (const sign of [-1, 1]) {
    const curve = [];
    for (let i = -16; i <= 16; i++) {
      const t = (0.94 * i) / 16;
      const x = t * HALF_LENGTH,
        z = sign * 0.034 * (1 - 0.64 * t * t);
      curve.push(new THREE.Vector3(x, trayHeight(x, z), z));
    }
    boat.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 48, 0.00068, 6), bronze)
    );
  }
  // Inlaid leaf pairs follow both cheeks. Keep the relief below a millimetre
  // so their glints survive close examination without breaking the silhouette.
  const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 6), bronze, 48);
  const leaf = new THREE.Object3D();
  let index = 0;
  for (const side of [-1, 1]) {
    for (let j = 0; j < 12; j++) {
      for (const hand of [-1, 1]) {
        const x = (j - 5.5) * 0.02 + hand * 0.0041;
        const t = x / HALF_LENGTH;
        leaf.position.set(x, 0.0187 + 0.022 * t ** 4, side * 0.0369 * (1 - 0.64 * t * t));
        leaf.scale.set(0.00435, 0.00081, 0.00062);
        leaf.rotation.set(0, side * 0.3 * t, hand * 0.35, 'YXZ');
        leaf.updateMatrix();
        leaves.setMatrixAt(index++, leaf.matrix);
      }
    }
  }
  boat.add(leaves);
  const socket = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [0.014, 0],
        [0.015, 0.004],
        [0.014, 0.006],
        [0.009, 0.009],
        [0.008, 0.013],
        [0.01, 0.014],
        [0.01, 0.016],
        [0.0035, 0.017],
        [0.003, 0.009],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      36
    ),
    bronze
  );
  socket.position.set(-0.104, 0.012, 0);
  socket.castShadow = true;
  boat.add(socket);
  return boat;
}
