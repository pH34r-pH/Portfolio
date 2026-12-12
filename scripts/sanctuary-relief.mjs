import sharp from 'sharp';
import assert from 'node:assert/strict';

// Measure short-range luminance contrast on the same material and patch
// in each exposure. Exclude silhouette edges from the sample.
async function contrast(image, desk) {
  const {data,info} = await sharp(image).extractChannel(1).raw().toBuffer({resolveWithObject:true});
  const w=info.width, h=info.height;
  const detail = [];
  let sum=0;
  // Fixed portrait camera. The second patch is clear slate between
  // the dial shadow, pencil and lid, well above the drawer trim.
  const [x0,y0,x1,y1] = desk ? [.06,.114,.34,.188] : [.34,.38,.66,.61];
  for (let y=Math.round(h*y0); y<h*y1; y++) {
    for (let x=Math.round(w*x0); x<w*x1; x++) {
      const k=y*w+x;
      const avg=(data[k+3]+data[k-3]+data[k+3*w]+data[k-3*w])/4;
      detail.push(Math.abs(data[k]-avg));
      sum += data[k];
    }
  }
  detail.sort((a,b)=>a-b);
  return { mean:+(sum/detail.length).toFixed(1), texture:detail[Math.floor(detail.length*.85)] };
}

export async function checkRelief(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.setViewportSize({width:430,height:932});
  const record = {};
  for (const [surface, pose] of [
    ['wall',[0,.28,Math.PI,1.48,0]],
    ['desk',[.453,.28,0,.68,-.69]]
  ]) {
    await page.evaluate(p=>qa.plant(...p),pose);
    await page.waitForFunction(() => qa.cabinet.parked);
    for (const [mode,h] of [['day',13],['dim',23],['ring',23]]) {
      if (mode==='ring') await page.locator('#btn-ring').click();
      await page.evaluate(hour=>qa.setSky(hour,0),h);
      await page.waitForTimeout(2300);
      const name=surface+'-'+mode;
      record[name]=await contrast(await shot(name),surface==='desk');
      console.log(name,record[name]);
    }
    await page.locator('#btn-ring').click();
    assert.ok(record[surface+'-dim'].texture < record[surface+'-day'].texture,
      'dim, indirect light should reveal less relief');
    assert.ok(record[surface+'-day'].mean > record[surface+'-dim'].mean);
  }
  assert.ok(record['wall-ring'].texture>2*record['wall-dim'].texture,'glare reveals wall relief');
}
