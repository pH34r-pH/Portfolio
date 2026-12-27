// Fixed poses and solar hours for photographic comparisons. Keep real requestAnimationFrame.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const skyline = [
  ['clear', 13, 0],
  ['cloud', 10, 1],
  ['fog', 8.5, 2],
  ['rain', 14, 3],
  ['dusk', 18.8, 0],
  ['night', 22, 0],
  ['shower', 22, 3],
  ['storm', 17, 4],
  ['snow', 9.5, 5],
];

async function settle(page, n) {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  }, n);
}

export async function compareWeather(page, shot, out) {
  const results = {};
  async function capture(name, frames = 22) {
    await settle(page, frames);
    await shot(name);
    const data = await page.evaluate(() => ({
      exposure: qa.post.uniforms.uAutoExposure.value,
      focus: qa.post.uniforms.uFocusDist.value,
      temporal: qa.post.temporal.active,
      wet: qa.weather.state.film,
      sun: qa.sunLight.intensity,
      wind: qa.weather.state.wind,
      position: qa.camera.position.toArray(),
    }));
    console.log(name, JSON.stringify(data));
    assert.ok(data.exposure > 0 && data.focus > 0);
    results[name] = data;
    await fs.writeFile(path.join(out, 'weather.json'), JSON.stringify(results, null, 2));
  }
  const click = (id) => page.evaluate((selector) => document.querySelector(selector).click(), id);
  const setSky = (h, i) => page.evaluate(([hour, preset]) => qa.setSky(hour, preset), [h, i]);
  await waitForScene(page);
  await capture('linen', 10);
  await click('#btn-focus');
  await capture('weave', 34);
  await click('#btn-ring');
  for (const [i, name] of ['linen', 'field', 'gem', 'incense'].entries()) {
    if (!i) continue;
    await page.evaluate((index) => document.querySelectorAll('.drawer-label')[index].click(), i);
    await page.waitForFunction((index) => qa.cabinet.active === index && !qa.cabinet.busy, i);
    await capture(name, 36);
  }
  await click('#btn-ring');
  await page.setViewportSize({ width: 1280, height: 720 });
  await click('#btn-walk');
  await page.waitForFunction(() => qa.cabinet.parked);
  await page.evaluate(() => qa.plant(1.65, 1.63, 0.791, 1.35, -0.29));
  await capture('wide', 35);
  await page.evaluate(() => qa.plant(0.88, 0.4, 0.71, 0.83, -0.29));
  await capture('worktop');
  await page.evaluate(() => qa.plant(-0.41, 0.2, -2.28, 1.02, -0.47));
  await capture('lounge');
  await page.evaluate(() => qa.plant(0.21, -1.52, 0, 1.52, -0.92));
  await capture('street');
  await page.evaluate(() => qa.plant(0.21, -1.48, 1.14, 1.52, -0.2));
  await capture('grazing');
  await page.evaluate(() => qa.plant(0.21, -1.17, 0, 1.52, -0.09));
  for (const [name, h, i] of skyline) {
    await setSky(h, i);
    await capture(name, 26);
  }
  await page.evaluate(() => qa.plant(1.65, 1.63, 0.791, 1.35, -0.29));
  for (const [name, h, i] of [
    ['overcast', 13, 1],
    ['evening', 18.7, 0],
    ['midnight', 22, 3],
  ]) {
    await setSky(h, i);
    await capture(name, 35);
  }
  assert.ok(results.clear.sun > 5 * results.rain.sun);
  assert.ok(results.fog.wet < results.shower.wet);
  assert.ok(results.night.exposure > results.clear.exposure);
}

async function waitForScene(page) {
  await page.waitForFunction(
    () =>
      window.qa &&
      qa.splatRoom.isReady() &&
      !qa.cabinet.busy &&
      qa.cloth.progress === 1 &&
      qa.officeIBL.iblReadyCount >= qa.officeIBL.neededCount &&
      qa.office.indirect.uniforms.resolved.value === 1
  );
  await page.addStyleTag({
    content:
      'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}canvas{visibility:visible!important}',
  });
}
