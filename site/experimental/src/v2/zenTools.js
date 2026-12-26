import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { clearance } from './zenSand.js';

// One 64 x 256 mm piece of ash. Ring-porous earlywood carries dark open
// vessels, the denser latewood takes a smoother finish. R is height and G
// roughness in a single linear texture shared across all six tools.
const width = 256, height = 512;
const tau = 2 * Math.PI;

function ashMap(bytes, format) {
  const map = new THREE.DataTexture(new Uint8Array(bytes.buffer), width, height, format);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = map.userData.mipmappedFinish = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function ashProfile(random) {
  const bands = new Float32Array(width);
  const fibres = new Float32Array(width);
  const curve = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const a = tau * x / width;
    const phase = 21 * a + 2.13 * Math.sin(3 * a) + 1.03 * Math.sin(7 * a);
    curve[x] = Math.sin(a);
    bands[x] = (.5 + .5 * Math.cos(phase)) ** 4;
    fibres[x] = 15 * (random() - .5) + 5 * Math.sin(a * 2) + 3 * Math.cos(a * 5);
  }
  return { bands, fibres, curve };
}

function ashGrain() {
  let seed = 418;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const { bands, fibres, curve } = ashProfile(random);
  const color = new Uint8ClampedArray(width * height * 4);
  const surface = new Uint8ClampedArray(width * height * 2);
  const pores = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    const a = tau * y / height;
    const bend = width + 4.3 * Math.sin(a) + 1.4 * Math.sin(3 * a) + .38 * Math.cos(9 * a);
    const runout = 2.1 * Math.cos(a * 2);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const f = x + bend + runout * curve[x];
      const k = Math.floor(f), t = f - k;
      const j = k % width, next = (j + 1) % width;
      const band = bands[j] * (1 - t) + bands[next] * t;
      const fibre = fibres[j] * (1 - t) + fibres[next] * t;
      pores[x] = random() < .045 ? random() : pores[x] * .79;
      const pore = (.27 + .86 * band) * pores[x];
      const tone = fibre + (random() - .5) * 9 - 19 * band - 69 * pore;
      color[4 * i] = 197 + tone;
      color[4 * i + 1] = 142 + tone * 1.1;
      color[4 * i + 2] = 85 + tone;
      color[4 * i + 3] = 255;
      surface[2 * i] = 181 + fibre * 2 - 49 * band - 132 * pore;
      surface[2 * i + 1] = 142 - fibre * .9 + 36 * band + 92 * pore;
    }
  }
  const map = ashMap(color, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  const finish = ashMap(surface, THREE.RGFormat);
  return new THREE.MeshStandardMaterial({
    map, roughness: .8, roughnessMap: finish, bumpMap: finish, bumpScale: .00011,
  });
}

// Run the fibres along the stock. Across a rail the growth rings wrap the
// bevel continuously. Each handle starts at a different turn of the grain.
function cutAsh(group, material, tool) {
  const seen = new Set();
  const turn = tool.name.charCodeAt(0) * .157 % 1;
  group.traverse(part => {
    if (part.material !== material || seen.has(part.geometry)) return;
    const geometry = part.geometry;
    seen.add(geometry);
    const { uv, position } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (geometry.type === 'ExtrudeGeometry') {
        uv.setXY(i, turn + (.81 * y + .59 * z) / .064, .5 + x / .256);
      } else if (geometry.type === 'SphereGeometry') {
        uv.setXY(i, turn + uv.getX(i) - .25, .5 + (part.position.y + y * part.scale.y) / .256);
      } else {
        uv.setXY(i, turn + uv.getX(i), .5 + (part.position.y + y) / .256);
      }
    }
  });
}

function part(group, geometry, material, x, y, z = 0, count = 1) {
  const mesh = count > 1 ? new THREE.InstancedMesh(geometry, material, count) : new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function metalBlade() {
  const blade = new THREE.PlaneGeometry(1, 1, 14, 12);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = .5 + p.getY(i), x = p.getX(i) * 2;
    const width = .042 * Math.sqrt(t) * (1 - .32 * t ** 5);
    const cup = .014 * x * x * t;
    p.setXYZ(i, x * width, .001 + cup + .025 * t ** 3, -.045 + .091 * t);
  }
  blade.computeVertexNormals();
  return blade;
}

function rake(group, tool, wood, binding) {
  const crossbar = createBeveledBox(2 * tool.radius, .017, .019, .002);
  part(group, crossbar, wood, 0, .03, .012);
  // All teeth share a rigid pose. Batch them in both the image and depth passes.
  const teeth = part(group, new THREE.CylinderGeometry(.0063, .0031, .037, 9), wood, 0, .014, .004, tool.teeth);
  const joints = part(group, new THREE.CylinderGeometry(.0031, .0034, .002, 8), binding, 0, .038, .015, tool.teeth);
  const tine = new THREE.Object3D();
  for (let i = 0; i < tool.teeth; i++) {
    tine.position.x = (i - (tool.teeth - 1) / 2) * tool.pitch;
    tine.rotation.set(.62, i * 2.4, 0);
    tine.updateMatrix();
    teeth.setMatrixAt(i, tine.matrix);
    joints.setMatrixAt(i, tine.matrix.makeTranslation(tine.position));
  }
}

function broom(group, wood, binding) {
  part(group, createBeveledBox(.064, .014, .02, .002), wood, 0, .034);
  part(group, createBeveledBox(.066, .005, .022, .001), binding, 0, .031);
  const bristles = part(group, new THREE.CylinderGeometry(.0019, .0028, .032, 7), wood, 0, .015, 0, 19);
  const tuft = new THREE.Object3D();
  for (let i = -9; i <= 9; i++) {
    tuft.position.set(.0039 * i, 0, .002 * Math.sin(i * 3));
    tuft.rotation.set(.18, 0, i * .044);
    tuft.rotateY(i * 2.4);
    tuft.updateMatrix();
    bristles.setMatrixAt(i + 9, tuft.matrix);
  }
}

function makeTool(tool, wood, metal, binding) {
  const group = new THREE.Group();
  const handle = new THREE.Group();
  const pen = tool.name === 'Stylus', scoop = tool.name === 'Trowel';
  if (tool.teeth) rake(group, tool, wood, binding);
  if (tool.name === 'Brush') broom(group, wood, binding);
  if (scoop) part(group, metalBlade(), metal, 0, 0);
  if (pen) part(handle, new THREE.CylinderGeometry(.008, .002, .036, 14), wood, 0, .015);
  if (tool.name === 'Level') part(group, createBeveledBox(.19, .033, .013, .002), wood, 0, .016);
  handle.rotation.x = pen ? .34 : .61;
  handle.position.set(0, pen ? 0 : .028, scoop ? .042 : tool.teeth ? .012 : 0);
  const length = pen || scoop ? .175 : .238;
  const root = pen ? .031 : -.004;
  part(handle, new THREE.CylinderGeometry(.01, .008, length, 18), wood, 0, root + length / 2);
  part(handle, new THREE.SphereGeometry(.01, 16, 8), wood, 0, root + length).scale.y = .45;
  part(handle, new THREE.CylinderGeometry(.009, .009, .019, 16), metal, 0, root + .017);
  const wraps = part(handle, new THREE.CylinderGeometry(.0103, .0103, .0023, 16), binding, 0, root + length - .014, 0, 4);
  const offset = new THREE.Matrix4();
  for (let k = 0; k < 4; k++) wraps.setMatrixAt(k, offset.makeTranslation(0, -k * .003, 0));
  group.add(handle);
  cutAsh(group, wood, tool);
  return group;
}

// A narrow contact term fills the gap below the shadow map's normal bias.
function contact() {
  const data = new Uint8Array(64 * 32 * 4);
  for (let k = 0; k < 64 * 32; k++) {
    const x = (k % 64) / 32 - 1, y = Math.floor(k / 64) / 16 - 1;
    data[k * 4 + 3] = 255 * Math.max(0, 1 - x ** 4 - y * y) ** 3;
  }
  const map = new THREE.DataTexture(data, 64, 32);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  shadow.rotation.x = -Math.PI / 2;
  return shadow;
}

function liftForObstacle(point, yaw, tool) {
  let edge = Infinity;
  // Check the ends of the crossbar as well as its centre.
  for (const f of [-1, -.5, 0, .5, 1]) {
    const x = point.x + f * tool.radius * Math.cos(yaw);
    const z = point.z - f * tool.radius * Math.sin(yaw);
    edge = Math.min(edge, clearance(x, z));
  }
  return .14 * (1 - THREE.MathUtils.smoothstep(edge, -.064, .016));
}

export function gardenTools(garden) {
  const models = new Map();
  const group = new THREE.Group();
  const shadow = contact();
  let wood;
  const metal = new THREE.MeshStandardMaterial({ color: 0xb89664, metalness: .82, roughness: .34, side: THREE.DoubleSide });
  const binding = new THREE.MeshStandardMaterial({ color: 0x533123, roughness: .83 });
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  group.add(shadow);
  garden.add(group);
  let tool, body, arrival, hover = 1;
  function pick(next) {
    if (body) body.visible = false;
    tool = next;
    if (!models.has(tool)) {
      wood ??= ashGrain();
      const model = makeTool(tool, wood, metal, binding);
      group.add(model);
      models.set(tool, model);
    }
    body = models.get(tool);
    body.visible = true;
    arrival = reduced ? 0 : 1;
  }
  function update(dt, point, yaw, down) {
    arrival = down ? 0 : Math.max(0, arrival - dt * 1.9);
    hover = down ? 0 : reduced ? 1 : Math.min(1, hover + dt * 7);
    const t = THREE.MathUtils.smootherstep(arrival, 0, 1);
    const lift = Math.max(.022 * hover, liftForObstacle(point, yaw, tool));
    group.position.set(point.x, .0115, point.z);
    group.rotation.y = yaw;
    body.position.set(0, lift + .28 * t, .15 * t);
    body.rotation.x = .4 * t + .58 * hover;
    shadow.position.y = .0034;
    shadow.scale.set(tool.radius * 2.42, .071 + lift, 1);
    shadow.material.opacity = .29 * Math.exp(-54 * (lift + t));
  }
  // Only the WebGL room maps use this key. Preserve null (always refresh)
  // and ignore motions smaller than half a millimetre at the tool tip.
  function shadowPose(pose) {
    if (pose === null || !group.visible || !body) return pose;
    return [pose, tool.name, Math.round(group.position.x * 2048), Math.round(group.position.z * 2048),
      Math.round(group.rotation.y * 512), Math.round(body.rotation.x * 512),
      Math.round(body.position.y * 2048), Math.round(body.position.z * 2048)].join('/');
  }
  return { group, pick, update, shadowPose };
}
