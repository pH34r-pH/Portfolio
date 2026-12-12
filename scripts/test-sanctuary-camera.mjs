// Node 22+. This checks the camera state machine and meter response without
// a WebGL context. Run qa_sanctuary.mjs separately for the actual shaders.
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createDeskMirror } from '../site/experimental/src/v2/deskMirror.js';
import { createCameraPostPass } from '../site/experimental/src/v2/cameraPost.js';
import { meterReadings } from '../site/experimental/src/v2/cameraMeter.js';
import { createRenderBudget, renderRatio } from '../site/experimental/src/v2/renderBudget.js';

const budget = createRenderBudget(1440, 900, 1);
for (let i = 0; i < 3; i++) assert.equal(budget(20, true), null);
assert.equal(budget(58, true), null, 'ignore isolated slow intervals');
for (let i = 0; i < 8; i++) assert.equal(budget(18, false), null, 'hold while dragging or loading');
for (let i = 0; i < 3; i++) assert.equal(budget(20, true), null);
assert.equal(budget(20, true), 0.78);
for (let i = 0; i < 23; i++) assert.equal(budget(60, true), null);
assert.equal(budget(60, true), 1, 'recover native resolution after sustained headroom');
const small = createRenderBudget(430, 932, 1);
for (let i = 0; i < 20; i++) assert.equal(small(20, true), null, 'protect small displays');

assert.equal(small.detail, 0.34);
for (let i = 0; i < 24; ++i) small(60, true);
assert.equal(small.detail, 1, 'recover fine sampling on a faster view');
for (const mobile of [true, false]) {
  const ceiling = mobile ? 2097152 : 4194304;
  for (const [w, h, dpr] of [
    [430, 932, 3],
    [3440, 1440, 2],
    [1920, 1080, 1],
    [7680, 4320, 1],
  ]) {
    const ratio = renderRatio(w, h, dpr, mobile);
    assert.ok(ratio <= dpr && Math.floor(w * ratio) * Math.floor(h * ratio) <= ceiling);
  }
}

function reading(luminance, distance) {
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = ((Math.log2(luminance) + 8) / 11) * 255;
    rgba[i + 1] = Math.sqrt(0.25 / distance) * 255;
  }
  return rgba;
}

const evs = [0.002, 0.02, 0.045, 0.15, 0.4, 4].map((y) => meterReadings(reading(y, 2)).ev);
assert(evs.every((v, i) => i === 0 || v <= evs[i - 1]));
assert(evs[0] > 0.25 && evs[0] < 1, 'retain low-light contrast');
assert(evs.at(-1) < -0.4 && evs.at(-1) > -1.5, 'protect bright windows');
for (const depth of [0.25, 0.5, 1, 2, 10, 38]) {
  const actual = meterReadings(reading(0.05, depth));
  assert(Math.abs(actual.depth - depth) / depth < 0.05, 'meter distance quantization');
}
const corner = reading(0.055, 2),
  centre = reading(0.055, 2);
corner[0] = 255;
centre[4 * (8 * 16 + 8)] = 255;
assert(meterReadings(centre).ev < meterReadings(corner).ev, 'centre weighting');

const backlit = reading(.29, 4);
const patch = reading(.036, 1);
for (let y = 4; y < 12; y++) {
  const start = 4 * (16 * y + 4);
  backlit.set(patch.subarray(0, 32), start);
}
assert(meterReadings(backlit, 1).ev > meterReadings(backlit).ev, 'protect a backlit subject');
assert(meterReadings(backlit, 4).ev < meterReadings(backlit).ev, 'meter the view through the window');

const camera = new THREE.PerspectiveCamera(44, 1.55, 0.05, 420);
const scene = new THREE.Scene();
const target = new THREE.WebGLRenderTarget(1240, 800, {
  type: THREE.HalfFloatType,
  depthTexture: new THREE.DepthTexture(1240, 800),
});
const post = createCameraPostPass(target.texture, target.depthTexture, 1240, 800);
const { uniforms, temporal } = post;
let current = target,
  reads = 0,
  luminance = 0.5;
const samples = [];
const renderer = {
  getRenderTarget: () => current,
  setRenderTarget(next) {
    current = next;
  },
  render(obj, cam) {
    if (obj === scene) {
      assert.equal(current, target);
      samples.push(cam.projectionMatrix.elements.slice(8, 10));
    } else {
      assert.notEqual(current, target, 'avoid a texture feedback loop');
    }
  },
  async readRenderTargetPixelsAsync(rt, x, y, width, height, buffer) {
    reads++;
    assert.equal(width * height * 4, 1024);
    buffer.set(reading(luminance, 0.5));
    return buffer;
  },
};

async function step(focus = 1.9, inspect = false) {
  const before = camera.projectionMatrix.clone();
  const inverse = camera.projectionMatrixInverse.clone();
  post.capture(renderer, scene, camera, 1 / 60, focus, inspect);
  assert(camera.projectionMatrix.equals(before));
  assert(camera.projectionMatrixInverse.equals(inverse));
  assert.equal(current, target);
  await new Promise((resolve) => setImmediate(resolve));
}
await step();
assert(!temporal.active);
for (let i = 0; i < 4; i++) {
  await step();
  assert(temporal.active);
  assert.notEqual(uniforms.uSceneTex.value, target.texture);
}
for (const axis of [0, 1]) {
  const offsets = samples.slice(1, 5).map((x) => x[axis]);
  assert.equal(new Set(offsets).size, 4);
  assert(Math.abs(offsets.reduce((sum, x) => sum + x, 0)) < 1e-9, 'no projection drift');
}
camera.position.y += 0.01;
await step();
assert(!temporal.active, 'reset history on motion');
assert.equal(uniforms.uSceneTex.value, target.texture);

// Walk immediately after Inspect must stop down even if the Inspect flag persists.
for (let i = 0; i < 180; i++) await step(0, true);
assert(uniforms.uAutoExposure.value < 0.8);
assert(uniforms.uAperture.value < 0.2);
assert(Math.abs(uniforms.uFocusDist.value - 0.5) < 0.01);
luminance = 0.001;
for (let i = 0; i < 180; i++) await step(1.03, true);
assert(uniforms.uAutoExposure.value > 1.15);
assert(uniforms.uAperture.value > 0.95);
assert(Math.abs(uniforms.uFocusDist.value - 1.03) < 0.01);
assert(reads > 32 && reads < 48, 'meter is decoupled from frame rate');

uniforms.uMobile.value = 1;
target.setSize(3000, 1500);
await step();
await step();
assert(!temporal.active, 'mobile memory cap');
target.setSize(600, 1200);
await step();
assert(!temporal.active, 'discard landscape history after resize');
await step();
assert(temporal.active);
const saved = camera.projectionMatrix.clone();
renderer.render = () => {
  throw Error('injected render failure');
};
assert.throws(() => post.capture(renderer, scene, camera, 0.05, 1, true), /injected render/);
assert(camera.projectionMatrix.equals(saved), 'failed frames must restore the physical lens');

console.log(
  'Camera metering, focus and temporal lifecycle passed.',
  reads,
  'readbacks in',
  samples.length,
  'frames.'
);

function testReflectionCache() {
  const geometry = new THREE.PlaneGeometry();
  geometry.setAttribute('moistureFold', new THREE.BufferAttribute(new Float32Array(16), 4));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  const sun = new THREE.DirectionalLight();
  const group = new THREE.Group();
  group.add(new THREE.Mesh());
  const mirror = createDeskMirror({
    desk: { graniteMat: new THREE.MeshPhysicalMaterial() },
    cloth: { mesh, center: new THREE.Vector3() },
    hero: {
      ferroMesh: new THREE.Mesh(),
      prismGroup: group,
      incense: { group },
      prismUniforms: { uMirror: { value: 0 } },
    },
    scene: new THREE.Scene(),
    sources: [sun],
    isMobileGPU: true,
  });
  const eye = new THREE.PerspectiveCamera();
  eye.position.set(0, 1, 0.8);
  let draws = 0;
  const gpu = {
    getRenderTarget: () => null,
    getClearColor: (color) => color,
    getClearAlpha: () => 1,
    setRenderTarget() {},
    setClearColor() {},
    shadowMap: { autoUpdate: true },
    render() {
      draws++;
    },
  };
  const draw = (demo = 0) => mirror.render(gpu, eye, demo, 1, 1);
  draw();
  draw();
  assert.equal(draws, 1);
  geometry.attributes.moistureFold.needsUpdate = true;
  draw();
  sun.position.x += 0.2;
  draw();
  assert.equal(mirror.view.children.find((light) => light.isDirectionalLight).position.x, sun.position.x);
  eye.position.x += 0.1;
  draw();
  draw(1);
  draw(1);
  draw();
  draw();
  assert.equal(draws, 7, 'wetting, sun, eye and drawer changes invalidate the reflection');
}
testReflectionCache();
