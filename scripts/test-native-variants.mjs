// node scripts/test-native-variants.mjs
// Guard the two properties that keep the WebGPU room fast: materials are
// addressed by index, and each opaque material gets a pipeline of its own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { opaqueVariant, variantPipelines, variantWGSL, ORM, TEA_CONTACT, FINISH_MASK } from '../site/experimental/src/v2/nativeVariants.js';

const source = name => readFileSync(new URL(`../site/experimental/src/v2/${name}.js`, import.meta.url), 'utf8');

// A by-value Material is 320 bytes. Passing one into a call or keeping a
// local copy spills registers, which cost more than the shading itself.
const shaders = ['nativeSurface', 'nativeFinish', 'nativeArchitecture', 'nativeShadow', 'nativeOptics', 'nativeWater', 'nativeParticles',
  'nativeSky', 'nativeStone', 'nativeGlazing'];
for (const name of shaders) {
  const code = source(name);
  assert.ok(!/\w\s*:\s*Material\b/.test(code), name + ' passes a material by value');
  // Reading one field through the index is fine. Loading the record is not.
  assert.ok(!/=\s*materials\[(?:[^[\]]|\[[^\]]*\])*\];/.test(code), name + ' copies a material');
}

// Mirror materials must stay on the same shading and cutout path as the
// main eye, including the physical lamp when only the virtual eye moves.
const shaderBody = (file, name) => {
  const code = source(file), start = code.indexOf('fn ' + name + '(');
  assert.ok(start >= 0, name + ' entry is missing');
  return code.slice(start, code.indexOf('\n}', start));
};
const finish = shaderBody('nativeFinish', 'solidFinish');
assert.match(finish, /loop_pile\([^;]+;\s*n\s*=\s*wool\.normal;/, 'Retain the filtered carpet normal for lighting');
const capture = shaderBody('nativeGlazing', 'mirrorCapture');
assert.match(capture, /solidFinish\(/, 'Reflected materials must use the room finish');
assert.match(shaderBody('nativeOptics', 'optics_ring'), /ringHit\(/);
assert.match(shaderBody('nativeWater', 'water_light'), /ringHit\(/);
const emitter = shaderBody('nativeOptics', 'ringHit');
assert.match(emitter, /frame\.ring\.xyz/);
assert.match(emitter, /frame\.studio\.xyz/);
assert.doesNotMatch(emitter, /frame\.(?:eye|view|vp)\b/, 'The emitter must not follow a reflected camera');

const flags = 1 + 2 + 4 + 131072 + (1 << 20) + (1 << 21) + ORM + TEA_CONTACT;
assert.equal(Math.fround(flags), flags, 'The generic material buffer must preserve low bits');
assert.ok(variantWGSL.includes(`VARIANT&${FINISH_MASK}u`));
const describe = (kind = 0, stone = 0) => ({ kind, params: [flags], stone });
const material = (options, userData = {}) => Object.assign(new THREE.MeshStandardMaterial(options), { userData });
const plain = opaqueVariant(describe(), material());
assert.deepEqual(plain, { bits: flags, cull: 'back', cutout: false });
assert.equal(opaqueVariant(describe(), material({ side: THREE.DoubleSide })).cull, 'none');
assert.equal(opaqueVariant(describe(), material({ alphaTest: 0.3 })).cutout, true, 'cutouts stay out of the depth pre-pass');

// Everything blended, inside out or drawn by its own shader keeps the
// generic pipelines.
assert.equal(opaqueVariant(describe(), material({ side: THREE.BackSide })), null);
assert.equal(opaqueVariant(describe(), material({ transparent: true })), null);
assert.equal(opaqueVariant(describe(2), material()), null);

const words = new Set([
  plain.bits,
  opaqueVariant(describe(0, 2), material()).bits,
  opaqueVariant(describe(1), material()).bits,
  opaqueVariant(describe(), material({}, { rosewood: true })).bits,
  opaqueVariant(describe(), material({}, { mahogany: true })).bits,
  opaqueVariant(describe(), material({}, { slabWear: {} })).bits,
  opaqueVariant(describe(), material({ alphaTest: 0.3 })).bits,
]);
assert.equal(words.size, 7, 'every finish selects a distinct variant');
for (const bits of words) {
  assert.equal(bits & FINISH_MASK, flags, 'flags survive in the low bits');
  assert.ok(bits > 0 && bits < 0xffffffff, 'never mistaken for the generic word');
  const feature = bits & ~FINISH_MASK;
  if (feature) assert.ok(variantWGSL.includes(`${feature}u)`), 'the shader tests the same bit');
}

// The generic pipeline covers a variant until it compiles, and for good
// when the driver rejects it.
const generic = { back: 'generic back', none: 'generic none' };
let compiled = 0;
const pick = variantPipelines(async (bits, cull) => {
  compiled++;
  if (bits === 2) throw new Error('rejected');
  return `variant ${bits} ${cull}`;
}, generic);
assert.equal(pick({ bits: 1, cull: 'back' }), 'generic back');
assert.equal(pick({ bits: 1, cull: 'back' }), 'generic back');
assert.equal(compiled, 1, 'compiled once');
const warn = console.warn;
console.warn = () => {};
assert.equal(pick({ bits: 2, cull: 'none' }), 'generic none');
await new Promise(resolve => setTimeout(resolve, 0));
console.warn = warn;
assert.equal(pick({ bits: 1, cull: 'back' }), 'variant 1 back');
assert.equal(pick({ bits: 2, cull: 'none' }), 'generic none');
assert.equal(compiled, 2);
console.log('Native material variants passed');
