import assert from 'node:assert/strict';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { shelfLayout, atlasSize } from '../site/experimental/src/v2/bookLayout.js';
import { fillBooks } from '../site/experimental/src/v2/bookshelf.js';

const rows = shelfLayout();
const books = rows.flat();
assert.equal(new Set(books.map((b) => b.title + ' ' + b.author)).size, books.length);
assert.ok(new Set(books.map((b) => b.style)).size >= 10);
assert.ok(books.every((b) => b.title && b.author && b.dye && b.trim));
assert.ok(books.some((b) => b.soft) && books.some((b) => b.cloth));

// Trim extents after rotation in the plane of the shelf, measured in mm.
// Strict overlap is forbidden. Touching surfaces are expected in a stack.
const epsilon = 0.001;
function trim(b) {
  const c = Math.cos(b.angle),
    s = Math.sin(b.angle);
  const half = (b.w * c + b.h * s) / 2;
  const rise = (b.w * s + b.h * c) / 2;
  return { left: b.x - half, right: b.x + half, top: b.y + rise, bottom: b.y - rise };
}

function clear(a, b) {
  return (
    a.right <= b.left + epsilon ||
    a.left >= b.right - epsilon ||
    a.top <= b.bottom + epsilon ||
    a.bottom >= b.top - epsilon
  );
}

function checkSupport(b, box, support, index) {
  if (b.angle > 0 && b.angle < Math.PI / 2) {
    assert.ok(box.left - support.right < 0.2 && box.top <= support.top, b.title);
  }
  if (box.bottom > epsilon) assert.ok(Math.abs(support.top - box.bottom) < epsilon, b.title);
  if (index === 1) assert.ok(box.right < -89 || box.left > 89, b.title);
  if (index === 2) assert.ok(box.right < 210 || box.left > 320 || box.top <= 96 + epsilon, b.title);
}

function checkRow(row, index) {
  const packed = [];
  const ink = [];
  const { width, height } = atlasSize(row, index);
  assert.deepEqual(atlasSize(row, index), { width, height });
  for (const b of row) {
    const box = trim(b);
    assert.ok(box.left >= -524 && box.right <= 524 && box.bottom >= -epsilon && box.top < 366, b.title);
    assert.ok(b.lip > 0 && b.d + b.lip < 278, b.title);
    assert.ok(
      packed.every((other) => clear(other, box)),
      b.title
    );
    checkSupport(b, box, packed.at(-1), index);
    packed.push(box);

    const spine = { left: b.left, right: b.right, top: 4, bottom: b.bottom };
    for (const patch of [spine, b.jacket].filter(Boolean)) {
      assert.ok(patch.left >= 4 && patch.top >= 4 && patch.right <= width - 4 && patch.bottom <= height - 4);
      // Canvas Y grows downward, opposite to the physical trim boxes.
      const bounds = { ...patch, bottom: patch.top, top: patch.bottom };
      assert.ok(
        ink.every((other) => clear(other, bounds)),
        b.title
      );
      ink.push(bounds);
    }
  }
}

rows.forEach(checkRow);
const caseGroup = new THREE.Group();
const wood = new THREE.MeshPhysicalMaterial();
const { field } = fillBooks(caseGroup, [0.05, 0.45, 0.85, 1.25, 1.65, 2.05, 2.46], wood);
// Check the vertical intervals behind the shader's visibility test. The
// stack includes all three covers. A leaning book leaves space below it.
function sample(row, x, depth) {
  const { data, width, height } = field.image;
  const i = 4 * (Math.floor(width / 2 + x / 2) + width * (Math.floor(depth / 2) + (row * height) / 6));
  return data.slice(i, i + 4);
}
const stack = sample(2, 260, 60);
assert.equal(stack[1], 0);
assert.ok(Math.abs(stack[2] / 0.6 - 96) < 1);
const leaning = rows[3].find((b) => b.angle > 0);
const tilted = sample(3, leaning.x, 70);
assert.ok(tilted[1] > 0 && tilted[2] > tilted[1]);
assert.ok(sample(1, -520, 100)[3] < sample(1, -110, 15)[3]);
assert.equal(caseGroup.children.length, 6);

// A pan just above a row touches the broad bounding sphere but not the
// books. It must not typeset a single jacket or request a texture upload.
const row = caseGroup.children[0];
caseGroup.updateMatrixWorld();
const pan = new THREE.OrthographicCamera(-.7,.7,.08,-.08,.01,4);
pan.position.set(0,row.position.y+row.geometry.boundingBox.max.y+.12,1);
pan.updateMatrixWorld();
const clip = new THREE.Matrix4().multiplyMatrices(pan.projectionMatrix,pan.matrixWorldInverse);
assert.ok(new THREE.Frustum().setFromProjectionMatrix(clip).intersectsObject(row));
row.onBeforeRender(null,caseGroup,pan);
assert.equal(row.material.map.version,0);
const shared = row.material.bookCover;
assert.equal(shared.image, null, 'Culled shelves must leave the board texture unloaded');
assert.equal(shared.flipY, false, 'Positive V follows the unfolded scan');
const jacket = fileURLToPath(new URL('../site/experimental/assets/v4/simready-binding.webp', import.meta.url));
const {data: board,info} = await sharp(jacket).raw().toBuffer({resolveWithObject:true});
assert.deepEqual([info.width,info.height,info.channels],[512,512,4]);
let mean = 0, min = 255, max = 0;
for(let i=0;i<board.length;i+=4) {
  mean += board[i+2];
  min = Math.min(min, board[i+3]);
  max = Math.max(max, board[i+3]);
}
assert.ok(Math.abs(mean * 4 / board.length - 128)<1, 'Undyed finish must preserve mean ink reflectance');
assert.ok(min>=120 && max>180, 'Retain worn board roughness and remove the original metallic type');

function checkJackets(mesh, books) {
  const { material,geometry } = mesh;
  assert.equal(material.bookCover, shared, 'A single atlas must serve every shelf');
  const shader = {...THREE.ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.bookCover.value, shared);
  const {trim} = geometry.attributes;
  const present = new Set();
  for(let i=0;i<trim.count;i++) present.add(trim.getW(i));
  assert.deepEqual(present, new Set(books.map(b=>b.seed + b.d/512)), 'Preserve every board depth and seed');
}
caseGroup.children.forEach((mesh,i)=>checkJackets(mesh,rows[i]));

// Inspect each volume in its original millimetre frame. The case stays
// proud of the cut edges even when turned flat in the centre stack.
function measureSection(mesh, book) {
  const { binding, trim, color } = mesh.geometry.attributes;
  const pages = [], bands = [];
  for (let i = 0; i < trim.count; i++) {
    if (trim.getW(i) !== book.seed + book.d / 512) continue;
    if (binding.getW(i) === 2) pages.push(i);
    if (binding.getW(i) === 3) bands.push(binding.getY(i));
  }
  const inset = Math.min(...pages.map(i => binding.getY(i)));
  const fore = pages.map(i => binding.getZ(i)).filter(z => z < -book.d * .5);
  assert.ok(Math.min(...fore) > -book.d && inset > 0, book.title);
  const hollow = Math.max(...fore) - Math.min(...fore);
  if (book.soft) {
    assert.equal(bands.length, 0);
    assert.equal(hollow, 0);
  } else {
    assert.ok(hollow > .75 && hollow < 4.3, book.title);
    assert.ok(Math.min(...bands) < inset && Math.max(...bands) > book.h - inset);
    assert.ok(Math.min(...bands) > 0 && Math.max(...bands) < book.h);
  }
  return { inset, tint: color.getZ(pages[0]), hollow };
}

const sections = rows.map((row, index) =>
  row.map(book => measureSection(caseGroup.children[index], book))
);
const horizontal = sections[2].filter((_, i) => rows[2][i].angle > 1);
for (const field of ['inset', 'tint', 'hollow']) {
  assert.equal(new Set(horizontal.map(s => s[field])).size, 3, 'Distinct stack ' + field);
}

let triangles = 0;
for (const { geometry, material } of caseGroup.children) {
  assert.equal(material.map.image, null, 'do not rasterize unseen shelves');
  const { position, normal, uv } = geometry.attributes;
  assert.ok(uv.array.every((v) => v >= 0 && v <= 1));
  assert.ok(geometry.boundingBox.max.y < 0.366 && geometry.boundingBox.min.y >= -1e-6);
  triangles += geometry.index.count / 3;
  for (let j = 0; j < geometry.index.count; j += 3) {
    const ids = geometry.index.array.subarray(j, j + 3);
    const [a, b, c] = Array.from(ids, (i) => new THREE.Vector3().fromBufferAttribute(position, i));
    const face = b.sub(a).cross(c.sub(a));
    const n = new THREE.Vector3().fromBufferAttribute(normal, ids[0]);
    assert.ok(face.dot(n) > 0, 'zero-area or inverted binding triangle');
  }
}
assert.ok(triangles < 25000);
console.log('Bookshelf passed', { editions: books.length, rows: rows.length, triangles });
