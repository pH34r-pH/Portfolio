import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  WeatherSystem,
  WEATHER_PRESETS,
  mapWmoCodeToPresetIndex,
} from '../site/experimental/src/v2/weatherSystem.js';
import { CITY, platePixel, streetPoint } from '../site/experimental/src/v2/cityProjection.js';
import { bookBinding } from '../site/experimental/src/v2/bookBinding.js';

// Atlas integrity and per-receiver contribution. A lost or black source can
// hide at noon and become apparent only at the day-to-night transition.
const bytes = await fs.readFile(new URL('../site/experimental/assets/v4/indirect.rgba', import.meta.url));
const size = 80 * 80;
assert.equal(bytes.length, 5 * size * 4);
for (let row = 0; row < 5; row++) {
  for (let channel = 0; channel < 4; channel++) {
    let total = 0;
    for (let p = 0; p < size; p++) total += bytes[(row * size + p) * 4 + channel];
    assert.ok(total > size, 'nonzero transport on receiver ' + row + ', light ' + channel);
  }
}

function climate(fps) {
  const system = new WeatherSystem();
  let time = 0;
  function advance(frames) {
    for (let i = 0; i < frames; i++) {
      time += 1 / fps;
      system.update(1 / fps, time, 1, 14);
    }
    return system.state;
  }
  const [rain, snow] = system.group.children;
  system.setPreset(3);
  const initial = advance(fps).film;
  const wet = advance(4 * fps).film;
  assert.ok(wet > initial && wet > 0.81 && rain.visible && !snow.visible);
  system.setPreset(0);
  const dry = advance(2 * fps);
  assert.ok(dry.film > 0.3 && dry.rain < 0.025 && !rain.visible, 'droplets remain after rain');
  const drying = dry.film;
  system.setPreset(5);
  advance(12 * fps);
  assert.ok(snow.visible && !rain.visible && dry.film < 0.02);
  system.setPreset(4);
  advance(3 * fps);
  system.lightningTimer = 0;
  assert.ok(advance(1).lightning > 0.7);
  assert.ok(advance(fps).lightning < 0.01);
  return drying;
}
assert.ok(Math.abs(climate(30) - climate(120)) < 0.015);
[0, 3, 48, 63, 95, 75].forEach((code, idx) => assert.equal(mapWmoCodeToPresetIndex(code), idx));
assert.equal(WEATHER_PRESETS.length, 6);

// All lanes must register with the source AND lie on one metric plane.
for (const x of [0.13, 0.5, 0.92]) {
  for (const y of [0.665, 0.78, 0.83, 0.88, 0.95, 0.988]) {
    const p = streetPoint(x, y);
    const [u,v] = platePixel([p.x,p.y,p.z]);
    assert.ok(Math.abs(p.y - (CITY.eye - CITY.drop)) < 1e-9);
    assert.ok(Math.hypot(u / CITY.width - x, v / CITY.height - y) < 1e-6);
  }
}

const book = bookBinding(0.04, 0.28, 0.21, 23);
book.computeBoundingBox();
for (const axis of ['x', 'y']) {
  assert.ok(Math.abs(book.boundingBox.max[axis] + book.boundingBox.min[axis]) < 1e-6);
}
assert.ok(Math.abs(book.boundingBox.min.z - 0.105) < 1e-6, 'shoulders meet both boards');
assert.ok(book.boundingBox.max.z - book.boundingBox.min.z <= 0.00241, 'close fitting spine');
console.log(
  'Indirect atlas, weather transitions, drying, lightning, street projection and shelf geometry passed.'
);
