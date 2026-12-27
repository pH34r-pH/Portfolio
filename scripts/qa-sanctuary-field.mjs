// Local fixture replay. No server, no remote assets. Timings count exposures,
// never just animation callbacks (Live Tokyo captures at most 30 per second).
// --orbit [--phone] moves the soil lens across the pot silhouette and back.
import { launchBrowser, reportGPU } from './sanctuary-gpu-browser.mjs';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const has = flag => process.argv.includes('--' + flag);
const phone = has('phone'), uhd = has('uhd');
const viewport = phone ? (uhd?{width:432,height:768}:{width:412,height:892}) : uhd ? {width:3840,height:2160} : {width:1440,height:900};
const target=has('target=144')?144:has('target=120')?120:0;
const prefix=has('orbit')?'target/orbit-':has('hybrid')?'target/hybrid-':'target/inspection-';
const out = prefix + (phone ? (uhd?'phone-uhd':'phone') : uhd ? 'uhd' : 'desktop') + (has('fallback') ? '-fallback' : '')+(target?'-'+target:'');

async function orbitDrag(page,dx,dy) {
  const x=(viewport.width-dx)/2, y=viewport.height/2;
  if(!phone) {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:10});
    return page.mouse.up();
  }
  const session=await page.context().newCDPSession(page);
  try {
    for(let i=0;i<=10;i++) {
      const type=i?'touchMove':'touchStart';
      await session.send('Input.dispatchTouchEvent',{type,touchPoints:[{x:x+dx*i/10,y:y+dy*i/10,id:1}]});
    }
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } finally {await session.detach();}
}

async function orbit(page,capture,results) {
  assert.equal(results.soil.field.backend,'native','--orbit requires native WebGPU');
  // At .47 rad elevation the old full-screen test lost the bed at ~1.50
  // rad yaw in landscape, ~1.89 in portrait. Cross the edge in a small drag.
  const turn=phone?180:110;
  // Clear the book stack before lowering the camera. At the rim, timber
  // panelling is visible behind the fronds and along the outside of the pot.
  const path=[
    ['near-edge',-turn,0],['past-edge',-22,0],['side',turn+22-310,0],
    ['rim',0,-92],['low',310,48],['restored',0,44],
  ];
  // A dropped frame while the camera is moving would pass settled checks.
  const monitor=await page.evaluateHandle(()=>{
    const {stats}=qa.scene.getObjectByName('Redwood | near field').userData.field;
    let request, missed=0;
    function sample() {
      if(!stats.active || !stats.fineTiles) missed++;
      request=requestAnimationFrame(sample);
    }
    sample();
    return ()=>{cancelAnimationFrame(request);return missed;};
  });
  for(const [name,dx,dy] of path) {
    await orbitDrag(page,dx,dy);
    await capture(name);
  }
  const missed=await monitor.evaluate(stop=>stop());
  await monitor.dispose();
  const start=results.soil, end=results.restored;
  assert.ok(results['past-edge'].yaw>start.yaw+.6 && results.low.pitch<start.pitch-.15);
  assert.ok(Math.abs(end.yaw-start.yaw)<.02 && Math.abs(end.pitch-start.pitch)<.02);
  let frames=start.field.frames;
  for(const [name] of path) {
    const {field}=results[name];
    assert.ok(field.active && field.frames>frames && field.fineTiles>0 && field.drawn>0,name+' lost the detailed soil');
    frames=field.frames;
  }
  assert.ok(results['past-edge'].field.composite,'Missing mixed room and soil view');
  const {rim}=results;
  assert.ok(rim.pitch<.12 && rim.field.composite && rim.room.active && rim.room.draws>0,'Missing room beyond the rim');
  assert.ok(!end.field.composite && !end.room.active,'Did not restore exclusive inspection');
  assert.equal(missed,0,'Soil detail disappeared while orbiting');
}

await fs.mkdir(out, { recursive:true });
const browser = await launchBrowser();
try {
  await reportGPU(browser, out);
  const page = await browser.newPage({viewport,...(phone && {isMobile:true,hasTouch:true,
    userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    deviceScaleFactor:uhd?5:2.625})});
  const errors=[];
  page.on('pageerror',e=>{if(errors.length<5) {console.error(e);errors.push(e.message);}});
  page.on('console',m=>{
    if (m.type()==='error' || /INVALID_|CONTEXT_LOST|OUT_OF_MEMORY|soil field|WebGPU|mesh soil/i.test(m.text())) {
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
  if (has('hybrid')) url.searchParams.set('renderer','hybrid');
  if (uhd) url.searchParams.set('render','4k');
  if (target) url.searchParams.set('target',target);
  await page.goto(url.href);
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress===1);
  await page.evaluate(()=>qa.setSky(13,0));
  if(!uhd && !target) {
    // Visits start in Professional.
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
      // Fence the active device at both boundaries without a pixel
      // read on the native path.
      const pixel = new Uint8Array(4);
      const field=qa.scene.getObjectByName('Redwood | near field')?.userData.field;
      function drain(){
        if(field?.stats?.active) {
          const work=field.drain();
          return qa.roomGPU.stats.active?Promise.all([work,qa.roomGPU.drain()]):work;
        }
        if(qa.roomGPU.stats.active) return qa.roomGPU.drain();
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      }
      for(let i=0;i<18;i++) await next();
      await drain();
      const samples=qa.feed.samples, start=performance.now(), deltas=[];
      let last=start;
      // A native frame may skip submission while both queue slots are
      // occupied. Measure enough actual submissions even if callbacks race.
      do {
        await next();
        const time=performance.now();
        deltas.push(time-last);
        last=time;
      } while(qa.feed.samples-samples<n && last-start<30000);
      const rendered=qa.feed.samples-samples;
      await drain();
      const elapsed=performance.now()-start;
      const forward=qa.camera.getWorldDirection(qa.camera.position.clone());
      return {gpu:dbg&&gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL),scene:[qa.sceneRT.width,qa.sceneRT.height],
        display:[gl.drawingBufferWidth,gl.drawingBufferHeight],quality:qa.getDetail(),
        rendered,elapsed,fps:1000*rendered/elapsed,
        rafP95:deltas.sort((a,b)=>a-b)[Math.floor(.95*deltas.length)],field:qa.scene.getObjectByName('Redwood | near field')?.userData.field?.stats,
        camera:qa.camera.position.toArray(),fov:qa.camera.fov,room:qa.roomGPU.stats,
        yaw:Math.atan2(-forward.x,-forward.z),pitch:-Math.asin(forward.y)};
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
    return s && (s.backend==='mesh'||s.finest>=5 && s.pending===0 && (s.backend!=='native'||s.active));
  });
  console.log('Inspect to first complete field (ms)', Math.round(performance.now()-inspecting));
  await capture('soil');
  if(has('fallback'))assert.equal(results.soil.field.backend,'mesh');
  else if(results.soil.field.backend==='native') {
    assert.ok(results.soil.field.active && results.soil.field.finest>=9);
    assert.ok(results.soil.field.fineTiles>0);
    assert.equal(results.soil.field.pending,0);
    const size=await page.locator('#inspection-view').evaluate(c=>[c.width,c.height]);
    assert.deepEqual(size,results.soil.scene);
    assert.equal(await page.evaluate(()=>qa.roomGPU.stats.active),false);
    const {drawn,occluded,outside,samples}=results.soil.field;
    assert.ok(drawn>0 && drawn+occluded+outside===samples/(17*17));
  }
  else if(results.soil.field.backend==='webgpu') {
    assert.equal(results.soil.field.finest,9);
    assert.ok(results.soil.field.fineTiles>0);
    assert.equal(results.soil.field.pending,0);
  }
  else assert.ok(!has('require-gpu'),'No WebGPU field');
  if(has('orbit')) await orbit(page,capture,results);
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
  if (results.soil.field.backend==='native') {
    const s=results.grain.field;
    assert.ok(s.active && s.fineTiles>0 && s.finest>=10,'Zoom must reach the finer band');
    assert.ok(s.cached<=(phone?768:1792));
    if (uhd) assert.equal(s.stepMm,.025);
  }
  if (results.grain.field.backend==='native' && (!uhd || has('compare'))) {
    await page.evaluate(()=>{qa.scene.getObjectByName('Redwood | near field').userData.field.stats.hideGrains=true;});
    await capture('meshOnly');
    await page.evaluate(()=>{qa.scene.getObjectByName('Redwood | near field').userData.field.stats.hideGrains=false;});
  }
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
  if (results.grain.field.backend!=='mesh' && results.grain.field.pending===0 &&
      results.grain.scene[1]===results.night.scene[1]) {
    assert.equal(results.night.field.generated,results.grain.field.generated,'Stationary relighting reuses cached tiles');
  }
  await page.keyboard.press('v');
  await page.waitForFunction(()=>!qa.cabinet.parked && qa.camera.fov>35);
  await capture('return');
  assert.ok(!results.return.field.active,'The field is inactive back at the desk');
  if(results.soil.field.backend==='native') {
    assert.equal(await page.evaluate(()=>qa.roomGPU.stats.active),true);
  }
  if(has('street')) {
    for(let n=0;n<4;n++) await page.keyboard.press('v');
    await page.waitForFunction(()=>document.getElementById('btn-view').textContent==='VIEW: STREET');
    await page.waitForTimeout(1600);
    await capture('street');
    assert.ok(!results.street.field.active);
    if(results.soil.field.backend==='native') {
      await page.keyboard.press('f');
      await page.waitForFunction(()=>qa.feed.mode===0);
      await page.keyboard.press('8');
      await page.waitForFunction(()=>qa.feed.mode===2 && document.querySelector('#inspection-view')?.hidden===false);
      await page.keyboard.press('v');
      await page.waitForFunction(()=>qa.feed.mode===0 && document.querySelector('#inspection-view')?.hidden!==false);
      console.log('Live camera restored after native inspection');
    }
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
