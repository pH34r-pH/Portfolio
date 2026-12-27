import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blurRadiance } from '../site/experimental/src/v2/nativeReflections.js';
import {
  PROBE_W as w, PROBE_H as h, PROBE_BYTES, SHADOW_LAYER, STATIONS,
  probeDirection, radianceByte, rangeByte,
} from '../site/experimental/src/v2/reflectionLayout.js';

const data=readFileSync(new URL('../site/experimental/assets/v4/room-reflections.bin',import.meta.url));
assert.equal(data.length,PROBE_BYTES);
const offset=(layer,x,y)=>4*((layer*h+y)*w+x);
const depths=(y,channel)=>Array.from({length:w},(_,x)=>data.readUInt16LE(offset(SHADOW_LAYER,x,y)+channel));
const decode=x=>(2**(10*x/255)-1)/128;
for(const x of [.003,.3,1.1,5]){
  assert.ok(Math.abs(decode(radianceByte(x))-x)<.02*x+.0002);
  assert.ok(Math.abs((2**(8*rangeByte(x)/255)-1)/32-x)<.012*x+.0004);
}
assert.deepEqual(probeDirection(.5,.5),[0,0,-1]);
const minDepth=[];
for(let i=0;i<STATIONS.length;i++){
  const sums=[0,0,0];
  let first=255;
  for(let k=0;k<w*h;k++){
    const base=4*(3*i*w*h+k);
    first=Math.min(first,data[base+3]);
    for(let m=0;m<3;m++)sums[m]+=decode(data[base+4*w*h*m+1]);
  }
  assert.ok(sums[0]>sums[1]*1.3 && sums[2]>0,'Sunlight and twilight must survive the bake');
  minDepth.push(first);
}
assert.ok(minDepth[1]<minDepth[0] && minDepth[0]<minDepth[2],'Faucet, desk and room ranges');
const row=depths(h/2,0);
assert.equal(row.filter((d,i)=>d<100 && row[(i+w-1)%w]>=100).length,6,'Lantern posts');
assert.ok(Math.max(...depths(16,0))<60 && Math.max(...depths(h-16,0))<70,'Hearth and roof');
const heater=depths(h/2,2);
assert.ok(Math.min(...heater)>250 && Math.max(...heater)<900,'Quilt encloses heater');
const flux=Array.from({length:w*h},(_,i)=>data[4*(w*h+i)+3]);
assert.ok(Math.max(...flux)>20 && flux.filter(v=>v===0).length>200,'Indirect return and foot shadows');
const source=new Uint8Array(4*2*2*SHADOW_LAYER);
source[0]=radianceByte(4);
const result=blurRadiance(source,2,2);
assert.ok(Math.abs(decode(result[0])-1)<.04,'Radiance must be filtered in linear light');
assert.equal(result.slice(1).some(Boolean),false,'No adjacent layer contamination');
console.log('Local HDR captures, depth, roof return, source visibility and linear filtering passed.');
