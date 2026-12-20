// Run from the repo root. Playwright serves the real local assets without a server.
// --phone emulates touch and raster density on the host GPU. --uhd fixes 4K.
// --baseline selects WebGL explicitly. --fallback hides WebGPU from the app.
// --quick skips the drawers and walk. Use --target=120 or --target=144 for a budget.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';

const args = new Set(process.argv.slice(2));
const phone = args.has('--phone'), uhd = args.has('--uhd'), quick = args.has('--quick');
const baseline = args.has('--baseline'), fallback = args.has('--fallback');
assert.ok(!(baseline && fallback), 'Choose one of --fallback and --baseline');
const target = [120, 144].find(hz => args.has('--target=' + hz));
const wantsGPU = !baseline && !fallback;
const shading=Number(process.argv.find(x=>x.startsWith('--shading='))?.split('=')[1] ?? 1);
assert.ok(shading>=.5 && shading<=1);
const tag = [phone ? 'phone' : 'desktop', uhd && 'uhd', target, shading<1 && 's'+shading, baseline && 'baseline', fallback && 'fallback'];
const out = 'target/room-gpu-' + tag.filter(Boolean).join('-');
const [width, height] = phone ? (uhd ? [432,768] : [412,892]) : uhd ? [3840,2160] : [1440,900];
const phoneOptions = {
  isMobile: true, hasTouch: true, deviceScaleFactor: uhd ? 5 : 2.625,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
};

async function openRoom(browser, errors) {
  const page = await browser.newPage({ viewport:{width,height}, ...(phone && phoneOptions) });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', message => {
    const line = message.text().slice(0,1200);
    if (message.type() === 'error' || /INVALID_|CONTEXT_LOST|OUT_OF_MEMORY|GPUValidationError/.test(line)) {
      if (errors.length < 8) errors.push(line);
    } else if (message.type() === 'warning' && /WebGPU|room GPU/i.test(line)) console.warn(line);
  });
  if (fallback) await page.addInitScript(() => Object.defineProperty(navigator,'gpu',{value:undefined}));
  const flags = parseQaFlags(phone ? [] : ['--desktop','--fixed']);
  await installRoutes(page,flags,new Map());
  const url = new URL('https://test.invalid/experimental/');
  url.searchParams.set('renderer',baseline ? 'webgl' : 'webgpu');
  if (target) url.searchParams.set('target',String(target));
  if (uhd) url.searchParams.set('render','4k');
  if (shading<1) url.searchParams.set('shading',String(shading));
  await page.goto(url.href, {timeout:150000});
  page.setDefaultTimeout(180000);
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() &&
    qa.cloth.progress === 1 && !qa.cabinet.busy);
  page.setDefaultTimeout(45000);
  await page.evaluate(() => qa.setSky(13,0));
  const mode = await page.evaluate(() => qa.feed.mode);
  for (let i=mode; i<2; ++i) await page.keyboard.press('f');
  await page.waitForFunction(() => qa.feed.mode === 2);
  if (wantsGPU) await page.waitForFunction(() => qa.roomGPU?.stats.active);
  assert.deepEqual(errors,[]);
  return page;
}

// Wait for the spring-driven lens to settle. A fixed wait samples very different
// parts of the trajectory at the adaptive and fixed 4K resolutions.
async function settle() {
  const camera = qa.camera, from = camera.position.clone(), rotation = camera.quaternion.clone();
  let fov = camera.fov, stable = 0;
  for (let i=0; i<180; ++i) {
    await new Promise(requestAnimationFrame);
    const still = from.distanceTo(camera.position) < .0008 &&
      rotation.angleTo(camera.quaternion) < .0008 && Math.abs(fov-camera.fov)<.025;
    stable = still ? stable+1 : 0;
    if (stable >= 4) return;
    from.copy(camera.position);
    rotation.copy(camera.quaternion);
    fov=camera.fov;
  }
  throw new Error('Camera never reached its destination');
}

async function measure(count) {
  const {roomGPU,renderer,feed,camera,sceneRT} = qa;
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  const drain = () => {
    if (roomGPU?.stats.active) return roomGPU.drain();
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  };
  await drain();
  const initial = feed.samples, submitted = roomGPU?.stats.frames ?? 0;
  const start = performance.now();
  let callbacks=0;
  while (feed.samples-initial<count && performance.now()-start<30000) {
    await new Promise(requestAnimationFrame);
    ++callbacks;
  }
  const rendered = feed.samples-initial;
  const gpuFrames = (roomGPU?.stats.frames ?? 0)-submitted;
  await drain();
  const elapsed = performance.now()-start;
  const surface = document.getElementById('room-gpu');
  const visible = !!surface?.getClientRects().length && !surface.hidden;
  const canvas = visible ? surface : renderer.domElement;
  return {
    gpu, scene:[sceneRT.width,sceneRT.height], display:[canvas.width,canvas.height], visible,
    feed:feed.mode, quality:qa.getDetail(), elapsed, rendered, callbacks, gpuFrames,
    fps:1000*rendered/elapsed, camera:camera.position.toArray(), fov:camera.fov,
    sun:qa.sunLight.intensity, room:roomGPU?.stats ?? {active:false,backend:'webgl'},
  };
}

// Ignore HUD edges when measuring the picture so the controls alone cannot
// make a blank canvas look like a successful draw.
async function picture(page, name) {
  const image = await page.screenshot({type:'jpeg',quality:94,path:out+'/'+name+'.jpg',timeout:90000});
  const sample = await sharp(image).resize(120,80,{fit:'fill'}).greyscale().raw().toBuffer();
  let light=0, lo=255, hi=0;
  for (let y=16; y<64; ++y) {
    for (let x=18; x<102; ++x) {
      const value=sample[y*120+x];
      lo=Math.min(lo,value);
      hi=Math.max(hi,value);
      light+=value;
    }
  }
  assert.ok(hi-lo>=8, name+' has no visible scene contrast');
  // The luminous frosted corridor takes up nearly half a portrait
  // crop and gets brighter at night. Meter the carpet and cushion below
  // the glazing instead of treating that light source as a receiver.
  let floor=0;
  for(let y=50;y<69;y++) for(let x=25;x<86;x++) floor+=sample[y*120+x];
  return {mean:light/(84*48),lo,hi,floor:floor/(19*61)};
}

function recorder(page,errors) {
  const results = {};
  return async name => {
    await page.evaluate(settle);
    const frames = uhd ? (quick ? 8 : 14) : (quick ? 20 : 42);
    const data = await page.evaluate(measure,frames);
    data.picture = await picture(page,name);
    results[name]=data;
    await writeFile(out+'/results.json',JSON.stringify(results,null,2));
    console.log(name,JSON.stringify(data));
    assert.deepEqual(errors,[]);
    assert.ok(data.rendered>=frames,name+' stopped presenting camera exposures');
    assert.equal(data.room.active,wantsGPU,name+' active renderer');
    assert.equal(data.room.backend,wantsGPU ? 'webgpu' : 'webgl',name+' backend');
    assert.equal(data.visible,wantsGPU,name+' canvas visibility');
    if (wantsGPU) assert.ok(data.gpuFrames>0,name+' WebGPU submissions');
    if (uhd) assert.deepEqual(data.display,phone ? [2160,3840] : [3840,2160]);
    if (shading<1 && wantsGPU) assert.ok(data.scene[1]<=data.display[1]*shading+1);
    if (wantsGPU && name==='desk') {
      assert.ok(data.room.meshes>0 && data.room.depthFrames>0);
      assert.ok(data.room.bytes<= (phone?12:24)*1024**2);
    }
    return data;
  };
}

async function button(page,id) {
  const control = page.locator('#btn-'+id);
  if (phone) await control.tap();
  else await control.click();
}

async function toys(page,shot) {
  await button(page,'focus');
  await page.waitForFunction(() => qa.cloth.group.visible);
  await shot('cloth');
  for (const [index,name] of [[1,'ferrofluid'],[2,'gem'],[3,'incense']]) {
    await page.keyboard.press(String(index+1));
    await page.waitForFunction(i => qa.cabinet.active===i && !qa.cabinet.busy,index);
    await shot(name);
  }
  await page.keyboard.press('6');
  const rail = page.locator('#weir-control');
  await rail.press('Home');
  await page.waitForFunction(() => qa.desk.weirStone.position.x < -.42 && qa.weirSplash.intercepted>.95);
  await shot('weir');
  await rail.press('End');
  await page.waitForFunction(() => qa.desk.weirStone.position.x > .42);
}

async function walk(page,shot) {
  // Approach the shelf, walk into its collision hull, then pull away and turn.
  await page.evaluate(() => qa.plant(.98,-.93,-Math.PI/2,1.30,0));
  await page.waitForFunction(() => qa.camera.position.x>.97 && qa.cabinet.parked);
  await page.keyboard.down('w');
  await page.waitForFunction(() => qa.camera.position.x>1.35);
  await page.keyboard.up('w');
  const shelf = await shot('shelf');
  assert.ok(shelf.camera[0]<=1.36501,'Camera entered the shelf');
  await page.keyboard.down('s');
  await page.waitForFunction(() => qa.camera.position.x<1.07);
  await page.keyboard.up('s');
  await page.evaluate(() => qa.walk(1.06,-.93,Math.PI/2));
  const revealed = await shot('reveal');
  assert.ok(shelf.camera[0]-revealed.camera[0]>.25,'Walk failed to reveal the room');
}

async function replay(page,shot) {
  await shot('desk');
  if (!quick) await toys(page,shot);
  await page.keyboard.press('5');
  await page.waitForFunction(() => qa.cabinet.parked && !qa.hero.group.visible && !qa.cloth.group.visible);
  if (!quick) {
    await page.waitForFunction(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
    await shot('bonsai');
  }
  await page.keyboard.press('v');
  await page.waitForFunction(() => document.getElementById('btn-view').textContent==='VIEW: OFFICE');
  const day = await shot('office');
  await page.evaluate(() => qa.setSky(21,0));
  await page.waitForFunction(() => qa.sunLight.intensity<.01);
  const night = await shot('night');
  assert.ok(night.sun<day.sun && night.picture.floor<day.picture.floor*.9,'Office floor did not darken at night');
  await page.keyboard.press('7');
  await page.waitForFunction(() => qa.office.garden.visible && qa.office.lanternLight.intensity>.05);
  await shot('garden');
  await page.keyboard.press('v');
  await page.waitForFunction(() => document.getElementById('btn-view').textContent==='VIEW: STREET');
  await shot('street');
  await page.evaluate(() => qa.setSky(13,0));
  if (!quick) await walk(page,shot);
  await button(page,'walk');
  await page.waitForFunction(() => !qa.cabinet.busy && qa.desk.weirStone.visible);
  await shot('return');
  await page.keyboard.press('f');
  await page.waitForFunction(() => qa.feed.mode===0);
  await shot('live');
}

await mkdir(out,{recursive:true});
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const launchArgs = ['--enable-webgl','--ignore-gpu-blocklist'];
if (process.platform==='win32') launchArgs.push('--use-angle=d3d11');
const browser = await chromium.launch({
  headless:true, args:launchArgs, executablePath:process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
});
const errors=[];
try {
  const page = await openRoom(browser,errors);
  await replay(page,recorder(page,errors));
  assert.deepEqual(errors,[]);
} catch (error) {
  console.error(errors);
  const page = browser.contexts()[0]?.pages()[0];
  if (page && !page.isClosed()) {
    console.error('Last view',await page.evaluate(() => ({
      view:document.getElementById('btn-view')?.textContent, room:window.qa?.roomGPU?.stats,
      cabinet:window.qa?.cabinet.mode, camera:window.qa?.camera.position.toArray(),
    })).catch(() => null));
  }
  throw error;
} finally {
  await browser.close();
}
