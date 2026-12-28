// Run from the repo root. Playwright serves the real local assets without a server.
// --phone emulates touch and raster density on the host GPU. --uhd fixes 4K.
// --baseline selects WebGL explicitly. --fallback hides WebGPU from the app.
// --finishes revisits the spout and checks the selectable stone finishes.
// --spout isolates the moving inspection, --single compares single-sample shading.
// --instruments checks clock and barometer controls, then photographs their cases.
// --shadows meters the covered and exposed clock plinth and revisits the shelf contacts.
// --patterns checks rendered fabric after each handkerchief swatch selection.
// --furnishings visits the teapot, hardcovers and brass in daylight and at night.
// --wet tests splash registration and wiping and saves the reference camera.
// --study adds camera paths, a rainy night, and the oil light response.
// --interactions checks direct inspection taps, drags and lens transitions.
// --quick skips the drawers and walk. Use --target=120 or --target=144 for a budget.
// --reconstruction=temporal --shading=0.666667 tests Professional. Also
// supports spatial, learned and auto. Add --sparse-gi for the probe comparison.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launchBrowser, reportGPU } from './sanctuary-gpu-browser.mjs';
import sharp from 'sharp';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';
import { checkPatterns } from './sanctuary-patterns.mjs';
import { checkFurnishings } from './sanctuary-furnishings.mjs';
import { checkWetFilm } from './sanctuary-wet-check.mjs';
import { lightStudy } from './sanctuary-light-study.mjs';
import { photographDials, inspectContacts } from './sanctuary-dials.mjs';

const args = new Set(process.argv.slice(2));
const phone = args.has('--phone'), uhd = args.has('--uhd'), quick = args.has('--quick');
const baseline = args.has('--baseline'), fallback = args.has('--fallback');
assert.ok(!(baseline && fallback), 'Choose one of --fallback and --baseline');
const target = [120, 144].find(hz => args.has('--target=' + hz));
const wantsGPU = !baseline && !fallback;
const reconstruction=process.argv.find(a=>a.startsWith('--reconstruction='))?.split('=')[1];
if(reconstruction) assert.ok(wantsGPU && ['spatial','temporal','learned','auto'].includes(reconstruction));
const shading=Number(process.argv.find(x=>x.startsWith('--shading='))?.split('=')[1] ?? 1);
assert.ok(shading>=.5 && shading<=1);
const modes = ['baseline','fallback','instruments','shadows','interactions','patterns','wet','study','spout','hotei','single','furnishings'];
const tag = [phone ? 'phone' : 'desktop', uhd && 'uhd', target, shading<1 && 's'+shading, ...modes.filter(id=>args.has('--'+id))];
const out = 'target/room-native-' + [...tag,reconstruction,args.has('--sparse-gi') && 'sparse'].filter(Boolean).join('-');
const [width, height] = phone ? (uhd ? [432,768] : [412,892]) : uhd ? [3840,2160] : [1440,900];
const phoneOptions = {
  isMobile: true, hasTouch: true, deviceScaleFactor: uhd ? 5 : 2.625,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
};

function applyReconstruction(url) {
  if(reconstruction) url.searchParams.set('reconstruction',reconstruction);
  if(args.has('--sparse-gi')) url.searchParams.set('deskGI','sparse');
}

function roomFlags() {
  if(phone)return parseQaFlags([]);
  return parseQaFlags(reconstruction==='auto'?['--desktop']:['--desktop','--fixed']);
}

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
  await installRoutes(page,roomFlags(),new Map());
  const url = new URL('https://test.invalid/experimental/');
  if(!args.has('--default') || baseline) url.searchParams.set('renderer',baseline ? 'webgl' : 'webgpu');
  if (args.has('--single')) url.searchParams.set('msaa','1');
  applyReconstruction(url);
  if (target) url.searchParams.set('target',String(target));
  if (uhd) url.searchParams.set('render','4k');
  if (shading<1) url.searchParams.set('shading',String(shading));
  await page.goto(url.href, {timeout:150000});
  page.setDefaultTimeout(180000);
  await Promise.race([
    page.waitForFunction(() => window.qa && qa.splatRoom.isReady() &&
      qa.cloth.progress === 1 && !qa.cabinet.busy),
    page.waitForEvent('pageerror').then(error=>{throw error;}),
  ]);
  page.setDefaultTimeout(45000);
  await page.evaluate(() => qa.setSky(13,0));
  if(reconstruction) await page.evaluate(()=>qa.feed.select(1));
  else {
    const mode = await page.evaluate(() => qa.feed.mode);
    for (let i=mode; i<2; ++i) await page.keyboard.press('f');
    await page.waitForFunction(() => qa.feed.mode === 2);
  }
  if (wantsGPU) {
    await page.waitForFunction(() => qa.roomGPU?.stats.active || qa.roomGPU?.stats.backend==='webgl');
    assert.ok(await page.evaluate(()=>qa.roomGPU?.stats.active),'WebGPU room failed to start');
  }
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
  const glStart=renderer.info.render.frame;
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
    gpu, glFrames:renderer.info.render.frame-glStart, scene:[sceneRT.width,sceneRT.height], display:[canvas.width,canvas.height], visible,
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

async function expectedSamples(page) {
  const lowMemory=phone && await page.evaluate(()=>navigator.deviceMemory<=4);
  return args.has('--single') || uhd || lowMemory ? 1 : 4;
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
    if (wantsGPU) {
      assert.equal(data.room.shadingBackend,'webgpu');
      assert.equal(data.room.bakedBounce,true,name+' missing room light bake');
      assert.equal(data.room.probeScale,phone?3:5,name+' wrong probe visibility tier');
      assert.equal(data.glFrames,0,name+' invoked WebGL during native presentation');
      assert.equal(data.room.samples,await expectedSamples(page),name+' sample count');
      assert.ok(data.room.draws>0 && data.room.casters>0);
    }
    return data;
  };
}

async function button(page,id) {
  const control = page.locator('#btn-'+id);
  if (phone) await control.tap();
  else await control.click();
}

async function inspectMetal(page,shot,subject='weir') {
  await page.evaluate(hour=>qa.setSky(hour,0),subject==='clock' ? 21.25 : 21);
  await page.waitForFunction(()=>qa.sunLight.intensity<.01);
  const dim=await shot(subject+'-night');
  await button(page,'ring');
  await page.waitForFunction(()=>qa.scene.children.some(n=>n.isSpotLight &&
    n.position.distanceTo(qa.camera.position)<.01 && n.intensity>.5));
  const lit=await shot(subject+'-ring');
  assert.ok(lit.picture.mean>dim.picture.mean+2,'Ring failed to illuminate the '+subject);
  await button(page,'ring');
  await page.evaluate(()=>qa.setSky(13,0));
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
  await inspectWeir(page,shot);
}

async function inspectWeir(page,shot) {
  await page.keyboard.press('6');
  const rail = page.locator('#weir-control');
  await rail.press('Home');
  await page.waitForFunction(() => qa.desk.weirStone.position.x < -.42 && qa.weirSplash.intercepted>.95);
  await page.waitForFunction(() => document.getElementById('weir-label').textContent === 'Position');
  assert.equal(await page.locator('#pane-title').textContent(), 'River stone');
  await shot('weir');
  if(args.has('--finishes')) {
    await inspectMetal(page,shot);
    for(const [index,name] of [[1,'basalt'],[2,'jade'],[0,'river']]){
      const control=page.locator('#weir-tray button').nth(index);
      if(phone) await control.tap();
      else await control.click();
      await page.waitForFunction(i=>qa.weirSplash.body.index===i && qa.weirSplash.body.age>.8,index);
      assert.equal(await page.locator('#pane-title').textContent(), await control.textContent());
      if(index) await shot(name);
    }
  }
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

async function inspectCarving(page,shot) {
  await page.waitForFunction(()=>qa.scene.getObjectByName('Laughing Buddha')?.visible);
  const p=await page.evaluate(()=>{
    const mesh=qa.scene.getObjectByName('Laughing Buddha');
    const point=mesh.position.clone().set(0,.106,.025);
    return qa.project(mesh.localToWorld(point));
  });
  if(phone) await page.touchscreen.tap(p.x,p.y);
  else await page.mouse.click(p.x,p.y);
  await page.waitForFunction(()=>qa.camera.position.x>.47 && qa.camera.position.z<-.26);
  await shot('hotei');
  await button(page,'ring');
  const lit=await shot('hotei-ring');
  if(!phone){
    await page.mouse.move(width*.5,height*.5);
    await page.mouse.down();
    await page.mouse.move(width*.5+115,height*.5+19,{steps:24});
    await page.mouse.up();
    const side=await shot('hotei-side');
    assert.ok(side.camera[0]<lit.camera[0]-.12,'Carving did not orbit');
  }
  await button(page,'ring');
  await button(page,'focus');
  await page.waitForFunction(()=>qa.camera.position.z>.75);
  await page.evaluate(settle);
}

async function swipe(page, {x,y}, dx) {
  if (!phone) {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y,{steps:16});
    return page.mouse.up();
  }
  const session = await page.context().newCDPSession(page);
  for (let i=0; i<=9; ++i) {
    const type = i===0 ? 'touchStart' : i===9 ? 'touchEnd' : 'touchMove';
    const touchPoints = i===9 ? [] : [{x:x+dx*i/8,y,id:1}];
    await session.send('Input.dispatchTouchEvent',{type,touchPoints});
  }
  await session.detach();
}

async function checkWipe(page,at,shot) {
  await button(page,'focus');
  await page.evaluate(settle);
  const p = await at(.16,.425,-.64);
  assert.equal(p.kind,'handkerchief');
  const center = () => page.evaluate(() => {
    const pos = qa.cloth.mesh.geometry.attributes.position;
    let x = 0;
    for (let i=0; i<pos.count; ++i) x += pos.getX(i);
    return x / pos.count;
  });
  const start = await center();
  await swipe(page,p,(await at(.02,.425,-.64)).x-p.x);
  const released = await center();
  await shot('wipe');
  const end = await center();
  assert.ok(start-end>.008,'Wipe did not move the folded cloth');
  assert.ok(Math.abs(released-end)<.04,'Cloth slid after release');
  assert.equal(await page.evaluate(()=>qa.cloth.progress),1);
  await button(page,'focus');
  await page.evaluate(settle);
}

async function checkWalkTap(page,tap,tree,lens) {
  await page.evaluate(()=>qa.plant(-1.22,-.08,.06,.76,-.29));
  await page.evaluate(settle);
  await page.evaluate(() => {
    window.addEventListener('pointerup', () => {
      const eye = qa.camera.position.clone();
      requestAnimationFrame(() => { qa.firstStep = eye.distanceTo(qa.camera.position); });
    },{once:true});
  });
  await tap(await tree(),'bonsai');
  await lens('BONSAI');
  await page.evaluate(settle);
  assert.ok(await page.evaluate(()=>qa.firstStep<.12),'View jumped from the walk position');
}

async function inspectTargets(page,shot) {
  const at = (x,y,z) => page.evaluate(xyz => {
    const p = qa.project(qa.camera.position.clone().fromArray(xyz));
    return {...p,kind:p && qa.raycastScene(p.x,p.y)?.kind};
  },[x,y,z]);
  const tap = async (p,kind) => {
    assert.equal(p.kind,kind,JSON.stringify(p));
    if (phone) await page.touchscreen.tap(p.x,p.y);
    else await page.mouse.click(p.x,p.y);
  };
  const lens = name => page.waitForFunction(n=>document.querySelector('#btn-view').textContent==='VIEW: '+n,name);
  const parked = () => page.waitForFunction(()=>qa.cabinet.parked && !qa.cloth.group.visible);
  const tree = () => at(-1.32,.45,-.78);
  const soil = () => at(-1.32,.33,-.78);
  if (phone) {
    await button(page,'tree-edge');
    await lens('BONSAI');
    await parked();
    await button(page,'walk');
    await page.waitForFunction(()=>!qa.cabinet.busy && qa.cloth.group.visible);
    await page.evaluate(settle);
  }
  await checkWipe(page,at,shot);
  await tap(await at(-.585,.53,-.295),'inlet');
  await page.waitForFunction(()=>qa.camera.position.y<.9 && qa.camera.position.z<.35);
  await shot('inlet-tap');
  await button(page,'focus');
  await page.evaluate(settle);
  await swipe(page,{x:width*.7,y:height*.21},-145);
  await shot('tree-orbit');
  await tap(await tree(),'bonsai');
  await lens('BONSAI');
  await parked();
  await shot('tree-tap');
  const pot = await soil();
  assert.equal(pot.kind,'soil');
  await swipe(page,pot,18);
  await page.evaluate(settle);
  assert.equal(await page.locator('#btn-view').textContent(),'VIEW: BONSAI');
  await tap(await soil(),'soil');
  await lens('SOIL');
  await page.evaluate(settle);
  await page.waitForFunction(native => {
    const field = qa.scene.getObjectByName('Redwood | near field')?.userData.field?.stats;
    return native ? field?.active && field.finest >= 9 && !field.pending : field?.backend === 'mesh';
  },wantsGPU);
  assert.equal(await page.locator('#inspection-view').isVisible(),wantsGPU);
  assert.equal(await page.evaluate(()=>qa.roomGPU.stats.active),false);
  await picture(page,'soil-tap');
  await button(page,'focus');
  await lens('BONSAI');
  await page.evaluate(settle);
  await button(page,'focus');
  await lens('SOIL');
  await page.keyboard.press('Escape');
  await lens('BONSAI');
  await checkWalkTap(page,tap,tree,lens);
  await button(page,'walk');
  await page.waitForFunction(()=>!qa.cabinet.busy && qa.cloth.group.visible);
  await shot('desk-return');
}

async function checkDial(page,kind) {
  const clock=kind==='clock';
  const key=clock ? 'clockGroup' : 'baroGroup';
  const center=()=>page.evaluate(k=>{
    const dial=qa.desk[k];
    const p=qa.project(dial.position);
    const pose=[...dial.position.toArray(),...dial.scale.toArray()];
    return {...p,pose,kind:qa.raycastScene(p.x,p.y)?.kind};
  },key);
  const p=await center();
  assert.equal(p.kind,kind,'Wrong drag target');
  await swipe(page,p,32);
  await page.waitForSelector(clock ? '.clock-label.is-peek' : '.baro-label.is-peek');
  await page.waitForFunction(isClock=>isClock
    ? document.getElementById('clock-readout').textContent.startsWith('14:')
    : qa.weather.presetIdx===1,clock);
  const q=await center();
  assert.equal(q.kind,kind,'Wrong tap target');
  assert.deepEqual(q.pose,p.pose,'Case shifted on the desk during adjustment');
  if(phone) await page.touchscreen.tap(q.x,q.y);
  else await page.mouse.click(q.x,q.y);
  await page.waitForFunction(isClock=>isClock
    ? document.getElementById('clock-readout').textContent.startsWith('06:')
    : qa.weather.presetIdx===2,clock);
  assert.equal(await page.evaluate(()=>qa.drag),'none','Dial retained pointer after tap');
}

// Keep the eye beyond the desk collision hull. Narrow the lens to resolve
// small printing, with enough room for the cradle on both portrait and landscape.
async function inspectInstruments(page,shot) {
  await checkDial(page,'clock');
  await checkDial(page,'barometer');
  await photographDials(page,shot);
  await inspectMetal(page,shot,'clock');
}

async function testReconstruction(page,shot) {
  const desk=await shot('desk');
  const choice=desk.room.reconstruction;
  assert.equal(desk.feed,1);
  if(reconstruction!=='auto') assert.equal(choice.mode,reconstruction,JSON.stringify(choice));
  assert.ok(choice.bytes<=await page.evaluate(()=>qa.plan.temporalBytes));
  if(quick) await inspectWeir(page,shot);
  else await toys(page,shot);
  await page.keyboard.press('5');
  await page.waitForFunction(()=>qa.cabinet.parked);
  await shot('bonsai');
  await page.evaluate(()=>qa.setSky(21,3));
  await shot('night');
  await page.evaluate(()=>qa.feed.select(2));
  const clean=await shot('unfiltered');
  assert.equal(clean.room.reconstruction.bytes,0);
  assert.equal(clean.room.reconstruction.active,false);
}

async function replay(page,shot) {
  if(args.has('--spout')) {
    await page.keyboard.press('4');
    await page.waitForFunction(()=>qa.cabinet.active===3 && !qa.cabinet.busy);
    return inspectWeir(page,shot);
  }
  await shot('desk');
  if(args.has('--instruments')) return inspectInstruments(page,shot);
  if(args.has('--shadows')) return inspectContacts(page,shot);
  if(args.has('--interactions')) return inspectTargets(page,shot);
  if(args.has('--finishes') || args.has('--hotei')) await inspectCarving(page,shot);
  if(args.has('--hotei')) return;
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
  // Lamplight should reach the carpet without lifting the room around it.
  assert.ok(night.picture.floor>6 && night.picture.floor<38,'Office at night should be dark, not black: '+night.picture.floor);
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
const browser = await launchBrowser();
const errors=[];
try {
  await reportGPU(browser, out);
  const page = await openRoom(browser,errors);
  const shot=recorder(page,errors);
  if(reconstruction) await testReconstruction(page,shot);
  else if(args.has('--furnishings')) await checkFurnishings(page,shot);
  else if(args.has('--study')) await lightStudy(page,out);
  else if(args.has('--wet')) await checkWetFilm(page,out);
  else if(args.has('--patterns')) {
    await button(page,'focus');
    await checkPatterns(page,shot,out,phone);
  } else await replay(page,shot);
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
