import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { wearTray, wornSocket } from './incenseWear.js';
const HALF_LENGTH = 0.155;
const SOCKET_X = -0.104;
export const STICK_TILT = -Math.PI * 0.32;
export const STICK_X = SOCKET_X + 0.003 * Math.tan(STICK_TILT);

function endCurve(x, s) {
  return x - 0.008 * (x / HALF_LENGTH) ** 5 * s * s;
}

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
      // Stain settles into the recessed bead. Heat and handling are
      // resolved independently at the surface, below the vertex spacing.
      const patina = v === 0.67 ? 0.46 : 0.84;
      pos.push(endCurve(x, s), y, z);
      uv.push((t + 1) * 0.42, 0.45 + z * 2.48 + y * 0.73);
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
  wearTray(boat.material, SOCKET_X);
  boat.castShadow = boat.receiveShadow = true;
  const bronze = new THREE.MeshStandardMaterial({ color: 0xb89052, metalness: 0.83, roughness: 0.29 });
  for (const sign of [-1, 1]) {
    const curve = [];
    for (let i = -16; i <= 16; i++) {
      const t = (0.94 * i) / 16;
      const x = t * HALF_LENGTH,
        z = sign * 0.034 * (1 - 0.64 * t * t);
      curve.push(new THREE.Vector3(endCurve(x, 0.034 / 0.036), trayHeight(x, z), z));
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
        leaf.position.set(endCurve(x, 1.03), 0.0187 + 0.0205 * t ** 4, side * 0.037 * (1 - 0.64 * t * t));
        leaf.scale.set(0.00435, 0.00081, 0.00062);
        leaf.rotation.set(0, side * 0.3 * t, hand * 0.35, 'YXZ');
        leaf.updateMatrix();
        leaves.setMatrixAt(index++, leaf.matrix);
      }
    }
  }
  boat.add(leaves);
  // The tray casts for the sub-millimetre inlay, including the side rails.
  for (const detail of boat.children) detail.receiveShadow = true;
  boat.add(makeSocket());
  return boat;
}

// Tilt the bore along the actual incense axis. The intersection of the
// slanting stick and the horizontal lip is an ellipse, widest along x.
function makeSocket() {
  const profile = [
    [0.014, 0],
    [0.015, 0.0036],
    [0.015, 0.0046],
    [0.0146, 0.005],
    [0.0129, 0.0055],
    [0.0138, 0.0062],
    [0.0137, 0.0069],
    [0.0097, 0.0091],
    [0.0089, 0.0114],
    [0.0095, 0.0121],
    [0.0095, 0.0125],
    [0.0089, 0.0128],
    [0.0101, 0.0148],
    [0.0101, 0.0156],
    [0.0097, 0.0161],
    [0.0078, 0.0167],
    [0.0072, 0.017],
    [0.00271, 0.017],
    [0.00258, 0.0166],
    [0.00258, 0.015],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  const geometry = new THREE.LatheGeometry(profile, 40);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (i % profile.length < profile.length - 3) continue;
    const shift = (0.017 - pos.getY(i)) * Math.tan(STICK_TILT);
    pos.setX(i, pos.getX(i) / Math.cos(STICK_TILT) + shift);
  }
  geometry.computeVertexNormals();
  const boreStart = (profile.length - 3) / (profile.length - 1);
  const socket = new THREE.Mesh(geometry, wornSocket(STICK_TILT, boreStart));
  socket.position.set(SOCKET_X, 0.012, 0);
  socket.castShadow = true;
  socket.receiveShadow = true;
  return socket;
}
