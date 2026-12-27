import * as THREE from 'three';
import { createBeveledBox } from './geoUtils.js';

// Kohler Loure 14661-4, drawing 1124070-2A-E, pp. 1, 2 and 4.
// https://techcomm.kohler.com/techcomm/pdf/IUG_14661X-4_1124070-2A_E1.pdf
// Use one regional drawing throughout. The US rough-in differs in height.
// The centre spout is supplied by the desk loop instead of mixing valves.
// Keep the established split-flow position of the original stone.
export const FEED_X=-.585;
export const LIP=FEED_X+.098, HEIGHT=.131, WIDTH=.026;
const top=.206, blade=.03175, thickness=.010, foot=.0525;
const angle=Math.PI*.75, half=thickness*.5, edge=.00032;
// Centreline arc tangent to the riser and the descending 45-degree leg.
// Its radius is constrained by reach, overall height and outlet height.
const radius=(HEIGHT+LIP-FEED_X-top+half)/Math.SQRT2;
const rise=top-half-radius;
const leg=(LIP-FEED_X-radius*(1-Math.cos(angle)))/Math.sin(angle);
const steps=96, end=steps+2;
const base=.0046;
export const tipBounds={right:LIP+half*Math.SQRT1_2,bottom:HEIGHT-half*Math.SQRT1_2};

function outline(Path,w,h,r) {
  const path=new Path();
  for(let i=0;i<4;i++){
    const x=i===1 || i===2?r-w:w-r;
    const y=i<2?h-r:r-h;
    path.absarc(x,y,r,i*Math.PI/2,(i+1)*Math.PI/2);
  }
  path.closePath();
  return path;
}

// A single swept rectangular tube, including the return inside the lip.
// Concentrate the rings at the bend. Straight stock needs only two rings.
function station(t) {
  const theta=angle*THREE.MathUtils.clamp((t-1)/steps,0,1);
  const s=Math.sin(theta), c=Math.cos(theta);
  const straight=t<1?base+(t-edge)*(rise-base)/(1-edge):t>=end?leg+t-end:0;
  return {s,c,x:FEED_X+radius*(1-c)+s*straight,
    y:t<1?straight:rise+radius*s+c*straight,
    distance:t<1?straight:rise+radius*theta+straight};
}

function wallNormal(u,v,w) {
  const bore=Math.abs(v)<.0035 && Math.abs(u)<.0144;
  const ru=bore?WIDTH*.5-.0012:blade*.5-.0011;
  const rv=bore ? .00085 : half-.0011;
  const a=u-THREE.MathUtils.clamp(u,-ru,ru);
  const b=v-THREE.MathUtils.clamp(v,-rv,rv);
  const radial=Math.hypot(a,b);
  const axis=THREE.MathUtils.clamp((w-end)/edge,0,1);
  const k=(bore?-1:1)*Math.sqrt(1-axis*axis)/Math.max(.00001,radial);
  return [a*k,b*k,axis];
}

export function ribbonSpout() {
  const path=outline(THREE.Shape,blade/2-edge,half-edge,.0011-edge);
  path.holes.push(outline(THREE.Path,WIDTH/2+.0007+edge,.00275+edge,.0019+edge));
  const geo=new THREE.ExtrudeGeometry(path,{steps:end,depth:end,curveSegments:4,
    bevelThickness:edge,bevelSize:edge,bevelSegments:4});
  const {position,normal,uv}=geo.attributes;
  for(let i=0;i<position.count;i++){
    const u=position.getX(i),v=position.getY(i),w=position.getZ(i);
    const p=station(w);
    position.setXYZ(i,p.x+p.c*v,p.y-p.s*v,u);
    const [a,b,k]=wallNormal(u,v,w);
    if(w<=0) normal.setXYZ(i,0,-1,0);
    else normal.setXYZ(i,p.c*b+p.s*k,-p.s*b+p.c*k,a);
    uv.setXY(i,p.distance*6,(u+v)*18+.5);
  }
  return geo;
}

export function spoutParts(add) {
  // Only the plate and continuous ribbon are visible from above. The
  // recessed flow straightener is serviced from the underside of the tip.
  add('chrome',createBeveledBox(foot,.0044,foot,.00054,3).translate(FEED_X,.0024,0));
  add('chrome',ribbonSpout());
  const recess=.00135;
  const insert=createBeveledBox(.0056,.0016,.0273,.00065,3);
  insert.rotateZ(Math.PI*.25);
  add('insert',insert.translate(LIP-recess*Math.SQRT1_2,HEIGHT+recess*Math.SQRT1_2,0));
}
