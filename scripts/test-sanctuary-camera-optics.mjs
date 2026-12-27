// Node 22+. Track B (optical camera pipeline) invariants, checked without a
// GPU: module wiring and GLSL hygiene, Unfiltered control isolation, exposure
// and white-balance state machines, energy-conserving scatter, charge-space
// noise placement, Live cadence, and micro-motion / displayed-pose picking.
//
//   node scripts/test-sanctuary-camera-optics.mjs          # everything but GPU
//   node scripts/test-sanctuary-camera-optics.mjs --gpu    # also compile every
//                                                          # shader in headless WebGL2
// The GPU section needs the repository's Playwright Chromium and is skipped
// (with a notice) when `--gpu` is not given.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'site/experimental/src');
const V2 = path.join(SRC, 'v2');
const url = (rel) => pathToFileURL(path.join(SRC, rel)).href;

const TRACK_B = [
  'v2/cameraExposure.js',
  'v2/cameraHistogram.js',
  'v2/cameraMicroMotion.js',
  'v2/cameraOptics.js',
  'v2/cameraScatter.js',
  'v2/cameraSensor.js',
  'v2/cameraTone.js',
  'v2/cameraPost.js',
  'v2/cameraTemporal.js',
  'v2/cameraMeter.js',
  'v2/cameraFeed.js',
  'v2/feedLens.js',
  'v2/feedSignal.js',
  'sim/cameraProfiles.js',
];
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

let checks = 0;
const passed = [];
async function section(name, body) {
  try {
    await body();
  } catch (error) {
    console.error(`FAIL  ${name}`);
    throw error;
  }
  checks++;
  passed.push(name);
  console.log(`ok    ${name}`);
}
const near = (actual, expected, tolerance, message) =>
  assert(Math.abs(actual - expected) <= tolerance, `${message ?? 'value'}: ${actual} vs ${expected} (±${tolerance})`);

// Camera feed code reads three DOM nodes for its on-screen display.
globalThis.document ??= { getElementById: () => ({ textContent: '' }) };

const mod = {
  exposure: await import(url('v2/cameraExposure.js')),
  histogram: await import(url('v2/cameraHistogram.js')),
  micro: await import(url('v2/cameraMicroMotion.js')),
  optics: await import(url('v2/cameraOptics.js')),
  scatter: await import(url('v2/cameraScatter.js')),
  sensor: await import(url('v2/cameraSensor.js')),
  tone: await import(url('v2/cameraTone.js')),
  post: await import(url('v2/cameraPost.js')),
  temporal: await import(url('v2/cameraTemporal.js')),
  meter: await import(url('v2/cameraMeter.js')),
  feed: await import(url('v2/cameraFeed.js')),
  lens: await import(url('v2/feedLens.js')),
  signal: await import(url('v2/feedSignal.js')),
  profiles: await import(url('sim/cameraProfiles.js')),
};

// ---------------------------------------------------------------------------
// 1. Module wiring and static hygiene
// ---------------------------------------------------------------------------
function parse(rel) {
  return acorn.parse(read(rel), { ecmaVersion: 'latest', sourceType: 'module' });
}

function exportsOf(rel) {
  const names = new Set();
  for (const node of parse(rel).body) {
    if (node.type === 'ExportDefaultDeclaration') names.add('default');
    if (node.type !== 'ExportNamedDeclaration') continue;
    const d = node.declaration;
    if (d?.type === 'VariableDeclaration') d.declarations.forEach((v) => names.add(v.id.name));
    else if (d?.id) names.add(d.id.name);
    node.specifiers.forEach((s) => names.add(s.exported.name));
  }
  return names;
}

function resolveImport(fromRel, specifier) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), specifier));
}

function checkModuleImports(rel, ast, trackBSet) {
  for (const node of ast.body.filter((n) => n.type === 'ImportDeclaration')) {
    const spec = node.source.value;
    if (!spec.startsWith('.')) continue;
    if (/vendor\/three/.test(spec)) {
      assert(fs.existsSync(path.resolve(path.dirname(path.join(SRC, rel)), spec)), `${rel}: three import`);
      continue;
    }
    const target = resolveImport(rel, spec);
    assert(fs.existsSync(path.join(SRC, target)), `${rel}: missing ${spec}`);
    if (!trackBSet.has(target)) continue;
    const exported = exportsOf(target);
    for (const s of node.specifiers) {
      if (s.type === 'ImportSpecifier') assert(exported.has(s.imported.name), `${rel}: ${target} lacks export ${s.imported.name}`);
    }
  }
}

function checkUnusedDecls(rel, ast, source) {
  const declared = [];
  for (const node of ast.body) {
    if (node.type === 'ImportDeclaration') node.specifiers.forEach((s) => declared.push(s.local.name));
    if (node.type === 'VariableDeclaration') node.declarations.forEach((v) => v.id.name && declared.push(v.id.name));
    if (node.type === 'FunctionDeclaration') declared.push(node.id.name);
  }
  const exported = exportsOf(rel);
  for (const name of declared) {
    if (exported.has(name)) continue;
    const uses = source.match(new RegExp(`(?<![\\w$.])${name.replace('$', '\\$')}(?![\\w$])`, 'g')) ?? [];
    assert(uses.length >= 2, `${rel}: '${name}' is declared but never used`);
  }
}

function checkHostImports(trackBSet) {
  for (const host of ['v2/main.js', 'v2/gardenView.js']) {
    for (const node of parse(host).body.filter((n) => n.type === 'ImportDeclaration')) {
      const target = resolveImport(host, node.source.value);
      if (!trackBSet.has(target)) continue;
      const exported = exportsOf(target);
      for (const s of node.specifiers.filter((x) => x.type === 'ImportSpecifier')) {
        assert(exported.has(s.imported.name), `${host} imports ${s.imported.name} from ${target}`);
      }
    }
  }
}

await section('Track B modules parse, link and expose a backward-compatible API', () => {
  const trackBSet = new Set(TRACK_B);
  for (const rel of TRACK_B) {
    const source = read(rel);
    const ast = parse(rel);
    assert(!/\bdebugger\b|console\.log/.test(source), `${rel}: no debugging leftovers`);
    checkModuleImports(rel, ast, trackBSet);
    checkUnusedDecls(rel, ast, source);
  }
  checkHostImports(trackBSet);
  assert.equal(typeof mod.post.createCameraPostPass, 'function');
  assert.equal(typeof mod.feed.createCameraFeed, 'function');
  assert.deepEqual(
    mod.feed.profiles.map((p) => p.name),
    ['Live Tokyo', 'Professional', 'Unfiltered']
  );
  const post = mod.post.createCameraPostPass(new THREE.Texture(), new THREE.DepthTexture(32, 16), 32, 16);
  for (const key of ['postScene', 'postCam', 'uniforms', 'capture', 'prepare', 'temporal', 'meter', 'micro', 'scatter', 'setResidualAoStrength'])
    assert(key in post, `post.${key}`);
  const feed = mod.feed.createCameraFeed(post, new THREE.PerspectiveCamera());
  for (const key of ['configure', 'display', 'select', 'setInteraction', 'setResidualAo'])
    assert.equal(typeof feed[key], 'function', `feed.${key}`);
  assert.equal(mod.feed.profiles[feed.mode].name, 'Professional', 'the default camera');
  assert.deepEqual(mod.profiles.CAMERA_ORDER, ['camcorder', 's26ultra', 'iphonepro', 'pixelpro']);
  assert.equal(typeof mod.profiles.detectUserCameraProfile, 'function');
});

// GLSL ES 3.00 identifiers three.js (or the spec) will not accept in a program.
const RESERVED = new Set(
  `half sample filter input output common partition active asm class union enum typedef template this resource goto
   inline noinline public static extern external interface long short fixed unsigned superp sizeof cast namespace
   using packed volatile precise double hvec2 hvec3 hvec4 fvec2 fvec3 fvec4 dvec2 dvec3 dvec4 sampler1D sampler1DShadow
   sampler2DRect sampler2DRectShadow sampler3DRect`.split(/\s+/)
);

function glslLiterals(rel) {
  const found = [];
  (function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'TemplateLiteral') {
      const text = node.quasis.map((q) => q.value.cooked).join(' ');
      if (/\b(uniform|varying|void main|vec[234])\b/.test(text)) found.push(text);
    }
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach(walk);
      else if (child && typeof child === 'object') walk(child);
    }
  })(parse(rel));
  return found;
}

const BLOCK_COMMENT_RE = new RegExp('/\\*[\\s\\S]*?\\*/', 'g');
const LINE_COMMENT_RE = new RegExp('//.*$', 'gm');
function stripGlslComments(text) {
  return text.replace(BLOCK_COMMENT_RE, ' ').replace(LINE_COMMENT_RE, ' ');
}

await section('GLSL ES 3.00 audit: no reserved identifiers, balanced, no duplicate declarations', () => {
  let literals = 0;
  for (const rel of TRACK_B) {
    for (const text of glslLiterals(rel)) {
      literals++;
      const code = stripGlslComments(text);
      for (const word of code.match(/[A-Za-z_]\w*/g) ?? []) assert(!RESERVED.has(word), `${rel}: reserved GLSL identifier '${word}'`);
      assert(!/\bNaN\b|\bundefined\b|\[object|Infinity/.test(code), `${rel}: bad interpolation in shader`);
    }
  }
  assert(literals >= 10, `found ${literals} shader fragments`);

  // The assembled post shader is the only program built from many modules.
  const fs3 = stripGlslComments(mod.post.shaders.fragment);
  assert(!/\bNaN\b|\bundefined\b|\[object|Infinity/.test(fs3), 'post shader interpolation');
  for (const [open, close] of ['{}', '()', '[]']) {
    assert.equal(fs3.split(open).length, fs3.split(close).length, `balanced ${open}${close}`);
  }
  const uniforms = [...fs3.matchAll(/^\s*uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+([\w, ]+);/gm)].flatMap((m) =>
    m[1].split(',').map((n) => n.trim())
  );
  assert.equal(new Set(uniforms).size, uniforms.length, `duplicate uniform declaration in ${uniforms.join(',')}`);
  const functions = [...fs3.matchAll(/^\s*(?:float|vec[234]|mat[234]|int|bool|void)\s+(\w+)\s*\([^;{]*\)\s*\{/gm)].map((m) => m[1]);
  assert.equal(new Set(functions).size, functions.length, `duplicate function: ${functions.join(',')}`);
  assert(/^\s*precision highp float;/m.test(fs3), 'float precision');
  // Every uniform the shader declares has a JS binding (three would silently leave it at zero).
  const post = mod.post.createCameraPostPass(new THREE.Texture(), new THREE.DepthTexture(32, 16), 32, 16);
  for (const name of uniforms) assert(name in post.uniforms, `uniform ${name} is not bound from JS`);
  // GLSL3 outputs: exactly one user output written.
  assert.equal([...fs3.matchAll(/^\s*out\s+vec4\s+(\w+);/gm)].length, 1);
});

// ---------------------------------------------------------------------------
// 2. Unfiltered is the control: no optics, transmission, noise or motion
// ---------------------------------------------------------------------------
await section('Unfiltered returns before the optical chain (shader)', () => {
  const source = mod.post.shaders.fragment;
  const main = source.slice(source.lastIndexOf('void main()'));
  const cleanStart = main.indexOf('if (uClean > .5)');
  const cleanEnd = main.indexOf('return;', cleanStart);
  assert(cleanStart >= 0 && cleanEnd > cleanStart, 'clean early-out exists');
  const control = main.slice(0, cleanEnd);
  for (const stage of ['opticalPath(', 'addSensorNoise(', 'scatterField(', 'lateralColor(', 'defocusBlend(', 'integrateShutter(', 'exposeSubject(', 'anamorphicStreak(', 'sharpenDisplay(', 'displayDither(', 'uLensWarmth', 'uLiveFeed'])
    assert(!control.includes(stage), `Unfiltered must not run ${stage}`);
  assert(control.includes('agxToneMap('), 'Unfiltered still tone maps');
  assert(main.indexOf('opticalPath(') > cleanEnd && main.indexOf('addSensorNoise(') > cleanEnd, 'optics and noise follow the early-out');
});

function mockRenderer(extra = {}) {
  const calls = [];
  let current = null;
  const renderer = {
    calls,
    getRenderTarget: () => current,
    setRenderTarget(next) {
      current = next;
      calls.push({ type: 'target', target: next });
    },
    render(obj, cam) {
      calls.push({ type: 'render', obj, cam, target: current });
      extra.onRender?.(obj, cam, current);
    },
    async readRenderTargetPixelsAsync(rt, x, y, width, height, buffer) {
      extra.onRead?.(rt, width, height);
      buffer.set(extra.reading?.() ?? new Uint8Array(buffer.length));
      return buffer;
    },
  };
  return renderer;
}

const lens = (id = 'camcorder') => mod.profiles.CAMERA_PROFILES[id].lens;

function makeFeed(width = 1440, height = 900) {
  const camera = new THREE.PerspectiveCamera(44, width / height, 0.05, 420);
  const target = new THREE.WebGLRenderTarget(1240, 800, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1240, 800) });
  const post = mod.post.createCameraPostPass(target.texture, target.depthTexture, width, height);
  const feed = mod.feed.createCameraFeed(post, camera);
  // Live Tokyo runs every stage. Sections about another feed select it.
  feed.select(0);
  return { camera, target, post, feed, u: post.uniforms, scene: new THREE.Scene() };
}

await section('Unfiltered disables optics, transmission, noise, scatter and micro-motion (runtime)', () => {
  const { feed, post, u } = makeFeed();
  const renderer = mockRenderer();
  u.uResolution.value.set(1440, 900);
  feed.select(2);
  feed.configure(lens('pixelpro'), 1);
  assert.equal(u.uClean.value, 1);
  assert.equal(u.uBarrel.value, 0, 'no lens distortion');
  assert.deepEqual(mod.feed.rasterSize(1440, 900, mod.feed.profiles[2]), [1440, 900], 'native raster, no transmission downscale');
  assert.equal(mod.feed.focusField(44, 0.3, 2), 44, 'no focus breathing in the control');
  feed.display(renderer, { now: 1000, hour: 22, local: true });
  const renders = renderer.calls.filter((c) => c.type === 'render');
  assert.equal(renders.length, 1, 'one post pass, no scatter pyramid, no chroma/decoder chain');
  assert.equal(renders[0].obj, post.postScene);
  assert.equal(renders[0].target, null, 'presented directly');
  // Micro-motion is fully off even for a handheld profile.
  for (let i = 0; i < 600; i++) post.micro.advance(1 / 60, false), post.micro.configure({ clean: true });
  assert.equal(post.micro.pose.x, 0);
  assert.equal(post.micro.pose.y, 0);
  // prepare() would build the scatter pyramid for any other profile.
  const scatterTargets = post.scatter.level.map((rt) => `${rt.width}x${rt.height}`);
  post.prepare(renderer);
  assert.deepEqual(
    post.scatter.level.map((rt) => `${rt.width}x${rt.height}`),
    scatterTargets,
    'scatter untouched'
  );
  assert.equal(renderer.calls.filter((c) => c.type === 'render').length, 1, 'prepare() is a no-op for Unfiltered');
});

async function moveAndCapture(setup, frames = 8) {
  const ctx = makeFeed(640, 360);
  const { camera, post, scene, u, feed } = ctx;
  const renderer = mockRenderer({ onRender: (obj) => obj === scene && seen.push(post.uniforms.uShutter.value) });
  const seen = [];
  u.uResolution.value.set(640, 360);
  setup(ctx);
  feed.configure(lens('camcorder'), 0);
  renderer.setRenderTarget(ctx.target);
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    camera.rotation.y += 0.004;
    camera.updateMatrixWorld();
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
    peak = Math.max(peak, u.uShutter.value);
    await new Promise((r) => setImmediate(r));
  }
  return { peak, u, ctx };
}

await section('Unfiltered never integrates a shutter; Live does', async () => {
  const live = await moveAndCapture(({ feed }) => feed.select(0));
  const clean = await moveAndCapture(({ feed }) => feed.select(2));
  assert(live.peak > 0.5, `Live shutter integrates during motion (${live.peak})`);
  assert.equal(clean.peak, 0, 'Unfiltered has no shutter blur');
  assert.equal(clean.u.uSubjectExposure.value, 0);
});

// ---------------------------------------------------------------------------
// 3. Residual AO ownership
// ---------------------------------------------------------------------------
await section('residualAoStrength is supported, clamped and defaults to full', () => {
  const { post, feed, u } = makeFeed();
  assert.equal(u.uResidualAo.value, 1, 'default keeps today\'s look');
  post.setResidualAoStrength(0.25);
  near(u.uResidualAo.value, 0.25, 1e-9);
  post.setResidualAoStrength(-3);
  assert.equal(u.uResidualAo.value, 0);
  feed.setResidualAo(9);
  assert.equal(u.uResidualAo.value, 1);
  const source = mod.post.shaders.fragment;
  assert(/uResidualAo\s*<=\s*0\.001\)\s*return 1\.0/.test(source), 'AO is skipped at zero strength');
  assert(/\*\s*clamp\(uResidualAo,\s*0\.0,\s*1\.0\)/.test(source), 'AO is scaled by the strength');
});

// ---------------------------------------------------------------------------
// 4. Exposure: histogram, asymmetric adaptation, hysteresis, limits
// ---------------------------------------------------------------------------
await section('Histogram separates subject median, high percentile and clipping fraction', () => {
  const { createHistogram, addSample, median, percentile, fractionAbove, mean } = mod.histogram;
  const flat = createHistogram();
  for (let i = 0; i < 256; i++) addSample(flat, -3.37, 1);
  near(median(flat), -3.37, 1e-9, 'a flat scene reports its value, not a bin centre');
  near(mean(flat), -3.37, 1e-9);
  // Interior at -4 EV with a window region at +2 EV.
  const room = createHistogram();
  for (let i = 0; i < 180; i++) addSample(room, -4 + 0.4 * Math.sin(i), 1);
  for (let i = 0; i < 76; i++) addSample(room, 2, 1);
  assert(Math.abs(median(room) + 4) < 0.5, `median follows the subject (${median(room)})`);
  assert(percentile(room, 0.92) > 1.5, 'high percentile sees the window');
  near(fractionAbove(room, 1.6), 76 / 256, 0.01, 'clipping fraction');
  addSample(room, 0, 0);
  addSample(room, 0, -2);
  near(room.total, 256, 1e-9, 'non-positive weights are ignored');
});

await section('Compensation limits, metering law and subject/window separation', () => {
  const { compensation, meterReadings } = mod.meter;
  assert.equal(compensation(-20, 0, 0), 0.85, 'upper compensation limit');
  assert.equal(compensation(10, 3, 1), -1.4, 'lower compensation limit');
  assert.equal(mod.exposure.EXPOSURE.min, -1.4);
  assert.equal(mod.exposure.EXPOSURE.max, 0.85);
  const frame = (fill) => {
    const rgba = new Uint8ClampedArray(1024);
    for (let i = 0; i < 256; i++) {
      const { lum, distance } = fill(i);
      rgba[4 * i] = ((Math.log2(lum) + 8) / 11) * 255;
      rgba[4 * i + 1] = Math.sqrt(0.25 / distance) * 255;
    }
    return rgba;
  };
  // A dim interior (near) with a bright window (far) in the upper quarter.
  const interior = meterReadings(frame(() => ({ lum: 0.03, distance: 2 })));
  const windowed = meterReadings(frame((i) => (i < 64 ? { lum: 4, distance: 30 } : { lum: 0.03, distance: 2 })));
  near(windowed.subject, interior.subject, 0.35, 'distant window does not become the subject');
  assert(windowed.high > interior.high + 4, 'but the high percentile sees it');
  assert(windowed.clip > 0.05 && interior.clip === 0, `clipping fraction is separate (${windowed.clip})`);
  assert(windowed.ev <= interior.ev && windowed.ev > interior.ev - 0.95, 'highlights only back exposure off, boundedly');
  assert(windowed.nearFraction < 0.95 && windowed.nearFraction > 0.5 && interior.nearFraction === 1, 'depth separates near subject from far window');
});

function settle(adapter, target, seconds, dt) {
  const trace = [];
  for (let i = 0, n = Math.round(seconds / dt); i < n; i++) trace.push(adapter.update(target, dt));
  return trace;
}

function timeToFraction(adapter, start, target, fraction, dt = 1 / 240) {
  adapter.reset(start);
  const goal = Math.min(mod.exposure.EXPOSURE.max, Math.max(mod.exposure.EXPOSURE.min, target));
  let t = 0;
  while (Math.abs(goal - adapter.state.ev) > Math.abs(goal - start) * (1 - fraction) && t < 30) {
    adapter.update(target, dt);
    t += dt;
  }
  return t;
}

await section('Exposure adapts asymmetrically (bright 180-300 ms, dark 550-950 ms) with <0.03 EV hysteresis', () => {
  const { EXPOSURE, createExposureAdapter } = mod.exposure;
  assert(EXPOSURE.brightTau >= 0.18 && EXPOSURE.brightTau <= 0.3, 'bright time constant');
  assert(EXPOSURE.darkTau >= 0.55 && EXPOSURE.darkTau <= 0.95, 'dark time constant');
  assert(EXPOSURE.hysteresis <= 0.03 && EXPOSURE.hysteresis >= 0.02, 'hysteresis around 0.03 EV');
  const a = createExposureAdapter();
  const stop = timeToFraction(a, 0, -1, 0.632);
  const open = timeToFraction(a, -1, 0, 0.632);
  near(stop, EXPOSURE.brightTau, 0.02, 'stopping down for a bright scene');
  near(open, EXPOSURE.darkTau, 0.05, 'opening up in the dark');
  assert(open > 2.5 * stop, 'dark adaptation is much slower');
  // Frame-rate independence.
  const x = createExposureAdapter();
  const y = createExposureAdapter();
  settle(x, 0.6, 0.5, 1 / 30);
  settle(y, 0.6, 0.5, 1 / 120);
  near(x.state.ev, y.state.ev, 5e-3, 'dt independent');
  // Limits.
  const lim = createExposureAdapter();
  settle(lim, 9, 20, 1 / 60);
  near(lim.state.ev, EXPOSURE.max, 0.01);
  settle(lim, -9, 20, 1 / 60);
  near(lim.state.ev, EXPOSURE.min, 0.01);
  // Hysteresis: target noise inside the band never moves a settled camera.
  const still = createExposureAdapter();
  still.reset(-0.2);
  let low = Infinity,
    high = -Infinity,
    seed = 12345;
  for (let i = 0; i < 6000; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const jitter = ((seed / 2 ** 32) * 2 - 1) * 0.028;
    const ev = still.update(-0.2 + jitter, 1 / 60);
    low = Math.min(low, ev);
    high = Math.max(high, ev);
  }
  assert.equal(high - low, 0, 'target flicker below the hysteresis does not hunt');
  still.update(-0.2 + 0.05, 1 / 60);
  assert(still.state.ev > -0.2, 'a real change moves');
  // After a move settles the residual error is inside the band, and it stays put.
  const moved = createExposureAdapter();
  settle(moved, 0.4, 8, 1 / 60);
  assert(Math.abs(moved.state.ev - 0.4) < 0.03);
  const before = moved.state.ev;
  settle(moved, 0.4 + 0.02, 5, 1 / 60);
  assert.equal(moved.state.ev, before);
});

await section('Static camera exposure oscillation stays below 0.03 EV through the real meter', async () => {
  let level = 0.05,
    seed = 99;
  const jitter = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (seed >>> 16) % 3 === 0 ? -1 : (seed >>> 16) % 3 === 1 ? 0 : 1;
  };
  let inflight = 0,
    maxInflight = 0,
    reads = 0;
  const frameReading = () => {
    const rgba = new Uint8ClampedArray(1024);
    for (let i = 0; i < 256; i++) {
      rgba[4 * i] = ((Math.log2(level) + 8) / 11) * 255 + jitter(); // one code of sensor noise
      rgba[4 * i + 1] = Math.sqrt(0.25 / 2) * 255;
    }
    return rgba;
  };
  const ctx = makeFeed(640, 360);
  const renderer = {
    ...mockRenderer(),
    async readRenderTargetPixelsAsync(rt, x, y, w, h, buffer) {
      inflight++;
      reads++;
      maxInflight = Math.max(maxInflight, inflight);
      assert.equal(w * h * 4, 1024, '16x16 RGBA readback');
      for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
      buffer.set(frameReading());
      inflight--;
    },
  };
  ctx.camera.updateMatrixWorld();
  renderer.setRenderTarget(ctx.target);
  const run = async (frames, trace) => {
    for (let i = 0; i < frames; i++) {
      ctx.post.capture(renderer, ctx.scene, ctx.camera, 1 / 60, 0, false);
      trace?.push(Math.log2(ctx.u.uAutoExposure.value));
      await new Promise((r) => setImmediate(r));
    }
  };
  await run(600);
  const settled = [];
  await run(900, settled);
  const range = Math.max(...settled) - Math.min(...settled);
  assert(range < 0.03, `static exposure range ${range.toFixed(4)} EV`);
  assert.equal(maxInflight, 1, 'a single readback is in flight');
  assert(reads > 100 && reads < 1500 / 6, `meter reads ~every 0.15 s, not every frame (${reads} in 1500 frames)`);

  // Asymmetric step response end to end: dark->bright vs bright->dark.
  const stepTime = async (from, to) => {
    level = from;
    await run(360);
    const start = Math.log2(ctx.u.uAutoExposure.value);
    level = to;
    let frames = 0,
      goalEv = null;
    // Run long enough to find the destination, then time the 90 % point.
    const trace = [];
    await run(480, trace);
    goalEv = trace.at(-1);
    const span = goalEv - start;
    const hit = trace.findIndex((v) => Math.abs(v - start) >= 0.9 * Math.abs(span));
    frames = hit < 0 ? Infinity : hit;
    return { seconds: frames / 60, span };
  };
  const toBright = await stepTime(0.01, 1.2);
  const toDark = await stepTime(1.2, 0.01);
  assert(toBright.span < -0.2 && toDark.span > 0.2, 'exposure moved the right way');
  assert(toDark.seconds > 1.8 * toBright.seconds, `dark adaptation slower (${toDark.seconds}s vs ${toBright.seconds}s)`);
  assert(toBright.seconds < 1.0, 'bright adaptation is quick');
});

// ---------------------------------------------------------------------------
// 5. White balance: confidence-weighted, held on weak evidence
// ---------------------------------------------------------------------------
await section('White balance adapts over 2-5 s and holds on poor neutral evidence', () => {
  const { WHITE, createWhiteBalanceAdapter } = mod.exposure;
  assert(WHITE.tau >= 2 && WHITE.tau <= 5);
  const wb = createWhiteBalanceAdapter();
  const poor = settle({ update: (t, dt) => wb.update(t, dt).red }, { red: 0.9, blue: 1.1, confidence: WHITE.hold - 0.01 }, 20, 1 / 30);
  assert.equal(poor.at(-1), 1, 'below the hold confidence the estimate does not move');
  assert.equal(wb.state.blue, 1);
  const good = createWhiteBalanceAdapter();
  const dt = 1 / 60;
  let t = 0;
  while (Math.abs(good.state.red - 1) < (1 - 0.9) * 0.632 && t < 30) {
    good.update({ red: 0.9, blue: 1.1, confidence: 1 }, dt);
    t += dt;
  }
  near(t, WHITE.tau, 0.3, 'time constant at full confidence');
  const weak = createWhiteBalanceAdapter();
  for (let i = 0; i < 180; i++) weak.update({ red: 0.9, blue: 1.1, confidence: 0.4 }, dt);
  const strong = createWhiteBalanceAdapter();
  for (let i = 0; i < 180; i++) strong.update({ red: 0.9, blue: 1.1, confidence: 1 }, dt);
  assert(1 - weak.state.red < 0.6 * (1 - strong.state.red), 'confidence scales the step');
  const clamped = createWhiteBalanceAdapter();
  for (let i = 0; i < 3000; i++) clamped.update({ red: 0.4, blue: 2, confidence: 1 }, dt);
  assert(clamped.state.red >= 1 - WHITE.limit - 1e-9 && clamped.state.blue <= 1 + WHITE.limit + 1e-9, 'white point stays bounded');
});

await section('Meter derives neutral-patch confidence from agreement, count and coverage', () => {
  const { meterReadings } = mod.meter;
  const base = (bytes) => {
    const rgba = new Uint8ClampedArray(1024);
    for (let i = 0; i < 256; i++) {
      rgba[4 * i] = ((Math.log2(0.05) + 8) / 11) * 255;
      rgba[4 * i + 1] = Math.sqrt(0.25 / 2) * 255;
      const [r, b] = bytes(i);
      rgba[4 * i + 2] = r;
      rgba[4 * i + 3] = b;
    }
    return rgba;
  };
  const agreeing = meterReadings(base(() => [140, 118]));
  const few = meterReadings(base((i) => (i < 5 ? [140, 118] : [0, 0])));
  const conflicted = meterReadings(base((i) => (i % 2 ? [191, 64] : [64, 191])));
  const none = meterReadings(base(() => [0, 0]));
  assert(agreeing.confidence > 0.9 && agreeing.red < 1 && agreeing.blue > 1, 'agreeing patches give a confident correction');
  assert(few.confidence < mod.exposure.WHITE.hold, 'a handful of patches is not enough');
  assert(conflicted.confidence < mod.exposure.WHITE.hold, 'patches that disagree hold the white point');
  assert.equal(none.confidence, 0);
  assert.equal(none.red, 1);
});

// ---------------------------------------------------------------------------
// 6. Optical response
// ---------------------------------------------------------------------------
await section('Core PSF is normalised and variance matches sigma (desktop and mobile taps)', () => {
  const { coreWeights, coreVariance } = mod.optics;
  const w = coreWeights();
  near(w.sum, 1, 1e-12, 'weights sum');
  near(w.center + 4 * w.axis + 4 * w.corner, 1, 1e-12);
  near(coreVariance(1), 1, 2e-3, 'sigma is the per-axis std in output pixels');
  near(coreVariance(0.6) / coreVariance(0.3), 4, 1e-9, 'variance scales with sigma^2');
  const glsl = mod.lens.lensGLSL;
  // Mirrors the literals in sensorBase().
  assert(glsl.includes('.42772*c + .11314*axis + .02993*corner'));
  near(0.42772 + 4 * 0.11314 + 4 * 0.02993, 1, 5e-5, 'desktop taps conserve energy');
  assert(glsl.includes('.308*c + .173*axis'));
  near(0.308 + 4 * 0.173, 1, 1e-9, 'mobile taps conserve energy');
  near(0.42772, w.center, 2e-5);
  near(0.11314, w.axis, 2e-5);
  near(0.02993, w.corner, 2e-5);
  // The footprint is set in output sensor pixels (uRaster), never the render target.
  assert(/vec2 h = 1\.7 \* sigma \/ uRaster;/.test(glsl), 'PSF is expressed in output sensor pixels');
  assert(!/uResolution/.test(glsl), 'no dependence on device pixel ratio');
  assert(/smoothstep\(\.055,\.48,r2\)/.test(glsl), 'edge falloff grows toward the corners');
});

await section('Lateral chromatic displacement stays under 0.5 output px in normal viewing', () => {
  const { lateralDisplacement, channelSeparation, cornerPixels, OPTICS } = mod.optics;
  for (const [id, { lens: l }] of Object.entries(mod.profiles.CAMERA_PROFILES)) {
    const corner = cornerPixels(l.ca);
    assert(corner <= OPTICS.caMaxPixels + 1e-9, `${id} corner bound`);
    assert(channelSeparation(0.7, corner) < 0.5, `${id}: R-B separation at r=0.7 is ${channelSeparation(0.7, corner)}`);
    assert(lateralDisplacement(0.35, corner) < lateralDisplacement(0.7, corner), 'monotonic');
    assert(lateralDisplacement(0.35, corner) < 0.1, `${id}: negligible near the centre`);
    assert(channelSeparation(1, corner) < 1.5, `${id}: gentle at the extreme corner`);
  }
  assert.equal(lateralDisplacement(0, 1), 0);
  assert(mod.optics.opticsGLSL.includes(`${OPTICS.caBlend} * (vec2(`), 'shader uses the same blend constant');
});

await section('Optical scatter is normalised and energy-conserving: mix(sharp, scatter, fraction)', () => {
  const { SCATTER, levelSize, downsample2 } = mod.scatter;
  near(
    SCATTER.weights.reduce((a, b) => a + b, 0),
    1,
    1e-12,
    'pyramid weights sum to one'
  );
  assert.equal(SCATTER.levels, 3);
  // Half/quarter/eighth of the OUTPUT raster, independent of device pixel ratio.
  assert.deepEqual(levelSize([1280, 720], 0), [640, 360]);
  assert.deepEqual(levelSize([1280, 720], 1), [320, 180]);
  assert.deepEqual(levelSize([1280, 720], 2), [160, 90]);
  assert.deepEqual(levelSize([2, 2], 2), [SCATTER.floorSize, SCATTER.floorSize]);
  // Unit-sum box downsampling conserves mean radiance (cap not reached).
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 8;
  const width = 64,
    height = 32;
  const image = Float64Array.from({ length: width * height }, rand);
  const meanOf = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  let level = image,
    w = width,
    h = height;
  let combined = 0;
  for (const weight of SCATTER.weights) {
    level = downsample2(level, w, h);
    w = Math.ceil(w / 2);
    h = Math.ceil(h / 2);
    near(meanOf(level), meanOf(image), 1e-9, 'each level conserves the mean');
    combined += weight * meanOf(level);
  }
  near(combined, meanOf(image), 1e-9, 'weighted pyramid conserves the mean');
  const flat = downsample2(new Float64Array(64).fill(3), 8, 8);
  assert(flat.every((v) => v === 3));
  // Total energy under the mix, for any fraction.
  for (const fraction of [0, 0.005, 0.02, mod.optics.OPTICS.scatterMax]) {
    const scatterImage = new Float64Array(image.length).fill(meanOf(image));
    const mixed = image.map((v, i) => v * (1 - fraction) + scatterImage[i] * fraction);
    near(meanOf(mixed), meanOf(image), 1e-9, `mix conserves energy at ${fraction}`);
  }
  // Fraction range: 0.3-3 % for every profile, hard ceiling in the shader.
  const { scatterFraction, OPTICS } = mod.optics;
  assert(OPTICS.scatterMax <= 0.03);
  for (const [id, { lens: l }] of Object.entries(mod.profiles.CAMERA_PROFILES)) {
    const o = mod.profiles.opticsOf(l);
    for (const live of [1.2, 1]) {
      const f = o.scatter * live;
      assert(f >= 0.003 && f <= 0.02, `${id}: scatter ${f} within 0.3-2 %`);
    }
    assert(scatterFraction(o.scatter * 1.2, 1) <= OPTICS.scatterMax + 1e-12);
  }
  assert.equal(scatterFraction(-1, -1), 0);
  assert.equal(scatterFraction(5, 5), OPTICS.scatterMax);
  const post = mod.post.shaders.fragment;
  assert(post.includes('col = mix(col, scatterField(vUv), scatter);'), 'scatter is a convex mix');
  assert(!/\bcol\s*\+=\s*scatterField/.test(post), 'never an additive glow');
  assert(!/uLensBloom/.test(post.slice(post.indexOf('vec3 opticalPath'))), 'the fixed bloom disk is gone');
  assert(mod.scatter.scatterGLSL.includes('uScatterWeight.x') && mod.scatter.scatterGLSL.includes('uScatterWeight.z'));
});

await section('Image formation runs in the blueprint order', () => {
  const s = mod.post.shaders.fragment;
  const main = s.slice(s.lastIndexOf('void main()'));
  const path = s.slice(s.indexOf('vec3 opticalPath'), s.lastIndexOf('void main()'));
  const order = (text, tokens) => {
    let last = -1;
    for (const token of tokens) {
      const at = text.indexOf(token, last + 1);
      assert(at > last, `'${token}' is out of order`);
      last = at;
    }
  };
  order(path, ['sensorBase(', 'exposeSubject(', 'lateralColor(', 'defocusBlend(', 'integrateShutter(', 'computeContactAO(', 'scatterField(', 'anamorphicStreak(']);
  order(main, ['opticalPath(', 'float exposure =', 'addSensorNoise(', 'displayResponse(', 'sharpenDisplay(', 'displayDither(']);
  assert(/defocusBlend[\s\S]*abs\(neighbor - z\)/.test(mod.optics.opticsGLSL), 'defocus separates near and far layers');
  assert(/integrateShutter[\s\S]*abs\(texture\(uDepthTex,at\)\.r-depth\)/.test(mod.lens.lensGLSL), 'shutter rejects across depth discontinuities');
});

await section('Defocus covers silhouettes from either side with a centred aperture', () => {
  const source = mod.optics.opticsGLSL;
  const kernel = source.split('\n').find(line => line.includes('const vec3 points[12] = vec3[12]('));
  assert(kernel, 'missing aperture sample array');
  const points = [...kernel.matchAll(/vec3\(([^)]+)\)/g)].map(m => m[1].split(',').map(Number));
  assert.equal(points.length, 12);
  for (const count of [8, 12]) {
    const taps = points.slice(0, count);
    for (const [x, y, r] of taps) near(Math.hypot(x, y), r, 1e-8);
    for (const axis of [0, 1]) near(taps.reduce((s, a) => s + a[axis], 0), 0, 1e-8);
    assert(taps.some(([x]) => x > .7) && taps.some(([x]) => x < -.7));
  }
  assert(source.includes('defocusRadius(neighbor)'), 'probe the focus of the occluding surface');
  assert(!/if \(radius > .44\)/.test(mod.post.shaders.fragment), 'allow foreground coverage on a sharp background');
});

await section('Focus breathing is preserved', () => {
  const { focusField } = mod.feed;
  assert(focusField(44, 0.3, 0) < focusField(44, 3, 0), 'close focus narrows the field');
  assert(focusField(44, 0.3, 0) < focusField(44, 0.3, 1), 'Live breathes more than Professional');
  near(focusField(44, 1e6, 0), 44, 0.01);
});

// ---------------------------------------------------------------------------
// 7. Tone and full well
// ---------------------------------------------------------------------------
await section('Full-well clipping and calibrated tone response', () => {
  const { fullWell, displayWhite, neutralResponse, agxTone, FULL_WELL, WELL_KNEE } = mod.tone;
  assert(FULL_WELL.live < FULL_WELL.standard);
  assert(WELL_KNEE >= 4);
  for (const white of [FULL_WELL.live, FULL_WELL.standard]) {
    near(fullWell(0.01, white), 0.01, 1e-4, 'unit slope in the shadows');
    near(fullWell(1e6, white), white, 1e-3, 'saturates at the full well');
    let last = -1;
    for (let q = 0; q <= 40; q += 0.25) {
      const v = fullWell(q, white);
      assert(v >= last - 1e-12 && v <= white + 1e-9, 'monotone and bounded');
      last = v;
    }
    const top = neutralResponse(1e6, white);
    assert(top > 0.995 && top <= 1, `clipped highlights land on display white (${top})`);
    assert(displayWhite(white) > 0.5 && displayWhite(white) < 1);
    let previous = -1;
    for (const charge of [0.001, 0.01, 0.05, 0.18, 0.5, 1, 2, 4, white]) {
      const response = neutralResponse(charge, white);
      assert(response > previous, 'tone response is monotonic');
      previous = response;
    }
  }
  const grey = agxTone([0.18, 0.18, 0.18]);
  assert(grey.every((v) => v > 0.35 && v < 0.65), 'mid grey stays mid-tone');
});

// ---------------------------------------------------------------------------
// 8. Sensor noise in charge space, outside the temporal history
// ---------------------------------------------------------------------------
await section('Noise is charge-space shot + read variance with correlated luminance and fixed pattern', () => {
  const { chargeVariance, chargeSigma, noiseMix, isoShot, isoRead, sensorModel, NOISE, sensorGLSL } = mod.sensor;
  const m = sensorModel(0.0094, true);
  assert(m.shotScale > 0 && m.readVariance > 0);
  const v0 = chargeVariance(0, m.shotScale, m.readVariance, 0.5);
  near(v0, m.readVariance * isoRead(0.5), 1e-18, 'read noise floor');
  const slope = (chargeVariance(2, m.shotScale, m.readVariance, 0.5) - v0) / 2;
  near(slope, m.shotScale * isoShot(0.5), 1e-15, 'variance grows linearly with charge (shot noise)');
  assert.equal(chargeVariance(-5, m.shotScale, m.readVariance, 0.5), v0, 'negative charge adds no shot noise');
  assert(chargeSigma(0.01, m.shotScale, m.readVariance, 1) > chargeSigma(0.01, m.shotScale, m.readVariance, 0.1), 'higher ISO index is noisier');
  assert(sensorModel(0.0094, true).shotScale > sensorModel(0.0094, false).shotScale, 'Live is noisier than Professional');
  const { independent, shared } = noiseMix();
  near(independent ** 2 + shared ** 2, 1, 1e-12, 'unit-variance mix');
  near(shared ** 2, NOISE.correlation, 1e-12);
  assert(NOISE.correlation > 0.1 && NOISE.correlation < 0.5, 'a modest correlated luminance component');
  assert(NOISE.prnu > 0 && NOISE.prnu < 0.02 && NOISE.columnPattern > 0, 'small persistent sensor pattern');
  // Monte-Carlo of the mixing used by addSensorNoise(): per-channel std 1, inter-channel correlation = rho.
  let seed = 3;
  const u = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
  const gauss = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  let n = 0,
    sa = 0,
    sb = 0,
    sab = 0,
    saa = 0;
  for (let i = 0; i < 200000; i++) {
    const w = gauss();
    const a = independent * gauss() + shared * w;
    const b = independent * gauss() + shared * w;
    n++;
    sa += a;
    sb += b;
    saa += a * a;
    sab += a * b;
  }
  near(saa / n - (sa / n) ** 2, 1, 0.02, 'channel variance');
  near(sab / n - (sa / n) * (sb / n), NOISE.correlation, 0.02, 'channel correlation');
  // GLSL mirrors the same equation.
  assert(sensorGLSL.includes('sqrt(max(charge, vec3(0.)) * shotScale + vec3(readVariance))'));
  assert(sensorGLSL.includes('return charge + sigma * z;'));
  assert(/float shotScale = uShotScale \*/.test(sensorGLSL) && /float readVariance = uReadVar \*/.test(sensorGLSL), 'exposure-indexed');
});

await section('Noise stays outside temporal history and is exposure-seeded', async () => {
  const resolver = read('v2/cameraTemporal.js');
  assert(!/noise|grain|sensorGLSL|uNoiseSeed|dither/i.test(resolver), 'the reconstruction history never sees noise');
  const scatterSource = read('v2/cameraScatter.js');
  assert(!/addSensorNoise|uNoiseSeed/.test(scatterSource), 'scatter pyramid is noise free');
  const s = mod.post.shaders.fragment;
  assert.equal([...s.matchAll(/addSensorNoise\(/g)].length, 2, 'declared once, applied once');
  const main = s.slice(s.lastIndexOf('void main()'));
  assert(main.indexOf('addSensorNoise(') > main.indexOf('opticalPath('), 'noise follows the HDR chain');
  assert(/float signal = dot\(charge, LUMA\);[\s\S]*addSensorNoise/.test(main), 'sharpening signal is measured before noise');
  assert(/vec3 blurred = displayResponse\(ring \* exposure \* wb/.test(main), 'the sharpen reference carries no noise');
  const dither = mod.sensor.sensorGLSL;
  assert(/displayDither/.test(dither) && /\/ 255\./.test(dither), 'dither is one display level');

  // One exposure, many presentations: the seed (and so the grain) changes only on exposure.
  const { feed, post, u } = makeFeed();
  u.uResolution.value.set(1440, 900);
  const renderer = mockRenderer();
  feed.configure(lens('camcorder'), 0.3);
  const seeds = [];
  let exposures = 0,
    postRenders = 0;
  for (let i = 0; i < 120; i++) {
    const before = renderer.calls.filter((c) => c.obj === post.postScene).length;
    feed.display(renderer, { now: 1000 + (i * 1000) / 60, hour: 22, local: true });
    const rendered = renderer.calls.filter((c) => c.obj === post.postScene).length - before;
    exposures += rendered;
    postRenders += rendered;
    seeds.push(u.uNoiseSeed.value);
    if (!rendered && i > 0) assert.equal(seeds.at(-1), seeds.at(-2), 'presenting the same exposure again keeps its grain');
    if (rendered && i > 0) assert.equal(seeds.at(-1), seeds.at(-2) + 1, 'a new exposure draws new grain');
  }
  assert.equal(exposures, feed.samples);
  assert(postRenders === exposures);
});

// ---------------------------------------------------------------------------
// 9. Live cadence and the restrained chroma residual
// ---------------------------------------------------------------------------
await section('Live Tokyo exposes at 30 Hz; Professional and Unfiltered match the renderer', () => {
  assert.equal(mod.feed.profiles[0].rate, 30);
  assert.equal(mod.feed.profiles[1].rate, 0);
  assert.equal(mod.feed.profiles[2].rate, 0);
  for (const hz of [60, 90, 120, 144]) {
    const due = mod.feed.createFeedClock();
    let exposures = 0;
    for (let n = 0; n < hz; n++) if (due(n * (1000 / hz), 30, n === 0)) exposures++;
    assert(exposures >= 29 && exposures <= 31, `${hz} Hz renderer gives ${exposures} Live exposures/s`);
    const free = mod.feed.createFeedClock();
    let all = 0;
    for (let n = 0; n < hz; n++) if (free(n * (1000 / hz), 0, n === 0)) all++;
    assert.equal(all, hz, 'rate 0 follows the render cadence');
  }
  // Through the real feed object.
  for (const [mode, expected] of [
    [0, [29, 31]],
    [1, [60, 60]],
    [2, [60, 60]],
  ]) {
    const { feed, u } = makeFeed();
    u.uResolution.value.set(1440, 900);
    const renderer = mockRenderer();
    feed.select(mode);
    feed.configure(lens('s26ultra'), 0);
    for (let i = 0; i < 60; i++) feed.display(renderer, { now: 5000 + (i * 1000) / 60, hour: 22, local: false });
    assert(feed.samples >= expected[0] && feed.samples <= expected[1], `mode ${mode}: ${feed.samples} exposures in 60 frames`);
  }
});

await section('Chroma transmission is half-resolution and the residual quantiser is restrained', () => {
  const { RECEIVER } = mod.signal;
  const src = read('v2/feedSignal.js');
  assert(/color\.setSize\(live\?w\/2:1,live\?h\/2:1\)/.test(src), 'Cb/Cr stored at half width and height');
  assert(/RG(Format)/.test(src), 'two-channel chroma plane');
  const worstStep = (RECEIVER.step + RECEIVER.motionStep) / 255;
  assert(worstStep < 0.016, `luma step at full motion is ${(worstStep * 100).toFixed(2)} % of range`);
  assert(RECEIVER.step / 255 < 0.006, 'near-lossless at rest');
  assert(RECEIVER.deadZone > 0 && RECEIVER.deadZone < 0.5, 'dead zone smaller than half a step');
  assert(RECEIVER.soften < 0.1 && RECEIVER.soften + RECEIVER.motionSoften < 0.4, 'loop-filter softness is small');
  assert(RECEIVER.detail < 0.15 && RECEIVER.protectLow < RECEIVER.protectHigh, 'edges and lettering keep their contrast');
  assert(/sign\(delta\)\*max\(level,0\.\)\*stepY/.test(src), 'dead-zone residual quantiser');
  // JS mirror of the quantiser: residuals under ~one step collapse, errors stay under one step.
  const q = (delta, stepY) => {
    const level = Math.floor(Math.abs(delta) / stepY + 0.5 - RECEIVER.deadZone);
    return Math.sign(delta) * Math.max(level, 0) * stepY;
  };
  for (const motion of [0, 1]) {
    const stepY = (RECEIVER.step + RECEIVER.motionStep * motion) / 255;
    let worst = 0;
    for (let d = -0.05; d <= 0.05; d += 0.0003) worst = Math.max(worst, Math.abs(d - q(d, stepY)));
    assert(worst <= stepY * (1 - RECEIVER.deadZone) + 1e-9, 'quantisation error bounded by a single step');
    assert.equal(q(0.4 * stepY, stepY), 0, 'sub-step texture flattens');
  }
});

// ---------------------------------------------------------------------------
// 10. Micro-motion and displayed-pose picking
// ---------------------------------------------------------------------------
function runMotion(options, seconds, step = 1 / 60, before) {
  const m = mod.micro.createMicroMotion(options);
  before?.(m);
  const xs = [],
    ys = [];
  for (let t = 0; t < seconds; t += step) {
    m.advance(step, false);
    xs.push(m.pose.x);
    ys.push(m.pose.y);
  }
  return { m, xs, ys };
}
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

await section('Micro-motion is band-limited, small, and scaled by the profile', () => {
  const { bandSignal, MICRO } = mod.micro;
  for (const axis of [0, 1]) {
    const samples = Array.from({ length: 60000 }, (_, i) => bandSignal(i / 100, axis));
    near(rms(samples), 1, 0.04, `unit RMS on axis ${axis}`);
  }
  assert(mod.micro.createMicroMotion({ rms: 0.1, reducedMotion: false }).pose.rms === 0.1);
  assert(MICRO.tripodRms < MICRO.handheldRms);
  assert(MICRO.tripodRms < 0.05 && MICRO.handheldRms >= 0.05 && MICRO.handheldRms <= 0.25);
  const tripod = runMotion({ rms: MICRO.tripodRms, reducedMotion: false }, 120);
  const handheld = runMotion({ rms: MICRO.handheldRms, reducedMotion: false }, 120);
  near(rms(tripod.xs.slice(600)), MICRO.tripodRms, 0.2 * MICRO.tripodRms, 'tripod RMS');
  near(rms(handheld.xs.slice(600)), MICRO.handheldRms, 0.2 * MICRO.handheldRms, 'handheld RMS');
  assert(rms(handheld.xs) > 4 * rms(tripod.xs), 'tripod is much smaller');
  // Band-limited: the largest per-frame step is a small part of the excursion.
  const maxStep = Math.max(...handheld.xs.slice(1).map((v, i) => Math.abs(v - handheld.xs[i])));
  assert(maxStep < 0.04 * MICRO.handheldRms * 6, 'no jitter, only drift');
  // Every shipped profile is inside the 0.03-0.25 px range of the blueprint.
  for (const [id, { lens: l }] of Object.entries(mod.profiles.CAMERA_PROFILES)) {
    const { shake } = mod.profiles.opticsOf(l);
    assert(shake >= 0.03 && shake <= 0.25, `${id} shake ${shake}`);
  }
  // Peak excursion stays sub-pixel even at the largest handheld RMS.
  const peak = Math.max(...handheld.xs.map(Math.abs), ...handheld.ys.map(Math.abs));
  assert(peak < 0.6, `handheld peak ${peak.toFixed(3)} px`);
});

await section('Micro-motion is disabled during dragging, camera motion, reduced motion and Unfiltered', () => {
  const { MICRO } = mod.micro;
  const m = mod.micro.createMicroMotion({ rms: 0.18, reducedMotion: false });
  for (let i = 0; i < 600; i++) m.advance(1 / 60, false);
  assert(Math.hypot(m.pose.x, m.pose.y) > 0 && m.pose.gate > 0.99, 'moving at rest');
  m.configure({ dragging: true });
  let early = 0;
  for (let i = 0; i < 30; i++) {
    m.advance(1 / 60, false);
    if (i === 29) early = Math.hypot(m.pose.x, m.pose.y);
  }
  assert(early < 0.03, `half a second into a drag the shift is ${early.toFixed(4)} px`);
  for (let i = 0; i < 60; i++) m.advance(1 / 60, false);
  assert(Math.hypot(m.pose.x, m.pose.y) < 1e-3, 'fully closed while dragging');
  m.configure({ dragging: false });
  for (let i = 0; i < 60 * 4; i++) m.advance(1 / 60, false);
  assert(m.pose.gate > 0.99, 'reopens slowly after the drag');
  const suppressed = mod.micro.createMicroMotion({ rms: 0.18, reducedMotion: false });
  for (let i = 0; i < 600; i++) suppressed.advance(1 / 60, true);
  assert(Math.hypot(suppressed.pose.x, suppressed.pose.y) < 1e-6, 'camera motion also closes the gate');

  const reduced = mod.micro.createMicroMotion({ rms: 0.18, reducedMotion: true });
  for (let i = 0; i < 600; i++) {
    reduced.advance(1 / 60, false);
    assert.equal(reduced.pose.x, 0);
    assert.equal(reduced.pose.y, 0);
  }
  const unfiltered = mod.micro.createMicroMotion({ rms: 0.18, reducedMotion: false });
  unfiltered.configure({ clean: true });
  unfiltered.advance(0.5, false);
  assert.equal(unfiltered.pose.x, 0);
  assert(MICRO.closeTau < MICRO.openTau, 'closes quickly, reopens slowly');

  // The preference is followed live, including a change after construction.
  const queries = { reduce: false };
  const saved = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ get matches() { return queries.reduce; } });
  try {
    // A fresh module state: prefersReducedMotion caches the query object, not its value.
    const follow = mod.micro.createMicroMotion({ rms: 0.18 });
    for (let i = 0; i < 300; i++) follow.advance(1 / 60, false);
    assert(Math.hypot(follow.pose.x, follow.pose.y) > 0, 'moves when motion is allowed');
    queries.reduce = true;
    follow.advance(1 / 60, false);
    assert.equal(follow.pose.x, 0, 'turning on reduced motion stops it immediately');
    assert.equal(mod.micro.prefersReducedMotion(), true);
    queries.reduce = false;
    assert.equal(mod.micro.prefersReducedMotion(), false);
  } finally {
    if (saved) globalThis.matchMedia = saved;
    else delete globalThis.matchMedia;
  }
});

function sampleMicroMotionPicking(ctx, renderer, W, H, points) {
  const { camera, post, feed, scene } = ctx;
  const lensPower = mod.feed.profiles[0].barrel;
  const raycaster = new THREE.Raycaster();
  let worstDisplayed = 0, worstStale = 0, maxShift = 0, frames = 0;
  for (let i = 0; i < 900; i++) {
    camera.updateMatrixWorld();
    const before = camera.projectionMatrix.clone();
    renderer.setRenderTarget(ctx.target);
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
    assert(camera.projectionMatrix.equals(before), 'the shifted projection never leaks out of capture()');
    feed.display(renderer, { now: 8000 + (i * 1000) / 60, hour: 22, local: true });
    const shifted = camera.clone();
    shifted.projectionMatrix.elements[8] += post.displayShift.x;
    shifted.projectionMatrix.elements[9] += post.displayShift.y;
    shifted.projectionMatrixInverse.copy(shifted.projectionMatrix).invert();
    maxShift = Math.max(maxShift, Math.hypot(post.displayShift.x * (W / 2), post.displayShift.y * (H / 2)));
    if (feed.samples === frames) continue;
    frames = feed.samples;
    for (const world of points) {
      const shown = mod.lens.displayPoint(world.clone().project(shifted), lensPower);
      const picked = mod.lens.projectFrame(world.clone(), camera);
      worstDisplayed = Math.max(worstDisplayed, Math.hypot((picked.x - shown.x) * (W / 2), (picked.y - shown.y) * (H / 2)));
      mod.lens.aimFrame(raycaster, shown.clone(), camera);
      const screen = raycaster.ray.at(world.distanceTo(raycaster.ray.origin), new THREE.Vector3());
      const back = mod.lens.displayPoint(screen.project(shifted), lensPower);
      worstDisplayed = Math.max(worstDisplayed, Math.hypot((back.x - shown.x) * (W / 2), (back.y - shown.y) * (H / 2)));
      const stale = mod.lens.displayPoint(world.clone().project(camera), lensPower);
      worstStale = Math.max(worstStale, Math.hypot((stale.x - shown.x) * (W / 2), (stale.y - shown.y) * (H / 2)));
    }
  }
  return { worstDisplayed, worstStale, maxShift };
}

function assertMicroMotionGates(ctx, renderer) {
  const { camera, post, feed, scene } = ctx;
  feed.setInteraction({ dragging: true });
  for (let i = 0; i < 90; i++) {
    camera.updateMatrixWorld();
    renderer.setRenderTarget(ctx.target);
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
  }
  assert(Math.hypot(post.displayShift.x, post.displayShift.y) < 1e-6, 'no pose variation while dragging');
  feed.setInteraction({ dragging: false });
  feed.select(2);
  feed.configure(lens('pixelpro'), 0);
  for (let i = 0; i < 300; i++) {
    camera.updateMatrixWorld();
    renderer.setRenderTarget(ctx.target);
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
    assert.equal(post.displayShift.x, 0);
    assert.equal(post.displayShift.y, 0);
  }
}

await section('Micro-motion renders into the real pose and picking uses the displayed pose (<= 0.5 CSS px)', async () => {
  const W = 1440, H = 810;
  const ctx = makeFeed(W, H);
  const { camera, post, feed, scene, u } = ctx;
  u.uResolution.value.set(W, H);
  const rendered = [];
  const renderer = mockRenderer({
    onRender: (obj, cam) => obj === scene && rendered.push([cam.projectionMatrix.elements[8], cam.projectionMatrix.elements[9]]),
    reading: () => new Uint8Array(1024),
  });
  renderer.setRenderTarget(ctx.target);
  feed.select(0);
  feed.configure(lens('pixelpro'), 0);
  feed.setInteraction({ dragging: false });
  camera.position.set(0.3, 1.4, 2.2);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  post.micro.configure({ reducedMotion: false });
  const baseline = camera.projectionMatrix.clone();
  assert.deepEqual([u.uRaster.value.x, u.uRaster.value.y], [1280, 720], 'Live output sensor raster');
  const points = [
    new THREE.Vector3(0, 1, 0),
    ...[-0.92, 0, 0.92].flatMap((x) => [-0.92, 0, 0.92].map((y) => new THREE.Vector3(x, y, 0.5).unproject(camera))),
  ];
  const { worstDisplayed, worstStale, maxShift } = sampleMicroMotionPicking(ctx, renderer, W, H, points);
  assert(feed.samples >= 440 && feed.samples <= 460, 'Live exposed at 30 Hz');
  assert(maxShift > 0.02, `micro-motion actually moved the pose (${maxShift.toFixed(3)} CSS px)`);
  assert(worstDisplayed <= 0.5, `displayed-pose picking error ${worstDisplayed.toExponential(2)} CSS px`);
  assert(worstDisplayed < 1e-3, 'in fact exact to rounding');
  assert(worstStale > 5 * worstDisplayed || worstStale > 0.02, 'the test would notice a stale pose');
  assert(worstStale <= 0.6, `even a stale pose stays near half a pixel (${worstStale.toFixed(3)})`);
  assert(camera.projectionMatrix.equals(baseline));
  assert(rendered.length > 0);
  assertMicroMotionGates(ctx, renderer);
});

await section('Projection shift helper restores the physical lens even when rendering throws', () => {
  const camera = new THREE.PerspectiveCamera(50, 1.6, 0.1, 100);
  const before = camera.projectionMatrix.clone();
  const inverse = camera.projectionMatrixInverse.clone();
  const raster = new THREE.Vector2(1280, 720);
  const seen = mod.micro.withProjectionShift(camera, { x: 0.4, y: -0.3 }, raster, () => camera.projectionMatrix.elements.slice(8, 10));
  near(seen[0], (2 * 0.4) / 1280, 1e-12);
  near(seen[1], (2 * -0.3) / 720, 1e-12);
  assert(camera.projectionMatrix.equals(before) && camera.projectionMatrixInverse.equals(inverse));
  assert.throws(
    () =>
      mod.micro.withProjectionShift(camera, { x: 1, y: 1 }, raster, () => {
        throw new Error('boom');
      }),
    /boom/
  );
  assert(camera.projectionMatrix.equals(before) && camera.projectionMatrixInverse.equals(inverse));
  assert.equal(
    mod.micro.withProjectionShift(camera, { x: 0, y: 0 }, raster, () => 7),
    7
  );
});

await section('Temporal history is discarded on cuts, resizes and profile changes', async () => {
  const { feed, post, camera, scene, u, target } = makeFeed(640, 360);
  u.uResolution.value.set(640, 360);
  const renderer = mockRenderer({ reading: () => new Uint8Array(1024) });
  renderer.setRenderTarget(target);
  feed.configure(lens('camcorder'), 0);
  for (let i = 0; i < 6; i++) {
    camera.updateMatrixWorld();
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
    await new Promise((r) => setImmediate(r));
  }
  assert(post.temporal.active, 'history accumulated');
  post.micro.configure({ reducedMotion: false });
  for (let i = 0; i < 90; i++) post.micro.advance(1 / 60, false);
  assert(Math.hypot(post.micro.pose.x, post.micro.pose.y) > 0, 'micro-motion state exists before the cut');
  feed.select(1);
  assert(!post.temporal.active, 'profile change resets history');
  assert.equal(post.micro.pose.x, 0, 'and the micro-motion pose');
  assert.equal(post.micro.pose.y, 0);
  post.micro.configure({ reducedMotion: false });
  for (let i = 0; i < 6; i++) {
    camera.updateMatrixWorld();
    post.capture(renderer, scene, camera, 1 / 60, 0, false);
  }
  assert(post.temporal.active);
  post.capture(renderer, scene, camera, 0.5, 0, false); // stalled tab: stale exposure rejected
  assert(!post.temporal.active || u.uShutter.value === 0, 'no motion integration across a long gap');
  post.temporal.reset();
  assert(!post.temporal.active);
});

// ---------------------------------------------------------------------------
// 11. Lens profiles
// ---------------------------------------------------------------------------
await section('Lens profiles carry optics fields and stay backward compatible', () => {
  const { CAMERA_PROFILES, CAMERA_ORDER, opticsOf } = mod.profiles;
  assert.deepEqual(Object.keys(CAMERA_PROFILES).sort(), [...CAMERA_ORDER].sort());
  for (const id of CAMERA_ORDER) {
    const profile = CAMERA_PROFILES[id];
    assert.equal(profile.id, id);
    assert.equal(typeof profile.label, 'string');
    assert(Number.isInteger(profile.shapeId));
    for (const key of ['ca', 'bloom', 'anamorphic', 'grain', 'sharpen', 'dof', 'vig', 'exposure', 'warmth'])
      assert(Number.isFinite(profile.lens[key]), `${id}.${key}`);
    const o = opticsOf(profile.lens);
    assert(o.psf >= 0.4 && o.psf <= 0.8, `${id} psf sigma ${o.psf} output px`);
    assert(o.scatter > 0 && o.shake > 0);
    assert.equal(o.grain, profile.lens.grain, 'opticsOf only adds fields');
  }
  // Legacy lenses without the new fields still get defaults from bloom.
  const legacy = opticsOf({ ca: 0.002, bloom: 0.5, grain: 0.01 });
  assert(legacy.scatter >= 0.003 && legacy.scatter <= 0.02);
  assert.equal(legacy.psf, 0.55);
  assert.equal(legacy.shake, 0.03);
  assert.equal(opticsOf({ bloom: 9 }).scatter, 0.02);
  // The feed writes every optical uniform from the profile.
  const { feed, u } = makeFeed();
  u.uResolution.value.set(1280, 720);
  feed.configure(lens('s26ultra'), 0.5);
  near(u.uScatter.value, mod.profiles.opticsOf(lens('s26ultra')).scatter * 1.2, 1e-12);
  near(u.uPsfSigma.value, mod.profiles.opticsOf(lens('s26ultra')).psf * 1.18, 1e-12);
  assert(u.uLensCA.value <= mod.optics.OPTICS.caMaxPixels);
  assert.equal(u.uRingGlare.value, 0.5);
  assert.equal(u.uAnamorphic.value, 0, 'no anamorphic streak in Live');
  feed.select(1);
  feed.configure(lens('camcorder'), 0);
  near(u.uAnamorphic.value, lens('camcorder').anamorphic, 1e-12);
  near(u.uWhite.value, mod.tone.FULL_WELL.standard, 1e-12);
  near(u.uWhiteOut.value, mod.tone.displayWhite(mod.tone.FULL_WELL.standard), 1e-12);
});

// ---------------------------------------------------------------------------
// 12. Optional GPU compile of every Track B shader program (WebGL2)
// ---------------------------------------------------------------------------
async function gpuSection() {
  const require = createRequire(path.join(ROOT, 'package.json'));
  const { chromium } = require('playwright');
  const page = `<!doctype html><body><div id="osd-jst"></div><div id="osd-ae"></div><div id="osd-signal"></div><canvas id="c" width="640" height="360"></canvas>
<script type="module">
import * as THREE from '/assets/vendor/three@0.186.1/three.module.js';
import { createCameraPostPass } from '/experimental/src/v2/cameraPost.js';
import { createCameraFeed } from '/experimental/src/v2/cameraFeed.js';
import { CAMERA_PROFILES } from '/experimental/src/sim/cameraProfiles.js';
const errors = [];
console.error = (...a) => errors.push(a.join(' '));
const out = { errors };
try {
  const W = 640, H = 360;
  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), preserveDrawingBuffer: true });
  renderer.debug.checkShaderErrors = true;
  out.webgl2 = renderer.capabilities.isWebGL2;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(W, H) });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.2, 0.25, 0.3);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffa060 }));
  box.position.set(0, 0, -3);
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 8, 7) }));
  glare.position.set(1, 0.4, -3.2);
  scene.add(box, glare);
  const camera = new THREE.PerspectiveCamera(44, W / H, 0.05, 420);
  const post = createCameraPostPass(rt.texture, rt.depthTexture, W, H);
  const feed = createCameraFeed(post, camera);
  const lens = CAMERA_PROFILES.camcorder.lens;
  for (const mode of [0, 1, 2]) {
    feed.select(mode);
    for (let i = 0; i < 6; i++) {
      renderer.setRenderTarget(rt); renderer.clear();
      feed.configure(lens, mode === 0 ? 0.4 : 0);
      post.capture(renderer, scene, camera, 1 / 60, 0, false);
      renderer.setRenderTarget(null);
      feed.display(renderer, { now: 1000 + i * 40 + mode * 500, hour: 22, local: true });
    }
  }
  const probe = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false });
  const shoot = (seed, clean) => {
    post.uniforms.uNoiseSeed.value = seed; post.uniforms.uClean.value = clean;
    post.prepare(renderer);
    renderer.setRenderTarget(probe); renderer.render(post.postScene, post.postCam);
    const b = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(probe, 0, 0, W, H, b); return b;
  };
  const diff = (a, b) => { let s = 0, n = 0, bad = 0; for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) { s += Math.abs(a[i + k] - b[i + k]); n++; if (!Number.isFinite(a[i + k])) bad++; } return { mean: s / n, bad }; };
  feed.select(0); feed.configure(lens, 0.2);
  renderer.setRenderTarget(rt); renderer.clear(); post.capture(renderer, scene, camera, 1 / 60, 0, false);
  const a1 = shoot(7, 0), a2 = shoot(7, 0), a3 = shoot(8, 0), c1 = shoot(7, 1), c2 = shoot(8, 1);
  out.sameSeed = diff(a1, a2); out.newSeed = diff(a1, a3); out.cleanSeed = diff(c1, c2); out.cleanVsLive = diff(c1, a1);
  // A bright half-plane ends exactly at the centre of the sensor. Inspect
  // both sides, beyond the core PSF, while racking focus between the two depths.
  const split = new THREE.Scene();
  split.background = new THREE.Color(.03, .03, .03);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({color:new THREE.Color(.55, .55, .55)}));
  plane.position.set(-1, 0, -.35);
  split.add(plane);
  renderer.setRenderTarget(rt); renderer.clear(); renderer.render(split, camera);
  const u = post.uniforms;
  const controls = {uSceneTex:rt.texture, uDepthTex:rt.depthTexture, uPsfSigma:.5, uAperture:1, uLensDof:.42,
    uAutoExposure:1, uScatter:0, uResidualAo:0, uBarrel:0, uShutter:0, uSubjectExposure:0, uLensCA:0,
    uShotScale:0, uReadVar:0, uAnamorphic:0, uLensSharpen:0};
  for (const key in controls) u[key].value = controls[key];
  u.uRaster.value.set(W, H);
  const line = focus => {
    u.uFocusDist.value = focus;
    const image = shoot(7, 0);
    return [-8, -2, 1, 7].map(x => image[4 * (W * H / 2 + W / 2 + x)]);
  };
  out.edges = [0, 1].map(mobile => {
    u.uMobile.value = mobile;
    return {focused:line(.35), defocused:line(420)};
  });
  out.programs = renderer.info.programs.length;
  out.glError = renderer.getContext().getError();
} catch (e) { out.fatal = String((e && e.stack) || e); }
window.__out = out;
</script></body>`;
  const types = { '.js': 'text/javascript', '.mjs': 'text/javascript' };
  const server = http.createServer((req, res) => {
    const requested = decodeURIComponent(req.url.split('?')[0]);
    if (requested === '/h.html') {
      res.setHeader('content-type', 'text/html');
      return res.end(page);
    }
    const file = path.join(ROOT, 'site', requested);
    if (!file.startsWith(path.join(ROOT, 'site'))) return res.writeHead(403).end();
    fs.readFile(file, (error, data) => {
      if (error) return res.writeHead(404).end();
      res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream');
      res.end(data);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-gl=angle'] });
  try {
    const tab = await browser.newPage();
    await tab.goto(`http://127.0.0.1:${server.address().port}/h.html`);
    await tab.waitForFunction(() => window.__out, null, { timeout: 120000 });
    const out = await tab.evaluate(() => window.__out);
    assert(!out.fatal, out.fatal);
    assert.equal(out.webgl2, true, 'WebGL2 context');
    assert.deepEqual(out.errors, [], `shader compile errors:\n${out.errors.join('\n')}`);
    assert(out.programs >= 7, `${out.programs} programs linked (post, scatter, resolve, meter, chroma, decoder, display)`);
    assert.equal(out.glError, 0);
    assert.equal(out.sameSeed.mean, 0, 'one exposure presented twice has identical grain');
    assert(out.newSeed.mean > 1e-4, 'a new exposure draws new grain');
    assert.equal(out.cleanSeed.mean, 0, 'Unfiltered is noise free and seed independent');
    assert(out.cleanVsLive.mean > 1e-3, 'Unfiltered differs from the optical chain');
    assert.equal(out.sameSeed.bad + out.newSeed.bad + out.cleanSeed.bad + out.cleanVsLive.bad, 0, 'no NaN/Inf output');
    for (const {focused, defocused} of out.edges) {
      near(focused[0], focused[1], .015, 'a sharp foreground keeps its inside edge');
      assert(defocused[1] < focused[1] - .01, 'soft foreground reveals the background at its inside edge');
      assert(defocused[2] > focused[2] + .025, 'soft foreground spreads over focused background');
      near(defocused[0], focused[0], .01, 'uniform foreground keeps its energy');
      near(defocused[3], focused[3], .01, 'no halo beyond the aperture');
    }
    return out.programs;
  } finally {
    await browser.close();
    server.close();
  }
}

if (process.argv.includes('--gpu')) {
  await section('GPU: every Track B program compiles in WebGL2; grain follows exposure; Unfiltered is clean', async () => {
    await gpuSection();
  });
} else {
  console.log('skip  GPU shader compile (run with --gpu)');
}

console.log(`\nTrack B optical camera pipeline: ${checks} sections passed.`);
