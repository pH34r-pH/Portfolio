// Local visual QA. See docs/sanctuary-photo-benchmark.md for the licensed source.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';
import { launchBrowser, reportGPU } from './sanctuary-gpu-browser.mjs';

const { values: { phone, photo, out } } = parseArgs({ options: {
  phone: { type: 'boolean', default: false },
  photo: { type: 'string', default: 'target/photo-study/Coast_Redwood_2015-06_103.jpg' },
  out: { type: 'string' },
} });
const dir = out ?? join('target', 'photo-study', phone ? 'phone' : 'desktop');
const viewport = phone ? { width: 430, height: 932 } : { width: 1280, height: 720 };

async function openStudy(browser, errors) {
  const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 1.5 : 1 });
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2025-06-05T04:00:00Z'));
  await installRoutes(page, parseQaFlags(['--camera-study', '--lock-quality']), new Map());
  await page.goto('https://test.invalid/experimental/');
  await page.addStyleTag({ content: 'body > :not(canvas) { visibility: hidden !important }' });
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1);
  await page.evaluate(() => {
    qa.feed.select(2);
    qa.setSky(13, 0);
    // Unfiltered still meters automatically. Hold the camera gain in this
    // isolated page so a global correction cannot masquerade as material drift.
    Object.defineProperty(qa.post.uniforms.uAutoExposure, 'value', { get: () => 1, set: () => {} });
  });
  await page.keyboard.press('5');
  await page.waitForFunction(() => qa.cabinet.parked && qa.scene.getObjectByName('Redwood | near field')?.visible);
  await page.keyboard.press('8');
  await page.waitForFunction(() => document.querySelector('#inspection-view')?.hidden === false &&
    Math.abs(qa.camera.fov - (qa.camera.aspect < 1 ? 62 : 45) * .108) < .002);
  await page.evaluate(async () => {
    window.freeze = true;
    await new Promise(requestAnimationFrame);
    await qa.roomGPU.drain();
  });
  return page;
}

// Called in the page. Use the model coordinates from domotoStudy and redwoodWood.
async function frame({ mode, angle, hour, hold }) {
  const { camera, roomGPU, camZoomSpring } = qa;
  function aim(x, y, z, yaw, distance, rise, span) {
    qa.plant(x + distance * Math.sin(yaw), z + distance * Math.cos(yaw),
      yaw, y + rise, -Math.atan2(rise, distance));
    const fov = 360 * Math.atan(span / (2 * Math.hypot(distance, rise))) / Math.PI;
    camZoomSpring.value = camZoomSpring.target = fov / (camera.aspect < 1 ? 62 : 45);
    camZoomSpring.velocity = 0;
  }
  if (mode === 'soil') window.studyOrbit(.84 + angle);
  if (mode === 'bark') {
    const offset = (429 - 424) * .00066;
    const height = .366 + (1045 - 900) * .00066;
    aim(-1.32 + offset * Math.cos(.84), height, -.78 - offset * Math.sin(.84),
      .84, 1.22, .60 - height, .110);
  }
  if (mode === 'clock') {
    const { position, rotation } = qa.desk.clockGroup;
    aim(position.x, position.y - .04, position.z, rotation.y + angle,
      1.12, .24, Math.max(.25, .28 / camera.aspect));
  }
  qa.setSky(hour, 0);
  for (let i = 0; i < hold; i++) {
    await roomGPU.drain();
    window.tick();
    await new Promise(requestAnimationFrame);
  }
  await roomGPU.drain();
  const inspection = document.querySelector('#inspection-view')?.hidden === false;
  return { camera: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(),
    fov: camera.fov, gain: qa.post.uniforms.uAutoExposure.value,
    gpu: roomGPU.stats.active, inspection, quality: qa.quality() };
}

async function capture(page) {
  const poses = {};
  async function take(name, mode, angle = 0, hour = 13, hold = 12) {
    const pose = await page.evaluate(frame, { mode, angle, hour, hold });
    if (!name) return;
    assert.equal(pose.gain, 1);
    assert.equal(pose.inspection, mode === 'soil', 'Wrong inspection layer for ' + name);
    assert.ok(pose.inspection || pose.gpu, 'Expected WebGPU for ' + name);
    poses[name] = { ...pose, hour, mode, angle };
    await page.screenshot({ path: join(dir, name + '.png'), scale: 'css' });
  }
  async function arc(mode, degrees) {
    await take(mode, mode, 0, 13, mode === 'soil' ? 54 : 18);
    for (let i = 1; i <= 32; i++) {
      const step = { 8: 'out', 16: 'edge', 24: 'in', 32: 'return' }[i];
      const angle = degrees * Math.PI / 360 * (1 - Math.cos(Math.PI * i / 16));
      await take(step && mode + '-' + step, mode, angle, 13, 1);
    }
  }
  await arc('soil', 20);
  await take('bark', 'bark', 0, 13, 28);
  await take('late', 'bark', 0, 17, 24);
  await take('restore', 'bark', 0, 13, 24);
  await arc('clock', 28);
  return poses;
}

// The source has 2176 / 852 pixels per annotated unit of .66 mm. Compare
// a trunk-only window at the coarser photographic sampling, never per pixel.
const plate = { width: 186, height: 384 };
const windowBox = { width: 64, height: 192, left: 61, top: 96 };

function contrast(gray, step, vertical) {
  const { width, height } = windowBox;
  const sx = vertical ? 0 : step, sy = vertical ? step : 0;
  let sum = 0;
  for (let y = sy; y < height; y++) {
    for (let x = sx; x < width; x++) {
      const i = y * width + x;
      sum += Math.abs(gray[i] - gray[i - sy * width - sx]);
    }
  }
  return sum / ((width - sx) * (height - sy));
}

async function barkProfile(input, name) {
  const scale = name === 'museum' ? 1 : viewport.height / 110 * .66 * 852 / 2176;
  const [cx, cy] = name === 'museum' ? [1075, 2278] : [viewport.width / 2, viewport.height / 2];
  const width = Math.round(plate.width * scale), height = Math.round(plate.height * scale);
  const crop = join(dir, name + '-crop.png');
  await sharp(input).extract({ left: Math.round(cx - width / 2), top: Math.round(cy - height / 2), width, height })
    .resize({ ...plate, fit: 'fill' }).png().toFile(crop);
  const gray = await sharp(crop).extract(windowBox).greyscale().raw().toBuffer();
  const mean = gray.reduce((n, x) => n + x, 0) / gray.length;
  assert.ok(mean > 1 && mean < 254, 'Unusable bark exposure for ' + name);
  return { mean, fine: (contrast(gray, 1, false) + contrast(gray, 1, true)) / (2 * mean),
    across: contrast(gray, 8, false) / mean, along: contrast(gray, 8, true) / mean };
}

async function compare(poses, a, b, samePose = true) {
  const fingerprint = p => [...p.camera, ...p.projection];
  const target = fingerprint(poses[b]);
  const drift = Math.max(...fingerprint(poses[a]).map((v, i) => Math.abs(v - target[i])));
  if (samePose) assert.ok(drift < 1e-5, 'Camera mismatch for ' + a + '/' + b + ' = ' + drift);
  const pixels = name => sharp(join(dir, name + '.png')).removeAlpha().raw().toBuffer();
  const [one, two] = await Promise.all([pixels(a), pixels(b)]);
  assert.equal(one.length, viewport.width * viewport.height * 3);
  assert.equal(one.length, two.length);
  let sum = 0, changed = 0;
  for (let i = 0; i < one.length; i++) {
    const delta = Math.abs(one[i] - two[i]);
    sum += delta;
    if (delta > 8) changed++;
  }
  const mae = sum / one.length;
  if (!samePose || poses[a].hour !== poses[b].hour) assert.ok(mae > 1, 'Stale frame at ' + b);
  return { a, b, drift, mae, over8: changed / one.length };
}

async function measure(source, poses) {
  const profiles = { museum: await barkProfile(source, 'museum') };
  for (const name of ['bark', 'late', 'restore']) {
    profiles[name] = await barkProfile(join(dir, name + '.png'), name);
  }
  const pairs = [];
  for (const mode of ['soil', 'clock']) {
    pairs.push(await compare(poses, mode, mode + '-edge', false),
      await compare(poses, mode + '-out', mode + '-in'),
      await compare(poses, mode, mode + '-return'));
  }
  pairs.push(await compare(poses, 'bark', 'late'), await compare(poses, 'bark', 'restore'));
  return { profiles, pairs };
}

function report({ profiles, pairs }) {
  const percent = v => (100 * v).toFixed(2) + '%';
  const image = (id, label, crop = false) => `<figure><a href="${id}.png" class="${crop ? 'crop' : ''}">
    <img src="${id}.png" alt="${label}"></a><figcaption>${label}</figcaption></figure>`;
  const names = { museum: 'Museum photo', bark: '13:00', late: '17:00', restore: 'Restored 13:00' };
  const profileRows = Object.entries(profiles).map(([key, p]) => `<tr><th>${names[key]}</th>
    <td>${p.mean.toFixed(1)}</td><td>${percent(p.fine)}</td><td>${percent(p.across)}</td><td>${percent(p.along)}</td></tr>`);
  const pairRows = pairs.map(p => `<tr><th><a href="${p.a}.png">${p.a}</a> →
    <a href="${p.b}.png">${p.b}</a></th><td>${p.mae.toFixed(3)}</td><td>${percent(p.over8)}</td></tr>`);
  const arc = (mode, degrees) => `<h3>${mode} · ${degrees}°</h3><section>
    ${image(mode, 'Start')}${image(mode + '-out', 'Outbound')}${image(mode + '-edge', 'Turn')}
    ${image(mode + '-in', 'Inbound')}${image(mode + '-return', 'Return')}</section>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Sanctuary · photographic study</title><style>
    body{font:16px/1.5 system-ui;background:#161714;color:#edeae0;max-width:1150px;margin:4vw auto;padding:0 3vw}
    a{color:#cbdca4} section{display:flex;gap:1vw;align-items:flex-start;overflow:auto}
    figure{margin:0;min-width:145px;text-align:center} img{display:block;width:100%}
    .crop{position:relative;display:block}.crop:after{content:"";position:absolute;inset:25% 32.796%;outline:1px dotted #fff9}
    table{font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%;text-align:right}
    td,th{padding:.5em;border-bottom:1px solid #494942}th:first-child{text-align:left}h3{text-transform:capitalize}
    </style><h1>Sanctuary · ${phone ? 'Emulated phone' : 'Desktop'}</h1>
    <p>${viewport.width} × ${viewport.height} CSS pixels · clear · unfiltered · fixed gain · <a href="metrics.json">Measurements</a>
    · <a href="adapters.json">Adapters</a></p>
    <h2>Domoto coast redwood</h2><section>
    ${Object.keys(profiles).map(id => image(id + '-crop', names[id], true)).join('')}</section>
    <p><a href="https://commons.wikimedia.org/wiki/File:Coast_Redwood_2015-06_103.jpg">Coast Redwood 2015-06 103</a>
    by Chris Light, cropped here under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>
    <p>The outline marks each sample. Mean gray uses a 0–255 scale. Contrast is the average absolute
    difference between neighbours divided by mean gray. Compare the grain at one pixel and across or along
    the trunk at eight pixels. Lighting and camera processing differ between the museum and the office.</p>
    <table><tr><th>Sample</th><th>Gray</th><th>Fine</th><th>Across</th><th>Along</th></tr>${profileRows.join('')}</table>
    <h2>Motion and return</h2>${arc('soil', 20)}${arc('clock', 28)}
    <p>Compare outbound to inbound and start to return for temporal stability. The wider turns and
    time change should show a strong response. Each link opens the original frame.</p>
    <table><tr><th>Frame pair</th><th>Mean absolute RGB error / 255</th><th>Channels changing by &gt;8</th></tr>
    ${pairRows.join('')}</table></html>`;
}

async function run() {
  const source = await readFile(photo).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('Missing museum portrait at ' + photo + '. See docs/sanctuary-photo-benchmark.md for setup.');
  });
  const digest = createHash('sha256').update(source).digest('hex');
  assert.equal(digest, '5f203b06c0087c7928bb4ac5beb003a2b3aa59c981f51372806ac2a736989ff6',
    'The reference is registered to the original Chris Light portrait. See docs/sanctuary-photo-benchmark.md');
  await mkdir(dir, { recursive: true });
  const browser = await launchBrowser();
  const errors = [];
  let poses;
  try {
    await reportGPU(browser, dir);
    poses = await capture(await openStudy(browser, errors));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  const result = await measure(source, poses);
  const metrics = { sourceSHA256: digest, viewport, phone, poses, ...result };
  await writeFile(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2));
  await writeFile(join(dir, 'index.html'), report(result));
  console.log(JSON.stringify(result, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v));
  console.log('View', join(dir, 'index.html'));
}
await run();
