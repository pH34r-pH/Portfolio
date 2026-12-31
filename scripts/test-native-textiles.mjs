// Run with node scripts/test-native-textiles.mjs. Exercise the actual room draw
// list and inspect its WebGPU writes without a browser or a GPU.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLinenSurface } from '../site/experimental/src/v2/handkerchiefSurface.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';
import { createRoomAir } from '../site/experimental/src/v2/roomAir.js';
import { issue } from '../site/experimental/src/v2/nativeGeometry.js';
import { materialList } from '../site/experimental/src/v2/nativeMaterials.js';
import { smokeLayout } from '../site/experimental/src/v2/nativeSmoke.js';
import { addKotatsuQuilt } from '../site/experimental/src/v2/kotatsuQuilt.js';
import { createZabutonMesh } from '../site/experimental/src/v2/zabuton.js';
import { UPHOLSTERY } from '../site/experimental/src/v2/nativeUpholstery.js';

globalThis.GPUBufferUsage ??= { VERTEX: 1, INDEX: 2, COPY_DST: 4, STORAGE: 8 };
globalThis.GPUTextureUsage ??= { COPY_DST: 1, TEXTURE_BINDING: 2, RENDER_ATTACHMENT: 4 };
const device = {
  createBuffer({ size }) {
    return { size, writes: [], destroy() { this.disposed = true; } };
  },
  createTexture: () => ({ createView: () => ({}) }),
  createShaderModule() {},
  createSampler() {},
  createBindGroup() {},
  queue: {
    writeTexture() {},
    writeBuffer(buffer, offset, data, start = 0, length = data.length) {
      assert.ok(offset + length * data.BYTES_PER_ELEMENT <= buffer.size);
      buffer.writes.push({ offset, words: data.slice(start, start + length) });
    },
  },
};
const camera = new THREE.PerspectiveCamera();
const room = new THREE.Scene();
const { list, buffers } = materialList(device, {}, {});
const cloth = createLinenSurface({ map: null, normalMap: null, roughnessMap: null }, 0.42);
const { mesh } = cloth;
mesh.frustumCulled = false;
const fold = mesh.geometry.attributes.moistureFold;
fold.setXYZW(0, 0.5, -0.125, 0.25, 0.75);
room.add(mesh);
for (const index of [0, 1, 2, 3]) {
  cloth.finish(index);
  const { solid, casters } = list(room, camera);
  const sheet = solid.find((item) => item.variant.bits & 2048);
  assert.equal(sheet.variant.cull, 'none');
  assert.ok(casters.includes(sheet));
  const packed = sheet.mesh.vertex.writes.at(-1).words;
  assert.deepEqual([...packed.slice(12, 16)], [0.5, -0.125, 0.25, 0.75]);
  const sheen = buffers[0].writes.at(-1).words.slice(68, 72);
  assert.deepEqual(sheen, Float32Array.from([...mesh.material.sheenColor.toArray(), mesh.material.sheen]));
}

// Both sizes of floor cushion use the same thread spacing. The quilt's
// vertices supply the distance to the edge for the contrasting piping.
const linen = new THREE.MeshPhysicalMaterial();
const hemp = { map: null, normalMap: null, roughnessMap: null };
const lounge = addKotatsuQuilt(new THREE.Group(), { hemp }, linen);
const quilt = lounge.getObjectByName('Kotatsu / hanging cover');
const seat = lounge.getObjectByName('Hand-tufted zabuton');
const desk = createZabutonMesh(.56, .075, .52, linen);
for (const [panel, size] of [[quilt, [0, 0]], [seat, [.42, .4]], [desk, [.56, .52]]]) {
  const scene = new THREE.Scene();
  scene.add(panel);
  panel.frustumCulled = false;
  const { solid, casters } = list(scene, camera);
  assert.equal(solid.length, 1);
  assert.ok(solid[0].variant.bits & UPHOLSTERY);
  assert.ok(!(solid[0].variant.bits & 2048));
  assert.ok(casters.includes(solid[0]));
  const words = buffers[0].writes.at(-1).words;
  assert.deepEqual(words.slice(72, 74), Float32Array.from(size));
  const { material, geometry } = panel;
  assert.deepEqual(words.slice(68, 72), Float32Array.from([...material.sheenColor.toArray(), material.sheen]));
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /plySpan/);
  assert.ok(!shader.fragmentShader.includes('uLinenDetail'));
  if (panel === quilt) {
    const packed = solid[0].mesh.vertex.writes.at(-1).words;
    const { margin } = geometry.attributes;
    for (let i = 0; i < margin.count; i++) assert.equal(packed[20 * i + 12], margin.getX(i));
    assert.match(shader.fragmentShader, /fwidth\(stitchAxis.x\)/);
  } else {
    assert.deepEqual(shader.uniforms.seatMetres.value, size);
    assert.match(shader.fragmentShader, /panelUv \* seatMetres/);
  }
}

// In the native room the field has its own compute and resolve passes.
// Submit just the moving glints here, never the WebGL fallback layers.
const air = createRoomAir({ random: () => .5 });
for (const time of [2, 7]) {
  air.update({ time, camera, lights: { sun: 5, lamp: .25 } });
  const { glass, solid, casters } = list(air.group, camera);
  assert.equal(glass.length, 1);
  assert.equal(glass[0].pass, 'add');
  assert.equal(solid.length + casters.length, 0);
  const words = buffers[0].writes.at(-1).words;
  assert.equal(words[35], 11);
  assert.deepEqual([...words.slice(48, 52)], [time, 1, 5, .25]);
}
air.dispose();

const smoke = makeSmoke();
const ember = new THREE.Vector3(0.025, 0.17, -0.03);
const direction = new THREE.Vector3(0, 0, -1);
for (let i = 1; i <= 30; i++) smoke.advance(1 / 30, i / 30, ember, true, 0, 0.8, direction);
room.add(smoke.points);
const { geometry } = smoke.points;
const live = geometry.drawRange.count;
assert.ok(live > 50);
const { position, radius, density, secondary } = geometry.attributes;
const plume = () => list(room, camera).glass.find((item) => item.pass === 'smoke');
const parcel = plume();
assert.equal(smokeLayout.stepMode, 'instance');
assert.equal(smokeLayout.arrayStride, 24);
assert.ok(parcel.first > 0);
assert.equal(parcel.count, live);
assert.equal(parcel.mesh.index, undefined);
const buffer = parcel.mesh.vertex;
assert.equal(buffer.writes[0].words.byteLength, 24 * live);
assert.equal(buffer.size, 24 * position.count);
assert.equal(plume().mesh.vertex, buffer);
assert.equal(buffer.writes.length, 1, 'Unchanged smoke uploaded twice');

geometry.setDrawRange(2, 3);
const subset = plume();
const { offset, words } = buffer.writes.at(-1);
assert.equal(offset, 48);
for (let i = 2; i < 5; i++) {
  const record = words.slice((i - 2) * 6, (i - 1) * 6);
  const xyz = position.array.slice(i * 3, i * 3 + 3);
  assert.deepEqual([...record], [...xyz, radius.getX(i), density.getX(i), secondary.getX(i)]);
}
let draw;
issue({ setVertexBuffer() {}, draw(...args) { draw = args; } }, subset);
assert.deepEqual(draw, [4, 3, 4 * subset.first, 2]);
density.setX(2, 0.625);
density.needsUpdate = true;
plume();
assert.equal(buffer.writes.at(-1).words[4], 0.625);
smoke.reset();
assert.equal(plume(), undefined);
assert.equal(buffer.writes.length, 3);
geometry.dispose();
assert.equal(buffer.disposed, true);
console.log('Native cloth data and live smoke uploads verified at 24 bytes per parcel.');
