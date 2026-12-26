import { receivers } from './probeLayout.js';

// Shared layout with the offline sampler. The R,G,B channels carry the
// cosine-weighted colour returned by nearby objects, alpha the fraction
// of the hemisphere they intercepted. Only the indirect term is affected.
function panel(index,layer='0u') {
  const {origin,cols,rows,pitch,start}=receivers[index];
  const xz=[origin[0],origin[2]].map(t=>t.toFixed(5)).join(',');
  return `readReturn(p.xz-vec2f(${xz}),${pitch},vec2u(${cols},${rows}),${start}u+${layer}*${cols*rows}u)`;
}

const dial=receivers[1];
const halfWidth=dial.cols*dial.pitch/2,halfDepth=dial.rows*dial.pitch/2;
const centreX=(dial.origin[0]+halfWidth).toFixed(5);
const centreZ=(dial.origin[2]+halfDepth).toFixed(5);

export const surfaceReturnWGSL=/* wgsl */ `
@group(2) @binding(10) var<storage,read> returnData:array<u32>;
fn readReturn(delta:vec2f,pitch:f32,size:vec2u,base:u32)->vec4f {
  let q=delta/pitch-.5;
  let limit=vec2f(size)-1.;
  if(any(q<vec2f(-.5)) || any(q>limit+.5)){return vec4f(0.);}
  let pos=clamp(q,vec2f(0.),limit);
  let lo=min(vec2u(pos),size-2u);
  let f=pos-vec2f(lo);
  let a=base+lo.x+lo.y*size.x;
  let b=a+size.x;
  let top=mix(unpack4x8unorm(returnData[a]),unpack4x8unorm(returnData[a+1u]),f.x);
  let bottom=mix(unpack4x8unorm(returnData[b]),unpack4x8unorm(returnData[b+1u]),f.x);
  return mix(top,bottom,f.y);
}
fn nearReturn(p:vec3f,n:vec3f)->vec4f {
  if(n.y<.7 || returnData[0]==0u){return vec4f(0.);}
  if(abs(p.y-${receivers[0].origin[1]})<.00035){
    let spread=abs(abs(p.x)-${centreX});
    if(spread<${halfWidth} && abs(p.z-(${centreZ}))<${halfDepth}){
      if(p.x>0.){return ${panel(1)};}
      return ${panel(2)};
    }
    return ${panel(0)};
  }
  if(abs(p.y-${receivers[4].origin[1]})<.00035){return ${panel(4)};}
  if(p.x>1.5) {
    let tier=(p.y-${receivers[3].origin[1]})/.4;
    let row=round(tier);
    if(row>=0. && row<6. && abs(tier-row)<.0009){return ${panel(3,'u32(row)')};}
  }
  return vec4f(0.);
}`;
