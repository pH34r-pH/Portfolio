import assert from 'node:assert/strict';

// Read back the actual WebGL target. Each tile has the same footprint,
// so x/z centroids can be compared directly between emitters.
function lightFootprints() {
  const f = qa.splatRoom.film;
  const target = f.worktopAtlas.value.renderTarget;
  const w = target.width,
    h = target.height / 3;
  const data = new Uint8Array(w * h * 4);
  return f.worktopPower.value.toArray().map((on, index) => {
    if (!on) return null;
    qa.renderer.readRenderTargetPixels(target, 0, index * h, w, h, data);
    let count = 0,
      x = 0,
      z = 0,
      tint = 0,
      gap = 0;
    for (let i = 0; i < w * h; i++) {
      const j = i * 4;
      const u = ((i % w) + 0.5) / w - 0.5;
      const v = (Math.floor(i / w) + 0.5) / h - 0.5;
      if (data[j] > 250 && data[j + 1] > 250 && data[j + 2] > 250) continue;
      count++;
      x += u * 1.68;
      z -= v * 0.96;
      const rgb = data.subarray(j, j + 3);
      if (Math.max(...rgb) - Math.min(...rgb) > 2) tint++;
      gap = Math.max(gap, 255 - data[j + 3]);
    }
    return { count, x: Math.round((1000 * x) / count), z: Math.round((1000 * z) / count), tint, gap };
  });
}

async function sweepSmoke(page, shot) {
  await page.evaluate(() => qa.setSky(21, 0));
  await page.waitForTimeout(4000);
  await shot('rise');
  await steadyFrames(page, 'incense');
  const [bottom, top] = await page.evaluate(() => {
    const p = qa.hero.incense.emberWorld.clone();
    p.y += 0.045;
    const low = qa.project(p);
    p.y += 0.172;
    return [low, qa.project(p)];
  });
  await page.mouse.move(top.x, top.y);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => qa.drag), 'hero');
  await page.mouse.move(bottom.x, bottom.y, { steps: 7 });
  await page.mouse.up();
  await shot('spread');
  await page.waitForTimeout(1700);
  await shot('recover');
}

// Measure after the gesture and shader linking. The HUD also includes
// cold draws, which can dominate its short moving average at a new angle.
async function steadyFrames(page, label) {
  const stats = await page.evaluate(async () => {
    const frames = [];
    let redraws = 0;
    for (let i = 0; i <= 45; i++) {
      frames.push(await new Promise(requestAnimationFrame));
      if (i > 0 && qa.renderer.shadowMap.autoUpdate) redraws++;
    }
    const dt = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
    return {
      fps: Math.round(45000 / (frames.at(-1) - frames[0])),
      p95: Math.round(dt[42]), redraws,
      size: [qa.sceneRT.width, qa.sceneRT.height],
    };
  });
  console.log('settled', label, JSON.stringify(stats));
  assert.ok(stats.fps > 0);
  return stats;
}

export async function checkShadows(page, shot) {
  const wait = (fn) => page.waitForFunction(fn);
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1);
  const sky = async (hour) => {
    await page.evaluate((h) => qa.setSky(h, 0), hour);
    await page.waitForTimeout(850);
  };
  const inspect = async (name) => {
    await shot(name);
    const tiles = await page.evaluate(lightFootprints);
    console.log(name, JSON.stringify(tiles));
    return tiles;
  };
  await page.locator('#btn-focus').click();
  await sky(11);
  await page.waitForTimeout(1800);
  const [linen, , off] = await inspect('cloth');
  await steadyFrames(page, 'cloth');
  assert.ok(linen.count > 1000 && linen.gap > 0 && linen.tint > 0, 'light filters through linen');
  assert.equal(off, null);
  await page.locator('#btn-ring').click();
  await sky(22);
  const [, , ring] = await inspect('ring');
  assert.ok(ring.count > 1000 && ring.gap > 1);
  for (const [demo, name] of ['linen', 'ink', 'gem', 'incense'].entries()) {
    if (!demo) continue;
    await page.keyboard.press(String(demo + 1));
    await page.waitForFunction((i) => qa.cabinet.active === i && !qa.cabinet.busy, demo);
    await sky(11);
    const [sun, , led] = await inspect(name);
    assert.ok(led.count > 0);
    if (demo === 3) await sweepSmoke(page, shot);
    if (demo === 2) {
      assert.ok(sun.count > 500 && sun.gap > 40);
      await sky(14);
      const [late] = await inspect('gem-late');
      assert.ok(late.x < sun.x - 90, 'gem silhouette follows the sun');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await sky(11);
      const [ruby] = await inspect('ruby');
      assert.ok(ruby.tint > 100, 'ruby transmits coloured sunlight');
    }
  }
  await page.locator('#btn-ring').click();
  await page.keyboard.press('5');
  await wait(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
  await page.waitForTimeout(2100);
  await sky(17.5);
  await shot('tree');
  await page.evaluate(() => qa.plant(-0.25, 0.05, 1.46, 0.75, -0.18));
  await wait(() => qa.cabinet.parked);
  await sky(15);
  await shot('wall');
  await sky(17.5);
  await shot('wall-late');
  await sky(22);
  await shot('night');
  const night = await steadyFrames(page, 'night');
  assert.ok(night.redraws < 3, 'stationary room keeps cached depth maps');
}
