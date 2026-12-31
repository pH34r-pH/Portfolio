import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { wearTray, wornSocket } from './incenseWear.js';
const HALF_LENGTH = 0.155;
const HALF_WIDTH = 0.037;
const LIP = 0.002;
const SECTIONS = 144;
const SOCKET_X = -0.104;
export const STICK_TILT = -Math.PI * 0.32;
export const STICK_X = SOCKET_X + 0.003 * Math.tan(STICK_TILT);

// The same carved channel supports the resting ash and the moving flakes.
export function trayHeight(x, z) {
  const t = x / HALF_LENGTH;
  return 0.01 + 0.022 * t ** 4 + 0.012 * (z / 0.036) ** 2 * (1 + 0.95 * t * t);
}

function sole(x) {
  // Leave a flat bearing surface at the centre of the blank.
  return 0.012 * Math.max(0, (Math.abs(x) - 0.034) / 0.121) ** 3;
}

// Inset and drop in mm. The rolled lip, inlay land and recessed bead
// continue right around both ends instead of terminating at a cut plane.
const moulding = [
  [1.56, -0.23], [1.19, -0.32], [0.85, -0.3], [0.53, -0.18],
  [0.26, 0.04], [0.07, 0.37], [0, 0.8], [0, 5.8],
  [0.1, 6.04], [0.29, 6.22], [0.77, 6.42, 0.64], [0.95, 6.64, 0.52],
  [0.96, 6.82, 0.52], [0.83, 7.04, 0.64], [0.5, 7.33], [0.42, 7.63],
];

function section(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const points = [];
  const length = HALF_LENGTH - LIP, width = HALF_WIDTH - LIP;
  for (let i = 1; i <= 28; i++) {
    const x = length * c * i / 28, z = width * s * i / 28;
    points.push([x, trayHeight(x, z), z]);
  }
  const crest = trayHeight(length * c, width * s);
  for (const [inset, drop, stain] of moulding) {
    points.push([(HALF_LENGTH - inset / 1000) * c, crest - drop / 1000, (HALF_WIDTH - inset / 1000) * s, stain]);
  }
  // Quarter-round down to the sole. A closing loop keeps the end grain
  // smooth even when seen along the length of the boat.
  for (let i = 1; i <= 10; i++) {
    const a = i * Math.PI / 20;
    const inset = 0.00042 + 0.010 * (1 - Math.cos(a));
    const x = (HALF_LENGTH - inset) * c, z = (HALF_WIDTH - inset) * s;
    points.push([x, THREE.MathUtils.lerp(crest - 0.00763, sole(x), Math.sin(a)), z]);
  }
  for (let i = 11; i > 0; i--) {
    const x = (HALF_LENGTH - 0.01042) * c * i / 12;
    points.push([x, sole(x), (HALF_WIDTH - 0.01042) * s * i / 12]);
  }
  return points;
}

function makeTrayGeometry() {
  const pos = [], uv = [], indices = [], colors = [];
  function point(x, y, z, stain = 0.84) {
    pos.push(x, y, z);
    // Project the scanned fine fibres in the blank's frame. The shader
    // resolves the growth rings and cross-cut vessels at the actual cut.
    uv.push(0.42 + 2.65 * x, 0.45 + 2.25 * y + 1.18 * z);
    colors.push(stain, stain * 0.87, stain * 0.74);
  }
  point(0, trayHeight(0, 0), 0);
  point(0, 0, 0);
  for (let i = 0; i < SECTIONS; i++) {
    const path = section(i * 2 * Math.PI / SECTIONS);
    const n = path.length;
    const a = 2 + i * n, b = 2 + ((i + 1) % SECTIONS) * n;
    path.forEach(p => point(...p));
    indices.push(0, b, a, 1, a + n - 1, b + n - 1);
    for (let j = 0; j < n - 1; j++) {
      indices.push(a + j, b + j, a + j + 1, b + j, b + j + 1, a + j + 1);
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
    const length = HALF_LENGTH - 0.0034;
    for (let i = -32; i <= 32; i++) {
      const a = i * 1.32 / 32;
      const x = length * Math.sin(a), z = sign * (HALF_WIDTH - 0.0034) * Math.cos(a);
      // Bury each open wire end in the last few millimetres of its groove.
      const depth = 0.00014 + 0.00082 * THREE.MathUtils.smoothstep(Math.abs(a), 1.21, 1.32);
      curve.push(new THREE.Vector3(x, trayHeight(x, z) - depth, z));
    }
    boat.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 96, 0.00064, 8), bronze)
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
        const cross = Math.sqrt(1 - t * t);
        const height = trayHeight(t * (HALF_LENGTH - LIP), cross * (HALF_WIDTH - LIP));
        leaf.position.set(x, height - 0.00345, side * HALF_WIDTH * cross);
        leaf.scale.set(0.00435, 0.00081, 0.00058);
        const yaw = Math.atan2(HALF_WIDTH * t, HALF_LENGTH * cross);
        leaf.rotation.set(0, side * yaw, hand * 0.35 + 0.28 * t ** 3, 'YXZ');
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
