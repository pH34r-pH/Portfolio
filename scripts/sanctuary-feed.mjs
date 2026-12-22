import assert from 'node:assert/strict';
import sharp from 'sharp';

const settle = n => new Promise(resolve=>{
  function next() {
    if (n--<=0) resolve();
    else requestAnimationFrame(next);
  }
  next();
});

async function measureCadence() {
  const frames = [], start = await new Promise(requestAnimationFrame);
  const before = qa.feed.samples;
  for(let i=0;i<63;i++) frames.push(await new Promise(requestAnimationFrame));
  const dt = (frames.at(-1)-start)/1000;
  const source = qa.post.uniforms;
  return {
    render:Math.round(frames.length/dt), camera:Math.round((qa.feed.samples-before)/dt),
    pixels:source.uRaster.value.toArray(), sensor:source.uResolution.value.toArray(),
    wb:source.uBalance.value.toArray(), time:document.querySelector('#osd-jst').textContent,
    status:document.querySelector('#osd-signal').textContent,
    mode:qa.feed.mode, barrel:source.uBarrel.value, clean:source.uClean.value,
  };
}

async function controls(page,shot) {
  const sizes=[];
  // Visits start in Professional. Go round to Live Tokyo first.
  assert.equal(await page.evaluate(()=>qa.feed.mode),1);
  for(let i=0;i<2;i++) await page.keyboard.press('f');
  for (const [index,name] of ['live','professional','unfiltered'].entries()) {
    await page.evaluate(settle,10);
    const data = await page.evaluate(measureCadence);
    console.log(name,JSON.stringify(data));
    assert.equal(data.mode,index);
    assert.deepEqual(data.sensor, sizes[0] ?? data.sensor);
    sizes.push(data.sensor);
    assert.equal(data.clean,index===2?1:0);
    assert(data.wb.every(v=>v>.89 && v<1.11));
    assert(data.render>0 && data.camera>0);
    if (index===0) {
      assert(Math.max(...data.pixels)<=1280 && Math.min(...data.pixels)<=720);
      assert(data.time.startsWith('13:00:') && data.time.includes('MANUAL'));
      assert(data.camera<=32 && (data.render<45 || data.camera>=27));
      assert(data.status.includes(data.pixels.join('×')));
    } else assert(Math.abs(data.camera-data.render)<4);
    const hit=await page.evaluate(()=>{
      const p=qa.project(qa.desk.weirStone.position);
      return qa.raycastScene(p.x,p.y)?.kind;
    });
    assert.equal(hit,'weir');
    await shot(name);
    if (index===0) await page.keyboard.press('f');
    else await page.evaluate(()=>document.getElementById('btn-feed').click());
  }
}

async function pan() {
  let peak=0, tracking=0;
  const start=await new Promise(requestAnimationFrame);
  for(let i=0;i<60;i++) {
    qa.plant(1.65,1.63,.795-.43*i/59,1.35,-.29+.17*i/59);
    await new Promise(requestAnimationFrame);
    peak=Math.max(qa.post.uniforms.uShutter.value,peak);
    if (qa.post.temporal.active) tracking++;
  }
  return {peak,tracking,ms:Math.round(performance.now()-start)};
}

export async function checkFeed(page,shot) {
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy &&
    qa.cloth.progress===1 && qa.office.indirect.uniforms.resolved.value===1);
  await page.evaluate(()=>qa.setSky(13,0));
  await shot('interface');
  await page.evaluate(()=>document.getElementById('camera-menu').open=true);
  await shot('settings');
  await page.evaluate(()=>document.getElementById('camera-menu').open=false);
  await page.addStyleTag({content:
    'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}canvas{visibility:visible!important}'});
  await controls(page,shot);
  await page.evaluate(()=>qa.plant(1.65,1.63,.795,1.35,-.29));
  await page.waitForFunction(()=>qa.cabinet.parked);
  const result = await page.evaluate(pan);
  console.log('pan',JSON.stringify(result));
  assert(result.peak>0 && result.tracking>30);
  for (const [name,x,z,yaw,pitch,height,h,preset] of [
    ['office',1.65,1.63,.795,-.29,1.35,13,0],
    ['desk',.88,.4,.71,-.29,.83,13,0],
    ['lamp',0,1.44,0,0,1.22,22,0],
    ['glass',1.65,1.63,.795,-.29,1.35,22,0],
    ['evening',1.65,1.63,.795,-.29,1.35,18.7,0],
    ['rain',0,-1.24,0,-.14,1.47,18.7,3],
    ['side',-1.2,-1.46,-1.04,-.25,1.46,13,0],
  ]) {
    await page.evaluate(args=>{
      qa.plant(...args.slice(0,5));
      qa.setSky(...args.slice(5));
    },[x,z,yaw,height,pitch,h,preset]);
    await page.evaluate(settle,32);
    const png=await shot(name);
    const {channels}=await sharp(png).stats();
    assert(channels[0].stdev>4,name+' should contain a resolved image');
  }
}
