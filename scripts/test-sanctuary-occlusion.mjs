// node scripts/test-sanctuary-occlusion.mjs [--require-gpu] [--uhd]
import assert from 'node:assert/strict';
import { launchBrowser, reportGPU } from './sanctuary-gpu-browser.mjs';
import { GRID_SAMPLES } from '../site/experimental/src/v2/fieldTiles.js';
import { installRoutes, parseQaFlags } from './qa_sanctuary.mjs';

// Isolate the native inspection without starting the room or its animation
// loop. Both reference and culled draws consume the same live geometry.
async function setup({width,height}) {
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if(!adapter || adapter.info?.isFallbackAdapter) return false;
  const T=await import('three');
  const {loadGrove}=await import('/experimental/src/v2/botanicalDetail.js');
  const {createSoilField}=await import('/experimental/src/v2/soilField.js');
  const v=(...args)=>new T.Vector3(...args);
  const uniform={
    uGroveCoverage:1,uGroveSun:v(.25,.63,-1).normalize(),uGroveEnergy:new T.Vector2(.9,.54),
    uTreeLampPosition:v(-1.24,1.18,-.18),uTreeLampAxis:v(.08,.82,.6).normalize(),
    uTreeLampProfile:v(.68,.9,2),uTreeAir:new T.Vector2(1,0),uTreeSky:.78,
    uCyclesTwilight:0,uCyclesLightning:0,uGroveRing:0,
  };
  const u=Object.fromEntries(Object.entries(uniform).map(([key,value])=>[key,{value}]));
  const group=await loadGrove({granite:{map:null,normalMap:null},bark:{}},u);
  const field=createSoilField(group,u,width<height);
  const camera=new T.PerspectiveCamera(4.86,width/height,.05,3000);
  camera.position.set(-.774075,.696664,-.255);
  camera.lookAt(-1.272,.357,-.709);
  camera.updateMatrixWorld();
  field.update(camera,height);
  for(let i=0;i<800 && field.stats.backend==='loading';i++) await new Promise(r=>setTimeout(r,10));
  if(field.stats.backend!=='native') throw Error('Native inspection unavailable');
  const above=camera.position.clone();
  const rim=v(-.851525,.405865,-1.328123);
  window.inspect=async({fov,disable=false,hideMoss=false,grazing=false})=>{
    camera.position.copy(grazing?rim:above);
    camera.lookAt(-1.272,.357,-.709);
    camera.updateMatrixWorld();
    camera.fov=fov;
    camera.updateProjectionMatrix();
    const vp=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
    group.userData.updateView(camera,new T.Frustum().setFromProjectionMatrix(vp),.34,height);
    const counts=new Map();
    if(hideMoss) group.traverse(mesh=>{
      if(mesh.isInstancedMesh && mesh.geometry.attributes.aTuftHue) {
        counts.set(mesh,mesh.count);
        mesh.count=0;
      }
    });
    field.stats.disableOcclusion=disable;
    const frame=field.present(camera,width,height);
    if(frame!==(grazing?'composite':true)) throw Error('Unexpected background coverage');
    for(const [mesh,n] of counts) mesh.count=n;
    await field.drain();
    return field.stats;
  };
  return true;
}

async function compare(page,fov) {
  const first=await page.evaluate(p=>inspect(p),{fov});
  assert.ok(first.occluded>0 && first.drawn>0 && first.outside>0);
  assert.equal(first.drawn+first.occluded+first.outside,first.samples/GRID_SAMPLES);
  assert.ok(!first.reused);
  if(first.frames===1) assert.equal(first.generated,first.drawn,'Only draw candidates should be generated');
  const image=await page.screenshot();
  const repeat=await page.evaluate(p=>inspect(p),{fov});
  assert.ok(repeat.reused && !repeat.newPages);
  assert.equal(repeat.generated,first.generated);
  const all=await page.evaluate(p=>inspect(p),{fov,disable:true});
  assert.equal(all.drawn,first.samples/GRID_SAMPLES);
  assert.equal(all.occluded+all.outside,0);
  if(first.frames===1) assert.equal(all.newPages,first.occluded+first.outside);
  assert.ok(image.equals(await page.screenshot()),'Occlusion must preserve every pixel');
  const restored=await page.evaluate(p=>inspect(p),{fov});
  assert.equal(restored.newPages,0);
  assert.equal(restored.drawn,first.drawn);
  const exposed=await page.evaluate(p=>inspect(p),{fov,hideMoss:true});
  assert.ok(!exposed.reused && exposed.drawn>=first.drawn,'Geometry changes invalidate stationary coverage');
  const covered=await page.evaluate(p=>inspect(p),{fov});
  assert.ok(!covered.reused && covered.drawn===first.drawn);
  console.log(fov+' degrees, '+first.drawn+'/'+all.drawn+' drawn, '+first.occluded+' hidden, '+first.outside+' outside');
}

// Change only the backdrop. The top left sees through to the room at
// the rim, while the pot itself must stay opaque in both poses.
async function checkBackdrop(page,fov) {
  const {width,height}=page.viewportSize();
  const corner={x:0,y:0,width:160,height:100};
  const pot={...corner,x:Math.floor(width/2)-80,y:Math.floor(height*.82)};
  for(const grazing of [false,true,false]) {
    await page.evaluate(p=>inspect(p),{fov,grazing});
    const read=async color=>{
      await page.evaluate(c=>{document.body.style.backgroundColor=c;},color);
      return [await page.screenshot({clip:corner}),await page.screenshot({clip:pot})];
    };
    const [skyA,potA]=await read('red');
    const [skyB,potB]=await read('blue');
    assert.equal(!skyA.equals(skyB),grazing,'Background must only show beyond the pot');
    assert.ok(potA.equals(potB),'Background leaked through the pot');
  }
}

const uhd=process.argv.includes('--uhd');
const viewport=uhd?{width:2160,height:3840}:{width:1440,height:900};
const browser=await launchBrowser();
try {
  await reportGPU(browser);
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' || m.text().includes('WebGPU loss')) errors.push(m.text());});
  await installRoutes(page,parseQaFlags([]),new Map());
  const body='<!doctype html><style>body{margin:0}</style>'+
    '<script type="importmap">{"imports":{"three":"/assets/vendor/three@0.186.1/three.module.js"}}</script>'+
    '<canvas hidden id="sanctuary-canvas"></canvas>';
  await page.route('https://test.invalid/index.html',r=>r.fulfill({contentType:'text/html',body}));
  await page.goto('https://test.invalid/index.html');
  if(await page.evaluate(setup,viewport)){
    for(const fov of (uhd?[4.12,6.696,4.12]:[4.86,3.07,4.86])) await compare(page,fov);
    await checkBackdrop(page,uhd?6.696:4.86);
  } else {
    assert.ok(!process.argv.includes('--require-gpu'),'No WebGPU adapter');
    console.log('Skipping native occlusion checks because WebGPU is unavailable');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
