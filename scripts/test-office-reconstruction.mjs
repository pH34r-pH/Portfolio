import assert from 'node:assert/strict';
import { createReconstruction, reconstructionPolicy, reconstructionTier, shiftLattice } from '../site/experimental/src/v2/reconstructionPolicy.js';
import { allocationPlan, createRenderBudget } from '../site/experimental/src/v2/renderBudget.js';
import { profiles, rasterSize } from '../site/experimental/src/v2/cameraFeed.js';
import { officeWeights } from '../site/experimental/src/v2/officeWeights.js';

const pro=allocationPlan(false);
const desktop=[1920,1080],source=[1280,720];
const phone=allocationPlan(true,{deviceMemory:8});
const low=allocationPlan(true,{deviceMemory:4});
const select=(p,feed,mode='auto',output=desktop,input=source)=>
  reconstructionPolicy(mode,p,feed,input,output);
assert.equal(select(pro,1).mode,'temporal');
assert.equal(select(pro,1).bytes,1920*1080*16);
assert.equal(select(pro,1,'learned').mode,'learned');
assert.equal(select(pro,1,'spatial').mode,'spatial');
assert.equal(select(pro,1,'auto',source).mode,'spatial');
function exercise(plan) {
  const choose=reconstructionTier(plan);
  let now=0;
  const pass=(ms,count)=>{
    let tier;
    for(let i=0;i<count;i++)tier=choose(now+=ms,true);
    return tier;
  };
  assert.equal(pass(16,100),'temporal');
  assert.equal(pass(16,100),plan.mobile?'temporal':'learned');
  assert.equal(pass(50,40),'spatial');
  assert.equal(pass(16,100),'spatial');
  assert.equal(choose(now+1000,true),'temporal');
}
exercise(pro);
exercise(phone);
assert.equal(select(phone,1,'auto',[768,1536],[512,1024]).mode,'temporal');
assert.equal(select(low,1,'learned').reason,'memory');
assert.equal(select(low,1,'auto',[540,960],[360,640]).mode,'spatial');
for(const feed of [0,2]) assert.equal(select(pro,feed,'learned').mode,'spatial');
assert.deepEqual(rasterSize(3840,2160,profiles[1]),desktop);
assert.deepEqual(rasterSize(2160,3840,profiles[1]),[1080,1920]);
assert.equal(officeWeights.length,72);
assert(officeWeights.every(Number.isFinite));

const matrix=new Float32Array(16);
matrix[11]=-1;
const poses=new Set();
for(let i=0;i<4;i++){
  const [x,y]=shiftLattice(matrix,1280,720,i);
  poses.add(x+','+y);
  assert(Math.abs(x)<.5 && Math.abs(y)<.5);
}
assert.equal(poses.size,4);
assert(Math.abs(matrix[8])+Math.abs(matrix[9])<1e-8);
const unshifted=matrix.slice();
const off=createReconstruction(pro,{mode:1},'?temporal=0&reconstruction=learned');
assert.equal(off(matrix,source,desktop,{}).active,false);
assert.deepEqual(unshifted,matrix);
for(const value of ['auto','learned','temporal']) {
  const planFrame=createReconstruction(pro,{mode:1},'?reconstruction='+value);
  const render=(now,backdrop)=>planFrame(unshifted.slice(),source,desktop,{now,backdrop});
  const first=render(0,false);
  assert(first.active);
  const background=planFrame(matrix,source,desktop,{now:16,backdrop:true});
  assert.equal(background.reason,'composite');
  assert(!background.active && background.bytes===0);
  assert.deepEqual(background.shift,[0,0]);
  assert.deepEqual(matrix,unshifted);
  assert.deepEqual(render(32,false).shift,first.shift);
}

const budget=createRenderBudget(...desktop,1,pro);
const sample=(fps,idle=true)=>budget(fps,idle,0,true);
for (const rate of [25,25,25,60,25,25]) assert.equal(sample(rate),null);
assert.equal(sample(20,false),null);
for(let i=0;i<3;i++)assert.equal(sample(35),null);
assert.equal(sample(35),.78);
let floor=1;
for(let i=0;i<24;i++) floor=sample(20)??floor;
assert.equal(floor,.5);
for(let i=0;i<23;i++)assert.equal(sample(60),null);
assert(sample(60)>.5);
const locked=createRenderBudget(...desktop,1,{...pro,locked:true});
for(let i=0;i<16;i++) assert.equal(locked(12,true,75,true),null);
console.log('Office reconstruction budgets, overrides, phase and recovery passed.');
