// Local fixture replay. No server, no remote assets. Timings count exposures,
// never just animation callbacks (Live Tokyo captures at most 30 per second).
import { chromium } from '@playwright/test';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

const has = flag => process.argv.includes('--' + flag);
const phone = has('phone'), uhd = has('uhd');
const viewport = phone ? (uhd?{width:432,height:768}:{width:412,height:892}) : uhd ? {width:3840,height:2160} : {width:1440,height:900};
const target=has('target=144')?144:has('target=120')?120:0;
const out = 'target/soil-' + (phone ? (uhd?'phone-uhd':'phone') : uhd ? 'uhd' : 'desktop') + (has('fallback') ? '-fallback' : '')+(target?'-'+target:'');
await fs.mkdir(out, { recursive:true });
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH || (existsSync(chrome)?chrome:undefined),
  args:['--enable-webgl','--ignore-gpu-blocklist',...(process.platform==='win32'?['--use-angle=d3d11']:[])]});
try {
  const page = await browser.newPage({viewport,...(phone && {isMobile:true,hasTouch:true,
    userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    deviceScaleFactor:uhd?5:2.625})});
  const errors=[];
  page.on('pageerror',e=>{if(errors.length<5) errors.push(e.message);});
  page.on('console',m=>{
    if (m.type()==='error' || /INVALID_|CONTEXT_LOST|OUT_OF_MEMORY|soil field/i.test(m.text())) {
      if (errors.length>=5) return;
      console.log(m.type(),m.text().slice(0,1600));
      if (m.type()==='error' || /INVALID_|CONTEXT_LOST|OUT_OF_MEMORY/.test(m.text())) errors.push(m.text().slice(0,1600));
    }
  });
  page.setDefaultTimeout(180000);
  const flags = parseQaFlags(phone?[]:['--desktop','--fixed']);
  if (has('fallback')) await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
  await installRoutes(page,flags,new Map());
  const url = new URL('https://test.invalid/experimental/');
  if (uhd) url.searchParams.set('render','4k');
  if (target) url.searchParams.set('target',target);
  await page.goto(url.href);
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress===1);
  await page.evaluate(()=>qa.setSky(13,0));
  if(!uhd && !target) {
    await page.keyboard.press('f');
    await page.waitForFunction(()=>qa.feed.mode===1);
    await page.waitForTimeout(1200);
    await page.keyboard.press('f');
  }
  await page.waitForFunction(()=>qa.feed.mode===2);
  if(target) assert.equal(await page.evaluate(()=>qa.plan.target),target);
  const results={};
  async function capture(name) {
    const data = await page.evaluate(async n=>{
      const next=()=>new Promise(requestAnimationFrame);
      const gl=qa.renderer.getContext(), dbg=gl.getExtension('WEBGL_debug_renderer_info');
      // A single pixel read at each boundary drains queued work. Never
      // force a round trip on every frame or in the application itself.
      const pixel = new Uint8Array(4);
      const drain=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      for(let i=0;i<18;i++) await next();
      drain();
      const samples=qa.feed.samples, start=performance.now(), deltas=[];
      let last=start;
      for(let i=0;i<n;i++) { await next();const time=performance.now();deltas.push(time-last);last=time; }
      drain();
      const elapsed=performance.now()-start;
      return {gpu:dbg&&gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL),scene:[qa.sceneRT.width,qa.sceneRT.height],
        display:[gl.drawingBufferWidth,gl.drawingBufferHeight],quality:qa.getDetail(),
        rendered:qa.feed.samples-samples,elapsed,fps:1000*(qa.feed.samples-samples)/elapsed,
        rafP95:deltas.sort((a,b)=>a-b)[Math.floor(.95*n)],field:qa.scene.getObjectByName('Redwood | near field')?.userData.field?.stats,
        camera:qa.camera.position.toArray(),fov:qa.camera.fov};
    },uhd?24:72);
    console.log(name,JSON.stringify(data));
    results[name]=data;
    assert.ok(data.rendered>0);
    if(uhd) {
      assert.deepEqual(data.scene,phone?[2160,3840]:[3840,2160]);
      assert.deepEqual(data.display,data.scene);
    }
    await page.screenshot({path:out+'/'+name+'.jpg',quality:96,timeout:90000});
    await fs.writeFile(out+'/results.json',JSON.stringify(results,null,2));
  }
  await capture('desk');
  await page.keyboard.press('5');
  await page.waitForFunction(()=>qa.cabinet.parked && qa.scene.getObjectByName('Redwood | near field')?.visible);
  await capture('bonsai');
  await page.locator('#camera-menu summary').click();
  const inspecting=performance.now();
  await page.locator('#btn-soil').click();
  await page.waitForFunction(()=>qa.camera.fov<8);
  await page.waitForFunction(()=>{
    const s=qa.scene.getObjectByName('Redwood | near field').userData.field?.stats;
    return s && (s.backend==='mesh'||s.finest===9 && s.pending===0);
  });
  console.log('Inspect to first complete field (ms)', Math.round(performance.now()-inspecting));
  await capture('soil');
  if(has('fallback'))assert.equal(results.soil.field.backend,'mesh');
  else if(results.soil.field.backend==='webgpu') {
    assert.equal(results.soil.field.finest,9);
    assert.ok(results.soil.field.fineTiles>0);
    assert.equal(results.soil.field.pending,0);
  }
  else assert.ok(!has('require-gpu'),'No WebGPU field');
  if(phone) {
    const session=await page.context().newCDPSession(page);
    for (const d of [40,48,57,65,0]) {
      const touchPoints=d?[{x:205-d,y:445,id:0},{x:205+d,y:445,id:1}]:[];
      await session.send('Input.dispatchTouchEvent',{type:d===40?'touchStart':d?'touchMove':'touchEnd',touchPoints});
    }
    await session.detach();
  } else await page.mouse.wheel(0,-230);
  await page.waitForTimeout(1600);
  await capture('grain');
  assert.ok(results.grain.fov<results.soil.fov,'Zoom into the soil');
  if (results.grain.field.backend==='webgpu' && (!uhd || has('compare'))) {
    // Leave the resident cache and lighting intact. Disable just its one
    // draw call so this pair measures the incremental cost of the surface.
    await page.evaluate(()=>{ qa.scene.getObjectByName('Domoto | field grains').material.visible=false; });
    await capture('meshOnly');
    await page.evaluate(()=>{ qa.scene.getObjectByName('Domoto | field grains').material.visible=true; });
    assert.ok(Math.abs(results.meshOnly.fov-results.grain.fov)<.02);
  }
  await page.evaluate(()=>qa.setSky(21,0));
  await capture('night');
  if (results.grain.field.backend==='webgpu' && results.grain.field.pending===0 &&
      results.grain.scene[1]===results.night.scene[1]) {
    assert.equal(results.night.field.generated,results.grain.field.generated,'Stationary relighting reuses cached tiles');
  }
  await page.keyboard.press('v');
  await page.waitForFunction(()=>!qa.cabinet.parked && qa.camera.fov>35);
  await capture('return');
  assert.equal(results.return.field.samples??0,0,'The field is inactive back at the desk');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
