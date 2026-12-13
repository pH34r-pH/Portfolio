import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {RENDERER_OBSERVATION_TIMEOUT_MS} from './model-audit-host.mjs';

const base=process.env.PORTFOLIO_AUDIT_URL||'http://127.0.0.1:4173';
const out=process.env.HOMEPAGE_EVIDENCE_DIR||'ux-screenshots/homepage';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),evidence=[];
const observation={timeout:RENDERER_OBSERVATION_TIMEOUT_MS};
let startupDiagnostics;
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function introduction(page, {local = false, forcedColors = false} = {}) {
  const intro = page.locator('#introduction');
  await expect(intro.locator('canvas, button')).toHaveCount(0);
  const skyline = intro.locator('img.skyline');
  await expect(skyline).toHaveCount(1);
  if (forcedColors) {
    await expect(skyline).toBeHidden();
  } else {
    await expect(skyline).toBeVisible();
    await skyline.evaluate(image => image.decode());
  }
  const scene = intro.getByRole('link', {name: /Enter Sanctuary/i});
  await expect(scene).toHaveAttribute('href', local ? 'https://tyharbin.com/experimental/' : '/experimental/');
  await expect(scene).toBeVisible();
  await scene.focus();
  await expect(scene).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(scene).toBeFocused();
}

async function localFilePreview() {
  const page = await browser.newPage();
  const failures = [];
  page.on('requestfailed', request => failures.push(request.url()));
  page.on('pageerror', error => failures.push(error.message));
  try {
    const fileUrl = new URL('../site/index.html', import.meta.url).href;
    await page.goto(fileUrl);
    await introduction(page, {local: true});
    await expect(page.locator('#introduction')).toHaveCSS('position', 'relative');
    await expect(page.locator('[data-background-toggle]')).toBeHidden();
    await page.locator('.intro-links a[href="#projects"]').press('Enter');
    await expect(page).toHaveURL(fileUrl + '#projects');
    await page.locator('img').evaluateAll(images => Promise.all(images.map(image => {
      image.loading = 'eager';
      return image.decode();
    })));
    await expect(page.locator('.work-link').first()).toHaveAttribute('href','https://tyharbin.com/experimental/');
    assert.deepEqual(failures, []);
  } finally {
    await page.close();
  }
}

async function open(options={}) {
  const context=await browser.newContext({colorScheme:'dark',...options});
  const page=await context.newPage(),errors=[],failedRequests=[];let engineRequests=0;
  page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>failedRequests.push({url:request.url(),failure:request.failure()?.errorText}));
  startupDiagnostics={page,errors,failedRequests};
  page.on('request',request=>{if(request.url().includes('three@0.186.1'))engineRequests++;});
  await page.goto(base,{waitUntil:'networkidle'});
  await expect.poll(()=>page.evaluate(()=>Boolean(window.PortfolioHomepageBackground)),observation).toBe(true);
  startupDiagnostics=undefined;
  return {context,page,errors,engineRequests:()=>engineRequests};
}
async function accessibility(page) {
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)<=1,'no horizontal document overflow');
  const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
  const targets=await page.locator('button,input,select,summary,#introduction a,.actions a,.digital-next').evaluateAll(nodes=>nodes.filter(n=>n.checkVisibility()).map(n=>{
    const r=n.getBoundingClientRect();return {tag:n.tagName,text:n.textContent.slice(0,35),width:r.width,height:r.height};
  }));
  assert.ok(targets.every(item=>item.width>=44&&item.height>=44),JSON.stringify(targets.filter(item=>item.width<44||item.height<44)));
}
async function nativeRendering(page) {
  const backend=()=>page.evaluate(()=>PortfolioHomepageBackground.snapshot().backend);
  await expect.poll(backend,{timeout:RENDERER_OBSERVATION_TIMEOUT_MS}).toBe('native');
  const rendering=await page.evaluate(()=>PortfolioHomepageBackground.snapshot().rendering);
  assert.ok(['webgpu','webgl2'].includes(rendering.backend));
  assert.equal(rendering.kind,'recorded-tensors');assert.equal(rendering.nodes,1668);assert.equal(rendering.edges,3601);
  assert.equal(rendering.resolution.effectiveDPR,rendering.resolution.nativeDPR);
}
async function cinematic(page,{quiet=false}={}) {
  const background=page.locator('.digital-model-background'),video=page.locator('[data-homepage-model-loop]');
  await expect(background).toBeVisible();await expect(page.locator('.digital-machine-audit-surface')).toBeHidden();
  await expect(page.getByRole('button',{name:'Start interactive model'})).toBeHidden();
  const media=await video.evaluate(node=>({muted:node.muted,autoplay:node.autoplay,controls:node.controls,loop:node.loop,readyState:node.readyState}));
  assert.equal(media.muted,true);assert.equal(media.autoplay,false);assert.equal(media.controls,false);assert.equal(media.loop,false);
  const state=await page.evaluate(()=>PortfolioHomepageBackground.snapshot());
  assert.equal(state.audit,false);assert.equal(state.loopStart,1.8);assert.equal(state.loopEnd,8.4);
  if(quiet) {
    assert.equal(state.quiet,true);assert.equal(state.paused,true);
    await expect(video).toBeHidden();await expect(page.locator('.digital-model-loop-poster')).toBeVisible();
  } else {
    assert.equal(state.quiet,false);
    await page.getByRole('button',{name:'Pause background',exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>PortfolioHomepageBackground.snapshot().paused)).toBe(true);
    await page.getByRole('button',{name:'Play background',exact:true}).click();
    await nativeRendering(page);
    assert.equal(media.readyState,0,'Video stays unloaded when native rendering succeeds');
  }
}
async function palette(page) {
  const vars=await page.evaluate(()=>{
    const style=getComputedStyle(document.body);
    return Object.fromEntries(['--bg','--panel','--depth','--ink','--muted','--accent','--accent-strong','--line','--signal','--signal-soft'].map(key=>[key,style.getPropertyValue(key).trim()]));
  });
  assert.deepEqual(vars,{
    '--bg':'#00070d','--panel':'#041526','--depth':'#001827','--ink':'#f4fbff','--muted':'#9abbd1',
    '--accent':'#31a8ff','--accent-strong':'#69c6ff','--line':'rgba(91,190,255,.27)','--signal':'#29a7ff','--signal-soft':'rgba(41,167,255,.14)'
  });
  return vars;
}
async function scrollAndNavigate(page) {
  const background=page.locator('.digital-model-background');
  await page.locator('#model-chapter').evaluate(node=>window.scrollTo(0,node.getBoundingClientRect().top+scrollY));await settle(page);
  const before=await background.evaluate(node=>{const r=node.getBoundingClientRect();return {top:r.top,height:r.height};});
  await page.locator('#research-chapter').scrollIntoViewIfNeeded();await settle(page);
  const after=await background.evaluate(node=>{const r=node.getBoundingClientRect();return {top:r.top,height:r.height};});
  assert.ok(Math.abs(before.top-after.top)<1.5,'background stays fixed behind the argument while the page scrolls');
  assert.ok(Math.abs(before.height-after.height)<1.5);
  await page.locator('footer').scrollIntoViewIfNeeded();await settle(page);
  const boundary=await page.evaluate(()=>({background:document.querySelector('.digital-model-background').getBoundingClientRect().bottom,journey:document.querySelector('.digital-journey').getBoundingClientRect().bottom}));
  assert.ok(boundary.background<=boundary.journey+1,'Background remains inside the journey above contact/footer');
  await page.screenshot({path:`${out}/footer-${await page.evaluate(()=>innerWidth)}.png`});
  await page.evaluate(()=>scrollTo(0,0));await settle(page);
  await page.locator('.digital-next[href="#model-chapter"]').click();await expect(page).toHaveURL(base+'/#model-chapter');
  await page.goBack();await expect(page).toHaveURL(base+'/');
  await page.locator('.menu-toggle').click();await expect(page.locator('#site-menu')).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('.menu-toggle')).toBeFocused();
  await page.locator('.skip-link').focus();await page.keyboard.press('Enter');await expect(page.locator('#main-content')).toBeFocused();
  return {backgroundBefore:before,backgroundAfter:after,hashNavigation:true,menuFocus:true,skipLink:true};
}
async function researchLabel(page) {
  await page.goto(base+'/research/',{waitUntil:'networkidle'});
  const heading=page.locator('#topology-heading');await expect(heading).toHaveText('Follow the argument');
  return await heading.textContent();
}
async function normalProfile(name,viewport) {
  const {context,page,errors,engineRequests}=await open({viewport});
  try {
    const manifest=await (await page.request.get(base+'/assets/homepage-model-loop.json')).json();
    assert.equal(manifest.topology,'unit_hypersphere_depth3');assert.equal(manifest.nodes,1668);assert.equal(manifest.displayRoutes,3601);
    assert.equal(manifest.loopStartSeconds,1.8);assert.equal(manifest.durationSeconds,8.4);assert.ok(manifest.bytes>0);
    assert.ok(manifest.width>=1600&&manifest.height>=1600&&manifest.fps>=30,'Production media retains its quality floor');
    await introduction(page);
    assert.equal(engineRequests(),0,'The introduction does not boot the model');
    await expect(page.locator('.work-link[href="https://midi.tyharbin.com/"]')).toContainText('Pulse');
    await expect(page.locator('.work-link[href="/experimental/"]')).toContainText('Sanctuary');
    await cinematic(page);const colors=await palette(page);await accessibility(page);
    const navigation=await scrollAndNavigate(page);assert.ok(engineRequests()>0,'Native homepage uses the local renderer');
    await page.goto(base,{waitUntil:'networkidle'});await page.screenshot({path:`${out}/${name}.png`,fullPage:false});
    const label=await researchLabel(page);assert.deepEqual(errors,[]);
    evidence.push({name,viewport,manifest,colors,navigation,label,engineRequests:engineRequests(),errors});
  } finally {await context.close();}
}
async function quietProfile(name,options) {
  const {context,page,errors,engineRequests}=await open({viewport:{width:360,height:800},...options});
  try {
    await introduction(page, {forcedColors: options.forcedColors === 'active'});
    await cinematic(page,{quiet:true});await accessibility(page);assert.equal(engineRequests(),0);
    await page.screenshot({path:`${out}/${name}.png`,fullPage:false});assert.deepEqual(errors,[]);
    evidence.push({name,quiet:true,engineRequests:engineRequests(),errors});
  } finally {await context.close();}
}

try {
  await localFilePreview();
  await normalProfile('desktop-cinematic',{width:1366,height:900});
  await normalProfile('phone-360-cinematic',{width:360,height:800});
  await quietProfile('reduced-motion',{reducedMotion:'reduce'});
  await quietProfile('forced-colors',{forcedColors:'active'});
  await writeFile(`${out}/audit.json`,JSON.stringify({schemaVersion:2,evidence},null,2)+'\n');
  console.log('Homepage pass: still skyline, local preview, native tensor playback, unloaded video, sticky background, research-blue dark palette, navigation, accessibility and quiet fallbacks passed.');
} catch(error) {
  if(startupDiagnostics) {
    const {page,errors,failedRequests}=startupDiagnostics;
    const state=await page.evaluate(()=>({readyState:document.readyState,url:location.href,
      backgroundScript:document.querySelector('script[src*="homepage-background"]')?.src})).catch(()=>null);
    await writeFile(`${out}/startup-failure.json`,JSON.stringify({state,errors,failedRequests},null,2)+'\n');
  }
  throw error;
} finally {await browser.close();}
