// node scripts/test-room-bounce.mjs
// Soft light, surface reflectance and night levels of the native Sanctuary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  BOUNCE_BYTES, BOUNCE_FLOATS, BOUNCE_GRID, BOUNCE_MIN, BOUNCE_SIZE, BOUNCE_SOURCES, CITY, PANE,
  bounceIrradiance, bouncePowers,
} from '../site/experimental/src/v2/bounceVolume.js';
import {
  HALL, LAMP, REFLECTANCE, SCAN_GAIN, SUN_SAMPLES, hallCorners, luminance, rectangleFormFactor, solarDirection,
} from '../site/experimental/src/v2/roomGeometrySpec.js';
import { LEVEL } from '../site/experimental/src/v2/nativeBounce.js';
import { SUN_SHADOW, shadowTaps, shadowWGSL } from '../site/experimental/src/v2/nativeShadow.js';
import { LOCAL_TONE, toneStrength } from '../site/experimental/src/v2/nativeTone.js';
import { inspectionGain } from '../site/experimental/src/v2/nativeCamera.js';
import { METER_LAW } from '../site/experimental/src/v2/cameraMeter.js';
import { sourceBalance } from '../site/experimental/src/v2/sourceBalance.js';
import { levels } from './bake-room-bounce.mjs';
import { FITTING_KIND, PANE_KIND, SOURCES, buildTree, createTracer, traceProbe, traceSurface } from './room-tracer.mjs';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} against ${b}`);
const source = (name) => readFileSync(new URL('../site/experimental/src/v2/' + name, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// The tracer, against cases with exact answers
// ---------------------------------------------------------------------------
function room(quads) {
  const points = quads.flatMap(({ corners: [a, b, c, d] }) => [a, b, c, a, c, d].flat());
  const twice = (key) => Float32Array.from(quads.flatMap((q) => [...q[key], ...q[key]]));
  const kind = Float32Array.from(quads.flatMap(({ kind: k }) => [k, k]));
  return createTracer({ tree: buildTree(points), albedo: twice('albedo'), emission: twice('emission'), kind });
}
const [x, y, z] = [1.9, 3, 1.9];
const walls = [
  [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]], [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]],
  [[-x, 0, -z], [-x, y, -z], [x, y, -z], [x, 0, -z]], [[-x, 0, z], [x, 0, z], [x, y, z], [-x, y, z]],
  [[-x, 0, -z], [-x, 0, z], [-x, y, z], [-x, y, -z]], [[x, 0, -z], [x, y, -z], [x, y, z], [x, 0, z]],
];
const panes = BOUNCE_SOURCES.indexOf('hall');

// Every wall glows and returns half of what it gets, so any point sees the
// sum of a geometric series, cut off after seven surfaces.
const furnace = room(walls.map((corners) => ({ corners, albedo: [.5, .5, .5], emission: [1, 1, 1], kind: PANE_KIND })));
const glow = traceProbe(furnace, [.3, 1.2, -.4], 4000, 1);
near(glow[panes * BOUNCE_FLOATS], 2 - .5 ** 6, .02, 'Energy in a glowing box');
near(glow[panes * BOUNCE_FLOATS + 1], 0, .02, 'Even light has no direction');

// The corridor pane alone in a black room, against Lambert's formula.
const lit = [false, true].map((upper) => ({ corners: hallCorners(upper), albedo: [0, 0, 0], emission: [1, 1, 1], kind: FITTING_KIND }));
const dark = walls.map((corners) => ({ corners, albedo: [0, 0, 0], emission: [0, 0, 0], kind: 0 }));
const paneOnly = room([...dark, ...lit]), at = [.4, .02, .3], up = [0, 1, 0];
const trims = BOUNCE_SOURCES.indexOf('trim');
const exact = [false, true].reduce((sum, upper) => sum + rectangleFormFactor(at, hallCorners(upper))[1], 0) / Math.PI;
near(traceSurface(paneOnly, at, up, 60000, 3)[3 * trims], Math.abs(exact), .004, 'Light from the pane on the floor');

// ---------------------------------------------------------------------------
// The committed volume
// ---------------------------------------------------------------------------
const bytes = readFileSync(new URL('../site/experimental/assets/v4/room-bounce.bin', import.meta.url));
assert.equal(bytes.length, BOUNCE_BYTES);
assert.equal(SOURCES, BOUNCE_SOURCES.length);
const halves = new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
const [nx, ny, nz] = BOUNCE_GRID, cells = nx * ny * nz;
const value = (s, cell, k) => THREE.DataUtils.fromHalfFloat(halves[(s * cells + cell) * BOUNCE_FLOATS + k]);
for (let s = 0; s < SOURCES; s++) {
  for (let cell = 0; cell < cells; cell++) {
    for (let c = 0; c < 3; c++) {
      const [mean, ...moment] = [0, 1, 2, 3].map((k) => value(s, cell, 4 * c + k));
      assert.ok(mean >= 0 && moment.every(Number.isFinite), 'Radiance is finite and never negative');
      assert.ok(Math.hypot(...moment) <= mean * 1.002 + 1e-6, 'A mean direction cannot outweigh the light itself');
    }
  }
}

// Without the file, the room falls back to its average level.
for (const [id, level] of Object.entries(levels(halves))) near(LEVEL[id] / level, 1, .08, 'Fallback level of ' + id);

near(bounceIrradiance([1, 0, 0, 0], up), 1, 1e-9, 'Even light');
near(bounceIrradiance([1, 0, 1, 0], up), 4, 1e-9, 'One distant source, head on');
near(bounceIrradiance([1, 0, 1, 0], [0, -1, 0]), 0, 1e-9, 'One distant source, from behind');
assert.ok(source('bounceVolume.js').includes('max(.5+.5*vec3f('), 'pow() must never see a negative base');

// Trilinear blend, as the GPU does it.
function light(point, n, powers) {
  const g = point.map((v, k) => {
    const cell = ((v + .12 * n[k] - BOUNCE_MIN[k]) / BOUNCE_SIZE[k]) * BOUNCE_GRID[k] - .5;
    return Math.min(BOUNCE_GRID[k] - 1, Math.max(0, cell));
  });
  const rgb = [0, 1, 2].map(() => [0, 0, 0, 0]);
  for (let corner = 0; corner < 8; corner++) {
    const step = [corner & 1, (corner >> 1) & 1, corner >> 2];
    const low = g.map(Math.floor), [i, j, k] = low.map((v, a) => Math.min(BOUNCE_GRID[a] - 1, v + step[a]));
    const weight = g.reduce((w, v, a) => w * (step[a] ? v - low[a] : 1 - v + low[a]), 1);
    powers.forEach((power, s) => power.forEach((p, c) => {
      for (let m = 0; m < 4; m++) rgb[c][m] += weight * p * value(s, i + nx * (j + ny * k), 4 * c + m);
    }));
  }
  return luminance(rgb.map((channel) => bounceIrradiance(channel, n)));
}
function powersAt(hour, day) {
  const rig = sourceBalance(day, 0, 0);
  return bouncePowers({ sky: rig.sky, dayFactor: day, artificial: rig.artificial,
    sun: { direction: solarDirection(hour), color: [1, .84, .65], intensity: rig.sun },
    lamp: { color: [1, .46, .16], intensity: rig.lamp } });
}
const noon = powersAt(13, 1), night = powersAt(20, 0);
near(noon.slice(1, 1 + SUN_SAMPLES.length).reduce((sum, [red]) => sum + red, 0), sourceBalance(1, 0, 0).sun, 1e-9, 'The sun is shared out once');
assert.ok(night.slice(1, 5).flat().every((v) => v === 0), 'No sun at night');
assert.deepEqual(night[BOUNCE_SOURCES.indexOf('hall')].map((v) => +v.toFixed(6)), [...PANE]);
assert.ok(luminance(night[0]) > 0 && luminance(night[0]) < .05 && luminance(CITY) < .1 * luminance(PANE) * 2, 'The city only glows');

// Path-traced reference values for the furnished room, from traceSurface()
// with 24,000 rays: [point, normal, noon, night] as exitance over pi.
const reference = {
  'carpet, centre': [[.35, .004, .35], up, .0346, .0313],
  'carpet by the pane': [[1.5, .004, .19], up, .063, .0919],
  'rear wall': [[.2, 1.4, 1.822], [0, 0, -1], .1313, .0264],
  'left wall': [[-1.822, 1.4, .4], [1, 0, 0], .1037, .0257],
  worktop: [[0, .4215, -.7], up, .1205, .0241],
  'drawer fronts': [[.53, .28, -.18], [0, 0, 1], .0293, .0177],
  'bookcase side': [[1.66, 1.2, -.552], [0, 0, 1], .0308, .0692],
  kotatsu: [[.72, .405, 1.12], up, .0442, .0246],
  ceiling: [[0, 2.94, 0], [0, -1, 0], .0907, .0197],
};
for (const [name, [point, n, day, dark]] of Object.entries(reference)) {
  const stops = [light(point, n, noon) / day, light(point, n, night) / dark].map(Math.log2);
  assert.ok(stops.every((e) => Math.abs(e) < .75), `${name} is ${stops.map((e) => e.toFixed(2))} stops from the reference`);
}
const under = light([0, .004, -.5], up, noon), open = light([.35, .004, .35], up, noon);
assert.ok(under < .15 * open, 'The knee space under the desk stays dark');

// ---------------------------------------------------------------------------
// Real surfaces, and a room that is dark at night
// ---------------------------------------------------------------------------
const carpet = [.013, .0152, .0212].map((c, k) => c * [.0067, .0073, .0086][k]);
const surfaces = {
  carpet: [luminance(carpet) * SCAN_GAIN['carpet_albedo.webp'], REFLECTANCE.carpet.range],
  walls: [luminance(REFLECTANCE.plaster.measured) * SCAN_GAIN['wall_albedo.webp'], REFLECTANCE.plaster.range],
  ceiling: [luminance(REFLECTANCE.ceiling.measured) * SCAN_GAIN['wall_albedo.webp'], REFLECTANCE.ceiling.range],
  walnut: [luminance(REFLECTANCE.walnut.measured) * SCAN_GAIN['walnut_albedo.webp'], REFLECTANCE.walnut.range],
  stand: [luminance(REFLECTANCE.slate.measured) * 2.4 * SCAN_GAIN['grey_slate_albedo.webp'], REFLECTANCE.slate.range],
};
for (const [name, [value_, [low, high]]] of Object.entries(surfaces)) {
  assert.ok(value_ >= low && value_ <= high, `${name} reflects ${(100 * value_).toFixed(1)}%`);
  assert.ok(value_ < .08, `${name} stays charcoal`);
}
// Scene radiance of unlit surfaces after dark. The camera places middle grey
// at .055, so these fall more than four stops below it.
const [wall] = surfaces.walls, [floor] = surfaces.carpet;
for (const [name, reflectance] of [['rear wall', wall], ['left wall', wall], ['ceiling', wall], ['carpet, centre', floor], ['kotatsu', .06]]) {
  const [point, n] = reference[name];
  const shown = reflectance * light(point, n, night);
  assert.ok(shown > .0003 && shown < .055 / 16, `${name} at night is ${shown.toFixed(4)}`);
}
// The pane lights the carpet beside it well above the middle of the room.
assert.ok(light(...reference['carpet by the pane'].slice(0, 2), night) > 2 * light(...reference['carpet, centre'].slice(0, 2), night));

// Lifting shadows is for daylight only.
assert.equal(toneStrength(0), 0);
assert.equal(toneStrength(.15), 0);
near(toneStrength(1), LOCAL_TONE.strength, 1e-9, 'Full strength at noon');
for (let d = 0; d < 1; d += .05) assert.ok(toneStrength(d + .05) >= toneStrength(d));
// A longer exposure is only for inspecting something in near darkness.
assert.equal(inspectionGain(METER_LAW.target), 0);
assert.equal(inspectionGain(-7), 0, 'A lamp-lit toy keeps its exposure');
assert.ok(inspectionGain(-7.9) > .4 && inspectionGain(-12) <= .7);

// ---------------------------------------------------------------------------
// Shadow filter
// ---------------------------------------------------------------------------
const main = source('main.js');
const number = (pattern) => Number(main.match(pattern)[1]);
const camera = (side) => number(new RegExp(`sunLight\\.shadow\\.camera\\.${side} = (-?[\\d.]+);`));
near(camera('far') - camera('near'), SUN_SHADOW.depth, 1e-9, 'Depth of the sun shadow');
near(camera('right') - camera('left'), SUN_SHADOW.width, 1e-9, 'Width of the sun shadow');
assert.ok(/SpotLight\(0xffb46e, [\d.]+, LAMP\.reach, Math\.PI \* 0\.34,/.test(main) && main.includes('deskLamp.shadow.camera.near = LAMP.near;'));
near(LAMP.angle, Math.PI * .34, 1e-9, 'Lamp cone');
assert.ok(shadowTaps(true).filter < shadowTaps(false).filter, 'Phones take fewer samples');
for (const mobile of [true, false]) assert.ok(shadowWGSL(shadowTaps(mobile)).includes(`k<${shadowTaps(mobile).filter}`));
near(HALL.nightIntensity, sourceBalance(0, 0, 0).hall, 1e-9, 'The pane is at full strength at night');
console.log('Bounce light, reflectance and night levels passed');
