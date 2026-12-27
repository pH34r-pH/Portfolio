import sharp from 'sharp';
import assert from 'node:assert/strict';

async function brightness(page) {
  const regions = await page.evaluate(() => {
    const project = (x, y, z) => qa.project(qa.camera.position.clone().set(x, y, z));
    return [
      project(0, 0.005, -0.58),
      project(0, 0.16, -0.89),
      project(0, 0.077, 0.13),
      project(-0.36, 0.421, -0.54),
      project(0.12, 1.08, -1.78),
    ];
  });
  const { data, info } = await sharp(await page.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return regions.map(({ x, y }) => {
    const pixels = [];
    for (let j = -6; j <= 6; j++)
      for (let i = -12; i <= 12; i++) {
        const k = (info.width * (Math.round(y) + j) + Math.round(x) + i) * 3;
        pixels.push(0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2]);
      }
    return Math.round(pixels.sort((a, b) => a - b)[pixels.length >> 1]);
  });
}

export async function checkExposure(page, shot) {
  await page.waitForFunction(
    () => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1
  );
  await page.evaluate(() => qa.plant(0, 1.13, 0, 0.61, -0.14));
  await page.waitForFunction(() => qa.cabinet.parked);
  const record = {};
  for (const [name, h] of [
    ['midnight', 23],
    ['fill', 23],
    ['day', 11],
    ['dusk', 18.9],
  ]) {
    if (name === 'fill' || name === 'day') await page.locator('#btn-ring').click();
    await page.evaluate((hour) => qa.setSky(hour, 0), h);
    await page.waitForTimeout(1900);
    await shot(name);
    record[name] = await brightness(page);
    console.log(name, 'recess / back / seat / desk / window', record[name]);
  }
  const { midnight, fill, day } = record;
  assert.ok(midnight[0] <= 5 && midnight[1] <= 8, 'unlit knee opening is near black');
  assert.ok(fill[1] > midnight[1] + 18, 'a low ring light reaches behind the apron');
  assert.ok(midnight[3] > 32 && midnight[4] > 25, 'preserve the lamp pool and skyline');
  assert.ok(day[0] > midnight[0] + 6 && day[3] > midnight[3] + 38, 'retain daylight contrast');
  return record;
}
