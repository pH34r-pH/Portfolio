// node scripts/qa-sanctuary-mirror.mjs [--phone]
// Isolate the window without the transmitted skyline, hold one exposure
// during a small camera move, then compare with a real redraw at that pose.
// Test hooks only touch the documents served by Playwright.
import assert from 'node:assert/strict';
import { mkdir,readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { launchBrowser } from './sanctuary-gpu-browser.mjs';
import { installRoutes,parseQaFlags } from './qa_sanctuary.mjs';

const phone=process.argv.includes('--phone');
const out='target/window-motion-'+(phone?'phone':'desktop');
async function instrument(page,name,before,after) {
  const source=await readFile('site/experimental/src/v2/'+name+'.js','utf8');
  assert.ok(source.includes(before),name+' QA hook');
  const body=source.replace(before,after);
  await page.route('**/v2/'+name+'.js*',r=>r.fulfill({body,contentType:'text/javascript'}));
}

async function start(browser,errors) {
  const page=await browser.newPage(phone?{
    viewport:{width:412,height:892},isMobile:true,hasTouch:true,deviceScaleFactor:2.625,
    userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  }:{viewport:{width:1440,height:900}});
  page.setDefaultTimeout(120000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/GPUValidationError|WebGPU error|OUT_OF_MEMORY/.test(m.text()))errors.push(m.text());});
  await installRoutes(page,parseQaFlags(phone?[]:['--desktop','--fixed']),new Map());
  await instrument(page,'nativeMirror','now<frame.due-1','(globalThis.holdMirror || now<frame.due-1)');
  await instrument(page,'nativeGlazing','return vec4f(color/alpha,alpha);','return vec4f(room.rgb,1.);');
  await page.goto('https://test.invalid/experimental/');
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && qa.cloth.progress===1 && !qa.cabinet.busy);
  assert.deepEqual(errors,[]);
  await page.keyboard.press('f');
  await page.waitForFunction(()=>qa.feed.mode===2 && qa.roomGPU.stats.active);
  await page.evaluate(()=>{qa.setSky(23,0);qa.plant(.58,.41,.36,1.1,-.10);});
  await page.waitForFunction(()=>qa.cabinet.parked && !qa.cloth.group.visible);
  await page.waitForTimeout(1800);
  return page;
}
async function shot(page,name) {
  await page.waitForTimeout(150);
  const png=await page.screenshot({path:out+'/'+name+'.png',scale:'css'});
  const {width,height}=page.viewportSize();
  return sharp(png).extract({left:Math.round(width*.22),top:Math.round(height*.14),
    width:Math.round(width*.68),height:Math.round(height*.53)}).removeAlpha().raw().toBuffer();
}
function difference(a,b){
  let sum=0;
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/a.length;
}
async function compare(page) {
  await page.evaluate(()=>{globalThis.holdMirror=true;});
  const start=await shot(page,'start');
  const first=await page.evaluate(()=>qa.roomGPU.stats.mirrorFrames);
  await page.evaluate(()=>qa.plant(.594,.41,.372,1.1,-.105));
  const reused=await shot(page,'reprojected');
  const count=await page.evaluate(()=>qa.roomGPU.stats.mirrorFrames);
  assert.equal(first,count,'The small move must actually reuse the held image');
  await page.evaluate(()=>{globalThis.holdMirror=false;});
  await page.waitForFunction(n=>qa.roomGPU.stats.mirrorFrames>n,count);
  const reference=await shot(page,'redrawn');
  const change=difference(start,reference),residual=difference(reused,reference);
  console.log({change,residual});
  assert.ok(change>.3 && residual<change*.6,'Reprojection should align the previous view with the new eye');
}
async function cadence(page) {
  const summary=await page.evaluate(async()=>{
    const stats=qa.roomGPU.stats;
    const {mirrorFrames,mirrorReuses}=stats;
    const start=performance.now();
    for(let i=1;i<=80;i++){
      qa.plant(.594+.003*i,.41,.372+.001*i,1.1,-.105);
      await new Promise(requestAnimationFrame);
    }
    return {captured:stats.mirrorFrames-mirrorFrames,reused:stats.mirrorReuses-mirrorReuses,
      size:stats.mirrorSize,rate:stats.mirrorHz,elapsed:performance.now()-start};
  });
  console.log(summary);
  assert.ok(summary.captured>1,'Static reflection during walk');
  if(summary.elapsed<1800)assert.ok(summary.reused>10,'No intermediate frames on a fast display');
  await page.evaluate(()=>{globalThis.holdMirror=true;qa.plant(.7,.41,Math.PI,1.1,0);});
  await page.waitForTimeout(180);
  const counts=()=>page.evaluate(()=>[qa.roomGPU.stats.mirrorFrames,qa.roomGPU.stats.mirrorReuses]);
  const hidden=await counts();
  await page.waitForTimeout(220);
  assert.deepEqual(await counts(),hidden,'Reflection ran behind the camera');
  await page.evaluate(()=>qa.plant(.58,.41,.36,1.1,-.1));
  await page.waitForFunction(n=>qa.roomGPU.stats.mirrorFrames>n,hidden[0],{timeout:4000});
}
await mkdir(out,{recursive:true});
const browser=await launchBrowser(),errors=[];
try {
  const page=await start(browser,errors);
  await compare(page);
  await cadence(page);
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
