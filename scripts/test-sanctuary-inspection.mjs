import assert from 'node:assert/strict';
import * as THREE from 'three';
import { insidePot } from '../site/experimental/src/v2/inspectionView.js';
import { inspectionBark } from '../site/experimental/src/v2/inspectionPass.js';
import { fieldView } from '../site/experimental/src/v2/soilField.js';
import { fieldCut, inspectionTiles, patchIndices, soilBounds } from '../site/experimental/src/v2/inspectionTiles.js';
import { pitch, grainLimit, FIRST_GRAIN, visibleTiles } from '../site/experimental/src/v2/fieldTiles.js';

// Enter the close view before the scans finish loading. Each replacement
// must reach the secondary device without rebuilding stable bindings.
function checkBark() {
  globalThis.GPUTextureUsage ??= {COPY_DST:1,TEXTURE_BINDING:2,RENDER_ATTACHMENT:4};
  const released=[];
  const device={
    createSampler(){},
    createTexture({size:[width,height],format,mipLevelCount}){
      return {width,height,format,mipLevelCount,createView(){return this;},destroy(){released.push(this);}};
    },
    createBindGroup({entries}){return entries.map(e=>e.resource);},
    queue:{writeTexture(){},copyExternalImageToTexture(){}},
  };
  const scans=Array.from({length:3},()=>{
    const texture=new THREE.Texture({width:1,height:1});
    texture.generateMipmaps=false;
    texture.repeat.set(2,4);
    texture.offset.set(.23,.51);
    return texture;
  });
  const [map,normalMap,roughnessMap]=scans;
  map.colorSpace=THREE.SRGBColorSpace;
  map.userData.gain=1.3;
  const bark=inspectionBark(device,{},{
    map,normalMap,roughnessMap,normalScale:new THREE.Vector2(.89,.89),roughness:.92,userData:{},
  },[]);
  assert.deepEqual(bark.finish,[2,4,.23,.51,.89,.89,.92,1.3]);
  const start=bark.bind();
  assert.deepEqual(start.map(v=>v.format),['rgba8unorm-srgb','rgba8unorm','rgba8unorm']);
  for(const [i,tex] of scans.entries()) {
    tex.image={width:1024,height:1024};
    tex.needsUpdate=true;
    const live=bark.bind();
    assert.equal(live[i].width,1024);
    assert.equal(live,bark.bind());
    assert.equal(released[i],start[i]);
  }
  bark.dispose();
  for(const tex of scans) tex.dispose();
  assert.equal(released.length,6,'Inspection releases its own views and removes its disposal listeners');
  const plain=inspectionBark(device,{},new THREE.MeshStandardMaterial(),[]);
  assert.deepEqual(plain.finish,[1,1,0,0,0,0,1,1]);
  assert.equal(new Set(plain.bind()).size,1,'Untextured geometry can share one neutral fallback');
  plain.dispose();
}
checkBark();

const patch=patchIndices();
assert.equal(patch.length,16*16*6);
assert.equal(new Set(patch).size,17*17);
assert.equal(Math.max(...patch),17*17-1);
for(let i=0;i<patch.length;i+=3) {
  const [a,b,c]=patch.subarray(i,i+3);
  assert.equal((b%17-a%17)*(Math.floor(c/17)-Math.floor(a/17))-
    (c%17-a%17)*(Math.floor(b/17)-Math.floor(a/17)),-1);
}

const lens=new THREE.PerspectiveCamera(6.696,9/16,.05,3000);
lens.position.set(-.774075,.696664,-.255);
lens.lookAt(-1.272,.357,-.709);
lens.updateMatrixWorld();
assert.equal(pitch(10),.00005);
assert.equal(pitch(11),.000025);
assert.equal(grainLimit(.00007,9),9);
assert.equal(grainLimit(.00007,10),10,'A stationary view near the threshold should retain its selection');
assert.equal(grainLimit(.000002),11);
assert.equal(grainLimit(.003),FIRST_GRAIN);

function view(w,h,fov) {
  lens.aspect=w/h;
  lens.fov=fov;
  lens.updateProjectionMatrix();
}

for (const [w,h,degrees,level] of [[1440,900,4.86,9],[543,1177,6.696,9],
  [543,1177,4.12,10],[2160,3840,4.12,11]]) {
  view(w,h,degrees);
  assert.ok(insidePot(lens));
  const capacity=w>h?1792:768;
  const {plan,last}=fieldCut(lens,h,capacity,fieldView);
  assert.ok(plan.size<=capacity);
  assert.equal(last,level);
  assert.ok(plan.roots.every(t=>t.level===FIRST_GRAIN));
  assert.ok(visibleTiles(plan,plan).some(t=>t.level===last));
  for(const t of plan.values()) assert.ok(t.level>=FIRST_GRAIN && t.level<=last);
}

const bed=new Float32Array(512*512*4);
// Extreme support samples on opposite sides of a patch contribute via
// bilinear filtering even though their centres fall beyond the patch.
bed.fill(.35);
bed[4*(255*512+255)]=.31;
bed[4*(258*512+258)]=.4;
const [low,high]=soilBounds(bed,{x:0,z:0,width:.0016});
assert.ok(low<=.31+.00016 && high>=.4+.001116);

const stats={};
const storage={
  list(tiles,slots) {
    const unique=new Set(tiles.map(t=>slots.get(t.id)));
    assert.equal(unique.size,tiles.length);
    assert.ok(!unique.has(undefined));
    for (const slot of unique) assert.ok(slot>=0 && slot<768);
  },
};
const update=inspectionTiles(768,storage,fieldView,stats);
update(null,lens,3840);
assert.equal(stats.stepMm,.025);
const reserved=stats.reserved;
assert.ok(reserved>0);
assert.ok(!update(null,lens,3840));
assert.equal(stats.reserved,reserved);
update(null,lens,900);
assert.ok(stats.stepMm>.025,'Lower render resolution limits physical detail');
assert.ok(stats.cached<=768);
view(1440,900,30);
assert.ok(!insidePot(lens));
view(1440,900,5);
lens.rotateY(.17);
lens.updateMatrixWorld();
assert.ok(!insidePot(lens),'The room must supply uncovered corners even at a tight zoom');
console.log('Native inspection coverage, residency, reuse and 25/50/100 micron selection passed.');
