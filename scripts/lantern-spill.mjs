// Unit radiant intensity at the wick. Gather the downward return from
// the underside of the carved roof without illuminating through its base.
import { OIL } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { PROBE_W as W, PROBE_H as H } from '../site/experimental/src/v2/reflectionLayout.js';
import { createCaster } from './room-tracer.mjs';

function roofSamples(scene,cast,samples) {
  const result=[];
  for(let i=0;i<samples;i++){
    const y=(i+.5)/samples,phi=i*2.39996322973,r=Math.sqrt(1-y*y);
    const ray=[r*Math.sin(phi),y,r*Math.cos(phi)];
    const {slot,distance}=cast(OIL.position,ray);
    if(distance>.17 || distance*y<.039) continue;
    const p=ray.map((v,j)=>OIL.position[j]+v*distance);
    p[1]-=.0004;
    const k=3*scene.tree.order[slot];
    const diffuse=Math.min(.95,(scene.albedo[k]+scene.albedo[k+1]+scene.albedo[k+2])/3);
    // Each ray carries 2pi/N steradians. A diffuse reflector divides by pi.
    result.push({p,power:2*diffuse/samples});
  }
  return result;
}
function returned(cast,point,sources) {
  let sum=0;
  for(const {p,power} of sources){
    const dx=p[0]-point[0],dy=p[1]-point[1],dz=p[2]-point[2];
    const d=Math.sqrt(dx*dx+dy*dy+dz*dz);
    if(cast(point,[dx/d,dy/d,dz/d],d-.0003,true).slot>=0) continue;
    sum+=power*dy*dy/(d*d*d*d);
  }
  return sum/Math.PI;
}
export function bakeSpill(scene,data,samples=192,{start=0,end=W*H}={}) {
  const cast=createCaster(scene.tree),sources=roofSamples(scene,cast,samples);
  const {centre:[x,y,z],size:[w,h]}=OIL.sand;
  for(let i=start;i<end;i++){
    const u=(i%W+.5)/W-.5,v=(Math.floor(i/W)+.5)/H-.5;
    // Clear the tallest raked ripples. Their live normals restore the relief.
    const value=returned(cast,[x+w*u,y+.009,z+h*v],sources);
    // Range is shared across the three times of day, so the second
    // layer's alpha is free. Store sqrt(irradiance/pi) for dim recesses.
    data[4*(W*H+i)+3]=Math.round(255*Math.sqrt(Math.min(1,value)));
  }
}
