import assert from 'node:assert/strict';
import sharp from 'sharp';

// Average two patches of stone on opposite sides of the worktop. Checking
// the image as well as the uniforms catches a missing shader hook and a
// single global dimmer that changes the whole slab at the same time.
async function slabSamples(png) {
  const frame = sharp(png);
  const { width, height } = await frame.metadata();
  const grid = await frame.resize(100, 100, {fit:'fill'}).greyscale().raw().toBuffer();
  const patch = x => {
    let sum = 0;
    for (let y = 49; y <= 51; y++) sum += grid[100*y+x-1] + grid[100*y+x] + grid[100*y+x+1];
    return sum / 9;
  };
  return width > height ? [patch(49), patch(61)] : [patch(57), patch(73)];
}

// Exercise the real shader stacks, including Spark and both shadow projectors.
// Freeze the simulated clock at successive phases of the tower crossing.
export async function checkSunrise(page, wait, shot) {
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy &&
    qa.cloth.progress === 1 && qa.office.indirect.uniforms.resolved.value === 1);
  await page.evaluate(() => {
    qa.feed.select(2);
    qa.setSky(13, 0);
  });
  await page.addStyleTag({content:
    'body *:not(canvas):not(:has(canvas)),#handkerchief-tray,#handkerchief-tray *{visibility:hidden!important}canvas{visibility:visible!important}'});
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 17; i++) await new Promise(requestAnimationFrame);
  });
  await settle();
  await shot('cotton');
  await page.evaluate(() => qa.plant(1.65, 1.63, .795, 1.35, -.29));
  await wait(() => qa.cabinet.parked);
  const levels = {};
  for (const [name, h, expected] of [
    ['shade', 7.5, 0], ['crossing', 8.16, .5], ['sun', 8.35, 1],
    ['noon', 13, 1], ['afternoon', 16.3, 0], ['night', 22, 0],
  ]) {
    await page.evaluate(hour => qa.setSky(hour, 0), h);
    await settle();
    const { beam, bounce } = await page.evaluate(() => ({
      beam: qa.sunLight.intensity, bounce: qa.office.indirect.uniforms.power.value.x,
    }));
    if (h < 20) assert(beam > 0, 'clear sky should illuminate exposed areas');
    const fraction = beam > 0 ? 5.655 * bounce / beam : 0;
    if (expected === .5) assert(fraction > .1 && fraction < .9, 'partly lit aperture');
    else assert(Math.abs(expected - fraction) < .001, name + ' bounced light');
    const png = await shot(name);
    levels[name] = await slabSamples(png);
    const stats = await sharp(png).stats();
    assert(stats.channels[0].stdev > 4, name + ' should contain a resolved image');
  }
  const {shade, crossing, sun} = levels;
  assert(crossing[1] > shade[1] + 35, 'right side emerges from shade');
  assert(sun[0] > crossing[0] + 25, 'left side follows');
  assert(crossing[1] - shade[1] > crossing[0] - shade[0] + 20, 'direction of shadow travel');
  await page.evaluate(() => {
    qa.setSky(13, 0);
    qa.plant(.88, .4, .71, .83, -.29);
  });
  await settle();
  await shot('workspace');
  await page.evaluate(() => qa.plant(.84, -.018, .326, .735, -.44));
  await settle();
  await shot('pruning');
  await page.evaluate(() => qa.plant(-.31, .39, -2.14, .68, -.37));
  await settle();
  await shot('lounge');
  return { levels };
}
