import * as THREE from 'three';
import { yaw } from './domotoStudy.js';
import { soilHeight, mossCover } from './domotoPot.js';
import { fieldCache, selectTiles, TILE_SAMPLES } from './fieldTiles.js';
import { createSoilGenerator, MAX_TILES } from './soilFieldGPU.js';
import { fieldSurface } from './soilFieldSurface.js';

const pose = new THREE.Matrix4().makeRotationY(yaw).setPosition(-1.32,0,-.78);
const focus = new THREE.Vector3(-1.32,.36,-.78);

// Union the backs of the larger pebbles with the substrate before adding
// finer scales. The pigment follows the same clump as the coarse mesh.
function addClod(data,clod) {
  const {x,y,z,r,ca,sa,height,squash,red}=clod;
  const size=.0008;
  const cx=x/size+255.5, cz=z/size+255.5, span=1.15*r/size;
  for (let j=Math.ceil(cz-span); j<=cz+span; j++) {
    for (let i=Math.ceil(cx-span); i<=cx+span; i++) {
      const dx=(i-cx)*size/r, dz=(j-cz)*size/r;
      const u=dx*ca+dz*sa, v=(dz*ca-dx*sa)/squash;
      const lift=1-u*u-v*v;
      const k=4*(j*512+i);
      if (lift<=0) continue;
      const surface=y+height*Math.sqrt(lift)*.96;
      if (surface<=data[k]) continue;
      data[k]=surface;
      data[k+3]=red*Math.min(1,lift*2);
    }
  }
}

// Preserve the exact grade used for the bonsai's roots. The generator only
// needs this reference once. Keep cold-start work off the critical path.
async function bedReference(group) {
  const data = new Float32Array(512*512*4);
  for (let j=0; j<512; j++) {
    const z = (j-255.5)*.0008;
    for (let i=0; i<512; i++) {
      const x = (i-255.5)*.0008, k=4*(j*512+i);
      if (x*x/.030 + z*z/.016 > 1.08) continue;
      data[k] = soilHeight(x,z);
      data[k+1] = mossCover(x,z);
      data[k+2] = .5+.13*Math.sin(x*507+z*126)*Math.cos(z*239-x*612);
    }
    if (j%24===23) await new Promise(resolve=>setTimeout(resolve,0));
  }
  for (const clod of group.getObjectByName('Domoto | soil').userData.clods) addClod(data,clod);
  return data;
}

// Trim the quadtree to the camera in pot-local space. Reserve the finest
// spacing for the focal region, which remains sharp under a narrow lens.
export function fieldView(camera,height,last=9) {
  const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(pose);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(matrix);
  const box = new THREE.Box3(), clip = new THREE.Vector4();
  const focal = height*.5*camera.projectionMatrix.elements[5];
  return t=>{
    const w=t.width, x=t.x+w*.5, z=t.z+w*.5;
    const y=soilHeight(x,z);
    const extent=Math.min(.04,.0025+w);
    box.min.set(t.x,y-extent,t.z);
    box.max.set(t.x+w,y+extent,t.z+w);
    if (!frustum.intersectsBox(box)) return 0;
    clip.set(x,y,z,1).applyMatrix4(matrix);
    const depth=Math.max(.05,clip.w);
    const aim=Math.max(0,Math.hypot(clip.x,clip.y)-w*camera.projectionMatrix.elements[5])/depth;
    const footprint=t.step*focal/depth;
    // A tighter focal region keeps finer leaves inside the same cache.
    return footprint/(.90 + (5.5+Math.max(0,last-9)*7)*aim*aim);
  };
}

function stream(group,uniforms,mobile,source,stats,onFailure) {
  const capacity = mobile ? 768 : 1792;
  const cache = fieldCache(capacity), surface = fieldSurface(capacity,uniforms);
  const {points} = surface;
  points.matrixAutoUpdate = false;
  points.matrix.copy(pose);
  points.renderOrder = -1;
  group.add(points);
  let busy=false, dirty=false, closed=false, last=-Infinity, lens=0, pixels=0, aspect=0;
  const eye = new THREE.Vector3(), angle = new THREE.Quaternion();

  function submit(settled) {
    const batch = cache.pending.slice(0,settled ? MAX_TILES : 32);
    busy = true;
    source.generate(batch).then(records=>{
      if (closed) return;
      cache.store(batch,(slot,t,i)=>surface.upload(slot,t,records,i));
      stats.generated += batch.length;
      dirty = true;
      busy = false;
    }).catch(onFailure);
  }

  function update(camera,height) {
    const now=performance.now();
    const changed = height!==pixels || camera.aspect!==aspect || Math.abs(camera.fov-lens)>.015 ||
      eye.distanceToSquared(camera.position)>1e-7 || 1-Math.abs(angle.dot(camera.quaternion))>1e-8;
    if (changed && now-last>65) {
      last=now;
      lens=camera.fov;
      aspect=camera.aspect;
      pixels=height;
      eye.copy(camera.position);
      angle.copy(camera.quaternion);
      cache.select(selectTiles(fieldView(camera,height),capacity,5,9));
      dirty=true;
    }
    if (dirty) {
      // Above 1.6 mm the existing coarse aggregate already represents the
      // terrain. It also remains a depth backstop while the lens is moving.
      const visible = cache.visible().filter(t=>t.level>=5);
      surface.draw(visible,cache.slots);
      stats.samples = visible.length*TILE_SAMPLES;
      stats.finest = visible.reduce((max,t)=>Math.max(t.level,max),-1);
      stats.fineTiles = visible.reduce((n,t)=>n+Number(t.level===9),0);
      stats.cached = cache.slots.size;
      stats.pending = cache.pending.length;
      dirty=false;
    }
    points.visible = stats.samples>0;
    if (!busy && cache.pending.length) submit(!changed && now-last>=65);
  }
  function hide() {
    if (!pixels) return;
    pixels=0;
    points.visible=false;
    last=-Infinity;
    cache.select(new Map());
    Object.assign(stats,{pending:0,samples:0,fineTiles:0,finest:-1});
  }
  return {update,hide,dispose(){
    closed=true;
    group.remove(points);
    surface.dispose();
    source.dispose();
  }};
}

export function createSoilField(group,uniforms,mobile) {
  let current, started=false, eligible=false, idle=0;
  const stats={backend:'idle',active:false,composite:false,frames:0,cached:0,finest:-1,pending:0,generated:0,samples:0};
  const hybrid=new URLSearchParams(location.search).get('renderer')==='hybrid';
  function fallback(error) {
    if (error) console.warn('Using mesh soil after WebGPU loss',error);
    clearTimeout(idle);
    current?.dispose();
    current=null;
    Object.assign(stats,{backend:'mesh',active:false,composite:false,samples:0,fineTiles:0,finest:-1,pending:0,cached:0});
  }
  async function start() {
    started=true;
    if (!navigator.gpu || new URLSearchParams(location.search).get('renderer')==='webgl') return fallback();
    stats.backend='loading';
    const bed=await bedReference(group);
    if (!hybrid) {
      const {createInspection}=await import('./inspectionView.js');
      const stage=await createInspection(bed,{group,uniforms,mobile,fieldView,stats},fallback);
      if (!stage) return fallback();
      if (stats.backend==='mesh') return stage.dispose();
      current=stage;
      stats.backend='native';
      return;
    }
    const source=await createSoilGenerator(bed,fallback);
    if (!source) return fallback();
    if (stats.backend==='mesh') return source.dispose();
    current=stream(group,uniforms,mobile,source,stats,fallback);
    stats.backend='webgpu';
  }
  // Retain the tiles over a short look away. Returning to the desk for
  // longer releases the private device, including both shadow maps.
  function hide() {
    eligible=false;
    current?.hide();
    if (stats.backend!=='native' || idle) return;
    idle=setTimeout(()=>{
      idle=0;
      current.dispose();
      current=null;
      started=false;
      Object.assign(stats,{backend:'idle',cached:0});
    },30000);
  }
  function present(camera,width,height) {
    if (!eligible) return false;
    try {
      const result=current?.present?.(camera,width,height);
      if (result && idle) { clearTimeout(idle); idle=0; }
      return result;
    } catch (error) { fallback(error); return false; }
  }
  return {stats,present,hide,drain:()=>current?.drain?.(),update(camera,height){
    const pixelsPerMetre = height*.5*camera.projectionMatrix.elements[5]/camera.position.distanceTo(focus);
    if (pixelsPerMetre<1050 || uniforms.uGroveCoverage.value<.99) return hide();
    eligible=true;
    if (!started) start().catch(fallback);
    current?.update?.(camera,height);
  }};
}
