import assert from 'node:assert/strict';

export function verifyCrystalFrame() {
  const crystal = qa.hero.prismGroup.children[0];
  const positions = crystal.geometry.attributes.position;
  const point = crystal.position.clone();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyMatrix4(crystal.matrixWorld);
    const pixel = qa.project(point);
    if (!pixel || pixel.y < 48 || pixel.y > innerHeight - 150 || pixel.x < 0 || pixel.x > innerWidth)
      return false;
  }
  return true;
}

export async function checkPixelCut(page, shot) {
  const wait = (fn) => page.waitForFunction(fn);
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('3');
  await wait(() => !qa.cabinet.busy && qa.cabinet.active === 2);
  await page.locator('#gem-tray button').nth(2).click();
  await wait(() => !qa.cabinet.busy && qa.cabinet.cut === 2);
  await shot('pixel');
  await page.locator('#btn-focus').click();
  await page.waitForTimeout(1900);
  const slider = page.locator('#weir-control');
  await slider.press('Home');
  // The range uses fine increments. The room's arrow shortcuts advance whole stones.
  await slider.blur();
  for (const [index, name] of ['moissanite', 'citrine', 'sapphire', 'diamond'].entries()) {
    if (index) for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowRight');
    await page.waitForFunction((i) => Math.abs(qa.hero.prismUniforms.uSpecimen.value - i) < .02, 3 * index);
    await page.waitForTimeout(550);
    await shot(name);
  }
  await page.setViewportSize({ width: 360, height: 840 });
  await page.waitForTimeout(1800);
  await shot('narrow');
  assert.ok(await page.evaluate(verifyCrystalFrame));
}
