import assert from 'node:assert/strict';

export async function checkPlume(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('4');
  await page.waitForFunction(() => qa.cabinet.active === 3 && !qa.cabinet.busy);
  await page.evaluate(() => qa.setSky(13, 0));
  await page.waitForTimeout(3800);
  await shot('column-day');
  await page.waitForFunction(() => {
    const inc = qa.hero.incense;
    const { attributes, drawRange } = inc.group.getObjectByName('Sandalwood smoke').geometry;
    const source = inc.group.worldToLocal(inc.emberWorld.clone());
    return drawRange.count && attributes.position.getY(0) > source.y + 1.28;
  });
  await shot('still-air');
  // Give the first curl a dark background before any pointer interaction.
  await page.evaluate(() => qa.setSky(23, 0));
  await page.waitForTimeout(3700);
  await shot('still-air-night');
  await page.evaluate(() => qa.setSky(13, 0));
  await page.locator('#btn-focus').click();
  await page.waitForTimeout(3700);
  await shot('holder');
  await page.evaluate(() => qa.setSky(23, 0));
  await page.waitForTimeout(4200);
  await shot('column-night');
  const { hit, ember } = await page.evaluate(() => {
    const p = qa.hero.incense.emberWorld;
    const hit = qa.project(p.clone().setY(p.y + 0.095));
    return { hit, ember: qa.project(p) };
  });
  const kind = await page.evaluate((p) => qa.raycastScene(p.x, p.y)?.kind, hit);
  assert.equal(kind, 'hero');
  await page.mouse.move(hit.x, hit.y);
  await page.mouse.down();
  await page.mouse.move(hit.x + 90, hit.y + 45, { steps: 6 });
  await page.mouse.up();
  await shot('dispersal');
  await page.waitForTimeout(2100);
  await shot('reform');
  await page.mouse.click(ember.x, ember.y);
  assert.ok(await page.evaluate(() => qa.hero.incense.getStatus().emberStoke > 0.1));
  await page.locator('#btn-focus').click();
  await page.waitForTimeout(4200);
  await shot('mature');
  const stats = await page.evaluate(() => {
    const inc = qa.hero.incense;
    const { attributes, drawRange } = inc.group.getObjectByName('Sandalwood smoke').geometry;
    const p = inc.group.worldToLocal(inc.emberWorld.clone());
    let peak = 0;
    for (let i = 0; i < drawRange.count; i++) {
      peak = Math.max(peak, attributes.position.getY(i) - p.y);
    }
    return { peak, live: drawRange.count };
  });
  console.log('Sandalwood plume', stats);
  assert.ok(stats.peak > 1.06, 'Mature plume reaches its curl zone');
}
