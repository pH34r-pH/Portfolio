// node scripts/test-sanctuary-lighting.mjs
// Track A regressions: GLSL ES 3.00 validity of every lighting snippet,
// shared geometry between bakes and renderer, the single-normalization
// lighting equation, distance-scaled penumbrae, the hallway area source,
// directional sun bounce, emitter coherence, tactile hook chaining, office
// air and the shipped asset budget.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import sharp from 'sharp';
import * as THREE from 'three';
import * as spec from '../site/experimental/src/v2/roomGeometrySpec.js';
import { exposureGLSL, preExposure, sourceBalance, PHOTOMETRY, RESIDUAL_AO_STRENGTH } from '../site/experimental/src/v2/sourceBalance.js';
import { attachRoomSources, normalVariance, sunAperture } from '../site/experimental/src/v2/roomSources.js';
import { applyRoomLighting, composeIndirect, roomCompose, ROOM_LIGHTING } from '../site/experimental/src/v2/roomLighting.js';
import { composeAtlas, createIndirectLight, islandSize, sunBounceRatio, RATIO_RANGE } from '../site/experimental/src/v2/indirectLight.js';
import { probeGrid, PROBE_GRIDS } from '../site/experimental/src/v2/propLighting.js';
import * as builder from '../site/experimental/src/v2/roomBuilder.js';
import { AIR, createRoomAir, henyeyGreenstein } from '../site/experimental/src/v2/roomAir.js';
import { surfaces, wettingGLSL } from '../site/experimental/src/v2/shinjukuSurfaces.js';
import { visibilityBoxes, islandPoint } from './bake-room-sources.mjs';

const root = new URL('../', import.meta.url);
const asset = (name) => new URL('site/experimental/assets/v4/' + name, root);
let checks = 0;
const ok = (condition, message) => {
  assert.ok(condition, message);
  checks++;
};

// ---------------------------------------------------------------------------
// 1. GLSL ES 3.00 audit
// ---------------------------------------------------------------------------
// Reserved for future use in GLSL ES 3.00 (section 3.8): any use is an error.
// `attribute` and `varying` are macros Three defines for WebGL2 (in/out).
const RESERVED = `coherent volatile restrict readonly writeonly resource atomic_uint
  noperspective patch sample subroutine common partition active asm class union enum typedef template
  this goto inline noinline public static extern external interface long short double half fixed
  unsigned superp input output hvec2 hvec3 hvec4 dvec2 dvec3 dvec4 fvec2 fvec3 fvec4 sampler3DRect
  filter image1D image2D image3D imageCube iimage1D iimage2D iimage3D iimageCube uimage1D uimage2D
  uimage3D uimageCube image1DArray image2DArray iimage1DArray iimage2DArray uimage1DArray uimage2DArray
  imageBuffer iimageBuffer uimageBuffer sampler1D sampler1DShadow sampler1DArray sampler1DArrayShadow
  isampler1D isampler1DArray usampler1D usampler1DArray sampler2DRect sampler2DRectShadow isampler2DRect
  usampler2DRect samplerBuffer isamplerBuffer usamplerBuffer sampler2DMS isampler2DMS usampler2DMS
  sampler2DMSArray isampler2DMSArray usampler2DMSArray sizeof cast namespace using`.split(/\s+/);
// Keywords and built-in functions that must not be redeclared as names.
const KEYWORDS = `const uniform layout centroid flat smooth break continue do for while switch case default
  if else in out inout float int void bool true false invariant discard return mat2 mat3 mat4 mat2x2
  mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 vec2 vec3 vec4 ivec2 ivec3 ivec4 bvec2 bvec3
  bvec4 uint uvec2 uvec3 uvec4 lowp mediump highp precision sampler2D sampler3D samplerCube struct
  sampler2DShadow samplerCubeShadow sampler2DArray sampler2DArrayShadow isampler2D isampler3D
  isamplerCube isampler2DArray usampler2D usampler3D usamplerCube usampler2DArray`.split(/\s+/);
const BUILTINS = `radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log
  exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod modf min max clamp mix
  step smoothstep isnan isinf floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat packSnorm2x16
  unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16 unpackHalf2x16 length distance dot cross
  normalize faceforward reflect refract matrixCompMult outerProduct transpose determinant inverse
  lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not textureSize texture
  textureProj textureLod textureOffset texelFetch texelFetchOffset textureProjOffset textureLodOffset
  textureProjLod textureProjLodOffset textureGrad textureGradOffset textureProjGrad textureProjGradOffset
  dFdx dFdy fwidth texture2D textureCube`.split(/\s+/);
const TYPE = '(?:float|int|uint|bool|vec[234]|ivec[234]|uvec[234]|bvec[234]|mat[234](?:x[234])?)';

function strip(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}
// Split at commas outside brackets.
function topLevel(text) {
  const parts = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}
const QUALIFIER = /^(?:(?:const|uniform|in|out|inout|flat|smooth|centroid|highp|mediump|lowp|attribute|varying|precision)\s+)*/;
// Names introduced by variable declarations and function parameters.
function declaredNames(code) {
  const names = [];
  const lead = new RegExp(`^${TYPE}\s+([A-Za-z_]\w*)`);
  const body = code.replace(/^\s*#.*$/gm, ' ');
  // Parameters: TYPE name ( params ) {
  const fn = new RegExp(`\b(?:${TYPE}|void)\s+[A-Za-z_]\w*\s*\(([^()]*)\)\s*\{`, 'g');
  for (const [, params] of body.matchAll(fn)) {
    for (const p of topLevel(params)) {
      const m = p.trim().replace(QUALIFIER, '').match(lead);
      if (m) names.push(m[1]);
    }
  }
  // Statements: split at ; { } and inspect declarations.
  for (let statement of body.split(/[;{}]/)) {
    statement = statement.trim().replace(QUALIFIER, '');
    // for ( TYPE name = ...
    statement = statement.replace(/^for\s*\(\s*/, '');
    const m = statement.match(new RegExp(`^${TYPE}\s+([A-Za-z_]\w*)\s*(.*)$`, 's'));
    if (!m || m[2].startsWith('(')) continue;
    names.push(m[1]);
    const rest = topLevel(m[2]).slice(1);
    for (const part of rest) {
      const name = part.trim().match(/^([A-Za-z_]\w*)\s*(?:=|\[|$)/);
      if (name) names.push(name[1]);
    }
  }
  return names;
}
function auditGLSL(label, source) {
  // `#include <common>` names a chunk, not an identifier.
  const code = strip(source).replace(/^[ \t]*#include\s*<[^>]*>/gm, ' ');
  const tokens = new Set(code.match(/[A-Za-z_]\w*/g) || []);
  for (const word of RESERVED) ok(!tokens.has(word), `${label}: reserved GLSL ES 3.00 identifier "${word}"`);
  for (const token of tokens) {
    ok(!token.includes('__'), `${label}: identifier with "__": ${token}`);
    ok(!token.startsWith('gl_') || /^gl_(Position|PointSize|PointCoord|FragCoord|FragColor|FrontFacing|VertexID|InstanceID|FragDepth)$/.test(token),
      `${label}: reserved gl_ prefix ${token}`);
  }
  for (const name of declaredNames(code)) {
    ok(!KEYWORDS.includes(name), `${label}: keyword "${name}" used as an identifier`);
    ok(!BUILTINS.includes(name), `${label}: declaration "${name}" shadows a built-in function`);
  }
  const depth = { '(': 0, '{': 0, '[': 0 };
  for (const c of code.replace(/^\s*#.*$/gm, '')) {
    if (c in depth) depth[c]++;
    if (c === ')') depth['(']--;
    if (c === '}') depth['{']--;
    if (c === ']') depth['[']--;
    ok(depth['('] >= 0 && depth['{'] >= 0 && depth['['] >= 0, `${label}: unbalanced brackets`);
  }
  ok(Object.values(depth).every((d) => d === 0), `${label}: unbalanced brackets at end`);
  // Reversed edges are undefined behaviour in GLSL ES (edge0 >= edge1).
  for (const [, a, b] of code.matchAll(/smoothstep\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,/g)) {
    ok(Number(a) < Number(b), `${label}: reversed smoothstep(${a}, ${b}, ...)`);
  }
  // Generated literals must be valid floats (never "1e-5." or "NaN").
  ok(!/NaN|Infinity|undefined|\d\.\d*e[+-]?\d+\./.test(code), `${label}: invalid generated literal`);
}
// Every function body is defined once per program. Three's own chunks
// define some functions in both arms of an #if, so they are skipped.
const threeFunctions = new Set();
function auditProgram(label, source) {
  const code = strip(source);
  const seen = new Map();
  const definition = new RegExp(`(?:^|[;}\\s])(?:${TYPE}|void)\\s+([A-Za-z_]\\w*)\\s*\\(([^)]*)\\)\\s*\\{`, 'g');
  for (const [, name, params] of code.matchAll(definition)) {
    const signature = name + '(' + params.replace(/\s+/g, ' ').replace(/\b(in|out|inout|highp|mediump|lowp)\s+/g, '').replace(/\s*\w+\s*(,|$)/g, '$1') + ')';
    if (threeFunctions.has(name)) continue;
    ok(!seen.has(signature), `${label}: duplicate function ${signature}`);
    seen.set(signature, true);
  }
}

const snippets = {
  'roomGeometrySpec.sunSampleGLSL': spec.sunSampleGLSL,
  'roomGeometrySpec.windowSunGLSL': spec.windowSunGLSL(),
  'roomGeometrySpec.majorShadowGLSL': spec.majorShadowGLSL(),
  'roomGeometrySpec.hallAreaGLSL': spec.hallAreaGLSL(),
  'sourceBalance.exposureGLSL': exposureGLSL,
  'roomSources.sunAperture': sunAperture,
  'roomSources.normalVariance': normalVariance,
  'roomLighting.roomCompose': roomCompose,
  'roomBuilder.walnut': builder.walnutTactile,
  'roomBuilder.stone': builder.stoneTactile,
  'roomBuilder.carpet': builder.carpetTactile,
  'roomBuilder.cloth': builder.clothTactile,
  'roomBuilder.metal': builder.metalTactile,
  'roomBuilder.paper': builder.paperTactile,
  'shinjukuSurfaces.wettingGLSL': wettingGLSL,
  'shinjukuSurfaces.surfaces': surfaces,
};
for (const [label, source] of Object.entries(snippets)) auditGLSL(label, source);
// The reported compiler failure: `half` in roomPenumbra's parameter list.
ok(!/\bhalf\b/.test(strip(spec.majorShadowGLSL())), 'majorShadowGLSL must not use `half`');
ok(/vec3 halfSize/.test(spec.majorShadowGLSL()), 'roomPenumbra takes halfSize');

// Compile every hook against Three's real chunks and audit whole programs.
function compileShader(material, lib = THREE.ShaderLib.physical) {
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  material.onBeforeCompile(shader, {});
  // Resolve the includes, as WebGLProgram does, before auditing names.
  const resolve = (s) => s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => resolve(THREE.ShaderChunk[name] ?? ''));
  return { ...shader, resolvedFragment: resolve(shader.fragmentShader), resolvedVertex: resolve(shader.vertexShader) };
}

{
  const resolve = (src) => src.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => resolve(THREE.ShaderChunk[name] ?? ''));
  const plain = strip(resolve(THREE.ShaderLib.physical.fragmentShader) + resolve(THREE.ShaderLib.physical.vertexShader));
  for (const [, name] of plain.matchAll(/\b[A-Za-z_]\w*\s+([A-Za-z_]\w*)\s*\([^()]*\)\s*\{/g)) threeFunctions.add(name);
}
const room = new THREE.Group();
const planeMesh = (h) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.66, h), new THREE.MeshPhysicalMaterial({ normalMap: new THREE.Texture() }));
  room.add(m);
  return m;
};
const floor = planeMesh(3.66), leftWall = planeMesh(2.95), rearWall = planeMesh(2.95), ceiling = planeMesh(3.66);
const prop = new THREE.MeshStandardMaterial({ metalness: 0.9 });
// Props get probes (roomBuilder: indirect.attachProp(group)), planes never do.
const props = new THREE.Group();
props.add(new THREE.Mesh(new THREE.BoxGeometry(), prop));
room.add(props);
const original = globalThis.fetch;
let indirect;
try {
  globalThis.fetch = async (url) => new Response(readFileSync(url));
  indirect = applyRoomLighting({ floor, leftWall, rearWall, ceiling });
  indirect.attachProp(props);
  await setImmediate();
  await setImmediate();
} finally {
  globalThis.fetch = original;
}
attachRoomSources(room, [floor, leftWall, rearWall], { load: () => new THREE.Texture() });

const programs = {
  floor: compileShader(floor.material),
  leftWall: compileShader(leftWall.material),
  rearWall: compileShader(rearWall.material),
  ceiling: compileShader(ceiling.material),
  prop: compileShader(prop),
};
// Three unrolls `#pragma unroll_loop_start` loops by pasting the body once
// per light WITHOUT braces (WebGLProgram unrollLoops), so a declaration at
// the top level of a light-loop body is redeclared when there are two
// directional lights (sun + lightning) or several spot lights. Emulate the
// rig of main.js and check every scope for redeclarations of our names.
const RIG = { NUM_DIR_LIGHTS: 2, NUM_SPOT_LIGHTS: 3, NUM_POINT_LIGHTS: 3, NUM_RECT_AREA_LIGHTS: 0, NUM_HEMI_LIGHTS: 1,
  NUM_DIR_LIGHT_SHADOWS: 1, NUM_SPOT_LIGHT_SHADOWS: 2, NUM_POINT_LIGHT_SHADOWS: 0, NUM_SPOT_LIGHT_MAPS: 0,
  NUM_SPOT_LIGHT_COORDS: 2, NUM_LIGHT_PROBES: 0, NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS: 0, NUM_CLIPPING_PLANES: 0, UNION_CLIPPING_PLANES: 0 };
function unrollLike3(source) {
  let s = source;
  for (const [k, v] of Object.entries(RIG)) s = s.replaceAll(k, String(v));
  return s.replace(/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
    (_, start, end, body) => {
      let out = '';
      for (let i = Number(start); i < Number(end); i++) out += body.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, String(i));
      return out;
    });
}
// Keep only the first arm of every #if/#ifdef/#ifndef chain, so mutually
// exclusive declarations (#if ... #else ...) are not counted twice.
function firstArms(code) {
  const out = [];
  const stack = [];
  for (const line of code.split('\n')) {
    const t = line.trim();
    if (/^#\s*if/.test(t)) stack.push(true);
    else if (/^#\s*(else|elif)/.test(t)) stack[stack.length - 1] = false;
    else if (/^#\s*endif/.test(t)) stack.pop();
    else if (stack.every(Boolean)) out.push(line);
  }
  return out.join('\n');
}
function scopeNames(source) {
  // Declarations per brace scope, ignoring function prototypes.
  const code = firstArms(source);
  const duplicates = [];
  const stack = [new Set()];
  const decl = new RegExp(`^${TYPE}\\s+([A-Za-z_]\\w*)\\s*(.*)$`, 's');
  let statement = '';
  const flush = () => {
    const text = statement.trim().replace(QUALIFIER, '').replace(/^for\s*\(\s*/, '');
    statement = '';
    const m = text.match(decl);
    if (!m || m[2].startsWith('(')) return;
    const names = [m[1], ...topLevel(m[2]).slice(1).map((p) => (p.trim().match(/^([A-Za-z_]\w*)/) || [])[1]).filter(Boolean)];
    for (const n of names) {
      if (stack.at(-1).has(n)) duplicates.push(n);
      stack.at(-1).add(n);
    }
  };
  for (const c of code.replace(/^\s*#.*$/gm, ' ')) {
    if (c === ';') flush();
    else if (c === '{') { flush(); stack.push(new Set()); }
    else if (c === '}') { flush(); stack.pop(); }
    else statement += c;
  }
  return duplicates;
}
const resolveChunks = (s) => s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name) => resolveChunks(THREE.ShaderChunk[name] ?? ''));
const threeDuplicates = new Set(scopeNames(strip(unrollLike3(resolveChunks(THREE.ShaderLib.physical.fragmentShader)))));
for (const [label, { fragmentShader, resolvedFragment }] of Object.entries(programs)) {
  const added = fragmentShader.replace(THREE.ShaderLib.physical.fragmentShader, '');
  auditGLSL('compiled ' + label, added);
  auditProgram('compiled ' + label, resolvedFragment);
  ok(!/\bhalf\b/.test(strip(resolvedFragment)), `${label}: no \`half\` anywhere in the program`);
  const ours = scopeNames(strip(unrollLike3(resolvedFragment))).filter((n) => !threeDuplicates.has(n));
  ok(ours.length === 0, `${label}: redeclared after Three's loop unrolling: ${[...new Set(ours)].join(', ')}`);
}
{
  // The guard must catch the original unscoped directional-light block.
  const bad = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n vec3 roomSunOpen = directLight.color;');
  ok(scopeNames(strip(unrollLike3(bad))).includes('roomSunOpen'), 'unroll guard detects loop-body redeclarations');
}

// ---------------------------------------------------------------------------
// 2. Hook structure: ordering, keys and the single composition
// ---------------------------------------------------------------------------
for (const label of ['floor', 'leftWall', 'rearWall']) {
  const f = programs[label].fragmentShader;
  const sky = f.indexOf('#define ROOM_WINDOW_TERM');
  const compose = f.indexOf('roomExplicit += ');
  const baked = f.indexOf('roomBaked = indirectAt(localUv,');
  ok(sky > 0 && baked > sky && compose > baked, `${label}: window, transport and composition in order`);
  // Stationary hall visibility must follow the area-light assignment.
  const hallEnd = f.indexOf('// room-hall-end');
  // (point lights precede spot lights in Three's loop, so look right after the marker).
  const afterHall = f.slice(hallEnd, hallEnd + 400);
  ok(hallEnd > 0 && afterHall.includes('roomSource(spotLight.position,vec3(2.05') && afterHall.includes('directLight.color *= roomLight.r'),
    `${label}: hall visibility applied after the area light`);
  ok(f.includes('hallIrradiance('), `${label}: frosted hall is a rectangular area source`);
  ok(f.includes('majorSunShadow('), `${label}: major blockers have analytic penumbrae`);
  ok(f.includes('indirectAt(localUv, ') && f.includes('roomToSun'), `${label}: directional sun bounce`);
}
ok(!programs.ceiling.fragmentShader.includes('#define ROOM_WINDOW_TERM'),'ceiling has no window aperture term');
ok(programs.ceiling.fragmentShader.includes('roomBaked = indirectAt('), 'ceiling uses the composed transport');
// Albedo multiplies the explicit terms exactly once; contact applies once.
ok(strip(roomCompose).match(/diffuseColor\.rgb/g).length === 1, 'albedo applied once in the composition');
ok(strip(roomCompose).match(/indirectDiffuse \*= fill\.b/g).length === 1, 'contact visibility applied once');
ok(!/BRDF_Lambert/.test(roomCompose), 'stored irradiance/pi never re-normalized');
{
  const base = { environment: [0.2, 0.2, 0.2], albedo: [0.1, 0.1, 0.1], window: [0.4, 0.5, 0.6], baked: [0.3, 0.3, 0.3], fill: [0.2, 0.1, 1], sky: 1 };
  const a = composeIndirect(base);
  const b = composeIndirect({ ...base, environment: [0, 0, 0], albedo: [0.2, 0.2, 0.2] });
  const c = composeIndirect({ ...base, environment: [0, 0, 0] });
  b.forEach((v, k) => ok(Math.abs(v - 2 * c[k]) < 1e-12, 'explicit terms scale linearly with albedo (single normalization)'));
  const half = composeIndirect({ ...base, fill: [0.2, 0.1, 0.5] });
  half.forEach((v, k) => ok(Math.abs(v - 0.5 * a[k]) < 1e-12, 'contact visibility multiplies the sum once'));
  ok(ROOM_LIGHTING.glazingTransmittance > 0.3 && ROOM_LIGHTING.glazingTransmittance < 0.8, 'plausible glazing Tvis');
}
// Program cache keys stay distinct and composed.
ok(new Set(['floor', 'leftWall', 'rearWall'].map((k) => ({ floor, leftWall, rearWall })[k].material.customProgramCacheKey())).size === 3, 'distinct plane keys');
ok(floor.material.customProgramCacheKey().includes('-bounce-0') && floor.material.customProgramCacheKey().includes('-room-source-'), 'plane key composes bounce and room-source');

// Tactile hooks chain the prior compile first and extend the key.
{
  const material = new THREE.MeshPhysicalMaterial();
  const order = [];
  material.onBeforeCompile = (shader) => {
    order.push('prior');
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n// prior');
  };
  material.customProgramCacheKey = () => 'prior-key';
  builder.addTactile(material, 'walnut', builder.walnutTactile);
  builder.addTactile(material, 'walnut', builder.walnutTactile);
  ok(material.customProgramCacheKey() === 'prior-key-tactile-walnut', 'tactile key extends the prior key once');
  const compiled = compileShader(material);
  ok(compiled.fragmentShader.includes('// prior') && compiled.fragmentShader.includes('boardOil'), 'prior hook runs before the tactile body');
  auditProgram('tactile walnut', compiled.resolvedFragment);
  auditGLSL('tactile walnut program', compiled.fragmentShader.replace(THREE.ShaderLib.physical.fragmentShader, ''));
  for (const name of ['stone', 'carpet', 'cloth', 'metal', 'paper']) {
    const m = new THREE.MeshPhysicalMaterial();
    builder.addTactile(m, name, builder[name + 'Tactile']);
    const program = compileShader(m);
    auditProgram('tactile ' + name, program.resolvedFragment);
    ok(program.fragmentShader.indexOf('tactileP') > program.fragmentShader.indexOf('#include <metalnessmap_fragment>'), `${name}: after metalness`);
    ok(program.fragmentShader.indexOf('tactileP') < program.fragmentShader.indexOf('#include <lights_physical_fragment>'), `${name}: before lighting`);
  }
}

// ---------------------------------------------------------------------------
// 3. Photometry and exposure coherence
// ---------------------------------------------------------------------------
for (const [day, dusk, cloud] of [[1, 0, 0], [1, 0, 0.8], [0.5, 0.6, 0.2], [0, 0, 0], [0, 1, 1]]) {
  const lights = sourceBalance(day, dusk, cloud);
  for (const [key, value] of Object.entries(lights)) ok(Number.isFinite(value) && value >= 0 || key === 'ev', `finite ${key}`);
  ok(Math.abs(lights.exposure - preExposure(day, dusk, cloud)) < 1e-15, 'one exposure for every source');
  ok(Math.abs(lights.lamp / lights.hall - PHOTOMETRY.lamp / PHOTOMETRY.hall) < 1e-12, 'emitter ratios independent of exposure');
  ok(lights.residualAoStrength === RESIDUAL_AO_STRENGTH && RESIDUAL_AO_STRENGTH > 0 && RESIDUAL_AO_STRENGTH < 1, 'residual AO metadata');
}
ok(Math.abs(sourceBalance(1, 0, 0).exterior - 1) < 1e-12, 'clear noon anchors the exterior plate');
ok(sourceBalance(1, 0, 0.8).exterior > 1, 'overcast exterior rises with the shared exposure');
ok(indirect.residualAoStrength === RESIDUAL_AO_STRENGTH, 'indirect exposes residual AO strength');

// ---------------------------------------------------------------------------
// 4. Geometry: bakes and renderer share the static blockers (<= 5 mm)
// ---------------------------------------------------------------------------
{
  const boxes = visibilityBoxes();
  for (const b of spec.BLOCKERS.filter((x) => x.visibility && x.id !== 'garden-bed' && x.id !== 'redwood-crown')) {
    const match = boxes.find((q) => Math.hypot(...q.centre.map((v, k) => v - b.centre[k])) < 0.03 && Math.abs(q.yaw - b.yaw) < 1e-6);
    ok(match, `visibility bake contains ${b.id}`);
    match.centre.forEach((v, k) => ok(Math.abs(v - b.centre[k]) <= 0.005, `${b.id} centre within 5 mm`));
    match.size.forEach((v, k) => ok(Math.abs(v - b.size[k]) <= 0.005, `${b.id} size within 5 mm`));
  }
  // Renderer constants come from the spec; the old bake errors are gone.
  ok(Math.abs(spec.STAND.topY - 0.26) < 1e-9 && Math.abs(spec.BOOKCASE.height - 2.48) < 1e-9, 'rendered stand and bookcase');
  const source = readFileSync(new URL('site/experimental/src/v2/roomBuilder.js', root), 'utf8');
  ok(/STAND\.topY/.test(source) && /BOOKCASE\.height/.test(source), 'roomBuilder reads the shared spec');
  const python = readFileSync(new URL('scripts/bake_sanctuary_light.py', root), 'utf8');
  ok(python.includes("INPUTS['blockers']") && !python.includes('(-1.32, .37, -.78)'), 'Cycles bake reads the spec blockers');
  const inputs = spec.bakeInputs();
  const stand = inputs.blockers.find((b) => b.id === 'stand-top');
  ok(Math.abs(stand.centre[1] - 0.26) < 1e-9, 'Cycles stand top at the rendered height');
  ok(JSON.parse(JSON.stringify(inputs)).blockers.length === inputs.blockers.length, 'bake inputs are JSON');
}

// ---------------------------------------------------------------------------
// 5. Penumbra widens with blocker distance (solar half-angle x distance)
// ---------------------------------------------------------------------------
{
  const toSun = spec.solarDirection(13);
  const desk = spec.BLOCKERS.find((b) => b.id === 'desk-top');
  function penumbra(y) {
    // March across the shadow edge of the desk's front lip along z.
    // The first (front lip) edge only: 90% -> 10% visibility.
    let lo = null, hi = null;
    for (let z = -1.6; z <= 0.4 && hi === null; z += 0.00005) {
      const [v] = spec.boxPenumbra([0.2, y, z], toSun, desk);
      if (lo === null && v < 0.9) lo = z;
      if (lo !== null && v < 0.1) hi = z;
    }
    return lo === null || hi === null ? 0 : hi - lo;
  }
  const near = penumbra(0.3), far = penumbra(0.0);
  ok(near > 0 && far > near * 2, `penumbra widens with distance (${near.toFixed(4)} -> ${far.toFixed(4)} m)`);
  // 10-90% width of a smoothstep over +-w is ~0.8w, w = 0.00465 * distance.
  const distance = (0.396 - 0.024) / toSun[1];
  const expected = 2 * 0.00465 * distance * 0.8 / Math.hypot(toSun[0], toSun[2]) * Math.hypot(toSun[0], toSun[2]);
  ok(far > 0.3 * expected && far < 4 * expected, `penumbra scale (${far.toFixed(4)} vs ~${expected.toFixed(4)})`);
  ok(spec.windowSun([0, 0, -1.5], toSun) > 0.99, 'sun through the centre light');
  ok(spec.windowSun([0, 0, -1.5], [0, 0.2, 0.98]) === 0, 'no sun from behind the window');
}

// ---------------------------------------------------------------------------
// 6. Window spill falls with projected solid angle and occlusion
// ---------------------------------------------------------------------------
{
  const { data } = await sharp(readFileSync(asset('room-sources.webp'))).raw().toBuffer({ resolveWithObject: true });
  const sky = (x, z) => {
    const i = Math.floor((x / 3.66 + 0.5) * 256), j = Math.floor((z / 3.66 + 0.5) * 256);
    return data[3 * 256 * 256 * 3 + 3 * (256 * j + i)];
  };
  const band = (z) => {
    let sum = 0;
    for (let x = -1.7; x <= 1.7; x += 0.05) sum += sky(x, z);
    return sum;
  };
  // Unoccluded projected solid angle of the glazing seen from the floor:
  // F = (form factor vector . n) / pi. The bake stores the visible part.
  const glazing = [
    [-1.697, 0.09, -1.83], [-1.697, 2.83, -1.83], [1.697, 2.83, -1.83], [1.697, 0.09, -1.83],
  ];
  const unoccluded = (x, z) => spec.rectangleFormFactor([x, 0.001, z], glazing)[1] / Math.PI;
  let previous = Infinity;
  for (const z of [-1.6, -1.2, -0.6, 0, 0.6, 1.2, 1.7]) {
    const F = Math.abs(unoccluded(0, z));
    ok(F < previous, `projected solid angle declines with depth (${F.toFixed(4)})`);
    previous = F;
  }
  let over = 0, total = 0;
  for (let x = -1.7; x <= 1.7; x += 0.1) {
    for (let z = -1.7; z <= 1.7; z += 0.1) {
      total++;
      if (sky(x, z) / 255 > Math.abs(unoccluded(x, z)) * 1.1 + 3 / 255) over++;
    }
  }
  ok(over / total < 0.02, `stored window spill never exceeds the unoccluded solid angle (${over}/${total})`);
  // Away from furniture the spill follows the solid angle; behind it, occlusion.
  ok(band(-1.7) > band(-1.2) && band(-1.2) > band(1.0) && band(1.0) >= band(1.7) * 0.95, 'window spill declines with depth');
  ok(sky(0, -0.58) < sky(0, -1.3), 'desk occludes the window');
  ok(band(-0.1) < band(0.5) * 1.5 && band(-0.1) < band(-1.2) * 0.3, 'desk and zabuton shade the floor behind them');
}

// ---------------------------------------------------------------------------
// 7. Hallway rectangular area source
// ---------------------------------------------------------------------------
{
  const area = spec.HALL.width * (spec.HALL.top - spec.HALL.bottom);
  ok(Math.abs(spec.hallRadiance(146) * area - 146) < 1e-9, 'pane radiance x area = hall intensity');
  const centre = [spec.HALL.x - 0.01, (spec.HALL.bottom + spec.HALL.top) / 2, spec.HALL.z];
  const near = [...spec.rectangleFormFactor(centre, spec.hallCorners(false)), 0];
  const F = spec.rectangleFormFactor(centre, spec.hallCorners(false)).map((v, k) => v + spec.rectangleFormFactor(centre, spec.hallCorners(true))[k]);
  ok(F[0] > 2.6 && F[0] < Math.PI + 1e-9, `near the pane E approaches pi L (${F[0].toFixed(3)})`);
  ok(near.length === 4, 'form factor is a vector');
  const d = 3.2;
  const far = [spec.HALL.x - d, centre[1], spec.HALL.z];
  const Ff = [0, 1].map((u) => spec.rectangleFormFactor(far, spec.hallCorners(Boolean(u)))).reduce((a, b) => a.map((v, k) => v + b[k]));
  ok(Math.abs((Ff[0] * d * d) / area - 1) < 0.15, `far field ~ A/d^2 (${((Ff[0] * d * d) / area).toFixed(3)})`);
  ok(Math.abs(Ff[1]) < 1e-6 && Math.abs(Ff[2]) < 1e-6, 'symmetric receiver sees a normal irradiance vector');
}

// ---------------------------------------------------------------------------
// 8. Receiver islands and the directional sun bounce
// ---------------------------------------------------------------------------
{
  const transport = new Uint8Array(readFileSync(asset('indirect.rgba')));
  const size = islandSize(transport.byteLength);
  ok(size === 80 || size === 128, 'transport island size');
  const sun = new Uint8Array(readFileSync(asset('indirect-sun.rgba')));
  ok(islandSize(sun.byteLength) > 0, 'sun bounce atlas size');
  const { bytes, sun: directional } = composeAtlas(transport, sun);
  ok(directional && bytes.length === transport.length * 2, 'transport and sun share one texture');
  const resampled = composeAtlas(transport, new Uint8Array(5 * 40 * 40 * 4).fill(64));
  ok(resampled.bytes[transport.length + 4 * 100] === 64, 'sun atlas resampled to the transport size');
  const texels = size * size;
  for (let row = 0; row < 5; row++) {
    for (let channel = 0; channel < 4; channel++) {
      let total = 0;
      for (let k = 0; k < texels; k++) total += transport[(row * texels + k) * 4 + channel];
      ok(Number.isFinite(total) && total > 0, `island ${row} light ${channel} finite and nonzero`);
    }
    // At the Cycles hour the interpolated ratio stays close to one.
    const sunSize = islandSize(sun.byteLength);
    let mean = 0, nonzero = 0;
    for (let k = 0; k < sunSize * sunSize; k++) {
      const ratios = [0, 1, 2, 3].map((c) => (sun[(row * sunSize * sunSize + k) * 4 + c] / 255) * RATIO_RANGE);
      if (ratios.some((r) => r > 0)) nonzero++;
      mean += sunBounceRatio(spec.solarDirection(13), ratios) / (sunSize * sunSize);
    }
    ok(nonzero > 0.9 * sunSize * sunSize, `sun ratios populated on island ${row}`);
    ok(mean > 0.75 && mean < 1.3, `13:00 ratio near one on island ${row} (${mean.toFixed(3)})`);
  }
  // GLSL weights equal the JS twin.
  const w = spec.sunSampleWeights(spec.solarDirection(9));
  ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-12, 'sun sample weights partition unity');
  ok(Math.abs(sunBounceRatio(spec.solarDirection(9), [1, 2, 3, 4]) - w.reduce((s, x, i) => s + x * (i + 1), 0)) < 1e-9, 'sun ratio twin');
  const [P, N] = islandPoint(4, 0.5, 0.5);
  ok(Math.abs(P[1] - 0.42) < 1e-9 && N[1] === 1, 'desk island geometry');
  ok(indirect.uniforms.sunResolved.value === 1 && indirect.uniforms.transportSize.value === size, 'runtime loaded the sun bounce');
}

// ---------------------------------------------------------------------------
// 9. Probes, emitters, air and asset budget
// ---------------------------------------------------------------------------
ok(probeGrid(statSync(asset('office-irradiance.rgba')).size)?.join() === PROBE_GRIDS[0].join(), 'shipped probe grid recognised');
ok(probeGrid(4 * 24 * 19 * 24 * 4)?.join() === '24,19,24', 'upgraded probe grid recognised');
ok(programs.prop.fragmentShader.includes('uniform vec3 probeCells') && programs.prop.fragmentShader.includes('lookup = p + n'), 'visibility-aware probe lookup');
ok(Math.abs(builder.EMITTER_NIGHT.hallRadiance - spec.hallRadiance(PHOTOMETRY.hall / PHOTOMETRY.meterArtificial)) < 1e-12, 'pane radiance from the hall intensity');
ok(Math.abs(sourceBalance(0, 0, 0).artificial - 1) < 1e-12, 'night emitters at their authored balance');
{
  let integral = 0;
  const n = 4000;
  for (let i = 0; i < n; i++) {
    const mu = -1 + (2 * (i + 0.5)) / n;
    integral += henyeyGreenstein(mu) * 2 * Math.PI * (2 / n);
  }
  ok(Math.abs(integral - 1) < 1e-3, `phase function normalized (${integral.toFixed(5)})`);
  const desktop = createRoomAir({ random: () => 0.37 });
  const mobile = createRoomAir({ mobile: true, random: () => 0.37 });
  ok(desktop.volume.geometry.instanceCount === 16 && mobile.volume.geometry.instanceCount === 8,
    'continuous air with a lighter phone budget');
  ok(desktop.points.geometry.attributes.position.count === AIR.motes, 'mote count');
  desktop.update({ time: 1, lights: sourceBalance(1, 0, 0), toSun: new THREE.Vector3(...spec.solarDirection(13)), camera: new THREE.PerspectiveCamera() });
  ok(desktop.uniforms.uSun.value > 1 && desktop.volume.visible, 'air follows the pre-exposed sun');
  desktop.update({lights:{sun:4,lamp:0},aperture:0});
  ok(!desktop.volume.visible, 'a fully blocked window cannot light the volume');
  for (const [label, material] of [['motes', desktop.points.material], ['layers', desktop.volume.material]]) {
    auditGLSL('roomAir ' + label + ' vertex', material.vertexShader);
    auditGLSL('roomAir ' + label + ' fragment', material.fragmentShader);
    auditProgram('roomAir ' + label, material.vertexShader);
  }
  const dustSource = strip(desktop.points.material.vertexShader);
  ok(dustSource.includes('windowSun(') && dustSource.includes('majorSunShadow('), 'dust uses the real solar aperture');
  ok(!/vec3\(-0?\.62,\s*0?\.72,\s*-0?\.34\)/.test(dustSource), 'dust no longer uses the offset lamp centre');
}
{
  const added = statSync(asset('indirect-sun.rgba')).size;
  ok(added <= 2 * 1024 * 1024, `added lighting assets ${added} bytes <= 2 MiB`);
}

console.log(`PASS Track A lighting: ${checks} checks (GLSL ES 3.00 audit, single normalization, spec geometry <= 5 mm, penumbra scale, hall area source, directional sun bounce, probes, emitters, air, asset budget).`);
