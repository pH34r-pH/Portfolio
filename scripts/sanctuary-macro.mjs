import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

async function sample() {
  const ticks = [];
  for (let i = 0; i <= 60; ++i) ticks.push(await new Promise(requestAnimationFrame));
  const intervals = ticks
    .slice(1)
    .map((n, i) => n - ticks[i])
    .sort((a, b) => a - b);
  return {
    fps: Math.round(600000 / (ticks.at(-1) - ticks[0])) / 10,
    p95: Math.round(intervals[56]),
    longest: Math.round(intervals.at(-1)),
    fov: qa.camera.fov,
    width: qa.sceneRT.width,
    height: qa.sceneRT.height,
    detail: qa.getDetail?.(),
    textures: qa.renderer.info.memory.textures,
    splats: qa.splatRoom.spark.visible ? qa.splatRoom.spark.display.numSplats : 0,
  };
}

export async function inspectDetails(page, shot, out, files) {
  const result = {};
  const wait = (fn) => page.waitForFunction(fn);
  async function capture(name, settle = 1550) {
    await page.waitForTimeout(settle);
    const data = await page.evaluate(sample);
    const sizes = await Promise.all(
      Array.from(files, async ([url, file]) => [url, (await fs.stat(file)).size])
    );
    data.fileCount = sizes.length;
    data.bytes = sizes.reduce((sum, entry) => sum + entry[1], 0);
    if (name === 'desk')
      await fs.writeFile(
        path.join(out, 'requests.json'),
        JSON.stringify(Object.fromEntries(sizes), null, 2)
      );
    result[name] = data;
    console.log(name, JSON.stringify(data));
    await fs.writeFile(path.join(out, 'macro.json'), JSON.stringify(result, null, 2));
    await shot(name);
  }
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1);
  await capture('desk');
  await page.locator('#btn-focus').click();
  await capture('linen');
  await page.locator('#btn-ring').click();
  for (const [i, name] of ['linen', 'fluid', 'gem', 'incense'].entries()) {
    if (!i) continue;
    await page.keyboard.press(String(i + 1));
    await page.waitForFunction((index) => qa.cabinet.active === index && !qa.cabinet.busy, i);
    await capture(name);
  }
  await page.locator('#btn-ring').click();
  if (await page.locator('#btn-bonsai').count()) {
    assert.equal(
      [...files.keys()].some((url) => url.includes('/garden_')),
      false,
      'defer hidden garden'
    );
    await page.locator('#camera-menu summary').click();
    await page.locator('#btn-weir').click();
    await page.locator('#weir-control').press('Home');
    await capture('inlet', 2500);
    await page.locator('#weir-control').press('End');
    await capture('drain');
    await page.locator('#weir-control').blur();
    await page.locator('#camera-menu summary').click();
    await page.locator('#btn-bonsai').click();
    await wait(() => qa.cabinet.parked && qa.scene.getObjectByName('Redwood | near field')?.visible);
    await capture('portrait', 3200);
  } else {
    // On V18, leave Inspect first so Walk does not inherit the 0.70 zoom.
    await page.locator('#btn-focus').click();
    await page.waitForTimeout(1800);
  }
  await page.evaluate(() => qa.plant(-1.22, -0.08, 0.06, 0.76, -0.29));
  await wait(() => qa.cabinet.parked);
  await wait(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
  await capture('bonsai', 2800);
  const { width, height } = page.viewportSize();
  const walkFov = height > width * 1.05 ? 62 : 45;
  assert.ok(Math.abs(result.bonsai.fov - walkFov) < 0.1, 'walk uses the unzoomed lens for this viewport');
  await page.evaluate(() => qa.plant(-1.11, -0.3, 0.58, 0.74, -0.25));
  await capture('needles');
  await page.evaluate(() => qa.plant(-1.17, -0.29, 0.51, 0.55, -0.46));
  await capture('moss');
  await page.evaluate(() => qa.plant(-0.47, 0.22, 2.46, 0.77, -0.52));
  await wait(() => qa.office.garden.visible && qa.office.sandBed.geometry.attributes.position.count > 1000);
  await capture('garden');
  assert.ok(result.garden.bytes >= result.desk.bytes);
}

export async function inspectRedwood(page, shot) {
  const wait = (fn) => page.waitForFunction(fn);
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('5');
  await wait(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
  await page.waitForTimeout(2650);
  assert.ok(await page.evaluate(() => qa.scene.getObjectByName('Domoto | stoneware')?.visible));
  await shot('front');
  await page.evaluate(() => {
    qa.splatOnly = true;
  });
  await wait(() => qa.splatRoom.spark.display.mapping.some(({ node }) => node.name === 'redwood'));
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => qa.scene.getObjectByName('Redwood | near field').visible), false);
  const flat = process.argv.includes('--flat');
  if (!flat) await wait(() => qa.splatRoom.group.getObjectByName('redwood').userData.relightable);
  assert.equal(
    await page.evaluate(() => !!qa.splatRoom.group.getObjectByName('redwood').userData.relightable),
    !flat
  );
  await shot('splat');
  for (const [label, hour] of [
    ['morning', 9],
    ['evening', 17.5],
    ['lamp', 22],
  ]) {
    await page.evaluate((h) => qa.setSky(h, 0), hour);
    await page.waitForTimeout(1050);
    await shot('splat-' + label);
    if (flat) continue;
    await page.evaluate(() => {
      qa.splatOnly = false;
    });
    await page.waitForTimeout(1100);
    await shot('mesh-' + label);
    await page.evaluate(() => {
      qa.splatOnly = true;
    });
  }
  await page.evaluate(() => qa.setSky(13, 0));
  await page.evaluate(() => {
    qa.splatOnly = false;
  });
  await page.setViewportSize({ width: 1140, height: 778 });
  await page.waitForTimeout(2100);
  await shot('wide');
  await page.evaluate(() => qa.setSky(19.25, 0));
  await page.waitForTimeout(1100);
  await shot('twilight');
  await page.evaluate(() => qa.setSky(13, 0));
  await page.evaluate(() => qa.plant(-0.6, -1.32, 2.214, 0.82, -0.202));
  await page.waitForTimeout(1500);
  await shot('side');
  await page.evaluate(() => qa.plant(-0.59, 0.47, 0.53, 0.88, -0.16));
  await wait(() => qa.splatRoom.group.getObjectByName('redwood')?.visible);
  await page.waitForTimeout(1500);
  await shot('distant');
}

// Magnify a single walk pose for diagnosing seams at and beyond user zoom.
export async function inspectSpecimen(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('5');
  await page.waitForFunction(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
  await page.waitForTimeout(2800);
  await shot('tree');
  await page.setViewportSize({ width: 840, height: 840 });
  for (const [name, height, pitch, zoom, hour, yaw = 0.388] of [
    ['walk', 0.71, -0.235, 0.42, 13],
    ['union', 0.636, -0.095, 0.19, 9],
    ['rind', 0.576, -0.144, 0.117, 10.25],
    ['comb', 0.572, -0.147, 0.115, 12, 0.629],
    ['backlit', 0.572, -0.147, 0.115, 7.75, 0.629],
    ['fern', 0.526, -0.232, 0.125, 8.25, 0.414],
    ['roots', 0.571, -0.296, 0.28, 9],
    ['soil', 0.551, -0.37, 0.235, 13],
  ]) {
    await page.evaluate(
      ([y, angle, lens, h, heading]) => {
        qa.plant(-1.085, -0.205, heading, y, angle);
        qa.setSky(h, 0);
        qa.camZoomSpring.value = qa.camZoomSpring.target = lens;
      },
      [height, pitch, zoom, hour, yaw]
    );
    await page.waitForTimeout(1900);
    for (let i = 0; i < 3; i++) console.log(name, JSON.stringify(await page.evaluate(sample)));
    await shot(name);
  }
}
