// node scripts/sanctuary-comparison.mjs <capture-dir> <references.json> [private-seed]
// Manifest array, one matched shot per row. Example
// [{"scene":"desk","mode":"static-video","source":"real/desk.mov","seek":2,"credit":"Studio"}]
// Use still (image or film), static-video (locked camera) or moving-video.
// Deliver comparison.html alone. Keep answer-key.json and masters private.
// node scripts/sanctuary-comparison.mjs --score <answer-key.json> <response.json> ...
import { createHmac, randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { takes, ffmpeg, encodePairMember } from './sanctuary-camera-study.mjs';
import { measureMedia } from './sanctuary-metrics.mjs';

const scenes = takes.map(([name]) => name);
const modes = ['still', 'static-video', 'moving-video'];
const conditions = ['bright-interior', 'rain-evening', 'motion'];
const readJSON = async file => JSON.parse(await readFile(file, 'utf8'));

function condition(scene, mode) {
  if (mode === 'moving-video') return 'motion';
  return ['rain', 'twilight', 'city'].includes(scene) ? 'rain-evening' : 'bright-interior';
}

export function blindPlan(rows, seed) {
  assert(rows.length && seed, 'Missing references or seed');
  const hash = value => createHmac('sha256', seed).update(value).digest('hex').slice(0, 24);
  const answers = {};
  const trials = rows.map(({ scene, mode }, i) => {
    assert(scenes.includes(scene) && modes.includes(mode), 'Invalid scene or mode');
    const id = hash(i + '/' + scene + '/' + mode);
    const real = hash(id + '/ref'), rendered = hash(id + '/test');
    answers[id] = { scene, mode, condition: condition(scene, mode), real, rendered, index: i };
    const clips = [real, rendered].sort();
    return { id, mode, clips };
  });
  trials.sort((a, b) => a.id.localeCompare(b.id));
  return { trials, answers };
}

export function equivalence(hits, n) {
  assert(Number.isInteger(hits) && hits >= 0 && hits <= n && Number.isInteger(n));
  if (!n) return { n, hits, rate: null, ci95: null, equivalent: false };
  const rate = hits / n, z = 1.959963984540054, d = 1 + z ** 2 / n;
  const centre = (rate + z ** 2 / (2 * n)) / d;
  const radius = z * Math.sqrt(rate * (1 - rate) / n + z ** 2 / (4 * n ** 2)) / d;
  const ci95 = [Math.max(0, centre - radius), Math.min(1, centre + radius)];
  return { n, hits, rate, ci95, equivalent: n >= 150 && ci95[0] >= .4 && ci95[1] <= .6 };
}

// Primary analysis uses only the first judgment per viewer per condition.
// Later trials are retained for diagnostics, never counted as independent.
export function score(answers, exports) {
  const groups = Object.fromEntries(conditions.map(c => [c, new Map()]));
  const modesSeen = Object.fromEntries(modes.map(m => [m, new Map()]));
  for (const { viewer, responses } of exports) {
    assert(viewer && Array.isArray(responses), 'Missing viewer or responses');
    for (const { trial, choice } of responses) {
      const pair = answers[trial];
      assert(pair && [pair.real, pair.rendered].includes(choice), 'Answer key mismatch');
      const record = { hit: pair.real === choice, scene: pair.scene };
      for (const group of [groups[pair.condition], modesSeen[pair.mode]]) {
        if (!group.has(viewer)) group.set(viewer, record);
      }
    }
  }
  function summarize(entries) {
    const values = [...entries.values()];
    const scenes = new Set(values.map(row => row.scene)).size;
    const result = equivalence(values.filter(row => row.hit).length, values.length);
    return { ...result, scenes, passed: result.equivalent && scenes >= 2 };
  }
  const map = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, summarize(v)]));
  return { primary: map(groups), byMode: map(modesSeen) };
}

async function references(file) {
  if (file.endsWith('.json')) {
    const rows = await readJSON(file);
    return rows.map(row => ({ ...row, source: resolve(dirname(file), row.source) }));
  }
  const credit = 'RuinDig/Yuki Uchida, Tokyo Metropolitan Government Office (2022), CC BY 4.0. ' +
    'https://commons.wikimedia.org/wiki/File:Tokyo-Metropolitan-Government-Office-South-Observation-Room-video---2022-09-25_001.webm ' +
    'https://creativecommons.org/licenses/by/4.0/ — trimmed, cropped, muted and re-encoded.';
  return [['twilight', 1.1], ['city', 74]].map(([scene, seek]) =>
    ({ scene, seek, mode: 'moving-video', source: resolve(file), credit }));
}

async function normalize(row, dir) {
  const still = row.mode === 'still';
  assert(Number.isFinite(row.seek ?? 0) && (row.seek ?? 0) >= 0);
  const input = row.seek ? ['-ss', String(row.seek)] : [];
  const scale = 'scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720,setsar=1,format=rgb24';
  // Exclusive directory prevents a truncated source from inheriting stale frames.
  await mkdir(dir);
  await ffmpeg([...input, '-i', row.source, '-an', '-map_metadata', '-1',
    '-vf', (still ? '' : 'fps=30,') + scale, '-frames:v', still ? '1' : '120',
    '-threads', '3', '-start_number', '0', join(dir, '%03d.png')]);
}

async function archivedCapture(out, scene, stem) {
  // The original four-take pilot has only compressed moving footage.
  // Mark this separately so pilot material cannot pass the primary gate.
  const directory = join(out, 'masters', stem + '-pilot');
  await normalize({ mode: 'moving-video', source: join(out, scene + '.mp4') }, directory);
  const base = join(out, stem + '-pilot');
  await encodePairMember(directory, base);
  return base + '-delivery.mp4';
}

async function mediaPair(out, row, stem, pilot) {
  const { scene, mode } = row;
  const dir = join(out, 'masters', stem);
  await normalize(row, dir);
  if (mode === 'still') {
    const real = join(dir, '000.png');
    const source = join(out, 'masters', scene + '-static-video', '060.png');
    const directory = join(out, 'masters', stem + '-still');
    await normalize({ source, mode }, directory);
    const rendered = join(directory, '000.png');
    return { real, rendered, metrics: [await measureMedia(real, true), await measureMedia(rendered, true)] };
  }
  const base = join(out, stem);
  const rendered = pilot ? await archivedCapture(out, scene, stem) : join(out, scene + '-' + mode + '-delivery.mp4');
  const metrics = [await encodePairMember(dir, base), await measureMedia(rendered)];
  return { real: base + '-delivery.mp4', rendered, metrics };
}

async function dataURL(filename) {
  const type = filename.endsWith('.png') ? 'image/png' : 'video/mp4';
  return 'data:' + type + ';base64,' + (await readFile(filename)).toString('base64');
}

export function makeViewer(template, data) {
  const marker = '/* study */null';
  assert.equal(template.split(marker).length, 2, 'Expected one study marker');
  return template.replace(marker, () => JSON.stringify(data).replaceAll('<', '\\u003c'));
}

export async function buildStudy(out, file, seed = randomBytes(32).toString('hex')) {
  const rows = await references(file);
  const { trials, answers } = blindPlan(rows, seed);
  const manifest = await readJSON(join(out, 'captures.json')).catch(error => {
    if (error.code !== 'ENOENT' || file.endsWith('.json')) throw error;
    console.warn('Archived moving-video pilot only. These clips were already compressed.');
    return { pilot: true, production: false };
  });
  await mkdir(join(out, 'masters'), { recursive: true });
  const media = {}, metrics = {};
  for (const { id, clips } of trials) {
    const answer = answers[id];
    const pair = await mediaPair(out, rows[answer.index], 'reference-' + randomBytes(8).toString('hex'), manifest.pilot);
    for (const clip of clips) media[clip] = await dataURL(clip === answer.real ? pair.real : pair.rendered);
    metrics[id] = { real: pair.metrics[0], rendered: pair.metrics[1] };
  }
  const credits = [...new Set(rows.map(row => row.credit).filter(Boolean))];
  const template = await readFile(new URL('./sanctuary-comparison.html', import.meta.url), 'utf8');
  const html = makeViewer(template, { trials, media, credits });
  const key = { seed, pilot: !!manifest.pilot, production: manifest.production, answers, rows, metrics };
  await writeFile(join(out, 'answer-key.json'), JSON.stringify(key, null, 2));
  await writeFile(join(out, 'comparison.html'), html);
}

async function cli([first, second, ...rest]) {
  assert(first && second, 'Supply a capture directory and reference manifest, or --score key.json responses...');
  if (first === '--score') {
    assert(rest.length, 'No responses supplied');
    const { answers, pilot = false, production } = await readJSON(second);
    const results = score(answers, await Promise.all(rest.map(readJSON)));
    const passed = !pilot && Object.values(results.primary).every(row => row.passed);
    console.log(JSON.stringify({ pilot, production, passed, ...results }, null, 2));
  } else await buildStudy(first, second, rest[0]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await cli(process.argv.slice(2));
}
