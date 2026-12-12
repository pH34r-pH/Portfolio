import assert from 'node:assert/strict';

async function checkStrokes(page, saved) {
  const start = await page.evaluate(() => qa.camera.position.toArray());
  for (const [i, tool] of ['Rake', 'Comb', 'Brush', 'Stylus', 'Level', 'Trowel'].entries()) {
    await page.getByRole('button', { name: tool, exact: true }).click();
    const before = await saved();
    const stroke = await page.evaluate(
      (i) =>
        [i >= 4 ? 0.045 : -0.37, 0.21, 0.34].map((x) =>
          qa.project(
            qa.office.garden.position
              .clone()
              .add(
                qa.camera.position
                  .clone()
                  .set(i === 0 ? 0.32 : x, 0.0115, i === 0 ? x * 1.32 : -0.47 + 0.159 * i)
              )
          )
        ),
      i
    );
    await page.mouse.move(stroke[0].x, stroke[0].y);
    await page.mouse.down();
    for (const p of stroke.slice(1)) await page.mouse.move(p.x, p.y, { steps: 7 });
    await page.mouse.up();
    assert.ok(before !== (await saved()), tool);
  }
  const drawing = await saved();
  const end = await page.evaluate(() => qa.camera.position.toArray());
  assert.ok(
    start.every((x, i) => Math.abs(x - end[i]) < 0.001),
    'stable camera'
  );
  return drawing;
}

function sandVariant() {
  const mat = qa.office.sandBed.material;
  return [mat.vertexColors, !!mat.map, !!mat.normalMap, !!mat.roughnessMap];
}

export async function checkGarden(page, shot) {
  const wait = (fn) => page.waitForFunction(fn);
  const settle = () => page.waitForTimeout(1750);
  const saved = () => page.evaluate(() => localStorage.getItem('sanctuary.karesansui.v1'));
  const click = (id) => page.locator('#' + id).click();
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.evaluate(() => qa.setSky(11, 0));
  await settle();
  await shot('desk');
  const prepared = await page.evaluate(sandVariant);
  await page.keyboard.press('7');
  await wait(() => qa.cabinet.parked && qa.office.garden.visible);
  await settle();
  await shot('garden');
  assert.deepEqual(await page.evaluate(sandVariant), prepared, 'live sand reuses the prepared shader');
  const drawing = await checkStrokes(page, saved);
  await shot('raked');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  assert.notEqual(await saved(), drawing);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.ok((await saved()) === drawing);
  await page.evaluate(() => qa.setSky(23, 0));
  await click('btn-lamp');
  await settle();
  await shot('flame');
  const wick = await page.evaluate(() => qa.project(qa.office.lanternLight.position));
  await page.mouse.move(wick.x, wick.y);
  await page.mouse.down();
  await page.mouse.move(wick.x + 65, wick.y, { steps: 6 });
  await page.mouse.up();
  await wait(() => qa.office.lanternLight.intensity === 0);
  await shot('extinguished');
  await click('btn-wick');
  await wait(() => qa.office.lanternLight.intensity > 0.05);
  await click('btn-lamp');
  await settle();
  await shot('garden-night');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await wait(() => !qa.cabinet.paused);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => qa.setSky(13, 0));
  await click('camera-menu summary');
  await click('btn-garden');
  await settle();
  assert.ok((await saved()) === drawing);
  await shot('wide');
  await page.keyboard.press('Escape');
  await settle();
  await wait(() => !qa.cabinet.busy && !qa.cabinet.paused && qa.camera.position.z > 1);
  await shot('desk-wide');
  await page.evaluate(() => qa.plant(-0.47, 0.22, 2.46, 0.77, -0.52));
  await settle();
  await shot('walk');
  const lamp = await page.evaluate(() => qa.project(qa.office.lanternLight.position));
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await page.touchscreen.tap(lamp.x, lamp.y);
  } else {
    await page.mouse.click(lamp.x, lamp.y);
  }
  await page.locator('#btn-wick').waitFor({ state: 'visible' });
  await settle();
  await click('btn-wick');
  await wait(() => qa.office.lanternLight.intensity === 0);
  await click('btn-lamp');
  await settle();
  await wait(() => !qa.office.oil.lit && qa.office.lanternLight.intensity === 0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => qa.plant(0.13, 0.37, -2.43, 0.83, -0.53));
  await settle();
  await shot('lounge');
}
