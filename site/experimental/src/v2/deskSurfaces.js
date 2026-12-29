import * as THREE from 'three';
import { SIDE } from './handkerchiefDynamics.js';

// Small Lambertian patches for the *change* in secondary light. The static
// room bake already carries the fixed lights on the slate and closed drawers.
// A patch occupies three vec4s: world point + area, normal + opacity,
// linear reflectance + type. On printed linen RGB instead carries UV + gain.
export const MAX_PATCHES = 160;
export const PATCH_WORDS = 12;
const MATTE=0, CLOTH=1, PRINT=2, RING=3, STONE=4;
const TOP=.42, Z=-.58;
const walnut=[.18,.078,.029], slate=[.064,.071,.079], indigo=[.023,.034,.063];
const up=[0,1,0], front=[0,0,1];
const directions=[[1,0,0],[-1,0,0],up,[0,-1,0],front,[0,0,-1]];

function sampleCloth(list,mesh,divisions,phase) {
  const {position,normal,moistureFold,uv}=mesh.geometry.attributes;
  const width=Math.round(Math.sqrt(position.count));
  const mat=mesh.material;
  const printed=mat.ink.uPrinted.value;
  const area=(SIDE/divisions)**2;
  const dye=mat.color.toArray(list.dye);
  const step=(width-1)/divisions;
  const shiftY=phase<0?0:((phase&1)-.5)*.5;
  const shiftX=phase<0?0:((phase>>1)-.5)*.5;
  for(let y=0;y<divisions;y++){
    const row=Math.round((y+.5+shiftY)*step)*width;
    for(let x=0;x<divisions;x++){
      const k=row+Math.round((x+.5+shiftX)*step);
      const wet=Math.min(1,moistureFold.getX(k)*2.3);
      const gain=(1.-.43*wet)*(1.-.74*mat.metalness);
      const p=list.point.fromBufferAttribute(position,k);
      const n=list.normal.fromBufferAttribute(normal,k);
      const offset=list.append(mesh,p,n,area,.85,printed?PRINT:CLOTH);
      if(printed){
        list.words[offset]=uv.getX(k);
        list.words[offset+1]=uv.getY(k);
        list.words[offset+2]=gain;
      }else{
        for(let j=0;j<3;j++) list.words[offset+j]=dye[j]*gain*.30;
      }
    }
  }
  return printed?mat.ink.uHandPrint.value:null;
}

function sampleDrawers(list,drawers,ring) {
  for(const tray of drawers){
    const travel=Math.max(0,tray.position.z-(Z+.37));
    if(!tray.visible || (!ring && travel<.001)) continue;
    for(const x of [-.12,0,.12]){
      // A closed face returns only the moving ring. Bring in the
      // additional walnut response continuously as the tray slides out.
      const open=Math.min(1,travel/.12);
      if(open>0) list.patch(tray,[x,0,.026],front,.015*open,walnut);
      if(ring && open<1) list.patch(tray,[x,0,.026],front,.015*(1-open),walnut,RING);
      if(travel>.001) list.patch(tray,[x,-.041,-.015-travel*.5],up,.11*travel,indigo);
    }
    for(const x of [-.17,.17]) {
      if(travel>.001) list.patch(tray,[x,.036,-travel*.5],up,.012*travel,walnut);
    }
  }
}

function sampleSlate(list,mobile) {
  // Reserve the recessed spillway at the front. Only the moving ring
  // contributes here, avoiding a second copy of the baked sun and lamp.
  const nx=mobile?5:8, nz=mobile?3:4;
  const area=1.54*.60/(nx*nz);
  for(let z=0;z<nz;z++){
    for(let x=0;x<nx;x++){
      const p=[1.54*((x+.5)/nx-.5),TOP,Z-.40+.60*(z+.5)/nz];
      list.patch(null,p,up,area,slate,RING);
    }
  }
}

function sampleToy(list,object,radius,color,opacity) {
  // Six rotating lobes preserve the broad silhouette. The narrow gemstone
  // caustic and polished fluid reflection have their own optical passes.
  for(const n of directions){
    const point=n.map((v,i)=>v*radius[i]);
    list.patch(object,point,n,2*Math.PI/3*radius[0]*radius[1],color,STONE,opacity);
  }
}

function sampleToys(list,hero,desk) {
  if(!hero.group.visible)return;
  if(hero.ferroMesh.visible){
    sampleToy(list,hero.ferroMesh,[.105,.105,.105],[.012,.012,.015],.90);
  }
  if(hero.prismGroup.visible){
    const density=hero.prismUniforms.uOpticalDepth.value.toArray(list.dye);
    const tint=density.map(x=>.105*Math.exp(-.72*x));
    sampleToy(list,hero.prismGroup,[.076,.117,.076],tint,.18);
  }
  if(hero.incense.group.visible){
    for(const x of [-.12,-.04,.04,.12]){
      list.patch(hero.incense.group,[x,.023,0],up,.0048,walnut);
    }
  }
  if(desk.weirStone.visible){
    list.patch(desk.weirStone,[0,.035,0],up,.007,slate,STONE,.72);
  }
}

function patchList() {
  const words=new Float32Array(MAX_PATCHES*PATCH_WORDS);
  const point=new THREE.Vector3(),normal=new THREE.Vector3(),dye=[0,0,0];
  let count=0;
  function append(object,p,n,area,opacity,type) {
    const i=PATCH_WORDS*count++;
    if(object){
      p.applyMatrix4(object.matrixWorld);
      n.transformDirection(object.matrixWorld);
      // The drawer animation shrinks the entire toy as a rigid unit.
      area*=object.matrixWorld.getMaxScaleOnAxis()**2;
    }
    p.toArray(words,i);
    words[i+3]=area;
    n.toArray(words,i+4);
    words[i+7]=opacity;
    words[i+11]=type;
    return i+8;
  }
  function patch(obj,p,n,area,color,type=MATTE,opacity=1) {
    const offset=append(obj,point.fromArray(p),normal.fromArray(n),area,opacity,type);
    words.set(color,offset);
  }
  return {point,normal,dye,words,append,patch,reset(){count=0;},get count(){return count;}};
}

export function createDeskSources({desk,hero,cloth,plan},sparse=false) {
  const list=patchList();
  let trays;
  return (ring,phase=-1)=>{
    list.reset();
    if(!trays?.length){
      trays=desk.group.children.filter(group=>group.children.some(o=>o.userData.kind==='drawer'));
    }
    const divisions=sparse?(plan.mobile?3:4):(plan.mobile?6:8);
    list.ink=cloth.group.visible && cloth.mesh.visible?sampleCloth(list,cloth.mesh,divisions,phase):null;
    if(ring)sampleSlate(list,plan.mobile);
    sampleDrawers(list,trays,ring);
    sampleToys(list,hero,desk);
    return list;
  };
}
