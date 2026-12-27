// Verify the shipped lighting data against the packed stream, without Spark or a GPU.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { sunBracket, transportData, WIDTH } from '../site/experimental/src/v2/splatData.js';

const root = new URL('../site/experimental/assets/v17_splats/', import.meta.url);
const raw = gunzipSync(await readFile(new URL('domoto.spz', root)));
const bytes = await readFile(new URL('domoto-light.bin', root));
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
assert.equal(raw.subarray(0, 4).toString(), 'NGSP');
assert.equal(raw.readUInt32LE(4), 3);
const count = raw.readUInt32LE(8);
assert(count > 0 && count <= 85000);
const scale = 2 ** -raw[13];
function getSplat(index) {
  const pos = (offset) => raw.readIntLE(16 + 9 * index + offset, 3) * scale;
  return { center: { x: pos(0), y: pos(3), z: pos(6) } };
}
const packed = { numSplats: count, getSplat };
const data = transportData(buffer, packed);
assert.equal(data.length % (WIDTH * 4), 0);
assert.equal(data.length, Math.ceil((count * 2) / WIDTH) * WIDTH * 4);
assert.deepEqual(data.subarray(0, 8 * count), new Uint8Array(buffer, 56));
assert.throws(() => transportData(buffer.slice(0, 4), packed), /Truncated/);
assert.throws(() => transportData(buffer.slice(0, -8), packed), /Incompatible/);
assert.throws(() => transportData(buffer, { ...packed, numSplats: count - 1 }), /Incompatible/);
assert.throws(
  () => transportData(buffer, { ...packed, getSplat: (i) => getSplat(count - i - 1) }),
  /order/
);

const hours = [1, 6.5, 7.75, 9, 10, 11, 12, 13, 15.25, 17.5, 21];
assert.deepEqual(hours.map(sunBracket), [0, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4]);
// Detect a missing directional channel, unlit model or constant material.
let directional = 0,
  leaf = 0;
const exposed = new Uint32Array(6);
for (let i = 0; i < count * 8; i += 8) {
  if (data[i + 2] >> 4) leaf++;
  const bits = data[i + 4] | (data[i + 5] << 8) | (data[i + 6] << 16);
  for (let j = 0; j < 6; j++) if (((bits >> (4 * j)) & 15) > 7) exposed[j]++;
  if ((bits & 15) !== ((bits >> 16) & 15)) directional++;
}
assert(leaf > count * 0.1 && leaf < count * 0.96);
assert(directional > count * 0.08);
assert(exposed.every((n) => n > count * 0.02 && n < count * 0.95));
console.log(
  'Verified',
  count,
  'Gaussians,',
  directional,
  'with changed low-angle visibility, direct samples',
  ...exposed
);
