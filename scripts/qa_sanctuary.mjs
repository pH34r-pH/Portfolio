// Run with node scripts/qa_sanctuary.mjs [output folder]. Local files only.
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { compareWeather } from './sanctuary-weather.mjs';
import { measurePans } from './sanctuary-pans.mjs';

import { verifyCrystalFrame, checkPixelCut } from './sanctuary-crystals.mjs';

async function measureStillDesk() {
  const frame = () => new Promise(requestAnimationFrame);
  let redraws = 0;
  const start = await frame();
  for (let i = 0; i < 60; i++) {
    await frame();
    if (qa.renderer.shadowMap.autoUpdate) redraws++;
  }
  return { fps: Math.round(60000 / (performance.now() - start)), redraws, scale: qa.renderer.getPixelRatio() };
}

const out = process.argv[2] || 'target/sanctuary';
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
});
const errors = [];
const files = new Map();
try {
  const study = process.argv.includes('--camera-study');
  const desktop = study || process.argv.includes('--desktop');
  const viewport = study ? {width:1280,height:720} : {width:1440,height:900};
  const page = await browser.newPage(desktop ? {viewport} : {
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
    viewport: { width: 430, height: 932 },
    hasTouch: true,
    deviceScaleFactor: process.argv.includes('--dense') ? 1.5 : 1,
    isMobile: true,
  });
  page.setDefaultTimeout(60000);
  page.on('console', (m) => {
    if (m.type() === 'warning') {
      if (/GL_(INVALID|OUT_OF_MEMORY|CONTEXT_LOST)/.test(m.text())) errors.push(m.text());
      console.warn(m.text().slice(0, 160));
    }
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
      console.error(msg.text().slice(0, 1200));
    }
  });
  const site = path.resolve(process.env.SANCTUARY_SITE || 'site');
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'test.invalid') return route.abort();
    const filename = path.resolve(site, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
    if (!filename.startsWith(site + path.sep)) return route.abort();
    files.set(u.pathname, filename);
    if (study && u.pathname.endsWith('v2/cityBuilder.js')) {
      // The blind comparison excludes the fictional aircraft.
      const source = await fs.readFile(filename,'utf8');
      const body = source.replace('const avFleet = AV_SPECS.map','const avFleet = [].map');
      assert.notEqual(source,body);
      return route.fulfill({body,contentType:'text/javascript'});
    }
    if (process.argv.includes('--flat') && u.pathname.endsWith('domoto-light.bin')) {
      return route.fulfill({ body: Buffer.alloc(56) });
    }
    if (u.pathname.endsWith('v2/main.js')) {
      // Expose closures in the intercepted copy only, never in the site.
      // Pin the solar hour without changing the real RAF or performance clock.
      let body = (await fs.readFile(filename, 'utf8'))
        .replace(/function getLocalHour\(\) \{[^}]*\}/, 'function getLocalHour(){return 13;}')
        .replace(
          '  selectDemo(0, false);',
          `
       window.qa={scene,city,camZoomSpring,office,officeIBL,post,feed,weather,sunLight,
         getDetail:()=>typeof renderDetail === 'number' ? Math.round(renderDetail * 100) : undefined,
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
       selectDemo(0,false);`
        );
      if (process.argv.includes('--tree')) {
        // Keep pose, lens and depth of field fixed while comparing the two representations.
        body = body.replace('const groveCoverage = botanicalDetail(', 'let groveCoverage = botanicalDetail(')
          .replace('splatRoom.update(dayFactor,', `
            if (window.qa?.splatOnly) {
              scene.getObjectByName('Redwood | near field').visible = false;
              groveCoverage = 0;
            }
            splatRoom.update(dayFactor,`);
      }
      if (study) {
        const { instrument } = await import('./sanctuary-camera-study.mjs');
        body = instrument(body);
      }
      // For matched GPU tests lock only the dimensions, leaving detail selection and clocks live.
      const script = process.argv.includes('--fixed')
        ? body.replace('if (ratio !== null) resizeTargets(ratio);', 'void ratio;')
        : body;
      return route.fulfill({ body: script, contentType: 'text/javascript' });
    }
    try {
      return await route.fulfill({ path: filename });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  await page.goto('https://test.invalid/experimental/');
  const wait = async (fn) => page.waitForFunction(fn);
  const shot = async (name) => {
    await page.waitForTimeout(250);
    const png = await page.screenshot({ path: path.join(out, name + '.png') });
    console.log(name, await page.locator('#hud-fps').textContent());
    return png;
  };
  if (study) {
    const { record } = await import('./sanctuary-camera-study.mjs');
    await record(page,out);
  } else if (process.argv.includes('--feed')) {
    const { checkFeed } = await import('./sanctuary-feed.mjs');
    await checkFeed(page,shot);
  } else if (process.argv.includes('--skyline')) {
    const { checkSkyline } = await import('./sanctuary-skyline.mjs');
    await checkSkyline(page, shot);
  } else if (process.argv.includes('--finishes')) {
    const { checkFinishes } = await import('./sanctuary-finishes.mjs');
    await checkFinishes(page, shot);
  } else if (process.argv.includes('--plume')) {
    const { checkPlume } = await import('./sanctuary-plume.mjs');
    await checkPlume(page, shot);
  } else if (process.argv.includes('--library')) {
    const { checkLibrary } = await import('./sanctuary-library.mjs');
    await checkLibrary(page, shot);
  } else if (process.argv.includes('--beam')) {
    const { checkBeam } = await import('./sanctuary-beam.mjs');
    await checkBeam(page, shot);
  } else if (process.argv.includes('--relief')) {
    const { checkRelief } = await import('./sanctuary-relief.mjs');
    await checkRelief(page, shot);
  } else if (process.argv.includes('--walls')) {
    const { checkWalls } = await import('./sanctuary-walls.mjs');
    await checkWalls(page, shot);
  } else if (process.argv.includes('--pixel')) {
    await checkPixelCut(page, shot);
  } else if (process.argv.includes('--exposure')) {
    const { checkExposure } = await import('./sanctuary-exposure.mjs');
    await checkExposure(page, shot);
  } else if (process.argv.includes('--garden')) {
    const { checkGarden } = await import('./sanctuary-garden.mjs');
    await checkGarden(page, shot);
  } else if (process.argv.includes('--shadows')) {
    const { checkShadows } = await import('./sanctuary-shadows.mjs');
    await checkShadows(page, shot);
  } else if (process.argv.includes('--weir')) {
    const { inspectWeir } = await import('./sanctuary-weir.mjs');
    await inspectWeir(page, shot);
  } else if (process.argv.includes('--contact')) {
    await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
    await page.keyboard.press('4');
    await wait(() => qa.cabinet.active === 3 && !qa.cabinet.busy);
    await page.keyboard.press('6');
    const slider = page.locator('#weir-control');
    await slider.press('Home');
    await wait(() => qa.desk.weirStone.position.x < -.4399);
    await page.waitForTimeout(2350);
    await shot('impact');
    await wait(() => qa.weirSplash.intercepted > .99);
    await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y > .056);
    await slider.press('PageUp');
    await wait(() => qa.desk.weirStone.position.x > -.353);
    await page.waitForTimeout(1450);
    await shot('clear');
    await wait(() => qa.weirSplash.intercepted === 0);
    await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y < .024);
    await slider.press('Home');
    await wait(() => qa.desk.weirStone.position.x < -.4399);
    await page.waitForTimeout(1450);
    await shot('return');
    await wait(() => qa.weirSplash.impacts.w - qa.weirSplash.impacts.y > .056);
  } else if (process.argv.includes('--tissue')) {
    const { checkTissue } = await import('./qa_redwood_optics.mjs');
    await checkTissue(page);
  } else if (process.argv.includes('--specimen')) {
    const { inspectSpecimen } = await import('./sanctuary-macro.mjs');
    await inspectSpecimen(page, shot);
  } else if (process.argv.includes('--tree')) {
    const { inspectRedwood } = await import('./sanctuary-macro.mjs');
    await inspectRedwood(page, shot);
  } else if (process.argv.includes('--macro')) {
    const { inspectDetails } = await import('./sanctuary-macro.mjs');
    await inspectDetails(page, shot, out, files);
  } else if (desktop) {
    await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy && qa.cloth.progress===1);
    await page.waitForTimeout(3700);
    await shot('office');
    await page.keyboard.press('3');
    await wait(() => qa.cabinet.active===2 && !qa.cabinet.busy);
    await page.locator('#btn-focus').click();
    await page.waitForTimeout(3800);
    await shot('gem');
    assert.ok(await page.evaluate(verifyCrystalFrame), 'Inspect keeps the whole crystal above the controls');
    console.log('still desk', await page.evaluate(measureStillDesk));
    await page.locator('#btn-walk').click();
    await wait(() => qa.cabinet.parked);
    await page.evaluate(()=>{qa.plant(.08,-1.52,0,1.36,-.47);qa.setSky(18.6,3);});
    await page.waitForTimeout(1500);
    await shot('evening');
  } else if (process.argv.includes('--weather')) {
    await compareWeather(page, shot, out);
  } else if (process.argv.includes('--pan')) {
    await measurePans(page, shot, out);
  } else {
    await page.waitForTimeout(3800);
    console.log(
      await page.evaluate(() => [
        typeof qa,
        window.qa?.splatRoom.isReady(),
        window.qa?.cabinet.mode,
        document.querySelector('#hud-fps').textContent,
      ])
    );
    await shot('early');
    await wait(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
    await wait(() => qa.cloth.progress === 1);
    console.log(
      await page.evaluate(() => ({
        camera: qa.camera.position.toArray(),
        drawer: qa.cabinet.drawers.map((d) => d.skin?.numSplats),
        vol: qa.weirSplash.getVolumes(),
      }))
    );
    const checkPanels = async () =>
      assert.ok(
        await page.evaluate(() => {
          const skin = qa.cabinet.drawers[0].skin;
          return qa.cabinet.drawers.every(({ group, plate }, i) => {
            const panel = qa.cabinet.drawers[i].skin,
              proxy = qa.cabinet.proxies[i];
            return (
              panel.numSplats === 11120 &&
              panel.splats === skin.splats &&
              proxy.parent === group &&
              plate.parent === group &&
              panel.matrixWorld.equals(group.matrixWorld)
            );
          });
        }),
        'one shared, rigidly registered walnut source'
      );
    await wait(() => qa.cabinet.drawers.every((d) => d.skin?.numSplats) && !qa.splatRoom.spark.visible);
    await checkPanels();
    console.log(
      'stationary',
      await page.evaluate(async () => {
        const gl = qa.renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const times = [];
        for (let i = 0; i < 32; i++)
          times.push(await new Promise((resolve) => requestAnimationFrame(resolve)));
        const intervals = times
          .slice(1)
          .map((t, i) => t - times[i])
          .sort((a, b) => a - b);
        return {
          gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
          fps: Math.round(31000 / (times.at(-1) - times[0])),
          medianMs: intervals[15],
          p95Ms: intervals[29],
          gardenVisible: qa.office.garden.visible,
          treeVisible: qa.splatRoom.group.children.some((m) => m.visible && m.name === 'redwood'),
          splats: qa.splatRoom.spark.display.numSplats,
          active: qa.splatRoom.spark.activeSplats,
        };
      })
    );
    await shot('linen');
    assert.ok(await page.evaluate(() => qa.splatRoom.spark.display.numSplats < 250000), 'portrait culling');
    const tapDrawer = async (i) => {
      await page.evaluate(() => {
        const times = (window.framesQA = []);
        function tick(t) {
          times.push(t);
          if (window.framesQA === times) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      });
      await page.locator('.drawer-label').nth(i).click({ force: true });
      await page.waitForFunction((i) => qa.cabinet.active === i && !qa.cabinet.busy, i);
      const timing = await page.evaluate(() => {
        const times = window.framesQA;
        window.framesQA = null;
        const ms = times.slice(1).map((t,j)=>t-times[j]).sort((a,b)=>a-b);
        return { frames: ms.length, p95: Math.round(ms[Math.floor(.95*ms.length)]), max: Math.round(ms.at(-1)) };
      });
      console.log('drawer timings',i,timing);
    };
    const click = async (id) => page.locator(id).click();
    const checkPark = async (demo) => {
      const selection = () => page.evaluate(() => [qa.cabinet.active, qa.cabinet.cut]);
      const before = await selection();
      assert.equal(before[0], demo);
      await click('#btn-walk');
      await wait(() => qa.cabinet.parked);
      assert.ok(
        await page.evaluate(
          () =>
            !qa.cloth.group.visible &&
            !qa.hero.group.visible &&
            !qa.desk.weirStone.visible &&
            !qa.weirSplash.group.visible &&
            qa.hero.incense.light.intensity === 0 &&
            qa.cabinet.drawers.every((d) => Math.abs(d.group.position.z + 0.21) < 1e-5)
        ),
        'closed drawers, dark ember and covered weir'
      );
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
      assert.ok(
        await page.evaluate(
          () =>
            qa.desk.weirStone.visible &&
            qa.weirSplash.group.visible &&
            qa.hero.group.visible &&
            (qa.cabinet.active !== 0 || qa.cloth.group.visible)
        )
      );
      await page.waitForTimeout(380);
    };
    await checkPark(0);
    const drag = async (a, b, kind) => {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => qa.drag), kind);
      await page.mouse.move(b.x, b.y, { steps: 9 });
      await page.mouse.up();
    };
    const stone = () => page.evaluate(() => qa.project(qa.desk.weirStone.position));
    for (const kind of ['paper', 'pencil']) {
      const a = await page.evaluate(
        (kind) => qa.project(qa.props.deskItems.find((item) => item.userData.kind === kind).position),
        kind
      );
      await drag(a, { x: a.x - 20, y: a.y + 3 }, kind);
    }
    const p = await stone();
    await drag(p, { x: 73, y: p.y }, 'weir');
    await shot('drop');
    await wait(() => qa.cloth.progress === 1);
    const findHit = (kind) =>
      page.evaluate((kind) => {
        for (let y = 450; y < 492; y += 3)
          for (let x = 200; x < 312; x += 4) if (qa.raycastScene(x, y)?.kind === kind) return { x, y };
      }, kind);
    const hand = await findHit('handkerchief');
    console.log('Hand', hand);
    assert.ok(hand);
    await drag(hand, { x: 220, y: 345 }, 'handkerchief');
    assert.equal(await page.evaluate(() => qa.cloth.progress), 1);
    const dial = await page.evaluate(() => qa.project(qa.desk.baroGroup.position));
    await drag(dial, { x: dial.x + 28, y: dial.y }, 'barometer');
    assert.equal(await page.evaluate(()=>qa.weather.presetIdx),1,'drag selected overcast');
    const clock = await page.evaluate(() => qa.project(qa.desk.clockGroup.position));
    await drag(clock, { x: clock.x + 32, y: clock.y }, 'clock');
    await page.evaluate(() => qa.setTime(21));
    await shot('clock');
    await click('#btn-ring');
    await tapDrawer(1);
    await shot('magnet');
    await checkPark(1);
    await click('#btn-focus');
    await wait(() => qa.camera.position.z < 0.54);
    await page.waitForTimeout(700);
    const rail = page.locator('#weir-control');
    const badge = await rail.boundingBox();
    const marker = await stone();
    assert.ok(marker.y < badge.y - 40, 'Inspect leaves room above the controls');
    await shot('field');
    await rail.press('End');
    await wait(() => qa.desk.weirStone.position.x > .42);
    await rail.press('Home');
    await wait(() => qa.desk.weirStone.position.x < -.42);
    await page.touchscreen.tap(badge.x + badge.width / 2, badge.y + badge.height / 2);
    await wait(() => Math.abs(qa.desk.weirStone.position.x) < .025);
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
    assert.equal(await page.evaluate((p) => qa.raycastScene(p.x, p.y)?.kind, cutSample), 'cut');
    for (const id of [1, 2, 3, 4, 5]) {
      const saved = await page.evaluate(() => qa.desk.weirStone.position.x);
      if (id === 1) await page.touchscreen.tap(cutSample.x, cutSample.y);
      else await page.locator('#gem-tray button').nth(id).click();
      await page.waitForFunction((id) => qa.cabinet.cut === id && !qa.cabinet.busy, id);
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
    // Restore the clear preset after exercising the barometer. In overcast
    // weather the sun can stay below the daylight threshold indefinitely.
    await page.evaluate(() => {
      qa.weather.setPreset(0);
      qa.setTime(14);
    });
    // The rear garden can still be completely outside the desk view.
    await wait(() => qa.sunLight.intensity > 0.25);
    await shot('day');
    // Pass between the desk and the lounge before approaching the shelf.
    const approach = async (x, z, yaw = 0) => {
      await page.evaluate(([x, z, yaw]) => qa.walk(x, z, yaw), [x, z, yaw]);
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
    await wait(() => qa.office.lanternLight.intensity > .05);
    await page.waitForTimeout(800);
    await shot('garden-night');
    await page.evaluate(() => qa.setTime(13));
    await wait(() => qa.office.garden.visible && qa.sunLight.intensity > 0.25);
    await page.evaluate(() => qa.plant(0.96, -0.99, -1.57));
    await page.waitForTimeout(500);
    await wait(() => qa.splatRoom.group.children.every((m) => !m.numSplats || !m.visible));
    await shot('shelf');
    // Walk toward the four corner sightlines using the same collision solver
    // as the joystick. A blocked approach stops at the nearest furniture.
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
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
