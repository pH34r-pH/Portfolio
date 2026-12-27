// Exercise visibility decisions independently of material or light intensity.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCaster,buildTree } from './room-tracer.mjs';
import { paths,gather } from './bake-probe-visibility.mjs';
import { receivers,maskBytes,tiers,gridSize,surfaceBytes,visibilityURL,visibilityBytes } from '../site/experimental/src/v2/probeLayout.js';

const data=readFileSync(visibilityURL);
assert.equal(data.length,visibilityBytes);
assert.equal(data.readUInt32LE(0),1);
const partition=createCaster(buildTree(new Float32Array([
  0,-3,-5, 0,6,-5, 0,-3,5,
  0,6,5, 0,-3,5, 0,6,-5,
])));
let at=surfaceBytes;
for(const scale of tiers) {
  const [w,h]=gridSize(scale);
  const left=w/2-1+w*(Math.floor(h/2)+h*w/2);
  assert.equal(paths(partition,left,scale),0x55,'A wall hides the four samples on the right');
  assert.equal(paths(partition,left+1,scale),0xaa,'A wall hides the four samples on the left');
  const mask=data.subarray(at,at+maskBytes(scale));
  assert.ok(mask.includes(255) && mask.includes(0),'Interior and enclosed cells');
  assert.ok(mask.some(v=>v!==0 && v!==255),'Occluded probe neighbours');
  at+=mask.length;
}
assert.equal(at,data.length);
const scene={tree:{order:[0]},albedo:[.64,.32,.11]};
const clear=gather([0,0,0],scene,()=>({slot:-1}),1);
assert.deepEqual(clear,[0,0,0,0]);
const plate=distance=>gather([0,0,0],scene,()=>({slot:0,distance}),1);
assert.ok(plate(.002)[3]>plate(.12)[3],'Blockage fades towards the room-scale field');
const [r,g,b,access]=plate(.003);
assert.ok(r>g && g>b && access>r,'Warm reflected light stays below incident energy');
for(const {start,cols,rows,count} of receivers){
  for(let row=0;row<count;row++) {
    let high=0,low=255;
    const base=start+row*cols*rows;
    for(let i=0;i<cols*rows;i++){
      const k=(base+i)*4;
      const blocked=data[k+3];
      assert.ok(Math.max(data[k],data[k+1],data[k+2])<=blocked);
      high=Math.max(high,blocked);
      low=Math.min(low,blocked);
    }
    assert.ok(high-low>80,'Each layer has both sheltered and open regions');
  }
}
console.log('Probe visibility, partitions, local colour return and receiver maps passed');
