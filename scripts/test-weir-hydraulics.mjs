import assert from 'node:assert/strict';
import { createWeirSplashSystem } from '../site/experimental/src/v2/weirSplashPhysics.js';
import { createStream } from '../site/experimental/src/v2/weirStream.js';
import { Hydraulics, NX, NZ, fixedDt } from '../site/experimental/src/v2/weirHydraulics.js';
import { confine } from '../site/experimental/src/v2/weirWaves.js';
import { distanceField } from '../site/experimental/src/v2/weirDistance.js';
import { hullSection } from '../site/experimental/src/v2/weirHull.js';

function compareDrop(index,fps) {
  let seed=109;
  const s=createWeirSplashSystem(()=>(seed=seed*16807%2147483647)/2147483647);
  s.step(1/30,0);
  assert.ok(s.drop(index));
  assert.equal(s.drop(1),false,'never insert another hull mid-drop');
  let peak=0, clear=false;
  for (let i=0;i<fps*2;i++) {
    s.step(1/fps,0);
    const v=s.getVolumes();
    peak=Math.max(peak,v.airborne);
    if (!v.displaced) clear=true;
    assert.ok(Math.abs(v.initial+v.incoming-v.basin-v.drained-v.airborne-v.spilled)<1e-11);
  }
  assert.ok(clear && peak>0,'old form leaves the water before the new one displaces it');
  assert.equal(s.body.index,index);
  assert.equal(s.body.lift,0);
  return {peak, ...s.getVolumes()};
}

function boundaries() {
  const basin=new Hydraulics();
  basin.u.fill(.11);
  basin.w.fill(.11);
  for (let i=0;i<24;i++) basin.transport(fixedDt,0,0);
  const center=NX*(NZ/2)+NX/2;
  assert.ok(basin.u[NX/2]<.15*basin.u[center]);
  assert.ok(basin.u[NX/2]<basin.u[NX+NX/2]);
  assert.ok(basin.w[NX*NZ/2]<.15*basin.w[center]);
  for (let i=0;i<NX;i++) assert.equal(basin.w[NX*(NZ-1)+i],0);
  for (let j=0;j<NZ;j++) assert.equal(basin.u[(j+1)*NX-1],0);
  const drop={x:.519,y:0,z:.076,vx:.8,vz:.7,r:.7};
  confine(drop,0,0,.518,.076,fixedDt);
  assert.ok(drop.x<.518 && drop.z<.076 && drop.vx<0 && drop.vz<0);
  Object.assign(drop,{x:.519,y:.01,vx:.8});
  confine(drop,0,0,.518,.076,fixedDt);
  assert.equal(drop.vx,.8,'an airborne bead can clear the lip');
}

function contact(index) {
  const stream=createStream();
  const field=distanceField(hullSection(index));
  assert.ok(field.image.data.some(v=>v<128));
  assert.ok(field.image.data.some(v=>v>128));
  for (const speed of [-4,0,.5,4]) {
    for (let mm=-440;mm<=-330;mm++) {
      let hits=0;
      stream.solve(mm/1000,speed,2,-.021,(p,v,share,touch)=>{
        if (touch) hits+=share;
        assert.ok(p.y<=-.021 && v.y<0 && Number.isFinite(v.length()),'stream rejoins the pool');
        assert.ok(Math.abs(p.x)<.518 && Math.abs(p.z)<.076);
      },false,{index});
      if (mm===-440) assert.ok(hits>.92);
      if (mm===-330) assert.equal(hits,0);
    }
  }
}

function repeatDrop(index,seed) {
  const system=createWeirSplashSystem(()=>(seed=seed*16807%2147483647)/2147483647);
  system.step(1/60,0);
  system.drop(index);
  for (let k=0; k<46; k++) system.step(1/60,0);
  assert.ok(system.getVolumes().airborne>0,'small waterlines must still shed spray');
}

boundaries();
for (let trial=1; trial<=8; trial++) {
  for (const id of [0,1,2]) repeatDrop(id,123*trial);
}
const trials=[0,1,2].map(index=>{
  contact(index);
  const slow=compareDrop(index,30), fast=compareDrop(index,60);
  assert.ok(Math.abs(slow.basin-fast.basin)<1e-11);
  return fast;
});
const [stone,basalt,boat]=trials;
assert.ok(stone.displaced>boat.displaced && boat.displaced>basalt.displaced);
assert.ok(stone.peak>boat.peak && boat.peak>basalt.peak);
console.log('PASS wall drag, no-through faces, spray, fixed-step drops, volume and waterlines');
