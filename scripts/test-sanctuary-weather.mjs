import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  WeatherSystem,
  WEATHER_PRESETS,
  mapWmoCodeToPresetIndex,
} from '../site/experimental/src/v2/weatherSystem.js';
import { plateToWorld } from '../site/experimental/src/v2/shinjuku.js';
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

// Invert the exterior projection across every lane, including the portion
// below the normal field where photo coordinates compress towards the sill.
for (const x of [0.13, 0.5, 0.92]) {
  for (const y of [0.665, 0.78, 0.83, 0.88, 0.95, 0.988]) {
    const p = plateToWorld(x, y);
    const u = 0.5 + Math.atan2(p.x, -p.z - 1.8) / (Math.PI * 0.96);
    const slope = (1.34 - p.y) / Math.hypot(p.x, p.z + 1.8);
    const v = 0.43 + (((0.9 * 26) / 44) * Math.atan(1.23 * slope)) / 1.23;
    assert.ok(Math.hypot(u - x, v - y) < 1e-6);
  }
}

const book = bookBinding(0.04, 0.28, 0.21, 23);
book.computeBoundingBox();
assert.equal(book.groups.length, 6);
for (const axis of ['x', 'y', 'z']) {
  assert.ok(Math.abs(book.boundingBox.max[axis] + book.boundingBox.min[axis]) < 1e-6);
}
console.log(
  'Indirect atlas, weather transitions, drying, lightning, street projection and shelf geometry passed.'
);
