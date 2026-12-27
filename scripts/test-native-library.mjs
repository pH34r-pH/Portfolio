// Validate the field in physical positions, then inspect the exact material
// records that a native render submits for the carcass and six shelves.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { shelfField, floorRows, elevationRows } from '../site/experimental/src/v2/bookContacts.js';
import { lightLibrary } from '../site/experimental/src/v2/bookLight.js';
import { fillBooks } from '../site/experimental/src/v2/bookshelf.js';
import { LIBRARY } from '../site/experimental/src/v2/nativeLibrary.js';
import { materialList } from '../site/experimental/src/v2/nativeMaterials.js';
import { BOOKCASE } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { addShelfAccents } from '../site/experimental/src/v2/roomBuilder.js';

const book = { w: 40, h: 250, x: 0, y: 125, angle: 0, lip: 13, d: 215, soft: true };
const recessed = { ...book, x: 42, h: 190, y: 95, lip: 26 };
const short = { ...book, d: 125 };
const shelves = [.05, .45, .85, 1.25, 1.65, 2.05];
const accents = new THREE.Group();
addShelfAccents(accents, shelves, new THREE.MeshPhysicalMaterial());
const layers = shelfField([[book, recessed], [], [], [short], [], []], accents.children, shelves);
const { width, data } = layers.image;
const stride = width * (floorRows + elevationRows);
function profile(row, x, y) {
  const column = Math.floor((width + x) / 2);
  const i = 4 * (row * stride + (floorRows + Math.floor(y / 4)) * width + column);
  return data.slice(i, i + 4);
}

assert.equal(profile(0, 0, 100)[0], 13);
assert.equal(profile(0, 40, 100)[0], 26);
assert.ok(profile(0, 22, 100)[1] < profile(0, 40, 100)[1], 'a protruding spine shades its neighbour');
assert.equal(profile(0, 22, 232)[1], 255, 'clear above the shorter spine');
const back = profile(0, 0, 100)[3];
assert.ok(back > 150 && back > profile(3, 0, 100)[3], 'less ambient behind a deep book');
assert.ok(profile(0, 0, 250)[3] > 0 && profile(0, 0, 250)[3] < back, 'soft top of silhouette');
assert.equal(profile(0, 0, 290)[3], 0, 'wall above binding');
assert.equal(profile(5, 0, 100)[3], 0, 'empty bay receives no neighbouring shadows');
assert.ok(profile(1, 77, 145)[3] > 30, 'dark halo behind the torus');
assert.equal(profile(1, 0, 145)[2], 0, 'no obstacle through the open ring');
assert.ok(profile(1, 0, 145)[3] < 4, 'light through the open ring');
assert.ok(profile(1, 0, 46)[3] > 20, 'bronze stem');
assert.ok(profile(2, 265, 150)[3] > 120, 'vase body');
assert.ok(profile(2, 308, 150)[2] > 0 && profile(2, 308, 218)[2] === 0, 'vase narrows at the neck');
assert.ok(profile(3, 51, 140)[3] > profile(0, -51, 140)[3], 'distant silhouette spreads farther');

const scene = new THREE.Scene();
const group = new THREE.Group();
scene.add(group);
group.position.set(BOOKCASE.x, 0, BOOKCASE.z);
group.rotation.y = -Math.PI / 2;
const wood = new THREE.MeshPhysicalMaterial();
const board = new THREE.Mesh(new THREE.BoxGeometry(1, .028, .3), wood);
board.castShadow = board.receiveShadow = true;
group.add(board);
const library = fillBooks(group, shelves, wood);
lightLibrary(library);
group.updateMatrixWorld();
for (const mesh of group.children) {
  mesh.frustumCulled = false;
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  const { material } = mesh;
  const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.bookFeet.value, library.field);
  assert.match(shader.fragmentShader, /libraryAccess\(libraryPos/);
  if (material.map) {
    assert.match(shader.fragmentShader, /bookContact\(libraryPos\)/);
    material.map.image = { width: 1, height: 1, data: new Uint8Array(4) };
  }
}

globalThis.GPUBufferUsage = { STORAGE: 1, VERTEX: 2, INDEX: 4, COPY_DST: 8 };
globalThis.GPUTextureUsage = { TEXTURE_BINDING: 1, RENDER_ATTACHMENT: 2, COPY_DST: 4 };
const uploads = [];
const device = {
  createTexture: (spec) => ({ createView: () => spec }),
  createSampler: () => ({}),
  createBuffer: () => ({}),
  createShaderModule() {},
  createBindGroup: ({ entries }) => entries.map(({ resource }) => resource),
  queue: {
    writeTexture(_, image) { uploads.push(image); },
    writeBuffer(buffer, offset, array) { buffer.words = array; },
  },
};
const native = materialList(device, {}, {});
const { solid, casters } = native.list(scene, new THREE.PerspectiveCamera());
assert.equal(solid.length, 7);
assert.equal(uploads.filter((image) => image === library.field.image.data).length, 1, 'one shared field');
for (const item of solid) {
  assert.ok(casters.includes(item));
  assert.ok(item.variant.bits & LIBRARY);
  const atlas = item.group[8];
  assert.deepEqual(atlas.size, [width, 6 * (floorRows + elevationRows)]);
  assert.equal(atlas.mipLevelCount, 1);
  assert.equal(atlas.format, 'rgba8unorm');
  const index = item.first * 80 + 72;
  const encoded = native.buffers[0].words.slice(index, index + 4);
  const isBoard = item.variant.bits & 128 ? 0 : 1;
  assert.deepEqual(encoded, Float32Array.from([BOOKCASE.x, BOOKCASE.z, isBoard, 1]));
}
console.log('PASS shared shelf contacts, recessed bindings, back-panel shading and caster coverage');
