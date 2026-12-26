import assert from 'node:assert/strict';
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';

// Compare against the camera projection of a known world-space splash, not
// against the material's own UVs. A fully wet texture test misses this error.
function changed(a,b,[x,y],radius) {
  let count=0;
  for(let j=y-radius;j<y+radius;j++){
    for(let i=x-radius;i<x+radius;i++){
      const k=3*(j*a.info.width+i);
      let d=0;
      for(let c=k;c<k+3;c++) d+=Math.abs(a.data[c]-b.data[c]);
      if(d>12)count++;
    }
  }
  return count/(4*radius*radius);
}

export function locate() {
  const {camera,splatRoom:{overlay}}=qa;
  const world=[innerWidth<innerHeight ? .18 : .30,-.70];
  const project=(x,z)=>{
    const p=camera.position.clone().set(x,overlay.position.y,z).project(camera);
    return [Math.round((1+p.x)*innerWidth/2),Math.round((1-p.y)*innerHeight/2)];
  };
  const [x,z]=world;
  const wrong=[x/2.30*1.55,overlay.position.z-((z+1.15)/1.60-.5)*.816];
  return {world,spot:project(x,z),control:project(...wrong),radius:Math.round(innerHeight*.029),
    view:{origin:camera.position.toArray(),world:camera.matrixWorld.toArray(),
      lamp:qa.office.lanternLight.intensity,cloud:qa.weather.state.cloudCover,
      sun:qa.sunLight.position.clone().sub(qa.sunLight.target.position).normalize().toArray(),
      beam:qa.sunLight.color.clone().multiplyScalar(qa.sunLight.intensity).toArray(),
      projectionInverse:camera.projectionMatrixInverse.toArray(),aspect:camera.aspect}};
}

export async function checkWetFilm(page,out) {
  const shot=async name=>{
    const png=await page.screenshot({path:out+'/'+name+'.png',scale:'css'});
    return sharp(png).removeAlpha().raw().toBuffer({resolveWithObject:true});
  };
  await page.evaluate(()=>qa.plant(0,.38,0,1.36,-.79));
  await page.waitForFunction(()=>qa.cabinet.parked && !qa.hero.group.visible && !qa.cloth.group.visible);
  await page.waitForTimeout(1800);
  const {world,spot,control,radius,view}=await page.evaluate(locate);
  await writeFile(out+'/camera.json',JSON.stringify(view));
  const dry=await shot('dry');
  await page.evaluate(([x,z])=>qa.weirSplash.addSplash(x,z,.066,4),world);
  await page.waitForTimeout(800);
  const wet=await shot('wet');
  await page.evaluate(([x,z])=>{for(let i=0;i<4;i++)qa.weirSplash.wipe(x,z,.14,1);},world);
  await page.waitForTimeout(800);
  const wiped=await shot('wiped');
  const stain=changed(dry,wet,spot,radius),stray=changed(dry,wet,control,radius);
  const residue=changed(dry,wiped,spot,radius);
  console.log({spot,control,stain,stray,residue});
  assert.ok(stain>.15,'No wet response at splash site');
  assert.ok(stray<stain*.12,'Wet response appeared at the old offset');
  assert.ok(residue<stain*.18,'Wiping left a visible stain');
}
