// Offline diagnostics only. Temporal energy includes motion and flicker.
// Use the same spatial sampling grid and frame rate for each side of a pair.
import fs from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

export async function captureRoom(page, out, name, reference = false) {
  const format=reference ? {type:'png',path:out+'/'+name+'.png'} : {type:'jpeg',quality:94,path:out+'/'+name+'.jpg'};
  const image = await page.screenshot({...format,timeout:90000});
  const sample = await sharp(image).resize(120,80,{fit:'fill'}).greyscale().raw().toBuffer();
  let light=0, lo=255, hi=0;
  for (let y=16; y<64; ++y) {
    for (let x=18; x<102; ++x) {
      const value=sample[y*120+x];
      lo=Math.min(lo,value);
      hi=Math.max(hi,value);
      light+=value;
    }
  }
  assert.ok(hi-lo>=8, name+' has no visible scene contrast');
  // The luminous frosted corridor takes up nearly half a portrait
  // crop and gets brighter at night. Meter the carpet and cushion below
  // the glazing instead of treating that light source as a receiver.
  let floor=0;
  for(let y=50;y<69;y++) for(let x=25;x<86;x++) floor+=sample[y*120+x];
  return {mean:light/(84*48),lo,hi,floor:floor/(19*61)};
}

function lumaFrame(rgb, width, height) {
  assert.equal(rgb.length, width * height * 3);
  const y = new Float32Array(width * height);
  let clipped = 0, dark = 0, spread = 0, edges = 0;
  for (let i = 0; i < y.length; i++) {
    const r = rgb[3 * i], g = rgb[3 * i + 1], b = rgb[3 * i + 2];
    y[i] = .2126 * r + .7152 * g + .0722 * b;
    const high = Math.max(r, g, b);
    if (high >= 254) clipped++;
    if (high <= 1) dark++;
    spread += high - Math.min(r, g, b);
    if (i % width) edges += Math.abs(y[i] - y[i - 1]);
    if (i >= width) edges += Math.abs(y[i] - y[i - width]);
  }
  return { y, luma: mean(y), clipped: clipped / y.length, dark: dark / y.length,
    edge: edges / Math.max(1, 2 * y.length - width - height), chroma: spread / y.length };
}

function spectrum(frames, fps) {
  const power = { below2Hz: 0, from2To8Hz: 0, above8Hz: 0 };
  const n = frames.length, pixels = frames[0].y.length;
  const samples = Math.min(64, pixels);
  for (let k = 1; k <= Math.floor(n / 2); k++) {
    const freq = fps * k / n;
    const band = freq < 2 ? 'below2Hz' : freq <= 8 ? 'from2To8Hz' : 'above8Hz';
    const angles = frames.map((_, i) => i * 2 * Math.PI * k / n);
    const cosines = angles.map(Math.cos), sines = angles.map(Math.sin);
    for (let p = 0; p < samples; p++) {
      const pixel = Math.floor((p + .5) * pixels / samples);
      let re = 0, im = 0;
      for (let t = 0; t < n; t++) {
        re += frames[t].y[pixel] * cosines[t];
        im += frames[t].y[pixel] * sines[t];
      }
      const weight = 2 * k === n ? 1 : 2;
      power[band] += weight * (re * re + im * im) / (n * n * samples);
    }
  }
  return power;
}

export function measureFrames(images, width, height, timestamps = [], fps = 30) {
  assert(images.length && width > 0 && height > 0 && fps > 0);
  const frames = images.map(bytes => lumaFrame(bytes, width, height));
  const average = key => mean(frames.map(f => f[key]));
  const level = average('luma');
  const intervals = timestamps.slice(1).map((t, i) => t - timestamps[i]);
  let repeatedFrames = 0;
  for (let i = 1; i < images.length; i++) {
    if (Buffer.compare(images[i], images[i - 1]) === 0) repeatedFrames++;
  }
  return {
    frames: images.length, width, height, fps, meanLuma: level,
    exposureStdDev: Math.sqrt(mean(frames.map(f => (f.luma - level) ** 2))),
    highlightClipFraction: average('clipped'), blackClipFraction: average('dark'),
    edgeSharpness: average('edge'), chromaSpread: average('chroma'),
    temporalPower: spectrum(frames, fps), repeatedFrames,
    frameTimeOutliers: intervals.filter(ms => Math.abs(ms - 1000 / fps) > 500 / fps).length,
    maxIntervalMs: intervals.length ? Math.max(...intervals) : null,
  };
}

export async function measureMedia(file, still = false) {
  const args = ['-v', 'error', '-threads', '2', '-i', file, '-an', '-vf', 'scale=160:90:flags=area',
    '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'];
  const { stdout } = await run('ffmpeg', args, { encoding: 'buffer', windowsHide: true, maxBuffer: 8 * 1024 ** 2 });
  const size = 160 * 90 * 3;
  const count = still ? 1 : 120;
  assert.equal(stdout.length, size * count, 'Incomplete or extra frames in ' + file);
  const frames = Array.from({ length: count }, (_, i) => stdout.subarray(i * size, (i + 1) * size));
  const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'frame=best_effort_timestamp_time', '-of', 'json', file], { windowsHide: true });
  const times = JSON.parse(probe.stdout).frames.map(f => Number(f.best_effort_timestamp_time) * 1000);
  assert(times.length === count && times.every(Number.isFinite));
  return measureFrames(frames, 160, 90, times);
}

// Record successful extension requests, not just advertised capabilities.
export function trackExtensions() {
  const proto = WebGL2RenderingContext.prototype;
  const original = proto.getExtension;
  window.enabledGL = new Set();
  proto.getExtension = function (name) {
    const extension = original.call(this, name);
    if (extension) window.enabledGL.add(name);
    return extension;
  };
}

export async function collectBenchmarkEnvironment(page, flags) {
  const runtime = await page.evaluate(() => {
    const gl = qa.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpuRenderer: gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      gpuVendor: gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
      userAgent: navigator.userAgent, dpr: devicePixelRatio, rendererPixelRatio: qa.renderer.getPixelRatio(),
      uMobile: qa.post.uniforms.uMobile.value, qualityTier: qa.quality(), allocation: qa.plan,
      targetSize: { width: qa.sceneRT.width, height: qa.sceneRT.height },
      enabledExtensions: [...window.enabledGL].sort(), supportedExtensions: gl.getSupportedExtensions(),
      ...qa.stats(),
    };
  });
  assert.equal(runtime.uMobile, Number(!flags.desktop), 'Unexpected renderer path');
  const qualityMode = flags.lockQuality ? 'locked' : flags.fixed ? 'fixed-resolution' : 'adaptive';
  return { recordedAt: new Date().toISOString(), mode: flags.mode, flags, qualityMode, ...runtime };
}

export async function stampBenchmarkResults(out, environment, summary, poses = {}) {
  const resultsPath = join(out, 'results.json');
  const results = environment.mode === 'pan' ? JSON.parse(await fs.readFile(resultsPath, 'utf8')) : {};
  const { prewarm, textures, ...metadata } = environment;
  for (const [name, result] of Object.entries(results)) {
    Object.assign(result, metadata, poses[name], { targetSize: { width: result.width, height: result.height } });
  }
  results._environment = environment;
  if (summary) results._summary = summary;
  await fs.writeFile(resultsPath, JSON.stringify(results, null, 2));
  return results;
}

export async function measureStillDesk() {
  const frame = () => new Promise(requestAnimationFrame);
  let redraws = 0;
  const start = await frame();
  for (let i = 0; i < 60; i++) {
    await frame();
    if (qa.renderer.shadowMap.autoUpdate) redraws++;
  }
  return { fps: Math.round(60000 / (performance.now() - start)), redraws, scale: qa.renderer.getPixelRatio() };
}

export async function stationaryStats() {
  const gl = qa.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const times = [];
  for (let i = 0; i < 32; i++)
    times.push(await new Promise((resolve) => requestAnimationFrame(resolve)));
  const intervals = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b);
  return {
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
    fps: Math.round(31000 / (times.at(-1) - times[0])),
    medianMs: intervals[15],
    p95Ms: intervals[29],
    gardenVisible: qa.office.garden.visible,
    treeVisible: qa.splatRoom.group.children.some((m) => m.visible && m.name === 'redwood'),
    splats: qa.splatRoom.spark.display.numSplats,
    active: qa.splatRoom.spark.activeSplats,
  };
}

export async function timeDrawer(page, i) {
  await page.evaluate(() => {
    const times = (window.framesQA = []);
    function tick(t) {
      times.push(t);
      if (window.framesQA === times) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  await page.locator('.drawer-label').nth(i).click({ force: true });
  await page.waitForFunction((idx) => qa.cabinet.active === idx && !qa.cabinet.busy, i);
  const timing = await page.evaluate(() => {
    const times = window.framesQA;
    window.framesQA = null;
    const ms = times.slice(1).map((t, j) => t - times[j]).sort((a, b) => a - b);
    return { frames: ms.length, p95: Math.round(ms[Math.floor(0.95 * ms.length)]), max: Math.round(ms.at(-1)) };
  });
  console.log('drawer timings', i, timing);
}
