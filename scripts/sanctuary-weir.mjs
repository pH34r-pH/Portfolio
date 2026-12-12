import assert from 'node:assert/strict';

export async function inspectWeir(page,shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('4');
  await page.waitForFunction(() => qa.cabinet.active === 3 && !qa.cabinet.busy);
  await page.keyboard.press('6');
  const slider = page.locator('#weir-control');
  const tray = page.locator('#weir-tray');
  await tray.waitFor({state:'visible'});
  assert.equal(await tray.locator('button').count(),3);
  await slider.press('Home');
  await page.waitForFunction(() => qa.desk.weirStone.position.x < -.439);
  await page.waitForTimeout(1200);
  for (const [i,name] of [[1,'basalt'],[2,'jade'],[0,'river']]) {
    const button = tray.locator('button').nth(i);
    await button.click();
    await page.waitForFunction(id=>qa.weirSplash.body.index===id && qa.weirSplash.body.age>.84,i);
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    await shot(name+'-inlet');
    assert.ok(await page.evaluate(()=>qa.weirSplash.intercepted>.75));
    await slider.evaluate(s=>{
      s.valueAsNumber=50;
      s.dispatchEvent(new Event('input'));
      s.dispatchEvent(new Event('change'));
    });
    await page.waitForFunction(()=> Math.abs(qa.desk.weirStone.position.x)<.001);
    await page.waitForTimeout(1200);
    await shot(name);
    // Hold a single real simulation state for the asynchronous screenshot.
    // Leave pointer delivery and all HUD/camera rendering live.
    await page.evaluate(()=>{
      const system = qa.weirSplash;
      const step = system.step;
      qa.resume = ()=>{ system.step = step; };
      system.step = (dt,...args)=>{
        if (system.body.age<.75 || system.body.age>1) step(Math.min(dt,1/60),...args);
      };
    });
    await button.click();
    await page.waitForFunction(()=>qa.weirSplash.body.age<.55);
    await page.waitForFunction(()=>qa.weirSplash.body.age>=.75);
    assert.ok(await page.evaluate(()=>qa.weirSplash.getVolumes().airborne>0));
    await shot(name+'-splash');
    await page.evaluate(()=>qa.resume());
    await page.waitForFunction(()=>qa.weirSplash.body.age>.91);
    const v=await page.evaluate(()=>qa.weirSplash.getVolumes());
    console.log(name,'submerged ml',Math.round(v.displaced*1e6));
    assert.ok(Math.abs(v.initial+v.incoming-v.drained-v.airborne-v.basin-v.spilled)<1e-10);
    await slider.press('Home');
    await page.waitForFunction(()=>qa.desk.weirStone.position.x < -.439);
    await page.waitForTimeout(900);
  }
  await page.setViewportSize({width:650,height:340});
  await page.waitForTimeout(900);
  await shot('wide');
  const box=await tray.boundingBox();
  assert.ok(box && box.x>325 && box.x+box.width<=650 && box.y>44 && box.y+box.height<=340);
  await page.setViewportSize({width:430,height:932});
  await page.keyboard.press('1');
  await page.waitForFunction(()=>qa.cabinet.active===0 && !qa.cabinet.busy);
  await tray.waitFor({state:'hidden'});
  assert.ok(await page.locator('#handkerchief-tray').isVisible());
}
