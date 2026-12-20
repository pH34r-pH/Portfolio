// node scripts/test-sanctuary-soil-field.mjs [--require-gpu]
// Use the installed Windows Chrome (or CHROME_PATH) for hardware WebGPU.
// The test serves two local modules through Playwright's route handler.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { FIELD_LEVELS, pitch, TILE_SAMPLES, TILE_SIDE } from '../site/experimental/src/v2/fieldTiles.js';

async function sample({ jobs, checks }) {
  const { createSoilGenerator } = await import('/soilFieldGPU.js');
  const base = new Float32Array(512 * 512 * 4);
  for (let i = 0; i < base.length; i += 4) {
    base[i] = .35;
    base[i + 2] = .5;
  }
  const generator = await createSoilGenerator(base);
  if (!generator) return null;
  try {
    const [all, repeat] = await Promise.all([
      generator.generate(jobs),
      generator.generate([jobs.at(-1)]),
    ]);
    const last = all.subarray(all.length - repeat.length);
    return {
      count: all.length,
      same: repeat.length > 0 && repeat.every((x, i) => x === last[i]),
      // Return one page per level, plus the tiles on and outside the rim.
      pages: Array.from(all.subarray(0, checks * repeat.length)),
    };
  } finally {
    generator.dispose();
  }
}

function checkPage(page, { x, z, step }) {
  const elevations = [];
  for (let cell = 0; cell < TILE_SAMPLES; cell++) {
    const px = x + (cell % TILE_SIDE + .5) * step;
    const pz = z + (Math.floor(cell / TILE_SIDE) + .5) * step;
    const [u, y, v, nx, nz, r, g, b] = page.slice(8 * cell, 8 * cell + 8);
    const margin = .28 * step * Math.hypot(1/.165, 1/.115);
    const radius = Math.hypot(px / .165, pz / .115);
    if (radius > 1 + margin || (y===0 && radius >= 1-margin)) {
      assert.equal(y, 0, 'unused cell was not cleared');
      continue;
    }
    assert.ok(Math.max(Math.abs(u-px),Math.abs(v-pz)) <= .28 * step + 1e-7, 'cell position or order');
    assert.ok(y >= .35015 && y <= .35110, 'lift above the flat bed');
    assert.ok(nx * nx + nz * nz < 1, 'normal must admit a positive vertical component');
    assert.ok([r, g, b].every(c => c > 0 && c < 1), 'linear soil albedo');
    elevations.push(y);
  }
  return elevations;
}

function verify({ count, same, pages }, jobs) {
  assert.equal(count, jobs.length * TILE_SAMPLES * 8);
  assert.ok(same, 'a queued request must reproduce the same tile');
  const heights = jobs.slice(0, FIELD_LEVELS + 2).map((job, i) =>
    checkPage(pages.slice(i * TILE_SAMPLES * 8, (i + 1) * TILE_SAMPLES * 8), job));
  const fine = heights[FIELD_LEVELS - 1];
  assert.equal(fine.length, TILE_SAMPLES);
  assert.ok(Math.max(...fine) - Math.min(...fine) > .00025, 'submillimetre detail missing');
  assert.ok(heights[FIELD_LEVELS].length > 0 && heights[FIELD_LEVELS].length < TILE_SAMPLES);
  assert.equal(heights[FIELD_LEVELS + 1].length, 0);
}

const jobs = Array.from({ length: 128 }, (_, i) => ({
  x: .048,
  z: -.008 + i * .0016,
  step: pitch(Math.min(i, FIELD_LEVELS - 1)),
}));
jobs[FIELD_LEVELS].x = .164;
jobs[FIELD_LEVELS].step = pitch(9);
jobs[FIELD_LEVELS + 1].x = -.18;
const installed = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || (existsSync(installed) ? installed : undefined),
});
try {
  const page = await browser.newPage();
  const warnings = [];
  page.on('console', m => {
    if (m.text().includes('Keeping the original soil surface')) warnings.push(m.text());
  });
  await page.route('**/*', route => {
    const file = new URL(route.request().url()).pathname;
    if (file === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (!['/fieldTiles.js', '/soilFieldGPU.js'].includes(file)) return route.abort();
    return route.fulfill({ path: 'site/experimental/src/v2' + file });
  });
  await page.goto('https://test.invalid/');
  const result = await page.evaluate(sample, { jobs, checks: FIELD_LEVELS + 2 });
  assert.deepEqual(warnings, [], 'WebGPU initialization failed after adapter selection');
  if (result) {
    verify(result, jobs);
    console.log('Soil field passed on hardware WebGPU, 128 tiles across 12 levels down to 0.025 mm');
  } else {
    assert.ok(!process.argv.includes('--require-gpu'), 'No hardware WebGPU adapter');
    console.log('Skipping soil field GPU checks because hardware WebGPU is unavailable');
  }
} finally {
  await browser.close();
}
