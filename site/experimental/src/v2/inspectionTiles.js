import * as THREE from 'three';
import { fieldCache, selectTiles, grainLimit, pitch, FIRST_GRAIN, GRID_SAMPLES, TILE_SIDE } from './fieldTiles.js';

// Substrate samples use bilinear interpolation. The support of each
// interpolation cell therefore bounds the bed anywhere on the patch.
// Each grain layer adds at most its own height. Allow 5 µm of roundoff
// beyond 160 + 640 + 210 + 80 + 26 µm on the high side.
export function soilBounds(base,t) {
  const start=p=>Math.max(0,Math.floor(p/.0008+255.499));
  const end=p=>Math.min(511,Math.ceil((p+t.width)/.0008+255.501));
  const x0=start(t.x),x1=end(t.x),z0=start(t.z),z1=end(t.z);
  let low=Infinity,high=-Infinity;
  for(let z=z0;z<=z1;z++){
    for(let x=x0;x<=x1;x++){
      const h=base[4*(z*512+x)];
      low=Math.min(low,h);
      high=Math.max(high,h);
    }
  }
  return [low+.000155,high+.001121];
}

// CPU cache slots are reservations only. The GPU materializes visible
// leaves and maintains a separate record of what each slot contains.
export function tileStorage(device,pipeline,capacity,base) {
  const {STORAGE,COPY_DST}=GPUBufferUsage;
  const buffer=(size,usage)=>device.createBuffer({size,usage});
  const bed=buffer(base.byteLength,STORAGE|COPY_DST);
  const jobs=buffer(capacity*16,STORAGE);
  const pages=buffer(capacity*4,STORAGE);
  const candidates=buffer(capacity*32,STORAGE|COPY_DST);
  const grains=buffer(capacity*GRID_SAMPLES*32,STORAGE);
  const bindings=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[bed,jobs,grains].map((buffer,binding)=>({binding,resource:{buffer}}))});
  device.queue.writeBuffer(bed,0,base);
  const bySlot=new Float32Array(capacity*8);
  const descriptors=new Float32Array(capacity*8);
  function list(tiles,slots) {
    if (!tiles.length) return;
    tiles.forEach((t,i)=>{
      const slot=slots.get(t.id),p=8*slot;
      if(bySlot[p+6]!==t.id) {
        const [low,high]=soilBounds(base,t);
        bySlot.set([t.x,t.z,t.step,slot,low,high,t.id,0],p);
      }
      descriptors.set(bySlot.subarray(p,p+8),8*i);
    });
    device.queue.writeBuffer(candidates,0,descriptors,0,tiles.length*8);
  }
  function generate(encoder,args) {
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,bindings);
    pass.dispatchWorkgroupsIndirect(args,20);
    pass.end();
  }
  return {grains,pages,candidates,jobs,generate,list};
}

// One reusable triangle patch per visible page. Only the descriptor
// buffer changes during camera travel.
export function patchIndices() {
  const indices=new Uint16Array(TILE_SIDE*TILE_SIDE*6);
  const stride=TILE_SIDE+1;
  for(let y=0;y<TILE_SIDE;y++){
    for(let x=0;x<TILE_SIDE;x++){
      const i=y*stride+x;
      const pattern=(x+y)%2 ? [i,i+stride,i+stride+1,i,i+stride+1,i+1]
        : [i,i+stride,i+1,i+1,i+stride,i+stride+1];
      indices.set(pattern,6*(y*TILE_SIDE+x));
    }
  }
  return indices;
}

const centre = new THREE.Vector3(-1.272,.357,-.709);
export function fieldCut(camera,height,capacity,fieldView,previous) {
  const metresPerPixel=2*camera.position.distanceTo(centre)/(height*camera.projectionMatrix.elements[5]);
  const last=grainLimit(metresPerPixel,previous);
  const plan=selectTiles(fieldView(camera,height,last),capacity,FIRST_GRAIN,last);
  return {plan,last,metresPerPixel};
}

export function inspectionTiles(capacity,storage,fieldView,stats) {
  const cache=fieldCache(capacity);
  const eye=new THREE.Vector3(),rotation=new THREE.Quaternion();
  let pixels=0,lens=0,aspect=0,last=9;
  return (encoder,camera,height)=>{
    if (stats.samples && height===pixels && camera.aspect===aspect && Math.abs(camera.fov-lens)<.008 &&
        eye.distanceToSquared(camera.position)<1e-8 && 1-Math.abs(rotation.dot(camera.quaternion))<2e-9) return;
    pixels=height;
    lens=camera.fov;
    aspect=camera.aspect;
    eye.copy(camera.position);
    rotation.copy(camera.quaternion);
    const cut=fieldCut(camera,height,capacity,fieldView,last);
    last=cut.last;
    cache.select(cut.plan);
    const batch=cache.pending;
    cache.store(batch,()=>{});
    const tiles=cache.visible();
    storage.list(tiles,cache.slots);
    const finest=tiles.reduce((n,t)=>Math.max(t.level,n),-1);
    Object.assign(stats,{
      pending:0,cached:cache.slots.size,reserved:(stats.reserved??0)+batch.length,
      samples:tiles.length*GRID_SAMPLES,finest,limit:last,
      stepMm:finest>=0?pitch(finest)*1000:null,
      pixelMm:cut.metresPerPixel*1000,
      fineTiles:tiles.filter(t=>t.level===finest).length,
    });
    return true;
  };
}
