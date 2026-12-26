import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { aimAtDesk, createDeskProjector } from '../site/experimental/src/v2/deskProjector.js';
import { configureLampShadow, createShadowRefresh } from '../site/experimental/src/v2/shadowRefresh.js';

const light = new THREE.SpotLight();
light.position.set(-1.24, 1.18, -0.18);
configureLampShadow(light, { mobile: false, shadowSize: 2048 });
assert.ok(light.castShadow);
assert.deepEqual(light.shadow.mapSize.toArray(), [2048, 2048]);
const reach = light.shadow.radius / light.shadow.mapSize.x;
configureLampShadow(light, { mobile: true, shadowSize: 1024 });
assert.ok(light.castShadow);
assert.deepEqual(light.shadow.mapSize.toArray(), [512, 512]);
assert.equal(light.shadow.radius / light.shadow.mapSize.x, reach);
const ring = new THREE.SpotLight(0xffffff, 0);
ring.position.set(0.2, 0.91, 0.12);
const sun = new THREE.DirectionalLight();
const direction = new THREE.Vector3(0.48, 0.32, -0.74).normalize();

// A sample on the receiver and any point toward its emitter must project
// into the very same texel, even for a low sun or an off-axis spotlight.
for (const source of [direction, light.position, ring.position]) {
  const parallel = source === direction;
  const camera = parallel ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  aimAtDesk(camera, source);
  for (const x of [-0.775, 0, 0.775]) {
    for (const z of [-0.99, -0.58, -0.17]) {
      const receiver = new THREE.Vector3(x, 0.42, z);
      const raised = receiver.clone();
      if (parallel) raised.addScaledVector(source, 0.31);
      else raised.lerp(source, 0.45);
      receiver.project(camera);
      raised.project(camera);
      assert.ok(Math.abs(receiver.x) < 1 && Math.abs(receiver.y) < 1);
      assert.ok(Math.hypot(raised.x - receiver.x, raised.y - receiver.y) < 1e-6);
      assert.ok(raised.z < receiver.z && raised.z > -1);
    }
  }
}

const graniteMat = new THREE.MeshStandardMaterial();
const desk = { group: new THREE.Group(), graniteMat };
const display = new THREE.Group();
const feet = new THREE.InstancedMesh(new THREE.SphereGeometry(.01), new THREE.MeshStandardMaterial(), 3);
feet.castShadow = true;
feet.setMatrixAt(2, new THREE.Matrix4().makeTranslation(.075, .01, .053));
display.add(feet);
desk.group.add(display);
const cloth = { mesh: new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshPhysicalMaterial()) };
cloth.mesh.geometry.setAttribute('moistureFold', new THREE.BufferAttribute(new Float32Array(16), 4));
const prismGroup = new THREE.Group();
prismGroup.add(new THREE.Mesh());
const incense = { group: new THREE.Group() };
const smoke = new THREE.Points();
smoke.name = 'Sandalwood smoke';
const stick = new THREE.Group();
const shaft = new THREE.Mesh();
shaft.castShadow = true;
stick.add(shaft);
incense.group.add(stick, smoke);
incense.group.visible = false;
const hero = { prismGroup, incense, ferroMesh: new THREE.Mesh(), prismUniforms: {}, ferroUniforms: {} };
hero.ferroMesh.castShadow = true;
const draws = [];
const original = new THREE.WebGLRenderTarget(1, 1);
let rt = original;
const renderer = {
  autoClear: true,
  domElement: new THREE.EventDispatcher(),
  shadowMap: {},
  getRenderTarget: () => rt,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  getClearColor: (color) => color.set(0),
  getClearAlpha: () => 0.5,
  setClearColor() {},
  setRenderTarget(t) {
    rt = t;
  },
  render(scene, camera) {
    assert.notEqual(rt, original);
    assert.ok(rt.scissorTest && rt.scissor.equals(rt.viewport));
    assert.equal(rt.viewport.w, 320);
    assert.equal(scene.children.find((m) => m.geometry === shaft.geometry).visible, false);
    assert.ok(scene.children.some((m) => m.geometry === hero.ferroMesh.geometry));
    const row = rt.viewport.y / rt.viewport.w;
    assert.equal(camera.layers.isEnabled(1), row > 0);
    draws.push(row);
  },
};
const project = createDeskProjector(renderer, desk, hero, cloth, light, ring, true);
const refresh = createShadowRefresh(renderer, sun, light, ring, true);
function draw(pose, expected, parked = false, visible = true) {
  draws.length = 0;
  project(direction, 0, pose, parked, visible);
  assert.deepEqual(draws, expected);
  assert.equal(rt, original);
  assert.equal(project.uniforms.worktopAtlas.value.generateMipmaps, true);
}
draw('still', [0, 1]);
const projected = project.view.children.find(m => m.geometry === feet.geometry);
assert.ok(projected?.isInstancedMesh);
assert.equal(projected.instanceMatrix, feet.instanceMatrix);
assert.equal(projected.count, 3);
assert.equal(projected.frustumCulled, false);
assert.equal(projected.layers.isEnabled(0), false);
assert.equal(projected.layers.isEnabled(1), true);
assert.match(projected.material.vertexShader, /#ifdef USE_INSTANCING\s+local = instanceMatrix \* local;/);
draw('still', []);
direction.x += 0.04;
draw('still', [0]);
ring.intensity = 1;
draw('still', [2]);
ring.position.x += 0.12;
draw('still', [2]);
cloth.mesh.geometry.attributes.moistureFold.needsUpdate = true;
draw('still', [0, 1, 2]);
hero.ferroMesh.geometry = new THREE.IcosahedronGeometry();
display.visible = false;
draw(null, [0, 1, 2]);
assert.equal(projected.visible, false);
display.visible = true;
display.position.set(.6, .42, -.8);
feet.count = 2;
draw(null, [0, 1, 2]);
assert.equal(projected.count, 2);
assert.ok(projected.visible && projected.matrix.equals(feet.matrixWorld));
draw('away', [], true, false);
draw('away', [1, 2], true);
refresh('desk', 1);
refresh('desk', 1);
assert.equal(renderer.shadowMap.autoUpdate, false);
refresh('desk', 2);
assert.ok(sun.shadow.needsUpdate && !light.shadow.needsUpdate && !ring.shadow.needsUpdate);
ring.position.z += 0.1;
refresh('desk', 2);
assert.ok(!sun.shadow.needsUpdate && !light.shadow.needsUpdate && ring.shadow.needsUpdate);
renderer.domElement.dispatchEvent({ type: 'webglcontextrestored' });
draw('away', [1, 2], true);
refresh('desk', 2);
assert.ok(sun.shadow.needsUpdate && light.shadow.needsUpdate && ring.shadow.needsUpdate);
console.log('Desk rays coincide, hidden descendants stay hidden and only changed projections refresh.');
