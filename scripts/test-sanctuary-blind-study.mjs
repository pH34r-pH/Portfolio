// Exercise the actual embedded viewer in a local DOM double, without a browser or GPU.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import { blindPlan, equivalence, score, makeViewer } from './sanctuary-comparison.mjs';
import { measureFrames } from './sanctuary-metrics.mjs';

const rows = [
  { scene: 'office', mode: 'still' }, { scene: 'desk', mode: 'static-video' },
  { scene: 'rain', mode: 'static-video' }, { scene: 'city', mode: 'moving-video' },
];
const seed = 'private-test-seed';
const plan = blindPlan(rows, seed);
assert.deepEqual(plan, blindPlan(rows, seed));
assert.notDeepEqual(plan, blindPlan(rows, 'another'));
assert.throws(() => blindPlan([{ scene: 'office', mode: 'unknown' }], seed));
assert(!JSON.stringify(plan.trials).includes('office'));
assert(plan.trials.every(t => t.clips.every(c => /^[a-f0-9]{24}$/.test(c))));
assert.equal(new Set(plan.trials.flatMap(t => t.clips)).size, 8);
assert(equivalence(75, 150).equivalent);
assert(!equivalence(50, 100).equivalent);
assert(!equivalence(83, 150).equivalent);
assert(!equivalence(0, 0).equivalent);
const bright = plan.trials.filter(t => plan.answers[t.id].condition === 'bright-interior');
const responses = Array.from({ length: 150 }, (_, i) => {
  const trial = bright[i % 2].id;
  const pair = plan.answers[trial];
  return { viewer: 'viewer-' + i, responses: [
    { trial, choice: i % 2 ? pair.real : pair.rendered }, { trial, choice: pair.real },
  ] };
});
const result = score(plan.answers, [...responses, ...responses]).primary;
assert.equal(result['bright-interior'].n, 150);
assert.equal(result['bright-interior'].hits, 75);
assert(result['bright-interior'].passed);
assert(!result.motion.passed && !result['rain-evening'].passed);
assert.throws(() => score({}, responses));

const dark = Buffer.alloc(12), white = Buffer.alloc(12, 255);
const frames = measureFrames([dark, white, white, dark], 2, 2, [0, 33, 66, 132]);
assert.equal(frames.repeatedFrames, 1);
assert.equal(frames.frameTimeOutliers, 1);
assert.equal(frames.highlightClipFraction, .5);
assert.equal(frames.blackClipFraction, .5);
assert(frames.temporalPower.from2To8Hz > 0 && frames.exposureStdDev > 100);
const edge = measureFrames([Buffer.from([255, 0, 0, 0, 0, 0])], 2, 1);
assert(edge.edgeSharpness > 0 && edge.chromaSpread > 0);

function fakeDom() {
  const nodes = new Map(), downloads = [];
  function element() {
    return { setAttribute() {}, removeAttribute() {}, replaceChildren() {}, click() {},
      set src(value) { assert(value); queueMicrotask(() => this.onload()); } };
  }
  const select = key => {
    if (!nodes.has(key)) nodes.set(key, element());
    return nodes.get(key);
  };
  const buttons = [element(), element()];
  const document = { querySelector: select, createElement: element,
    querySelectorAll: key => key === '[data-choice]' ? buttons : [element(), element()] };
  const URL = { createObjectURL(blob) { downloads.push(blob); return 'blob:test'; }, revokeObjectURL() {} };
  const form = select('form');
  form.elements = { confidence: { value: '3' }, reason: { value: 'Lighting' } };
  form.reportValidity = () => true;
  form.reset = () => {};
  const context = { document, URL, crypto, performance, Blob, setTimeout: fn => fn(), requestAnimationFrame: fn => fn() };
  return { select, buttons, form, context, downloads };
}

async function checkViewer() {
  const template = await readFile(new URL('./sanctuary-comparison.html', import.meta.url), 'utf8');
  const trials = plan.trials.filter(t => t.mode === 'still');
  const media = Object.fromEntries(trials[0].clips.map(id => [id, 'data:image/png;base64,AQ==']));
  const html = makeViewer(template, { trials, media, credits: ['</script>'] });
  assert(!html.includes(seed) && !html.includes('"answers"'));
  assert.equal(html.split('</script>').length, 2);
  assert.throws(() => makeViewer('', {}));
  const { context, buttons, form, select, downloads } = fakeDom();
  runInNewContext(html.split('<script>')[1].split('</script>')[0], context);
  await setImmediate();
  buttons[0].onclick();
  buttons[1].onclick();
  assert(buttons.every(button => button.disabled));
  form.onsubmit({ preventDefault() {} });
  select('#json').onclick();
  select('#csv').onclick();
  const saved = JSON.parse(await downloads[0].text());
  assert.equal(saved.responses.length, 1);
  const [row] = saved.responses;
  assert.equal(row.side, 'A');
  assert(row.rtMs >= 0 && row.confidence === 3 && row.reason === 'Lighting');
  assert(trials[0].clips.includes(row.choice));
  const csv = await downloads[1].text();
  assert(csv.includes(row.choice) && csv.includes('rtMs') && csv.includes('confidence'));
}

await checkViewer();
console.log('PASS blind trial IDs, response lock, JSON/CSV export, Wilson gates and frame metrics.');
