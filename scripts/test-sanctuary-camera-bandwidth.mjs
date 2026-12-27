// node scripts/test-sanctuary-camera-bandwidth.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { CAMERA_PROFILES } from '../site/experimental/src/sim/cameraProfiles.js';
import { createCameraPostPass, shaders } from '../site/experimental/src/v2/cameraPost.js';
import { createCameraFeed } from '../site/experimental/src/v2/cameraFeed.js';

// The box is separable. Check each axis, including fractional lens coordinates
// and the last clamped texel of odd-sized levels.
function linear(strip, u) {
  const x = Math.max(0, Math.min(strip.length - 1, u * strip.length - 0.5));
  const a = strip[Math.floor(x)], b = strip[Math.ceil(x)];
  return a + (b - a) * (x % 1);
}

function checkBox(width, n, pitch) {
  const src = Array.from({ length: width }, (_, i) => 3 + 2 * Math.cos(i * 7.67) + 0.8 * Math.sin(i));
  const box = u => 0.5 * (linear(src, u - 0.25 / n) + linear(src, u + 0.25 / n));
  const old = Array.from({ length: n }, (_, i) => box((i + 0.5) / n));
  const at = i => {
    const u = (Math.min(n - 1, Math.max(0, i)) + 0.5) / n;
    return width === 2 * n ? linear(src, u) : box(u);
  };
  const corners = Array.from({ length: n + 1 }, (_, i) => 0.5 * (at(i - 1) + at(i)));
  for (let j = 0; j <= 997; j++) {
    const u = j / 997;
    const expected = 0.5 * (linear(old, u - 0.5 / n) + linear(old, u + 0.5 / n));
    assert(Math.abs(expected - linear(corners, u + (0.5 - u) * pitch)) < 1e-10);
  }
}

globalThis.document ??= { getElementById: () => ({}) };
const post = createCameraPostPass(new THREE.Texture(), new THREE.DepthTexture(), 1920, 1080);
const feed = createCameraFeed(post, new THREE.PerspectiveCamera());
function frame(now) {
  const draws = [];
  const renderer = {
    setRenderTarget(target) { this.target = target; },
    render(mesh) {
      const p = mesh.material?.uniforms;
      draws.push({ target: this.target, post: mesh === post.postScene, half: p?.exactHalf?.value, corners: p?.foldBox?.value });
    },
  };
  feed.configure(CAMERA_PROFILES.pixelpro.lens, 0);
  feed.display(renderer, { now, hour: 12, local: true });
  return draws;
}

feed.select(1);
for (const [width, height] of [[1920, 1080], [430, 932], [931, 433], [8, 6], [2160, 3840]]) {
  post.uniforms.uResolution.value.set(width, height);
  const draws = frame(0);
  const native = post.uniforms.uRaster.value.equals(post.uniforms.uResolution.value);
  assert.equal(draws.length, native ? 4 : 5);
  assert.equal(draws.at(-1).post, native);
  assert.equal(draws.at(-1).target, null);
  const [first, second, third] = draws;
  assert.equal(first.half, false, 'the gain ceiling applies before the first average');
  assert.equal(second.corners, false);
  assert.equal(third.corners, true);
  const w = third.target.width - 1, h = third.target.height - 1;
  assert.equal(third.half, second.target.width === 2 * w && second.target.height === 2 * h);
  const { x, y } = post.uniforms.uScatterPitch.value;
  checkBox(second.target.width, w, x);
  checkBox(second.target.height, h, y);
}
assert.equal(shaders.fragment.match(/texture\(uScatter3,/g).length, 1);

post.uniforms.uResolution.value.set(430, 932);
feed.select(0);
const live = frame(0);
assert.equal(live.length, 7);
assert.equal(live.at(-1).post, false, 'retain decoded Live images even at native size');
assert.equal(frame(1000 / 144).length, 1, 'between exposures only the retained image is presented');
feed.select(2);
assert.equal(frame(1000 / 72).length, 1, 'Unfiltered still skips all scatter and signal passes');
console.log('Native camera output and energy-preserving scatter filter passed.');
