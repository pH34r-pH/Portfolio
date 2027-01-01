import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { districtAtlas, installInteriors, OFFICE_BYTES, OFFICE_SIZE } from '../site/experimental/src/v2/shinjukuOffices.js';
import { roofHeights } from '../site/experimental/src/v2/shinjukuGround.js';
import { facades } from '../site/experimental/src/v2/nativeFacades.js';
import { surfaces } from '../site/experimental/src/v2/shinjukuSurfaces.js';

const source = new URL('../site/experimental/assets/v4/shinjuku-offices.bin',import.meta.url);
const encoded = await readFile(source);
assert(encoded.length < 150*1024, 'office interiors exceeded 150 KiB on the wire');
const rooms = gunzipSync(encoded);
assert.equal(rooms.length, OFFICE_BYTES);
const atlas = districtAtlas();
const before = atlas.version;
const map = atlas.image.data;
const heights = roofHeights().image.data;
assert.equal(map.length, heights.length*4);
assert.equal(atlas.flipY, false);
assert(atlas.generateMipmaps && atlas.userData.mipmappedFinish);
assert.throws(()=>installInteriors(atlas,rooms.subarray(3)), RangeError);
assert(map.every((value,i)=>value===(i%4 ? 0 : heights[i/4])), 'unloaded map must preserve analytic lighting');
installInteriors(atlas,rooms);
assert.equal(atlas.version,before+1);
for (let i=0; i < heights.length; i++) {
  assert.equal(map[i*4],heights[i], 'changed the roof field used for fog and street shadows');
  assert(map[i*4+1]>0,'empty daylight texels would select fallback lighting');
  for (let c=0;c<3;c++) assert.equal(map[i*4+c+1],rooms[i*3+c]);
}

// Every bilinear sample up through mip 3 has support inside a single tile.
// Check all gutters, not just the corners. The four outer pixels must be
// exact copies of their nearest inner texel for each transfer channel.
for (let y=0;y<OFFICE_SIZE;y++) for (let x=0;x<OFFICE_SIZE;x++) {
  const dx=Math.max(4,Math.min(59,x%64))-x%64;
  const dy=Math.max(4,Math.min(27,y%32))-y%32;
  if (!dx && !dy) continue;
  const offset=3*(y*OFFICE_SIZE+x);
  for (let c=0;c<3;c++) assert.equal(rooms[offset+c],rooms[offset+c+3*(dy*OFFICE_SIZE+dx)]);
}

// Integrate only through the actual glazing. Sumitomo has pairs of recessed
// apertures with stone between. Mitsui uses a continuous curtain wall.
function bandAverages(row) {
  const sum=[0,0,0];
  let area=0;
  for (let y=4; y<28; y++) for (let x=0; x<OFFICE_SIZE; x++) {
    const local=x%64-4;
    if (local < 0 || local >= 56) continue;
    const phase=(local+.5)/28%1;
    if (row>=10 && (phase < .22 || phase > .8)) continue;
    const index=3*((row*32+y)*OFFICE_SIZE+x);
    for (let c=0; c<3; c++) sum[c]+=rooms[index+c];
    area++;
  }
  return sum.map(n=>n/(255*area));
}
const bands=Array.from({length:16},(_,i)=>bandAverages(i));
for (const [above,below] of [[0,4],[5,9],[10,15]]) {
  assert(bands[above][2]>bands[below][2]+.04,'ceiling fixtures should be visible looking up');
  assert(bands[above][1]>bands[below][1]+.15,'darker floor and partitions looking down');
}
const average = i => bands.reduce((s,b)=>s+b[i],0)/bands.length;
assert(Math.abs(average(0)-.45)<.02,'daylight should vary locally without re-exposing the tower');
for (const shader of [facades,surfaces]) {
  const [,diffuse,sources] = shader.match(/spread\*([.\d]+)\*room\.g\+bulb\*([.\d]+)\*room\.b/);
  for (const level of [0,.25,.50,.75,1]) {
    const spread=.19+.46*level, bulb=.36+2.4*level;
    const resolved=spread*diffuse*average(1)+bulb*sources*average(2);
    const mean=spread*(.14+.86*.505)+bulb*.1216*(.505-.55*9/70+.28*(.26+.15*level-.5));
    assert(Math.abs(resolved/mean-1)<.025,'baked offices should converge to analytic radiance');
  }
}
console.log('128 directional office views, fallback lighting, roof data, tile isolation and radiance passed.');
