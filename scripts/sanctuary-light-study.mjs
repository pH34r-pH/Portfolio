import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { checkWetFilm, locate } from './sanctuary-wet-check.mjs';

// Sweep a fixed path at each station. Keep the sensor off and save
// actual matrices, since portrait and wide-screen lens framing differ.
async function move(page,[start,end]) {
  await page.evaluate(async ([a,b])=>{
    for(let i=0;i<=20;i++){
      qa.plant(...a.map((n,j)=>n+(b[j]-n)*i/20));
      await new Promise(requestAnimationFrame);
    }
  },[start,end]);
  await page.waitForTimeout(420);
}
function meanChange(a,b,cx,cy) {
  let sum=0;
  for(let j=-9;j<=9;j++){
    for(let i=-9;i<=9;i++){
      const at=3*((cy+j)*a.info.width+cx+i);
      sum+=a.data[at]-b.data[at];
    }
  }
  return sum/(19*19);
}
async function checkLamp(page,lit,off) {
  const points=await page.evaluate(()=>{
    const {camera}=qa;
    // Sample the broad roof, clear of the finial's silhouette against the
    // lit wall. The three sand samples lie outside the foot and rocks.
    return [[-1.18,.012,1.15],[-1.53,.012,1.06],[-1.12,.012,1.32],
      [-1.38,.53,1.28],[-1.38,.49,1.20],[-1.38,.48,1.38]].map(p=>{
      const q=camera.position.clone().fromArray(p).project(camera);
      return [Math.round((q.x+1)*innerWidth/2),Math.round((1-q.y)*innerHeight/2)];
    });
  });
  const mean=sample=>sample.reduce((total,p)=>total+meanChange(lit,off,...p),0)/sample.length;
  const sand=mean(points.slice(0,3)),stone=mean(points.slice(3));
  console.log('Lamp red-channel response',{points,sand,stone});
  assert.ok(sand>stone+.5,'Sand should receive more flame light than the stone cap');
}
export async function lightStudy(page,out) {
  const shots={};
  async function shot(name,hour) {
    const {view}=await page.evaluate(locate);
    shots[name]={...view,hour};
    const bytes=await page.screenshot({scale:'css',path:out+'/'+name+'.png'});
    return sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
  }
  await checkWetFilm(page,out);
  shots.wet={...(await page.evaluate(locate)).view,hour:13};
  const slide=(...args)=>move(page,args);
  await slide([0,.38,0,1.36,-.79],[.19,.38,.14,1.18,-.65]);
  await shot('desk',13);
  await page.evaluate(()=>qa.setSky(23,3));
  await slide([.25,.41,.36,1.1,-.1],[.58,.41,.36,1.1,-.1]);
  await shot('rain',23);
  const mirror=await page.evaluate(()=>qa.roomGPU.stats.mirrorFrames);
  assert.ok(mirror>0,'No window capture');
  const button=page.locator('#btn-ring');
  await button.click();
  await page.waitForFunction(last=>qa.roomGPU.stats.mirrorFrames>last && qa.scene.children.some(n=>
    n.isSpotLight && n.position.distanceTo(qa.camera.position)<.01 && n.intensity>.5),mirror);
  await button.click();
  await page.evaluate(()=>qa.setSky(23,0));
  await slide([-.33,.36,2.37,1.2,-.56],[-.47,.22,2.46,1.2,-.56]);
  await page.waitForFunction(()=>qa.office.garden.visible && qa.office.lanternLight.intensity>.05);
  const lit=await shot('lantern',23);
  await page.evaluate(()=>qa.office.oil.toggle());
  await page.waitForFunction(()=>qa.office.lanternLight.intensity===0);
  const off=await shot('extinguished',23);
  await checkLamp(page,lit,off);
  await page.evaluate(()=>{qa.office.oil.toggle();qa.setSky(13,0);});
  await slide([-.74,.09,.59,.78,-.16],[-1.03,-.20,.45,.64,-.21]);
  await shot('roots',13);
  await slide([1.14,-.93,-1.28,1.30,0],[1.14,-.93,-1.68,1.30,0]);
  await shot('shelf',13);
  await writeFile(out+'/study.json',JSON.stringify(shots));
}
