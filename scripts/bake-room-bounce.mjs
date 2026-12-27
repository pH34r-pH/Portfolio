// node scripts/bake-room-bounce.mjs [--rays=8192] [--check]
// Trace the soft light of the furnished Sanctuary into assets/v4/room-bounce.bin.
// Run it again after moving furniture, changing SCAN_GAIN or the finish of a
// large surface. The site must be available locally. Nothing is uploaded.
// --check traces a coarse version and compares it with the committed file.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import {
  BOUNCE_BYTES, BOUNCE_FLOATS, BOUNCE_GRID, BOUNCE_MIN, BOUNCE_SIZE, BOUNCE_SOURCES,
} from '../site/experimental/src/v2/bounceVolume.js';
import { PANE_KIND, SOURCES, buildTree, createTracer, share, traceProbe } from './room-tracer.mjs';

const output = new URL('../site/experimental/assets/v4/room-bounce.bin', import.meta.url);
const [nx, ny, nz] = BOUNCE_GRID, cells = nx * ny * nz, stride = SOURCES * BOUNCE_FLOATS + 1;

export function cellCentre(i) {
  const at = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / nx / ny)];
  return at.map((v, k) => BOUNCE_MIN[k] + ((v + 0.5) / BOUNCE_GRID[k]) * BOUNCE_SIZE[k]);
}

// ---------------------------------------------------------------------------
// Export the live room
// ---------------------------------------------------------------------------
async function openRoom(browser) {
  const { installRoutes, parseQaFlags } = await import('./qa_sanctuary.mjs');
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.setDefaultTimeout(180000);
  await installRoutes(page, parseQaFlags(['--desktop', '--fixed', '--lock-quality']), new Map());
  const body = readFileSync(new URL('./room-export.mjs', import.meta.url), 'utf8');
  await page.route('**/room-export.mjs', (route) => route.fulfill({ body, contentType: 'text/javascript' }));
  await page.goto('https://test.invalid/experimental/');
  const ready = () => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1;
  await page.waitForFunction(ready);
  // Visit the bonsai, office and garden so that every scan is on hand, then
  // put the toys away and light the lamps.
  await page.keyboard.press('5');
  await page.waitForFunction(() => qa.cabinet.parked);
  await page.keyboard.press('v');
  await page.waitForTimeout(3000);
  await page.keyboard.press('v');
  await page.waitForFunction(() => qa.office.garden.visible);
  await page.evaluate(() => qa.setSky(21, 0));
  await page.waitForFunction(() => qa.sunLight.intensity < 0.01 && qa.office.hallwaySpot.intensity > 2.2);
  await page.waitForTimeout(3000);
  return page;
}

export async function exportRoom() {
  const { launchBrowser } = await import('./sanctuary-gpu-browser.mjs');
  const browser = await launchBrowser(['--enable-unsafe-swiftshader']);
  try {
    const page = await openRoom(browser);
    const info = await page.evaluate(async () => {
      window.roomExport = await import('https://test.invalid/room-export.mjs');
      return window.roomExport.collect(window.qa);
    });
    const arrays = {}, step = 3e6;
    for (const [key, size] of Object.entries(info.sizes)) {
      const pieces = [];
      for (let at = 0; at < size; at += step) {
        const text = await page.evaluate(([k, offset, length]) => window.roomExport.slice(k, offset, length), [key, at, step]);
        pieces.push(Buffer.from(text, 'base64'));
      }
      const bytes = Buffer.concat(pieces);
      arrays[key] = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    }
    return { ...info, ...arrays };
  } finally {
    await browser.close();
  }
}

export function sceneOf({ points, albedo, emission, kind }) {
  for (let i = 0; i < kind.length; i++) if (kind[i] === PANE_KIND) emission.fill(1, 3 * i, 3 * i + 3);
  return { tree: buildTree(points), albedo: share(albedo), emission: share(emission), kind: share(kind) };
}

// ---------------------------------------------------------------------------
// Trace
// ---------------------------------------------------------------------------
if (!isMainThread) {
  const tracer = createTracer(workerData);
  parentPort.on('message', ({ start, end, rays }) => {
    const out = new Float32Array((end - start) * stride);
    for (let i = start; i < end; i++) out.set(traceProbe(tracer, cellCentre(i), rays, i + 1), (i - start) * stride);
    parentPort.postMessage({ start, out }, [out.buffer]);
  });
}

async function traceCells(scene, rays) {
  const probes = new Float32Array(cells * stride), jobs = [];
  for (let start = 0; start < cells; start += 24) jobs.push({ start, end: Math.min(cells, start + 24), rays });
  const count = Math.max(2, cpus().length - 4);
  const workers = Array.from({ length: count }, () => new Worker(fileURLToPath(import.meta.url), { workerData: scene }));
  let left = jobs.length;
  await new Promise((resolve, reject) => {
    for (const worker of workers) {
      const give = () => jobs.length && worker.postMessage(jobs.pop());
      worker.on('error', reject);
      worker.on('message', ({ start, out }) => {
        probes.set(out, start * stride);
        if (--left) give();
        else resolve();
      });
      give();
    }
  });
  await Promise.all(workers.map((worker) => worker.terminate()));
  return probes;
}

// Cells inside furniture mostly see the backs of its panels. Fill them from
// their open neighbours, so interpolation never picks up their darkness.
function fillBuried(probes) {
  const open = Uint8Array.from({ length: cells }, (_, i) => Number(probes[(i + 1) * stride - 1] <= 0.22));
  const buried = open.filter((v) => !v).length;
  const steps = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((s) => [s, s.map((v) => -v)]);
  const neighbours = (i) => steps.map(([x, y, z]) => [(i % nx) + x, (Math.floor(i / nx) % ny) + y, Math.floor(i / nx / ny) + z])
    .filter(([x, y, z]) => x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)
    .map(([x, y, z]) => x + nx * (y + ny * z)).filter((k) => open[k]);
  for (let pass = 0; pass < 8; pass++) {
    const found = [];
    for (let i = 0; i < cells; i++) if (!open[i] && neighbours(i).length) found.push([i, neighbours(i)]);
    for (const [i, from] of found) {
      for (let k = 0; k < stride - 1; k++) probes[i * stride + k] = from.reduce((s, j) => s + probes[j * stride + k], 0) / from.length;
    }
    for (const [i] of found) open[i] = 1;
  }
  return buried;
}

function pack(probes) {
  const halves = new Uint16Array(BOUNCE_BYTES / 2);
  for (let s = 0; s < SOURCES; s++) {
    for (let i = 0; i < cells; i++) {
      for (let k = 0; k < BOUNCE_FLOATS; k++) {
        const value = probes[i * stride + s * BOUNCE_FLOATS + k];
        assert.ok(Number.isFinite(value), 'Bounce light must be finite');
        halves[(s * cells + i) * BOUNCE_FLOATS + k] = THREE.DataUtils.toHalfFloat(value);
      }
    }
  }
  return halves;
}

// Average level of each source, for the fallback in nativeBounce.js.
export function levels(halves) {
  return Object.fromEntries(BOUNCE_SOURCES.map((id, s) => {
    let sum = 0;
    for (let i = 0; i < cells; i++) {
      const at = (s * cells + i) * BOUNCE_FLOATS;
      const [r, g, b] = [0, 4, 8].map((c) => THREE.DataUtils.fromHalfFloat(halves[at + c]));
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    return [id, sum / cells];
  }));
}

async function main() {
  assert.equal(SOURCES, BOUNCE_SOURCES.length);
  const check = process.argv.includes('--check');
  const rays = Number(process.argv.find((a) => a.startsWith('--rays='))?.slice(7) ?? (check ? 512 : 8192));
  const room = await exportRoom();
  console.log(room.triangles, 'triangles');
  for (const { name, area, reflectance } of room.surfaces.slice(0, 24)) {
    console.log(`${(100 * reflectance).toFixed(2).padStart(7)}%  ${area.toFixed(2).padStart(6)} m2  ${name}`);
  }
  const started = performance.now(), probes = await traceCells(sceneOf(room), rays);
  console.log(cells, 'cells x', rays, 'rays in', ((performance.now() - started) / 1000).toFixed(1), 's,', fillBuried(probes), 'buried');
  const halves = pack(probes), level = levels(halves);
  console.log(level);
  if (!check) {
    writeFileSync(output, Buffer.from(halves.buffer));
    console.log('Wrote', halves.byteLength, 'bytes');
    return;
  }
  const bytes = readFileSync(output);
  const committed = levels(new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  for (const id of BOUNCE_SOURCES) {
    assert.ok(Math.abs(level[id] / committed[id] - 1) < 0.08, `Bake the bounce light again: ${id} has changed`);
  }
  console.log('Bounce light matches the room');
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) await main();
