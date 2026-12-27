import assert from 'node:assert/strict';
import sharp from 'sharp';

// Compare the detail at the old tile spacing on a straight-on wall.
// Subtract the local mean to reject illumination gradients. The crop
// excludes controls, trim, camera, furniture and the sunlit floor.
function correlation(data, width, dx, dy) {
  function highPass(x, y) {
    const i = y * width + x;
    const v = 14 * width;
    return data[i] - 0.25 * (data[i - 14] + data[i + 14] + data[i - v] + data[i + v]);
  }
  let sum = 0, a2 = 0, b2 = 0;
  for (let y = 95; y < (dy ? 327 : 571); y += 2) {
    for (let x = 143; x < (dy ? 604 : 828); x += 2) {
      const a = highPass(x, y);
      const b = highPass(x + dx, y + dy);
      sum += a * b;
      a2 += a * a;
      b2 += b * b;
    }
  }
  return sum / Math.sqrt(a2 * b2);
}

async function verifyFinish(png) {
  const {data, info} = await sharp(png).resize(1440, 900).extractChannel(1).raw().toBuffer({resolveWithObject: true});
  const peak = (dx, dy) => Math.max(...Array.from({length: 45}, (_, i) =>
    correlation(data, info.width, dx && dx + i, dy && dy + i)
  ));
  const horizontal = peak(410, 0);
  const vertical = peak(0, 396);
  console.log('Rear wall correlation', {horizontal, vertical});
  assert.ok(horizontal < .28 && vertical < .28, 'the wall is blank or visibly tiled');
}

export async function checkWalls(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.setViewportSize({width: 1440, height: 900});
  await page.evaluate(() => qa.setSky(13, 0));
  const pose = async (name, ...coords) => {
    await page.evaluate(args => qa.plant(...args), coords);
    await page.waitForTimeout(1500);
    return shot(name);
  };
  const rear = await pose('rear', 0, -1.24, Math.PI, 1.46, 0);
  await verifyFinish(rear);
  await pose('left', 1.21, 0, Math.PI/2, 1.46, 0);
  await pose('return', -.71, .25, -1.96, 1.49, .16);
  await pose('corner', -.58, .21, 2.5, 1.31, -.13);
  await pose('grain', -1.29, -.41, Math.PI/2, 1.58, 0);
  await pose('wear', .13, .37, -2.43, .83, -.53);
  await page.evaluate(() => qa.setSky(22, 0));
  await pose('raking', -.64, .19, 2.78, .65, -.13);
}
