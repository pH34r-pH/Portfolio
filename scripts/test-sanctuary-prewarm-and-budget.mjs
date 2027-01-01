// CPU-only. Use real Three objects with a recording renderer and no filesystem writes.
import assert from 'node:assert/strict';
import fs, { readFile } from 'node:fs/promises';
import { parse } from 'acorn';
import sharp from 'sharp';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { prepareMaterials, computeVariantKey, withSavedRendererState } from '../site/experimental/src/v2/prepareMaterials.js';
import { allocationPlan, setRenderProfile, createRenderBudget, renderRatio, createRenderInstrumentation, hdrAvailable }
  from '../site/experimental/src/v2/renderBudget.js';
import { createTextureLibrary, materialBytes } from '../site/experimental/src/v2/pbrTextures.js';
import { parseQaFlags, replaceChecked, transformMainForQa, dispatchSuite, stampBenchmarkResults } from './qa_sanctuary.mjs';
import { instrument } from './sanctuary-camera-study.mjs';

async function checkAnchors() {
  const source = await readFile(new URL('../site/experimental/src/v2/main.js', import.meta.url), 'utf8');
  const flags = parseQaFlags(['--pan', '--desktop', '--fixed']);
  assert(flags.desktop && flags.fixed && !flags.lockQuality && flags.mode === 'pan');
  assert(!parseQaFlags(['--pan']).desktop);
  for (const option of ['--pan', '--tree', '--camera-study', '--production-study']) {
    const config = parseQaFlags([option, '--lock-quality']);
    const script = transformMainForQa(source, config, instrument);
    parse(script, { ecmaVersion: 'latest', sourceType: 'module' });
    assert(script.includes('locked:true'));
  }
  for (const bad of ['', 'anchoranchor']) assert.throws(() => replaceChecked(bad, 'anchor', 'new', 'test'));
  assert.throws(() => transformMainForQa(source.replace('selectDemo(0, false);', ''), flags));
}

// Exercise the unmodified nine-pose runner and its incremental results file
// in memory. A desktop-default dispatch would try the unrelated drawer UI.
async function checkPanDispatch() {
  const flags = parseQaFlags(['--pan', '--desktop', '--fixed']);
  const environment = { mode: flags.mode, flags, uMobile: 0, userAgent: 'desktop', dpr: 1,
    enabledExtensions: ['parallel'], gpuRenderer: 'unit', qualityTier: { tier: 'full' } };
  const page = {
    waitForFunction() {}, waitForTimeout() {}, locator: () => ({ click() {} }),
    setViewportSize(size) { assert.deepEqual(size, { width: 1280, height: 720 }); },
    evaluate(fn) { return fn.name === 'reveal' ? { programsAdded: 0 } : { width: 1280, height: 720 }; },
  };
  const { writeFile, readFile } = fs;
  const log = console.log;
  let data;
  try {
    console.log = () => {};
    fs.writeFile = async (_, content) => { data = content; };
    fs.readFile = async () => data;
    await dispatchSuite(flags.mode, { flags, page, shot() {}, out: 'memory' });
    assert.equal(Object.keys(JSON.parse(data)).length, 9);
    const stamped = await stampBenchmarkResults('memory', environment);
    assert.equal(stamped.corner1.uMobile, 0);
    assert.deepEqual(stamped.bonsai.enabledExtensions, ['parallel']);
    assert.deepEqual(stamped.shelf.targetSize, { width: 1280, height: 720 });
  } finally {
    Object.assign(fs, { readFile, writeFile });
    console.log = log;
  }
}

function rendererDouble() {
  const prior = new THREE.WebGLRenderTarget(64, 64);
  let target = prior;
  const compiles = [], draws = [];
  return {
    prior, compiles, draws, extensions: { has: () => true },
    shadowMap: { enabled: true, autoUpdate: false, needsUpdate: true },
    getRenderTarget: () => target, setRenderTarget(t) { target = t; },
    compileAsync(root, camera, scene) {
      assert.equal(target.texture.type, THREE.HalfFloatType);
      root.traverse(node => assert(!node.isLight));
      return new Promise(resolve => compiles.push({ resolve, scene, root }));
    },
    render(stage, view) {
      assert.equal(target.width, 16);
      assert.equal(stage.children.filter(n => n.castShadow && n.isLight).length, 1);
      draws.push(view);
    },
  };
}

async function checkQueue() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), room = new THREE.Group();
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const geometry = new THREE.BoxGeometry(), mesh = new THREE.Mesh(geometry, material);
  const instances = new THREE.InstancedMesh(geometry, material, 2);
  instances.setColorAt(0, new THREE.Color('red'));
  room.add(mesh, instances, mesh.clone(), light);
  scene.add(room);
  const renderer = rendererDouble();
  const prepare = prepareMaterials(renderer, scene, camera, {}, { room });
  prepare(false);
  assert.equal(prepare.stats().uniqueVariantsQueued, 2);
  assert.equal(renderer.compiles[0].scene, scene);
  assert.equal(renderer.getRenderTarget(), renderer.prior);
  assert(renderer.compiles[0].root.children[1].instanceColor);
  prepare.onContextLost();
  prepare.invalidate();
  prepare(false);
  renderer.compiles[0].resolve();
  await Promise.resolve();
  assert.equal(prepare.stats().pendingCompiles, 1);
  assert.equal(prepare.stats().remainingWarmDraws, 0);
  renderer.compiles[1].resolve();
  await Promise.resolve();
  prepare(false);
  assert.equal(renderer.draws.length, 1);
  assert.notEqual(renderer.draws[0], camera);
  assert.equal(mesh.parent, room);
  assert.equal(light.shadow.map, null);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(renderer.getRenderTarget(), renderer.prior);
  const key = computeVariantKey(mesh, material);
  mesh.castShadow = true;
  assert.notEqual(key, computeVariantKey(mesh, material));
  const second = computeVariantKey(mesh, material);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1], 4));
  assert.notEqual(second, computeVariantKey(mesh, material));
  const done = prepare.prioritize([room]);
  prepare(false);
  renderer.compiles.at(-1).resolve();
  await Promise.resolve();
  prepare(false);
  await done;
  assert.equal(renderer.draws.length, 2);
  assert.throws(() => withSavedRendererState(renderer, camera, () => {
    camera.position.z = 10;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(null);
    throw Error('draw failed');
  }), /draw failed/);
  assert.equal(camera.position.z, 0);
  assert(renderer.shadowMap.needsUpdate);
  assert.equal(renderer.getRenderTarget(), renderer.prior);
}

async function checkTextures(mobile) {
  const original = THREE.ImageLoader.prototype.load;
  const waiting = [], uploads = [];
  const renderer = { capabilities: { getMaxAnisotropy: () => 8 }, initTexture: tex => uploads.push(tex) };
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }) }) };
  THREE.ImageLoader.prototype.load = (url, onLoad) => waiting.push({ url, onLoad });
  try {
    const textures = createTextureLibrary(renderer, mobile);
    const standard = new Set();
    let transfer = 0;
    textures.prioritize('botany');
    textures.warmBatch();
    assert.equal(waiting.length, 2);
    assert(waiting[0].url.includes('bark'));
    assert.equal(uploads.length, 0);
    for (let i = 0; i < 40; i++) {
      for (const { url, onLoad } of waiting.splice(0)) {
        const bytes = await readFile(new URL(url));
        const image = await sharp(bytes).metadata();
        if (/(carpet|hemp|walnut|grey_slate)_/.test(url)) {
          assert.equal(url.includes('/mobile/'), mobile);
          assert.equal(image.width, mobile ? 1024 : 2048);
          assert.equal(image.height, image.width);
          standard.add(url);
          transfer += bytes.length;
        }
        onLoad(image);
      }
      const before = uploads.length;
      textures.warmBatch();
      assert(uploads.length - before <= 1);
    }
    const stats = textures.getMemoryStats();
    assert.equal(stats.uploaded, stats.total);
    assert.equal(standard.size, 12);
    assert(transfer <= (mobile ? 6 : 16) * 1024 ** 2);
    assert.equal(stats.standardBytes, materialBytes(mobile));
    if (mobile) assert(uploads.every(tex => Math.max(tex.image.width, tex.image.height) <= 1024));
    assert.equal(textures.wood.map.userData.reflectiveFinish, true);
    assert.equal(textures.slate.map.userData.gain, 3.2);
    assert.equal(textures.wood.map.colorSpace, THREE.SRGBColorSpace);
    assert.equal(textures.wood.normalMap.colorSpace, THREE.NoColorSpace);
    textures.onContextLost();
    textures.invalidate();
    textures.warmBatch();
    assert.equal(textures.getMemoryStats().uploaded, 1);
  } finally {
    THREE.ImageLoader.prototype.load = original;
    delete globalThis.document;
  }
}

function checkProfiles() {
  const plan=allocationPlan(true);
  assert.equal(setRenderProfile(plan,'?target=1000'),false);
  for (const target of [120,144]) {
    const p={...plan};
    assert.ok(setRenderProfile(p,'?target='+target));
    assert.equal(p.pixels,plan.pixels);
    const budget=createRenderBudget(432,768,1.72,p);
    for (let i=0; i<3; i++) assert.equal(budget(target,true,12),null);
    assert.ok(budget(target,true,12)<1.72,'Reduce resolution if GPU time misses the refresh budget');
    assert.ok(budget.detail<1);
    for (let i=0; i<24; i++) budget(target,true,5);
    assert.equal(budget.detail,1);
  }
  assert.ok(setRenderProfile(plan,'?render=4k&target=120'));
  assert.equal(renderRatio(432,768,5,true,plan),5);
  assert.equal(renderRatio(432,768,2,true,plan),2,'Respect the real panel');
  const fixed=createRenderBudget(432,768,5,plan);
  for(let i=0; i<12; i++) assert.equal(fixed(16,true),null);
  assert.ok(fixed.detail<1);
}

function checkBudget() {
  const plan = allocationPlan(true, { deviceMemory: 4 });
  assert(plan.temporalBytes <= 24 * 1024 ** 2 && plan.shadowSize === 1024 && plan.reflectionLimit <= 300);
  assert(materialBytes(true) <= 64 * 1024 ** 2 && materialBytes(false) > 255 * 1024 ** 2);
  const ratio = renderRatio(430, 932, 3, true, plan);
  assert(Math.floor(430 * ratio) * Math.floor(932 * ratio) <= 1000000);
  const budget = createRenderBudget(1280, 720, 1, plan);
  assert.equal(budget.detail, .77);
  for (let i = 0; i < 3; i++) assert.equal(budget(60, true, 50), null);
  assert.equal(budget(60, true, 50), Math.sqrt(640000 / (1280 * 720)));
  const locked = createRenderBudget(1280, 720, 1, { ...plan, locked: true });
  for (let i = 0; i < 20; i++) assert.equal(locked(12, true), null);
  assert.equal(locked.detail, 1);
  const renderer = rendererDouble();
  renderer.capabilities = { maxTextures: 16 };
  renderer.getContext = () => ({ checkFramebufferStatus: () => 0, FRAMEBUFFER_COMPLETE: 1 });
  assert(!hdrAvailable(renderer, {}));
  assert.equal(renderer.getRenderTarget(), renderer.prior);
}

function checkTimers() {
  let discarded = 0, disjoint = true;
  const gl = { getExtension: () => ({}), isContextLost: () => false, createQuery: () => ({}),
    beginQuery() {}, endQuery() {}, deleteQuery() { discarded++; },
    getParameter: () => disjoint, QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    getQueryParameter: (_, kind) => kind === 1 || 32000000 };
  const metrics = createRenderInstrumentation({ getContext: () => gl });
  for (let i = 0; i < 2; i++) metrics.measure('frame', () => {}, true);
  metrics.poll();
  assert.equal(discarded, 2);
  assert.equal(metrics.snapshot().frame.disjointDiscarded, 2);
  disjoint = false;
  metrics.measure('frame', () => {}, true);
  assert.equal(metrics.gpuPressure(), 0);
  metrics.poll();
  assert.equal(metrics.gpuPressure(), 32);
  assert.equal(metrics.gpuPressure(), 0);
}

await checkAnchors();
await checkPanDispatch();
await checkQueue();
await checkTextures(true);
await checkTextures(false);
checkProfiles();
checkBudget();
checkTimers();
console.log('PASS QA anchors, variant prewarm, context recovery, disjoint timers and mobile map budget.');
