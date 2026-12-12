// node scripts/qa_redwood_fit.mjs <held-out/day> <Brush.ply> <packed.spz> <out> [domoto-light.bin]
// Compare the two exports through the same Spark mobile renderer. No
// application tint, fog, bloom, UI, adaptive detail or camera interpolation.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const [, , folder, ply, spz, out, sidecar] = process.argv;
const meta = JSON.parse(await fs.readFile(path.join(folder, 'transforms.json'), 'utf8'));
const modules = (await fs.readFile('site/experimental/index.html', 'utf8')).match(
  /<script type="importmap">[^]*?<\/script>/
)[0];
const urls = new Map([
  ['/source.ply', ply],
  ['/packed.spz', spz],
]);
if (sidecar) urls.set('/light.bin', sidecar);
for (const frame of meta.frames) urls.set('/' + frame.file_path, path.join(folder, frame.file_path));
const site = path.resolve('site');
async function routeFile(route) {
  const { pathname, host } = new URL(route.request().url());
  if (host !== 'test.invalid') return route.abort();
  if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: modules });
  if (urls.has(pathname)) return route.fulfill({ path: urls.get(pathname) });
  const filename = path.resolve(site, '.' + pathname);
  if (!filename.startsWith(site + path.sep)) return route.abort();
  return route.fulfill({ path: filename });
}

async function render({ dataset, file, minPixelRadius, relight }) {
  const THREE = await import('three');
  const { SplatMesh, SparkRenderer } = await import('@sparkjsdev/spark');
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(dataset.w, dataset.h);
  const spark = new SparkRenderer({
    renderer,
    sortRadial: true,
    minSortIntervalMs: 24,
    maxStdDev: Math.sqrt(6.8),
    minPixelRadius,
    blurAmount: 0.17,
    maxPixelRadius: 110,
    minAlpha: 0.008,
    clipXY: 1.18,
  });
  const mesh = new SplatMesh({ url: location.origin + file, raycastable: false });
  scene.add(spark, mesh);
  await mesh.initialized;
  const camera = new THREE.PerspectiveCamera(
    THREE.MathUtils.radToDeg(dataset.camera_angle_y),
    dataset.w / dataset.h,
    0.01,
    10
  );
  const results = {};
  const sorted = () => spark.display?.mapping?.some((entry) => entry.node === mesh);
  for (const frame of dataset.frames) {
    const pose = new THREE.Matrix4().set(...frame.transform_matrix.flat());
    pose.decompose(camera.position, camera.quaternion, camera.scale);
    camera.updateMatrixWorld();
    for (let i = 0; i < 120; i++) {
      renderer.render(scene, camera);
      await new Promise(requestAnimationFrame);
      if (i > 12 && sorted()) break;
    }
    if (!sorted()) throw new Error('Spark did not sort the subject');
    results[frame.file_path] = renderer.domElement.toDataURL();
  }
  if (!relight) return { results, count: mesh.numSplats };
  // A test with the same sky, intensity, pose and exposure. Turning the
  // sun should make some green pixels lighter and others darker.
  const { attachSplatTransport } = await import('/experimental/src/v2/splatTransport.js');
  const light = await attachSplatTransport(mesh, '/light.bin');
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.canvas.width = dataset.w;
  ctx.canvas.height = dataset.h;
  async function sample(hour, x) {
    const direction = new THREE.Vector3(x, 2.1, -4.67).normalize();
    light(camera, { direction, sun: 1, sky: 0.62, hour, lamp: 0 }, 0, 0, 0);
    for (let i = 0; i < 22; i++) {
      renderer.render(scene, camera);
      await new Promise(requestAnimationFrame);
    }
    ctx.drawImage(renderer.domElement, 0, 0);
    return ctx.getImageData(0, 0, dataset.w, dataset.h).data;
  }
  const east = await sample(6.5, -3.75);
  const west = await sample(17.5, 4.89);
  let brighter = 0,
    darker = 0,
    opaque = 0;
  for (let i = 1; i < east.length; i += 4) {
    if (east[i + 2] < 224 || west[i + 2] < 224) continue;
    opaque++;
    if (east[i] - west[i] > 5) brighter++;
    if (west[i] - east[i] > 5) darker++;
  }
  return { results, count: mesh.numSplats, changes: { opaque, brighter, darker } };
}

// Composite on both black and white. A missing needle or extra halo costs
// error even where one image has transparent pixels. Exclude empty space.
async function differences({ file, a, b }) {
  async function decode(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height).data;
  }
  const [truth, raw, packed] = await Promise.all([decode(file), decode(a), decode(b)]);
  if (truth.length !== raw.length || truth.length !== packed.length) throw new Error('size mismatch');
  let n = 0;
  const sum = [0, 0, 0];
  for (let i = 0; i < truth.length; i += 4) {
    if (!(truth[i + 3] || raw[i + 3] || packed[i + 3])) continue;
    for (const background of [0, 255])
      for (let c = 0; c < 3; ++c) {
        const x = ((truth[i + c] - background) * truth[i + 3]) / 255;
        const y = ((raw[i + c] - background) * raw[i + 3]) / 255;
        const z = ((packed[i + c] - background) * packed[i + 3]) / 255;
        sum[0] += Math.abs(x - y);
        sum[1] += Math.abs(x - z);
        sum[2] += Math.abs(y - z);
        ++n;
      }
  }
  return { pixels: n / 6, meanAbsoluteError: sum.map((value) => Number((value / n).toFixed(3))) };
}

async function evaluate(browser, key, file) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 650));
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/*', routeFile);
  await page.goto('https://test.invalid/');
  const minPixelRadius = Number(process.env.MIN_RADIUS || 1);
  const relight = !!sidecar && key === 'spz';
  const { results, count, changes } = await page.evaluate(render, {
    dataset: meta,
    file,
    minPixelRadius,
    relight,
  });
  if (relight) {
    console.log('Constant exposure, green channel change >5', changes);
    assert.ok(Math.min(changes.brighter, changes.darker) > changes.opaque * 0.01, 'Local sun response');
  }
  assert.deepEqual(errors, []);
  assert.ok(count > 0);
  console.log(key, count);
  for (const [name, data] of Object.entries(results)) {
    const png = Buffer.from(data.split(',')[1], 'base64');
    await fs.writeFile(path.join(out, key + '-' + path.basename(name)), png);
  }
  await page.close();
  return results;
}

await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
});
try {
  const raw = await evaluate(browser, 'ply', '/source.ply');
  const packed = await evaluate(browser, 'spz', '/packed.spz');
  const page = await browser.newPage();
  await page.route('**/*', routeFile);
  await page.goto('https://test.invalid/');
  const metrics = {};
  for (const file of Object.keys(raw)) {
    metrics[file] = await page.evaluate(differences, { file, a: raw[file], b: packed[file] });
  }
  console.log('MAE on 0-255 scale, source/PLY, source/SPZ, PLY/SPZ', metrics);
  await fs.writeFile(path.join(out, 'metrics.json'), JSON.stringify(metrics, null, 2));
} finally {
  await browser.close();
}
