// Offline only. Run qa_sanctuary.mjs <folder> --camera-study --lock-quality.
// Use a separate folder for --production-study. The ordinary walk camera
// parks drawers, so production desk shots use the real interactive orbit.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { measureMedia } from './sanctuary-metrics.mjs';

export function instrument(body, replace) {
  const tick = '    requestAnimationFrame(animate);';
  const time = '  let lastTime = performance.now();';
  const gated = replace(body, tick,
    '    if (window.freeze && !window.advance) return; if (!window.freeze) requestAnimationFrame(animate);',
    'study RAF gate');
  return replace(gated, time, time + `
    window.tick = () => {
      window.advance = true;
      try { animate(lastTime + 1000/60); } finally { window.advance = false; }
    };
    window.studyOrbit = yaw => {
      if (walkMode) applyCameraView(0);
      camYawSpring.target = camYawSpring.value = yaw;
    };`, 'study clock');
}

export const takes = [
  ['desk', 14, 0], ['office', 13, 0], ['fabric', 12, 0], ['corridor', 16, 1],
  ['twilight', 19.36, 0], ['city', 21.5, 0], ['rain', 18.7, 3],
];

const run = promisify(execFile);
export async function ffmpeg(args) {
  await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-threads', '3', ...args], { windowsHide: true });
}

export function frameSequence(directory) {
  return ['-framerate', '30', '-start_number', '0', '-i', join(directory, '%03d.png')];
}

// Both sources pass through the same RGB master -> limited BT.709 conversion,
// center crop, square pixels, silent 30 Hz presentation and encoder settings.
export async function encodePairMember(directory, base) {
  const filters = 'scale=1280:720:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p';
  for (const quality of ['high', 'delivery']) {
    const rate = quality === 'high' ? ['-crf', '13'] :
      ['-b:v', '1500k', '-maxrate', '1500k', '-bufsize', '1500k'];
    await ffmpeg([...frameSequence(directory), '-an', '-map_metadata', '-1', '-vf', filters,
      '-frames:v', '120', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-g', '60',
      ...rate, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-movflags', '+faststart', base + '-' + quality + '.mp4']);
  }
  return measureMedia(base + '-delivery.mp4');
}

async function prepare({ take: [name, hour, preset], production, moving }) {
  qa.setSky(hour, preset);
  const orbit = name === 'desk' && production;
  window.positionAt = t => {
    const s = moving ? t * t * (3 - 2 * t) : .5;
    if (orbit) return window.studyOrbit(.18 - .36 * s);
    if (name === 'desk') qa.plant(.15, .8, .18 - .36 * s, 1.06, -.32);
    if (name === 'office') qa.plant(1.65, 1.63, .795 - .41 * s, 1.35, -.29 + .175 * s);
    if (name === 'fabric') qa.plant(.33, .32, -2.54 + .32 * s, .88, -.57);
    if (name === 'corridor') qa.plant(.19, .37, -1.91 + .24 * s, 1.43, -.15);
    if (name === 'rain') qa.plant(-.69 + 1.6 * s, -1.32, .08 - .18 * s, 1.47, -.085 - .13 * s);
    if (name === 'twilight') qa.plant(.14, -1.38, .072 - .22 * s, 1.51, -.045 - .044 * s);
    if (name === 'city') qa.plant(-.44, -1.41, .32 - .32 * s, 1.45, -.104 + .076 * s);
  };
  window.positionAt(0);
  for (let i = 0; i < 135; i++) {
    window.tick();
    if (i % 3 === 0) await new Promise(requestAnimationFrame);
  }
  await qa.roomGPU.drain();
  qa.feed.select(0);
  window.tick();
  const raster = qa.post.uniforms.uRaster.value;
  return qa.cabinet.parked === !orbit && raster.x === 1280 && raster.y === 720;
}

async function captureFrame(i) {
  await qa.roomGPU.drain();
  const before = qa.feed.samples;
  for (let j = 0; j < 2; j++) {
    window.positionAt((2 * i + j) / 239);
    window.tick();
  }
  if (qa.feed.samples - before !== 1) throw new Error('Unexpected exposure cadence');
  const canvas=qa.roomGPU.stats.active ? document.getElementById('room-gpu') : qa.renderer.domElement;
  return canvas.toDataURL('image/png').split(',')[1];
}

async function shoot(page, out, take, production, moving) {
  const mode = moving ? 'moving-video' : 'static-video';
  const name = take[0] + '-' + mode;
  const directory = join(out, 'masters', name);
  await mkdir(directory, { recursive: true });
  assert(await page.evaluate(prepare, { take, production, moving }), 'Wrong raster or cabinet state in ' + name);
  for (let i = 0; i < 120; i++) {
    const png = await page.evaluate(captureFrame, i);
    await writeFile(join(directory, String(i).padStart(3, '0') + '.png'), Buffer.from(png, 'base64'));
  }
  const metrics = await encodePairMember(directory, join(out, name));
  console.log('Recorded', name);
  return { name, metrics };
}

export async function record(page, out, { production = false } = {}) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy &&
    qa.cloth.progress === 1 && qa.office.indirect.uniforms.resolved.value === 1 &&
    qa.officeIBL.iblReadyCount >= qa.officeIBL.neededCount &&
    qa.stats().textures.uploaded + qa.stats().textures.failed === qa.stats().textures.total);
  await page.evaluate(() => { window.freeze = true; });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const textures = await page.evaluate(() => qa.stats().textures);
  assert.equal(textures.failed, 0, 'Missing PBR sources would bias the study');
  const captures = [];
  for (const take of takes) {
    for (const moving of [false, true]) captures.push(await shoot(page, out, take, production, moving));
  }
  await writeFile(join(out, 'captures.json'), JSON.stringify({ production, captures }, null, 2));
}
