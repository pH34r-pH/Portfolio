import * as THREE from 'three';

// Each opaque material compiles to a pipeline of its own. The low 24 bits
// repeat the flags from finish(), the rest select a special finish. WGSL
// tests the same word as a constant, so a branch that a material never
// takes is compiled out and only cutouts keep a discard. Records in the
// storage buffer stay complete for the generic pipeline, which draws the
// same pixels while a variant compiles.
// The generic path reads these flags as an f32, so use only its exact
// integer range. The remaining features live in the u32 pipeline key.
export const ORM=1<<22,TEA_CONTACT=1<<23,FINISH_MASK=(1<<24)-1;
const SLAB=1<<24,UNLIT=1<<25,CUTOUT=1<<26,MAHOGANY=1<<27,STONE=1<<28,ROSEWOOD=1<<29;

export function opaqueVariant({kind,params,stone},mat) {
  if(kind>1 || mat.transparent || mat.transmission || mat.side===THREE.BackSide) return null;
  const {rosewood,mahogany,slabWear}=mat.userData,cutout=mat.alphaTest>0;
  const features=[[stone,STONE],[rosewood,ROSEWOOD],[mahogany,MAHOGANY],[slabWear,SLAB],[kind===1,UNLIT],[cutout,CUTOUT]];
  const bits=features.reduce((word,[on,bit])=>on?word|bit:word,params[0]);
  return {bits,cull:mat.side===THREE.FrontSide?'back':'none',cutout};
}

export const variantWGSL = /* wgsl */ `
const GENERIC=0xffffffffu;
override VARIANT:u32=0xffffffffu;
fn feature(generic:bool,bit:u32)->bool {
  if(VARIANT!=GENERIC){return (VARIANT&bit)!=0u;}
  return generic;
}
fn finishFlags(generic:f32)->u32 {
  if(VARIANT!=GENERIC){return VARIANT&${FINISH_MASK}u;}
  return u32(generic);
}
fn stoneFeature(id:f32)->bool {return feature(id>.5,${STONE}u);}
fn rosewoodFeature(on:f32)->bool {return feature(on==1.,${ROSEWOOD}u);}
fn mahoganyFeature(on:f32)->bool {return feature(on==2.,${MAHOGANY}u);}
fn slabFeature(on:f32)->bool {return feature(on>.5,${SLAB}u);}
fn unlitFeature(kind:f32)->bool {return feature(kind==1.,${UNLIT}u);}
fn cutoutFeature()->bool {return feature(true,${CUTOUT}u);}
`;

// Compile variants off the main thread the first time each is needed.
export function variantPipelines(compile,generic) {
  const cache=new Map();
  return ({bits,cull})=>{
    const key=bits+cull;
    if(!cache.has(key)) {
      cache.set(key,null);
      compile(bits,cull).then(pipeline=>cache.set(key,pipeline),
        error=>console.warn('Keeping the generic material pipeline',error));
    }
    return cache.get(key) ?? generic[cull];
  };
}
