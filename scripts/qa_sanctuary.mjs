// Run with node scripts/qa_sanctuary.mjs [output folder]. Local files only.
import { trackExtensions, collectBenchmarkEnvironment, stampBenchmarkResults,
  measureStillDesk, stationaryStats, timeDrawer } from './sanctuary-metrics.mjs';
export { trackExtensions, collectBenchmarkEnvironment, stampBenchmarkResults };
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { compareWeather } from './sanctuary-weather.mjs';
import { measurePans } from './sanctuary-pans.mjs';
import { verifyCrystalFrame, checkPixelCut } from './sanctuary-crystals.mjs';

const SUITE_FLAGS = ('camera-study feed sunrise skyline finishes plume library beam relief walls pixel exposure garden ' +
  'shadows weir contact tissue specimen tree macro weather pan').split(' ');

export function parseQaFlags(argv = process.argv) {
  const has = flag => argv.includes('--' + flag);
  const productionStudy = has('production-study');
  const study = productionStudy || has('camera-study');
  const desktop = study || has('desktop');
  const lockQuality = has('lock-quality');
  const fixed = has('fixed') || lockQuality;
  const mode = study ? 'camera-study' : SUITE_FLAGS.find(has) || (desktop ? 'desktop-default' : 'mobile-default');
  return { study, productionStudy, desktop, fixed, lockQuality, mode,
    tree: has('tree'), dense: has('dense'), flat: has('flat') };
}

export function replaceChecked(source, anchor, replacement, label) {
  const count = anchor instanceof RegExp ? source.match(new RegExp(anchor.source, 'g'))?.length || 0
    : source.split(anchor).length - 1;
  assert.equal(count, 1, 'Expected one QA instrumentation anchor (' + label + ')');
  const updated = source.replace(anchor, () => replacement);
  assert.notEqual(updated, source, 'QA replacement was a no-op (' + label + ')');
  return updated;
}

const QA_BRIDGE_INJECTION = `
       window.qa={scene,city,camZoomSpring,office,officeIBL,post,feed,weather,sunLight,roomGPU,
         getDetail:()=>Math.round(renderDetail * 100), plan,
         quality:()=>({tier:sampleBudget.tier, renderDetail, detailPercent:Math.round(renderDetail*100)}),
         stats:()=>({prewarm:prepareView.stats(), textures:textures.getMemoryStats()}),
         setSky:(h,preset)=>{
           clockMode='manual'; manualHour=h;
           clockHourSpring.target=clockHourSpring.value=h;
           const solar=computeSolarFactors(h);
           daySpring.target=daySpring.value=solar.dayFactor;
           twilightSpring.target=twilightSpring.value=solar.twilight;
           const sky=weather.setPreset(preset);
           Object.assign(weather.state,sky,{film:sky.rain,lightning:0,front:0,distantRain:sky.rain});
         },
         sceneRT,renderer,cabinet,cloth,splatRoom,hero,desk,weirSplash,camera,raycastScene,props,
         plant:(x,z,yaw,height=.76,pitch=-.29)=>{
           enterWalkModeFromCurrentCamera();
           walkPosTarget.set(x,height,z);
           walkPos.copy(walkPosTarget);
           lastSafePosition.copy(walkPos);
           freeYawSpring.target=freeYawSpring.value=yaw;
           freePitchSpring.target=freePitchSpring.value=pitch;
         },
         project:v=>projectToScreen(v,camera,vpWidth,vpHeight),get drag(){return dragMode;},
         setTime:h=>{clockMode='manual';manualHour=h;clockHourSpring.target=h;},
         walk:(x,z,yaw)=>{enterWalkModeFromCurrentCamera();walkPosTarget.set(x,1.35,z);freeYawSpring.target=yaw;}
       };
       selectDemo(0,false);`;

export function transformMainForQa(source, flags, studyInstrument) {
  let body = replaceChecked(source, /function getLocalHour\(\) \{[^}]*\}/,
    'function getLocalHour(){return 13;}', 'pin local hour');
  const inject = (anchor, replacement) => { body = replaceChecked(body, anchor, replacement, anchor); };
  inject('  selectDemo(0, false);', QA_BRIDGE_INJECTION);
  if (flags.tree) {
    inject('const groveCoverage = botanicalDetail(', 'let groveCoverage = botanicalDetail(');
    const spark = "instrumentation.measure('sparkPreparation', () => splatRoom.update(dayFactor,";
    inject(spark, `if (window.qa?.splatOnly) {
      scene.getObjectByName('Redwood | near field').visible = false;
      groveCoverage = 0;
    }
    ` + spark);
  }
  if (flags.study) body = studyInstrument(body, replaceChecked);
  if (flags.fixed) inject('createRenderBudget(vpWidth, vpHeight, dpr, plan)',
    'createRenderBudget(vpWidth, vpHeight, dpr, {...plan, fixed:true, locked:' + flags.lockQuality + '})');
  return body;
}

async function runContactSuite(page, wait, shot) {
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('4');
  await wait(() => qa.cabinet.active === 3 && !qa.cabinet.busy);
  await page.keyboard.press('6');
  const slider = page.locator('#weir-control');
  await slider.press('Home');
  await wait(() => qa.desk.weirStone.position.x < -0.4399);
  await page.waitForTimeout(2350);
  await shot('impact');
  await wait(() => qa.weirSplash.intercepted > 0.99);
  await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y > 0.056);
  await slider.press('PageUp');
  await wait(() => qa.desk.weirStone.position.x > -0.353);
  await page.waitForTimeout(1450);
  await shot('clear');
  await wait(() => qa.weirSplash.intercepted === 0);
  await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y < 0.024);
  await slider.press('Home');
  await wait(() => qa.desk.weirStone.position.x < -0.4399);
  await page.waitForTimeout(1450);
  await shot('return');
  await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y > 0.056);
}

async function runDesktopDefaultSuite(page, wait, shot) {
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress === 1);
  await page.waitForTimeout(3700);
  await shot('office');
  await page.keyboard.press('3');
  await wait(() => qa.cabinet.active === 2 && !qa.cabinet.busy);
  await page.locator('#btn-focus').click();
  await page.waitForTimeout(3800);
  await shot('gem');
  assert.ok(await page.evaluate(verifyCrystalFrame), 'Inspect keeps the whole crystal above the controls');
  const stillDesk = await page.evaluate(measureStillDesk);
  console.log('still desk', stillDesk);
  await page.locator('#btn-walk').click();
  await wait(() => qa.cabinet.parked);
  await page.evaluate(() => {
    qa.plant(0.08, -1.52, 0, 1.36, -0.47);
    qa.setSky(18.6, 3);
  });
  await page.waitForTimeout(1500);
  await shot('evening');
  return { stillDesk };
}

async function runMobileWalkCorners(page, wait, shot) {
  const approach = async (x, z, yaw = 0) => {
    await page.evaluate(([px, pz, pyaw]) => qa.walk(px, pz, pyaw), [x, z, yaw]);
    await page.evaluate(async () => {
      for (let i = 0; i < 18; i++) await new Promise((r) => requestAnimationFrame(r));
    });
  };
  await approach(0, 0.365);
  await approach(1.15, 0.365, -0.8);
  await approach(1.6, -1.36, -1.6);
  assert.ok(await page.evaluate(() => qa.camera.position.x > 1.3 && qa.camera.position.x <= 1.365001));
  await shot('books');
  console.log('walk', await page.evaluate(() => qa.camera.position.toArray()));
  await runMobileGarden(page, wait, shot);
  await walkCorners(page, approach, shot);
}

async function runMobileGarden(page, wait, shot) {
  await page.evaluate(() => qa.plant(-1.22, -0.08, 0.06));
  await wait(
    () =>
      qa.scene.getObjectByName('Redwood | near field')?.visible &&
      qa.splatRoom.group.children.every((m) => m.name !== 'redwood' || !m.visible)
  );
  await shot('bonsai');
  await page.evaluate(() => qa.plant(-0.12, -0.1, 1.06));
  await wait(
    () =>
      !qa.scene.getObjectByName('Redwood | near field').visible &&
      qa.splatRoom.group.children.some((m) => m.name === 'redwood' && m.visible)
  );
  await shot('grove-distance');
  await page.evaluate(() => qa.plant(-0.78, -0.05, 0.63, 0.83, -0.24));
  await wait(
    () =>
      qa.scene.getObjectByName('Redwood | near field').visible &&
      qa.splatRoom.group.children.some(
        (m) => m.name === 'redwood' && m.visible && m.opacity > 0 && m.opacity < 1
      )
  );
  await wait(
    () =>
      qa.scene.getObjectByName('Redwood | near field').visible &&
      !qa.splatRoom.group.getObjectByName('redwood').visible
  );
  await shot('grove-settled');
  await page.evaluate(() => qa.plant(-0.47, 0.22, 2.46, 0.77, -0.52));
  await wait(() => qa.office.garden.visible && qa.sunLight.intensity > 0.25);
  await wait(() => qa.office.sandBed.geometry.attributes.position.count > 1000);
  await shot('garden');
  await page.evaluate(() => qa.setTime(23));
  await wait(() => qa.office.garden.visible && qa.sunLight.intensity < 0.01);
  await wait(() => qa.office.lanternLight.intensity > 0.05);
  await page.waitForTimeout(800);
  await shot('garden-night');
  await page.evaluate(() => qa.setTime(13));
  await wait(() => qa.office.garden.visible && qa.sunLight.intensity > 0.25);
  await page.evaluate(() => qa.plant(0.96, -0.99, -1.57));
  await page.waitForTimeout(500);
  await wait(() => qa.splatRoom.group.children.every((m) => !m.numSplats || !m.visible));
  await shot('shelf');
}

async function walkCorners(page, approach, shot) {
  for (const [i, x, z] of [
    [1, 1.65, -1.54],
    [2, -1.65, -1.54],
    [3, -1.65, 1.63],
    [4, 1.65, 1.63],
  ]) {
    if (i === 3) {
      await approach(1.1, -1.48, Math.PI);
      await approach(1.1, 0.06, Math.PI / 2);
      await approach(-0.47, 0.06, Math.PI);
      await approach(-0.47, 1.63, Math.PI / 2);
    }
    if (i === 4) {
      await approach(-0.42, 0.18, 0);
      await approach(1.5, 0.18, -1.5);
    }
    await approach(x, z, Math.atan2(x, z));
    const [cx, , cz] = await page.evaluate(() => qa.camera.position.toArray());
    console.log('corner', i, cx, cz);
    assert.ok(Math.sign(x) * cx > 0.38 && Math.sign(z) * cz > 1.25, 'approaching corner ' + i);
    await shot('corner' + i);
  }
}

async function runMobileDefaultSuite(page, wait, shot) {
  await page.waitForTimeout(3800);
  await shot('early');
  await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await wait(() => qa.cloth.progress === 1);
  const checkPanels = () => verifyPanels(page);
  await wait(() => qa.cabinet.drawers.every((d) => d.skin?.numSplats) && !qa.splatRoom.spark.visible);
  await checkPanels();
  const stationary = await page.evaluate(stationaryStats);
  console.log('stationary', stationary);
  await shot('linen');
  assert.ok(await page.evaluate(() => qa.splatRoom.spark.display.numSplats < 250000), 'portrait culling');
  const checkPark = demo => verifyParking(page, wait, shot, demo);
  const click = async (id) => page.locator(id).click();
  const tapDrawer = i => timeDrawer(page, i);
  const stone = () => page.evaluate(() => qa.project(qa.desk.weirStone.position));
  await checkPark(0);
  const drag = await checkDrags(page, wait, shot, stone);
  await click('#btn-ring');
  await tapDrawer(1);
  await shot('magnet');
  await checkPark(1);
  await click('#btn-focus');
  await wait(() => qa.camera.position.z < 0.54);
  await page.waitForTimeout(700);
  await inspectToys({ page, wait, shot, stone, drag, click, tapDrawer, checkPanels, checkPark });
  await runMobileWalkCorners(page, wait, shot);
  return { stationary };
}

async function verifyPanels(page) {
  const registered = await page.evaluate(() => {
    const source = qa.cabinet.drawers[0].skin.splats;
    return qa.cabinet.drawers.every(({ group, plate, skin }, i) =>
      skin.numSplats === 11120 && skin.splats === source && qa.cabinet.proxies[i].parent === group &&
      plate.parent === group && skin.matrixWorld.equals(group.matrixWorld));
  });
  assert.ok(registered, 'one shared, rigidly registered walnut source');
}

async function verifyParking(page, wait, shot, demo) {
  const click = id => page.locator(id).click();
  const selection = () => page.evaluate(() => [qa.cabinet.active, qa.cabinet.cut]);
  const before = await selection();
  assert.equal(before[0], demo);
  await click('#btn-walk');
  await wait(() => qa.cabinet.parked);
  assert.ok(await page.evaluate(() => !qa.cloth.group.visible && !qa.hero.group.visible &&
    !qa.desk.weirStone.visible && !qa.weirSplash.group.visible && qa.hero.incense.light.intensity === 0 &&
    qa.cabinet.drawers.every(d => Math.abs(d.group.position.z + .21) < 1e-5)),
    'closed drawers, dark ember and covered weir');
  const state = () =>
    page.evaluate(() => [
      qa.weirSplash.getVolumes().incoming,
      qa.hero.incense.getStatus().remainingSec,
      qa.cloth.progress,
      qa.desk.weirStone.position.x,
    ]);
  const saved = await state();
  await page.evaluate(async () => {
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
  });
  assert.deepEqual(await state(), saved, 'paused simulations');
  if (demo === 2) await shot('stowed');
  await click('#btn-walk');
  await wait(() => !qa.cabinet.busy && !qa.cabinet.paused);
  assert.deepEqual(await selection(), before);
  assert.ok(await page.evaluate(() => qa.desk.weirStone.visible && qa.weirSplash.group.visible &&
    qa.hero.group.visible && (qa.cabinet.active !== 0 || qa.cloth.group.visible)));
  await page.waitForTimeout(380);
}

async function checkDrags(page, wait, shot, stone) {
  const drag = async (a, b, kind) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => qa.drag), kind);
    await page.mouse.move(b.x, b.y, { steps: 9 });
    await page.mouse.up();
  };
  for (const kind of ['paper', 'pencil']) {
    const a = await page.evaluate(
      (k) => qa.project(qa.props.deskItems.find((item) => item.userData.kind === k).position),
      kind
    );
    await drag(a, { x: a.x - 20, y: a.y + 3 }, kind);
  }
  const p = await stone();
  await drag(p, { x: 73, y: p.y }, 'weir');
  await shot('drop');
  await wait(() => qa.cloth.progress === 1);
  const hand = await page.evaluate((kind) => {
    for (let y = 450; y < 492; y += 3)
      for (let x = 200; x < 312; x += 4) if (qa.raycastScene(x, y)?.kind === kind) return { x, y };
  }, 'handkerchief');
  console.log('Hand', hand);
  assert.ok(hand);
  await drag(hand, { x: 220, y: 345 }, 'handkerchief');
  assert.equal(await page.evaluate(() => qa.cloth.progress), 1);
  const dial = await page.evaluate(() => qa.project(qa.desk.baroGroup.position));
  await drag(dial, { x: dial.x + 28, y: dial.y }, 'barometer');
  assert.equal(await page.evaluate(() => qa.weather.presetIdx), 1, 'drag selected overcast');
  const clock = await page.evaluate(() => qa.project(qa.desk.clockGroup.position));
  await drag(clock, { x: clock.x + 32, y: clock.y }, 'clock');
  await page.evaluate(() => qa.setTime(21));
  await shot('clock');
  return drag;
}

async function inspectToys(ctx) {
  const { page, wait, shot, stone, drag, click, tapDrawer, checkPanels, checkPark } = ctx;
  const rail = page.locator('#weir-control');
  const badge = await rail.boundingBox();
  const marker = await stone();
  assert.ok(marker.y < badge.y - 40, 'Inspect leaves room above the controls');
  await shot('field');
  await rail.press('End');
  await wait(() => qa.desk.weirStone.position.x > 0.42);
  await rail.press('Home');
  await wait(() => qa.desk.weirStone.position.x < -0.42);
  await page.touchscreen.tap(badge.x + badge.width / 2, badge.y + badge.height / 2);
  await wait(() => Math.abs(qa.desk.weirStone.position.x) < 0.025);
  const ferro = await page.evaluate(() => qa.project(qa.hero.ferroMesh.position));
  await drag(ferro, { x: ferro.x + 72, y: ferro.y - 25 }, 'hero');
  await shot('attraction');
  await click('#btn-focus');
  await page.waitForTimeout(650);
  await tapDrawer(2);
  await checkPanels();
  assert.ok(await page.evaluate(() => qa.cabinet.drawers[2].group.position.z > 0.13));
  await shot('rod');
  const cutSample = await page.evaluate(() =>
    qa.project(qa.cabinet.cuts[1].getWorldPosition(qa.camera.position.clone()))
  );
  assert.equal(await page.evaluate((pt) => qa.raycastScene(pt.x, pt.y)?.kind, cutSample), 'cut');
  for (const id of [1, 2, 3, 4, 5]) {
    const saved = await page.evaluate(() => qa.desk.weirStone.position.x);
    if (id === 1) await page.touchscreen.tap(cutSample.x, cutSample.y);
    else await page.locator('#gem-tray button').nth(id).click();
    await page.waitForFunction((cutId) => qa.cabinet.cut === cutId && !qa.cabinet.busy, id);
    assert.ok(Math.abs(saved - (await page.evaluate(() => qa.desk.weirStone.position.x))) < 0.04);
    const a = await stone();
    await drag(a, { x: id === 1 ? 135 : 266, y: a.y }, 'weir');
    await shot('cut' + id);
  }
  await checkPark(2);
  await tapDrawer(3);
  await shot('incense');
  await checkPark(3);
  const ember = await page.evaluate(() => qa.project(qa.hero.incense.emberWorld));
  await page.touchscreen.tap(ember.x, ember.y);
  assert.ok(await page.evaluate(() => qa.hero.incense.getStatus().emberStoke > 0.1));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(700);
  await shot('desk');
  await page.evaluate(() => {
    qa.weather.setPreset(0);
    qa.setTime(14);
  });
  await wait(() => qa.sunLight.intensity > 0.25);
  await shot('day');
}

export async function dispatchSuite(mode, ctx) {
  const { page, wait, shot, out, files, flags } = ctx;
  const handlers = {
    'camera-study': async () => {
      const { record } = await import('./sanctuary-camera-study.mjs');
      await record(page, out, { production: flags.productionStudy });
    },
    feed: async () => (await import('./sanctuary-feed.mjs')).checkFeed(page, shot),
    sunrise: async () => (await import('./sanctuary-sunrise.mjs')).checkSunrise(page, wait, shot),
    skyline: async () => (await import('./sanctuary-skyline.mjs')).checkSkyline(page, shot),
    finishes: async () => (await import('./sanctuary-finishes.mjs')).checkFinishes(page, shot),
    plume: async () => (await import('./sanctuary-plume.mjs')).checkPlume(page, shot),
    library: async () => (await import('./sanctuary-library.mjs')).checkLibrary(page, shot),
    beam: async () => (await import('./sanctuary-beam.mjs')).checkBeam(page, shot),
    relief: async () => (await import('./sanctuary-relief.mjs')).checkRelief(page, shot),
    walls: async () => (await import('./sanctuary-walls.mjs')).checkWalls(page, shot),
    pixel: async () => checkPixelCut(page, shot),
    exposure: async () => (await import('./sanctuary-exposure.mjs')).checkExposure(page, shot),
    garden: async () => (await import('./sanctuary-garden.mjs')).checkGarden(page, shot),
    shadows: async () => (await import('./sanctuary-shadows.mjs')).checkShadows(page, shot),
    weir: async () => (await import('./sanctuary-weir.mjs')).inspectWeir(page, shot),
    contact: async () => runContactSuite(page, wait, shot),
    tissue: async () => (await import('./qa_redwood_optics.mjs')).checkTissue(page),
    specimen: async () => (await import('./sanctuary-macro.mjs')).inspectSpecimen(page, shot),
    tree: async () => (await import('./sanctuary-macro.mjs')).inspectRedwood(page, shot),
    macro: async () => (await import('./sanctuary-macro.mjs')).inspectDetails(page, shot, out, files),
    weather: async () => compareWeather(page, shot, out),
    pan: async () => measurePans(page, shot, out),
    'desktop-default': async () => runDesktopDefaultSuite(page, wait, shot),
    'mobile-default': async () => runMobileDefaultSuite(page, wait, shot),
  };
  const fn = handlers[mode];
  assert.equal(typeof fn, 'function', `Unknown QA suite mode: ${mode}`);
  return fn();
}

export async function installRoutes(page, flags, files) {
  const site = path.resolve(process.env.SANCTUARY_SITE || 'site');
  const studyInstrument = flags.study
    ? (await import('./sanctuary-camera-study.mjs')).instrument
    : null;

  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'test.invalid') return route.abort();
    const filename = path.resolve(site, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
    if (!filename.startsWith(site + path.sep)) return route.abort();
    files.set(u.pathname, filename);
    if (flags.study && !flags.productionStudy && u.pathname.endsWith('v2/cityBuilder.js')) {
      const source = await fs.readFile(filename, 'utf8');
      const body = replaceChecked(source, 'const avFleet = AV_SPECS.map', 'const avFleet = [].map', 'AV fleet');
      return route.fulfill({ body, contentType: 'text/javascript' });
    }
    if (flags.flat && u.pathname.endsWith('domoto-light.bin')) {
      return route.fulfill({ body: Buffer.alloc(56) });
    }
    if (u.pathname.endsWith('v2/main.js')) {
      const raw = await fs.readFile(filename, 'utf8');
      const script = transformMainForQa(raw, flags, studyInstrument);
      return route.fulfill({ body: script, contentType: 'text/javascript' });
    }
    try {
      return await route.fulfill({ path: filename });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
}

export async function runQaCli(argv = process.argv) {
  const flags = parseQaFlags(argv);
  const positional = argv.slice(2).find((arg) => !arg.startsWith('--'));
  const out = positional || 'target/sanctuary';
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  const files = new Map();
  try {
    const viewport = flags.study || flags.mode === 'pan' ? { width: 1280, height: 720 } : { width: 1440, height: 900 };
    const page = await browser.newPage(flags.desktop ? { viewport } : {
      userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
      viewport: { width: 430, height: 932 }, hasTouch: true, deviceScaleFactor: flags.dense ? 1.5 : 1, isMobile: true,
    });
    page.setDefaultTimeout(60000);
    page.on('console', (m) => {
      if (m.type() === 'warning') {
        if (/(?:GL_|WebGL: )(INVALID|OUT_OF_MEMORY|CONTEXT_LOST)/.test(m.text())) errors.push(m.text());
        console.warn(m.text().slice(0, 160));
      } else if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 1200));
      }
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.stack);
    });

    await page.addInitScript(trackExtensions);
    await installRoutes(page, flags, files);
    const poses = {};
    await page.goto('https://test.invalid/experimental/');
    const wait = async (fn) => page.waitForFunction(fn);
    const shot = async (name) => {
      if (flags.mode === 'pan') poses[name] = await page.evaluate(() => ({
        qualityTier: qa.quality(), rendererPixelRatio: qa.renderer.getPixelRatio()
      }));
      await page.waitForTimeout(250);
      const png = await page.screenshot({ path: path.join(out, name + '.png') });
      console.log(name, await page.locator('#hud-fps').textContent());
      return png;
    };

    const summary = await dispatchSuite(flags.mode, { page, wait, shot, out, files, flags });
    const environment = await collectBenchmarkEnvironment(page, flags);
    environment.valid = errors.length === 0;
    environment.errorCount = errors.length;
    await stampBenchmarkResults(out, environment, summary, poses);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCliEntry) await runQaCli(process.argv);
