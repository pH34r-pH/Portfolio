// node scripts/bake-probe-visibility.mjs [--scene=path-to-cached-export]
// Trace paths against the same furnished mesh as the radiance bake.
// No baked shadow from a live toy, no assumption about sun direction.
import { readFileSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deserialize } from 'node:v8';
import { Worker,isMainThread,workerData,parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createCaster } from './room-tracer.mjs';
import { BOUNCE_GRID,BOUNCE_MIN,BOUNCE_SIZE } from '../site/experimental/src/v2/bounceVolume.js';
import { receivers,gridSize,maskBytes,tiers,surfaceBytes,visibilityBytes,visibilityURL } from '../site/experimental/src/v2/probeLayout.js';

const clamp=(v,hi)=>Math.max(0,Math.min(hi,v));
const step=BOUNCE_SIZE.map((length,i)=>length/BOUNCE_GRID[i]);

// In each fine cell, one bit for each coarse neighbour. Match the exact
// coordinates and clamp-to-edge behaviour of the GPU reconstruction.
export function paths(cast,index,scale) {
  const [w,h]=gridSize(scale);
  const xyz=[index%w,Math.floor(index/w)%h,Math.floor(index/(w*h))];
  const q=xyz.map(v=>(v+.5)/scale-.5);
  const p=q.map((v,i)=>BOUNCE_MIN[i]+(v+.5)*step[i]);
  const lo=q.map(Math.floor);
  let mask=0;
  for(let j=0;j<8;j++) {
    const delta=q.map((v,i)=>(clamp(lo[i]+((j>>i)&1),BOUNCE_GRID[i]-1)-v)*step[i]);
    if(cast(p,delta,.9999,true).slot<0) mask|=1<<j;
  }
  return mask;
}

const samples=96;
const directions=Array.from({length:samples},(_,i)=>{
  const t=(i+.5)/samples,angle=i*2.399963229728653;
  return [Math.sqrt(t)*Math.cos(angle),Math.sqrt(1-t),Math.sqrt(t)*Math.sin(angle)];
});

// Cosine-weighted visibility and colour returned by the nearest hit.
// The support fades to zero before the room-scale probes take over.
export function gather(point,scene,cast,seed) {
  const turn=((Math.imul(seed,0x9e3779b1)>>>0)/4294967296)*Math.PI*2;
  const c=Math.cos(turn),s=Math.sin(turn);
  const p=[point[0],point[1]+.00042,point[2]];
  let red=0,green=0,blue=0,blocked=0;
  for(const [x,y,z] of directions) {
    const hit=cast(p,[c*x-s*z,y,s*x+c*z],.16);
    if(hit.slot<0) continue;
    const i=3*scene.tree.order[hit.slot];
    const weight=(1-hit.distance/.16)**2;
    blocked+=weight;
    red+=weight*scene.albedo[i];
    green+=weight*scene.albedo[i+1];
    blue+=weight*scene.albedo[i+2];
  }
  return [red,green,blue,blocked].map(v=>Math.round(clamp(v/samples,1)*255));
}

function surface(job,cast,scene,bytes) {
  const {origin,cols,rows,pitch,start}=receivers[job.plane];
  const y=origin[1]+.4*job.layer;
  for(let i=job.begin;i<job.end;i++) {
    const point=[origin[0]+(i%cols+.5)*pitch,y,origin[2]+(Math.floor(i/cols)+.5)*pitch];
    const index=start+job.layer*cols*rows+i;
    bytes.set(gather(point,scene,cast,index),index*4);
  }
}

function jobs() {
  const list=[];
  function split(count,payload) {
    for(let begin=0;begin<count;begin+=4096) list.push({...payload,begin,end:Math.min(count,begin+4096)});
  }
  let start=surfaceBytes;
  for(const scale of tiers) {
    split(maskBytes(scale),{scale,start});
    start+=maskBytes(scale);
  }
  receivers.forEach(({cols,rows,count},plane)=>{
    for(let layer=0;layer<count;layer++) split(cols*rows,{plane,layer});
  });
  return list;
}

function worker() {
  const {scene,bytes}=workerData;
  const cast=createCaster(scene.tree);
  parentPort.on('message',job=>{
    if(job.scale) {
      for(let i=job.begin;i<job.end;i++) bytes[job.start+i]=paths(cast,i,job.scale);
    }else surface(job,cast,scene,bytes);
    parentPort.postMessage(1);
  });
}

async function bake() {
  const {sceneOf,exportRoom}=await import('./bake-room-bounce.mjs');
  const cache=process.argv.find(x=>x.startsWith('--scene='));
  const scene=sceneOf(cache?deserialize(readFileSync(cache.slice(8))):await exportRoom());
  const bytes=new Uint8Array(new SharedArrayBuffer(visibilityBytes));
  const tasks=jobs();
  let next=0;
  const workers=Math.max(1,Math.min(6,Math.floor(availableParallelism()/2)));
  await Promise.all(Array.from({length:workers},()=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{scene,bytes}});
    function dispatch() {
      if(next>=tasks.length) return w.terminate().then(resolve,reject);
      if(next%50===0) console.log(next,'of',tasks.length);
      w.postMessage(tasks[next++]);
    }
    w.on('error',reject).on('message',dispatch);
    dispatch();
  })));
  new DataView(bytes.buffer).setUint32(0,1,true);
  writeFileSync(visibilityURL,bytes);
  console.log('Wrote',bytes.length,'bytes');
}
if(!isMainThread) worker();
else if(process.argv[1]===fileURLToPath(import.meta.url)) await bake();
