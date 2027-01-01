// node scripts/bake-sanctuary-reflections.mjs
// Re-run together with bake-room-bounce after layout or material changes.
// No dynamic toys, smoke or camera ring are in the export.
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { isMainThread } from 'node:worker_threads';
import { distribute, serve } from './room-workers.mjs';
import { bakeSpill } from './lantern-spill.mjs';
import { createCaster, createTracer, SOURCES } from './room-tracer.mjs';
import { BOUNCE_SUN, bouncePowers } from '../site/experimental/src/v2/bounceVolume.js';
import { solarDirection } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { sourceBalance } from '../site/experimental/src/v2/sourceBalance.js';
import {
  PROBE_BYTES, PROBE_W as W, PROBE_H as H, SHADOW_LAYER, STATIONS, FIXED_LIGHTS,
  probeDirection, radianceByte, rangeByte,
} from '../site/experimental/src/v2/reflectionLayout.js';

export function powers(hour,dayFactor,twilight,cloud=0) {
  const light=sourceBalance(dayFactor,twilight,cloud);
  return bouncePowers({...light,dayFactor,twilight,cloud,
    sun:{direction:solarDirection(hour),intensity:light.sun,color:[1,.93-.36*twilight,.81-.52*twilight]},
    lamp:{intensity:light.lamp,color:[1,.46,.18]},
  }).flat();
}
const looks=[powers(13,1,0),powers(21,0,0),powers(17,.48,.9)];
const pixel=(layer,i)=>4*(W*H*layer+i);

function storeRadiance(data,layer,i,total,samples,depth) {
  for(const [k,gain] of looks.entries()){
    const offset=pixel(layer+k,i);
    for(let c=0;c<3;c++){
      let value=0;
      for(let j=c;j<total.length;j+=3) value+=total[j]*gain[j];
      data[offset+c]=radianceByte(value/samples);
    }
    // Layer one's alpha is owned exclusively by the lantern pass.
    if(layer+k!==1) data[offset+3]=rangeByte(depth);
  }
}

function capture(scene,data,{station,start,end},strata) {
  const origin=STATIONS[station];
  // Only cast shadow rays for solar nodes used in one of the three looks.
  // Preserve the source index so stored radiance uses the same power table.
  const active=[];
  BOUNCE_SUN.forEach((sun,i)=>{
    if(looks.some(rgb=>rgb[3*(i+1)]>0)) active[i]=sun;
  });
  const tracer=createTracer(scene,active),cast=createCaster(scene.tree);
  const total=new Float64Array(3*SOURCES);
  for(let i=start;i<end;i++){
    const x=i%W,y=Math.floor(i/W);
    const d=probeDirection((x+.5)/W,(y+.5)/H);
    const depth=cast(origin,d).distance;
    total.fill(0);
    tracer.random.seed(1+i+station*W*H);
    for(let j=0;j<strata*strata;j++){
      const u=x+(j%strata+tracer.random())/strata;
      const v=y+(Math.floor(j/strata)+tracer.random())/strata;
      tracer.trace(origin,probeDirection(u/W,v/H),total);
    }
    storeRadiance(data,station*3,i,total,strata*strata,depth);
  }
}

// Two static omnidirectional shadow maps, each in millimetres.
// Compare four neighbours before filtering to preserve the narrow posts.
function blockers(scene,data) {
  const cast=createCaster(scene.tree);
  for(let i=0;i<W*H;i++){
    const d=probeDirection((i%W+.5)/W,(Math.floor(i/W)+.5)/H);
    FIXED_LIGHTS.forEach((origin,j)=>{
      const mm=Math.round(1000*Math.min(6,cast(origin,d).distance));
      const at=pixel(SHADOW_LAYER,i)+2*j;
      data[at]=mm&255;
      data[at+1]=mm>>8;
    });
  }
}

serve(import.meta.url,({scene,data,strata,spill})=> job=>{
  if(job.station===-1) bakeSpill(scene,data,spill,job);
  else capture(scene,data,job,strata);
});

export async function captureRoom(scene,strata=5,spill=192) {
  const data=new Uint8Array(new SharedArrayBuffer(PROBE_BYTES));
  blockers(scene,data);
  const tasks=[];
  for(let start=0;start<W*H;start+=W) {
    for(let station=-1;station<STATIONS.length;station++) tasks.push({station,start,end:start+W});
  }
  await distribute(import.meta.url,{scene,data,strata,spill},tasks);
  console.log('Traced',STATIONS.length,'stations at',strata*strata,'samples per texel and',spill,'roof samples');
  return data;
}

export async function bakeReflections(room,strata=5) {
  const {sceneOf}=await import('./bake-room-bounce.mjs');
  const data=await captureRoom(sceneOf(room),strata);
  writeFileSync(new URL('../site/experimental/assets/v4/room-reflections.bin',import.meta.url),data);
}
if(isMainThread && process.argv[1]===fileURLToPath(import.meta.url)) {
  const {roomInput}=await import('./bake-room-bounce.mjs');
  await bakeReflections(await roomInput());
}
