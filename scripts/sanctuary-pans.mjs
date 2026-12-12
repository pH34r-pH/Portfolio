// Compare a fixed camera arc at the same positions using real frame
// callbacks. Screenshots and the initial load are outside the sample.
import fs from 'node:fs/promises';
import path from 'node:path';
const poses = {
  corner1: [1.365, -1.54, 1.35, 2.322, -0.29],
  corner2: [-1.65, -1.54, 1.35, -2.322, -0.29],
  corner3: [-0.495, 1.63, 1.35, -0.791, -0.29],
  corner4: [1.65, 1.63, 1.35, 0.791, -0.29],
  bonsai: [-1.22, -0.08, 0.76, 0.06, -0.29],
  garden: [-0.47, 0.22, 0.77, 2.46, -0.52],
  lounge: [-0.41, 0.2, 1.02, -2.28, -0.47],
  door: [0.19, 0.37, 1.43, -1.91, -0.15],
  shelf: [0.96, -0.99, 0.76, -1.57, -0.29],
};

async function sweep([x, z, h, y, p]) {
  const a = [];
  for (let i = 0; i <= 30; i++) {
    qa.plant(x, z, y + Math.sin((i * 2 * Math.PI) / 30) * 0.087, h, p);
    a.push(await new Promise((r) => requestAnimationFrame(r)));
  }
  const intervals = a
    .slice(1)
    .map((n, i) => n - a[i])
    .sort((a, b) => a - b);
  return {
    fps: Math.round(300000 / (a.at(-1) - a[0])) / 10,
    medianMs: Math.round(intervals[15] * 10) / 10,
    p95Ms: Math.round(intervals[28]),
    drawingSplats: qa.splatRoom.spark.visible,
    count: qa.splatRoom.spark.visible ? qa.splatRoom.spark.display.numSplats : 0,
    width: qa.sceneRT.width,
    height: qa.sceneRT.height,
    grove: !!qa.scene.getObjectByName('Redwood | near field')?.visible,
  };
}

export async function measurePans(page, shot, out) {
  await page.waitForFunction(
    () => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1
  );
  await shot('linen');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#btn-walk').click();
  await page.waitForFunction(() => qa.cabinet.parked);
  const results = {};
  for (const [key, pose] of Object.entries(poses)) {
    await page.evaluate(([x, z, h, y, p]) => qa.plant(x, z, y, h, p), pose);
    await page.waitForTimeout(key === 'bonsai' ? 1800 : 535);
    await shot(key);
    results[key] = await page.evaluate(sweep, pose);
    console.log(key, JSON.stringify(results[key]));
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  }
}
