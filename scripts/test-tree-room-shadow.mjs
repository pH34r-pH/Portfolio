// node scripts/test-tree-room-shadow.mjs
// Project the real geometry and the lightweight room caster into the same
// mobile texels. The wall can remain in view after every needle is culled.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { grove, geometry } from './grove_geometry.mjs';
import { attachRoomSources } from '../site/experimental/src/v2/roomSources.js';
import { createTreeRoomShadow } from '../site/experimental/src/v2/treeRoomShadow.js';
import { createTreeShadowPass } from '../site/experimental/src/v2/treeShadow.js';

const width = 384,
  height = 512;
function raster(mask, a, b, c) {
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
  const x1 = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)));
  const y1 = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y)));
  const u = b.x - a.x,
    v = b.y - a.y,
    w = c.x - a.x,
    z = c.y - a.y;
  const area = u * z - v * w;
  if (Math.abs(area) < 1e-6) return;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const s = ((x - a.x) * z - (y - a.y) * w) / area;
      const t = ((y - a.y) * u - (x - a.x) * v) / area;
      if (s >= 0 && t >= 0 && s + t <= 1) mask[x + width * y] = 1;
    }
}

function draw(mask, projection, xyz, index, stride, count) {
  // Share the vertex pool across the full tree and its proxy.
  const screen = Array.from({ length: stride }, () => new THREE.Vector3());
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < stride; j++) {
      const p = screen[j].fromArray(xyz, 3 * (i * stride + j)).applyMatrix4(projection);
      p.x = (p.x * 0.5 + 0.5) * width - 0.5;
      p.y = (0.5 - p.y * 0.5) * height - 0.5;
    }
    for (let j = 0; j < index.length; j += 3)
      raster(mask, screen[index[j]], screen[index[j + 1]], screen[index[j + 2]]);
  }
}

const { group } = await grove();
const master = [];
group.traverse((m) => {
  if (m.isMesh) master.push(geometry(m));
});
function checkCoverage(casters, camera) {
  const detailed = new Uint8Array(width * height),
    proxy = new Uint8Array(width * height);
  const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  for (const { xyz, index, stride, count } of master) draw(detailed, vp, xyz, index, stride, count);
  casters.updateMatrixWorld();
  let triangles = 0;
  casters.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index?.array ?? Array.from({ length: pos.count }, (_, i) => i);
    const matrix = new THREE.Matrix4();
    const world = new THREE.Matrix4().multiplyMatrices(vp, mesh.matrixWorld);
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      if (mesh.isInstancedMesh) mesh.getMatrixAt(i, matrix);
      draw(proxy, matrix.premultiply(world), pos.array, index, pos.count, 1);
      triangles += index.length / 3;
    }
  });
  assert.ok(triangles < 35000, 'the room caster should stay cheap');
  let n = 0,
    m = 0,
    common = 0;
  // Exclude the broad base so that a good match on the pot cannot hide
  // a thin or opaque crown, or a spray projecting in the wrong direction.
  for (let i = 0; i < width * height * 0.7; i++) {
    n += detailed[i];
    m += proxy[i];
    common += detailed[i] * proxy[i];
  }
  assert.ok(n > 25000 && Math.abs(m / n - 1) < 0.08, `canopy coverage ${m}/${n}`);
  assert.ok(common / (m + n - common) > 0.7, 'silhouette overlap');
  console.log(`Caster triangles ${triangles}, projected crown area ${m}/${n} texels`);
}

const scene = new THREE.Scene(),
  room = new THREE.Group(),
  stand = new THREE.Group();
room.name = 'executive-office-10x10';
stand.name = 'Redwood display stand';
const surface = () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
const planes = [surface(), surface(), surface()];
for (const mesh of planes) mesh.receiveShadow = true;
stand.add(surface());
scene.add(room);
room.add(...planes, stand);
attachRoomSources(room, planes, { load: () => new THREE.Texture() });
const sun = new THREE.DirectionalLight(),
  lamp = new THREE.SpotLight();
sun.position.set(5, 1.8, -4.67);
lamp.position.set(-1.24, 1.18, -0.18);
const uniforms = { uGroveSun: { value: sun.position.clone().normalize() } };
let target = null,
  captures = 0;
const renderer = {
  autoClear: true,
  domElement: new THREE.EventDispatcher(),
  getRenderTarget: () => target,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  getClearColor: (color) => color,
  getClearAlpha: () => 1,
  setClearColor() {},
  setRenderTarget(next) {
    target = next;
  },
  render(casters, camera) {
    if (!target.texture.generateMipmaps) return;
    if (++captures <= 4) checkCoverage(casters, camera);
  },
};
const update = createTreeRoomShadow(scene, renderer, sun, lamp, true, uniforms);
update();
for (let i = 0; i < 40; i++) update();
assert.equal(captures, 2);
assert.equal(target, null);
const compile = (mesh) => {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mesh.material.onBeforeCompile(shader, renderer);
  return shader;
};
const wall = compile(planes[1]);
const trunk = new THREE.Vector3(-1.32, 0.63, -0.78);
const strike = trunk.clone().addScaledVector(sun.position, (-1.83 - trunk.x) / sun.position.x);
assert.ok(strike.y > 0 && strike.z > -0.78);
const projected = strike.applyMatrix4(wall.uniforms.uBoughSunVP.value);
assert.ok(Math.hypot(projected.x, projected.y) < 0.1 && projected.z > 1, 'wall beyond local shadow depth');
for (const x of [3.75, 0.18]) {
  sun.position.set(x, x > 1 ? 2.6 : 3, -4.67);
  update();
}
assert.equal(captures, 4, 'only the solar map changed');
renderer.domElement.dispatchEvent({ type: 'webglcontextrestored' });
update();
assert.equal(captures, 6);
const canopy = new THREE.Group().add(surface());
const detail = createTreeShadowPass(
  canopy,
  [],
  { leaves: '', ground: '' },
  { scene, renderer, uniforms, mobile: true, lamp }
);
detail(0.5, true);
detail(0.5, true);
const top = compile(stand.children[0]);
assert.equal(top.uniforms.uBoughDetail, top.uniforms.uTreeMapWeight);
assert.deepEqual(top.uniforms.uBoughDetail.value.toArray(), [0.5, 0.5]);
assert.deepEqual(wall.uniforms.uBoughDetail.value.toArray(), [0, 0]);
assert.match(top.fragmentShader, /treeTransmission\(visibility/);
for (const shader of [top, wall, compile(canopy.children[0])]) {
  assert.equal(shader.fragmentShader.split('windowSun(').length, 3, 'one declaration and one application');
}
for (const shader of [top, wall]) {
  assert.match(shader.fragmentShader, /throughBoughs\(uBoughSun/);
  assert.match(shader.fragmentShader, /throughBoughs\(uBoughLamp/);
}
console.log('PASS isolated canopy projections, room clipping, distant coverage and stand handoff');
