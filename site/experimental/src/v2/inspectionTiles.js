import * as THREE from 'three';
import { fieldCache, selectTiles, grainLimit, pitch, FIRST_GRAIN, GRID_SAMPLES, TILE_SIDE } from './fieldTiles.js';

// Both the compute and draw passes address the same 32-byte samples.
// Only the page descriptors change when the lens moves.
export function tileStorage(device,pipeline,capacity,base) {
  const {STORAGE,COPY_DST}=GPUBufferUsage;
  const buffer=(size,usage)=>device.createBuffer({size,usage});
  const bed=buffer(base.byteLength,STORAGE|COPY_DST);
  const jobs=buffer(capacity*16,STORAGE|COPY_DST);
  const pages=buffer(capacity*4,STORAGE|COPY_DST);
  const grains=buffer(capacity*GRID_SAMPLES*32,STORAGE);
  const bindings=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[bed,jobs,grains].map((buffer,binding)=>({binding,resource:{buffer}}))});
  device.queue.writeBuffer(bed,0,base);
  const descriptors=new Float32Array(capacity*4);
  const visible=new Uint32Array(capacity);
  function generate(encoder,cache) {
    const batch=cache.pending;
    if(!batch.length) return 0;
    cache.store(batch,(slot,t,i)=>{
      descriptors.set([t.x,t.z,t.step,slot],4*i);
    });
    device.queue.writeBuffer(jobs,0,descriptors,0,batch.length*4);
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,bindings);
    pass.dispatchWorkgroups(Math.ceil(GRID_SAMPLES/64),1,batch.length);
    pass.end();
    return batch.length;
  }
  function list(tiles,slots) {
    if (!tiles.length) return;
    tiles.forEach((t,i)=>{
      visible[i]=slots.get(t.id);
    });
    device.queue.writeBuffer(pages,0,visible,0,tiles.length);
  }
  return {grains,pages,generate,list};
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
    const generated=storage.generate(encoder,cache);
    const tiles=cache.visible();
    storage.list(tiles,cache.slots);
    const finest=tiles.reduce((n,t)=>Math.max(t.level,n),-1);
    Object.assign(stats,{
      pending:0,cached:cache.slots.size,generated:stats.generated+generated,
      samples:tiles.length*GRID_SAMPLES,finest,limit:last,
      stepMm:finest>=0?pitch(finest)*1000:null,
      pixelMm:cut.metresPerPixel*1000,
      fineTiles:tiles.filter(t=>t.level===finest).length,
    });
  };
}
