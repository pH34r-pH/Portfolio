import assert from 'node:assert/strict';
import sharp from 'sharp';

// Project the settled cloth into the screenshot. Keep the comparison inside
// the folds so the swatches, trim colour and moving water cannot pass it.
function fabricCrop() {
  const mesh = qa.cloth.mesh, pos = mesh.geometry.attributes.position;
  const vertex = mesh.position.clone();
  let left = innerWidth, right = 0, top = innerHeight, bottom = 0;
  for (let i = 0; i < pos.count; i++) {
    const p = qa.project(vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const dx = right - left, dy = bottom - top;
  return {
    left: Math.round((left + dx * .2) * devicePixelRatio),
    top: Math.round((top + dy * .2) * devicePixelRatio),
    width: Math.round(dx * .6 * devicePixelRatio),
    height: Math.round(dy * .6 * devicePixelRatio),
  };
}

function meanDifference(a, b) {
  let error = 0;
  for (let i = 0; i < a.length; i++) error += Math.abs(a[i] - b[i]);
  return error / a.length;
}

export async function checkPatterns(page, shot, out, phone) {
  await shot('plain');
  const crop = await page.evaluate(fabricCrop);
  const fabric = name => sharp(out + '/' + name + '.jpg').extract(crop)
    .resize(64, 40, {fit:'fill'}).raw().toBuffer();
  const tray = page.getByRole('group', {name:'Handkerchief pattern'});
  const samples = {plain:await fabric('plain')};
  for (const label of ['Waves', 'Maple', 'Plaid', 'Plain']) {
    const control = tray.getByRole('button', {name:label, exact:true});
    if (phone) await control.tap();
    else await control.click();
    assert.equal(await tray.locator('[aria-pressed="true"]').innerText(), label);
    const name = label === 'Plain' ? 'reset' : label.toLowerCase();
    await shot(name);
    samples[name] = await fabric(name);
  }

  const reset = meanDifference(samples.plain, samples.reset);
  const names = ['plain', 'waves', 'maple', 'plaid'];
  const differences = names.flatMap((a, i) => names.slice(i+1).map(b =>
    [a, b, meanDifference(samples[a], samples[b])]));
  console.log('Fabric crop', crop, 'plain restore', reset, 'pattern differences', differences);
  assert.ok(reset < 4, 'Returning to Plain did not restore the unprinted cloth');
  for (const [a, b, delta] of differences) {
    assert.ok(delta > Math.max(5, reset * 3), a + ' and ' + b + ' look identical on the cloth');
  }
}
