// node scripts/test-tree-shadow.mjs
// Exercise the real unculled caster geometry and the exact browser shader hooks.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { loadGrove } from '../site/experimental/src/v2/botanicalDetail.js';
import { geometry } from './grove_geometry.mjs';

const scene = new THREE.Scene();
const stand = new THREE.Group();
stand.name = 'Redwood display stand';
stand.add(new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.044, 0.5), new THREE.MeshPhysicalMaterial()));
scene.add(stand);
const lamp = new THREE.SpotLight();
lamp.position.set(-1.24, 1.18, -0.18);
const direction = new THREE.Vector3();
const uniforms = { uGroveSun: { value: direction }, uGroveCoverage: { value: 1 } };

const previousFetch = globalThis.fetch;
let group;
try {
  globalThis.fetch = async (src) => new Response(await readFile(new URL(src)));
  group = await loadGrove({ slate: {}, bark: {} }, uniforms);
} finally {
  globalThis.fetch = previousFetch;
}

const original = new THREE.WebGLRenderTarget(1, 1);
const state = { target: original, face: 3, mip: 2, color: 0x243647, alpha: 0.8 };
const expected = { ...state };
let captures = 0,
  full = 0,
  vertices;
const p = new THREE.Vector3();
const projection = new THREE.Matrix4();

function checkProjection(casters, camera) {
  // Compaction is allowed to empty the high- or low-detail live batch,
  // never the geometry casting onto the side facing away from the eye.
  const sources = casters.children.filter((m) => m.isInstancedMesh);
  const count = sources.reduce((n, m) => n + m.count, 0);
  assert.ok(sources.every((m) => !m.frustumCulled));
  assert.equal(sources.length, 5);
  if (!full) full = count;
  assert.equal(count, full);
  if (!vertices) vertices = casters.children.map((m) => geometry(m).xyz);
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  let max = 0;
  for (const points of vertices) {
    for (let i = 0; i < points.length; i += 3) {
      p.fromArray(points, i).applyMatrix4(projection);
      max = Math.max(max, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
    }
  }
  assert.ok(max < 0.983, 'insufficient shadow guard band at ' + max);
}

const renderer = {
  autoClear: true,
  domElement: new THREE.EventDispatcher(),
  getRenderTarget: () => state.target,
  getActiveCubeFace: () => state.face,
  getActiveMipmapLevel: () => state.mip,
  getClearColor: (target) => target.setHex(state.color),
  getClearAlpha: () => state.alpha,
  setClearColor(color, alpha) {
    state.color = color.isColor ? color.getHex() : color;
    state.alpha = alpha;
  },
  setRenderTarget(target, face = 0, mip = 0) {
    Object.assign(state, { target, face, mip });
  },
  render(casters, camera) {
    ++captures;
    assert.equal(state.target.height, camera.isPerspectiveCamera ? 768 : 1024);
    assert.equal(state.target.width, 0.75 * state.target.height);
    assert.equal(state.target.depthTexture.compareFunction, THREE.LessEqualCompare);
    checkProjection(casters, camera);
  },
};
const update = group.userData.setupShadows({ scene, renderer, mobile: true, lamp, uniforms });
function sun(hour) {
  direction
    .set(
      4.86 * Math.sin((hour - 11) * 0.207) + 0.15,
      0.83 + 2.24 * Math.sin(((hour - 5.5) * Math.PI) / 14.5),
      -4.67
    )
    .normalize();
}
sun(11);
update(1, false);
assert.equal(captures, 0);
update(0.1, true);
assert.equal(captures, 1);
assert.ok(uniforms.uTreeSunDepth.value.isDepthTexture);
assert.ok(uniforms.uTreeLampDepth.value.isDepthTexture, 'valid texture before lamp upload');
assert.equal(uniforms.uTreeMapWeight.value.y, 0);
update(0.35, true);
assert.equal(captures, 2);
assert.deepEqual(uniforms.uTreeMapWeight.value.toArray(), [0.35, 0.35]);
assert.notEqual(uniforms.uTreeSunDepth.value, uniforms.uTreeLampDepth.value);
for (const m of [stand.children[0], ...group.children.filter((m) => m.isMesh && !m.isInstancedMesh)]) {
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  m.material.onBeforeCompile(shader, renderer);
  if (m !== stand.children[0]) {
    const sky = m.geometry.attributes.aTreeAmbient;
    assert.ok(sky.normalized && sky.array instanceof Uint8Array);
    assert.equal(sky.count, m.geometry.attributes.position.count);
    assert.match(shader.vertexShader, /vTreeAmbient =/);
    assert.match(shader.fragmentShader, /indirectDiffuse \*= vTreeAmbient/);
  }
  assert.match(shader.fragmentShader, /treeFilter\(uTreeSunDepth/);
  assert.match(shader.fragmentShader, /treeFilter\(uTreeLampDepth/);
}

const camera = new THREE.PerspectiveCamera(15, 1, 0.03, 12);
camera.position.set(-1.32, 0.6, -0.27);
camera.lookAt(-1.32, 0.6, -0.78);
camera.updateMatrixWorld();
const view = new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
);
group.userData.updateView(camera, view, 0.25);
let visible = 0;
group.traverse((m) => {
  if (m.isInstancedMesh && m.visible) visible += m.count;
});
assert.ok(visible > 0 && visible < full / 2);
for (let i = 0; i < 48; i++) update(1, true);
assert.equal(captures, 2, 'the camera and a stationary sun reuse both maps');
for (const hour of [5.5, 7, 9, 13, 15, 17.5, 20]) {
  sun(hour);
  update(1, true);
}
assert.equal(captures, 9, 'only the sun map changes');
update(0, false);
assert.deepEqual(uniforms.uTreeMapWeight.value.toArray(), [0, 0]);
const standHook = stand.children[0].material.onBeforeCompile;
renderer.domElement.dispatchEvent({ type: 'webglcontextrestored' });
update(0, false);
assert.equal(captures, 10, 'prime stand comparison textures even if the tree is out of view');
assert.equal(uniforms.uTreeLampDepth.value, uniforms.uTreeSunDepth.value);
assert.deepEqual(uniforms.uTreeMapWeight.value.toArray(), [0, 0]);
assert.equal(standHook, stand.children[0].material.onBeforeCompile, 'no shader hook stacking');
update(1, true);
assert.equal(captures, 11);
assert.notEqual(uniforms.uTreeLampDepth.value, uniforms.uTreeSunDepth.value);
assert.deepEqual(state, expected, 'offscreen capture restores the caller render state');
console.log('PASS local sun and lamp projection, LOD independence and cache', { captures, full, visible });
