import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { clearance } from './zenSand.js';

function ashGrain() {
  const w = 96, h = 384;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const band = x + .8 * Math.sin(.027 * y) + .3 * Math.cos(.089 * y + .13 * x);
      const fiber = 12 * Math.sin(2.2 * band) + 8 * Math.sin(.62 * band) + 6 * Math.cos(i * .1851);
      data[i] = 191 + fiber;
      data[i + 1] = 136 + fiber;
      data[i + 2] = 80 + fiber;
      data[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const ash = new THREE.MeshStandardMaterial({ map, roughness: .48 });
  ash.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor += .08-.14*smoothstep(.17,.33,sampledDiffuseColor.g);
    `);
  };
  return ash;
}

function part(group, geometry, material, x, y, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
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
  const tine = new THREE.CylinderGeometry(.0063, .0031, .037, 9);
  const tenon = new THREE.CylinderGeometry(.0031, .0034, .002, 8);
  for (let i = 0; i < tool.teeth; i++) {
    const x = (i - (tool.teeth - 1) / 2) * tool.pitch;
    part(group, tine, wood, x, .014, .004).rotation.x = .62;
    part(group, tenon, binding, x, .038, .015);
  }
}

function broom(group, wood, binding) {
  part(group, createBeveledBox(.064, .014, .02, .002), wood, 0, .034);
  part(group, createBeveledBox(.066, .005, .022, .001), binding, 0, .031);
  const clump = new THREE.CylinderGeometry(.0019, .0028, .032, 7);
  for (let i = -9; i <= 9; i++) {
    const tuft = part(group, clump, wood, .0039 * i, .015, .002 * Math.sin(i * 3));
    tuft.rotation.z = i * .044;
    tuft.rotation.x = .18;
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
  for (let k = 0; k < 4; k++) {
    part(handle, new THREE.CylinderGeometry(.0103, .0103, .0023, 16), binding, 0, root + length - .014 - k * .003);
  }
  group.add(handle);
  return group;
}

// Only a short-range contact follows the head. Moving the tool never forces
// a refresh of the much larger static room shadow maps.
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
  const wood = ashGrain();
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
    shadow.material.opacity = .46 * Math.exp(-23 * (lift + t));
  }
  return { group, pick, update };
}
