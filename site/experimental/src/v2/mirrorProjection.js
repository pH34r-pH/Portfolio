import * as THREE from 'three';

// A 2D box is enough for the crop. Retain the actual clipped vertices as
// well, since the unused corners of the box can lie behind the old eye.
export function windowFootprint(box,poly,vp) {
  const inverse=vp.clone().invert();
  box.points=poly.map(p=>{
    const world=p.clone().applyMatrix4(inverse);
    return new THREE.Vector3(world.x,world.y,world.z).divideScalar(world.w);
  });
  return box;
}

function sampleScale(plan,detail,width,height) {
  // The main governor already measures sustained pressure. Use its bands
  // rather than fighting it with an independent frame-rate controller.
  if(!plan.mobile)return detail>.85 ? 1 : detail>.6 ? .82 : .65;
  const floor=Math.min(1,672/Math.max(width,height));
  if(detail<.6)return floor;
  // Even a memory-constrained phone can promote the reflection after
  // sustained headroom. Bound its colour and depth targets to about 6 MiB.
  if(plan.constrained)return detail>.85 ? Math.min(1,Math.sqrt(524288/(width*height))) : floor;
  return detail>.85 ? 1 : Math.max(.72,floor);
}

function extent(length,limit,old) {
  // Grow at the first uncovered edge. Keep up to two spare blocks when
  // retiring pixels so that a slow pan doesn't churn GPU resources.
  const rounded=Math.min(limit,Math.max(1,Math.ceil(length/64)*64));
  if(old>=rounded && old<=limit && old-rounded<=128)return old;
  return rounded;
}

// Build an asymmetric projection onto a compact texture. A small guard
// band beyond the screen lets a camera turn reveal already shaded pixels.
export function mirrorCrop(box,width,height,plan,detail,old) {
  const scale=sampleScale(plan,detail,width,height);
  const w=width*scale,h=height*scale;
  const guard=Math.max(12,Math.ceil(.033*Math.min(w,h)));
  const spanX=(box.max.x-box.min.x)*w+2*guard;
  const spanY=(box.max.y-box.min.y)*h+2*guard;
  const requestedX=extent(spanX,width,old?.w),requestedY=extent(spanY,height,old?.h);
  // Count padding, retained spare blocks and overscan against the limit.
  const fit=plan.constrained ? Math.min(1,Math.sqrt(524288/(requestedX*requestedY))) : 1;
  const cols=Math.max(1,Math.floor(requestedX*fit)),rows=Math.max(1,Math.floor(requestedY*fit));
  const sx=w/Math.max(cols,spanX),sy=h/Math.max(rows,spanY);
  const x=(1-box.max.x-box.min.x)*sx;
  const y=(box.max.y+box.min.y-1)*sy;
  const matrix=new THREE.Matrix4().makeScale(sx,sy,1).setPosition(x,y,0);
  return {w:cols,h:rows,matrix,scale};
}

// Reuse is safe only if the old capture covers the new pane footprint,
// both at the glass and at the far wall. Their convex hull covers every
// ray between them. Large parallax or a cut gets a fresh exposure.
function sample(pixel,world,vp,w,h) {
  const q=pixel.set(world.x,world.y,world.z,1).applyMatrix4(vp);
  if(q.w<=.0001)return false;
  q.x=(.5+.5*q.x/q.w)*w;
  q.y=(.5-.5*q.y/q.w)*h;
  return q.x>=2 && q.x<=w-2 && q.y>=2 && q.y<=h-2;
}
export function coversPane(frame,box,eye) {
  const {vp,w,h,origin}=frame;
  if(eye.distanceToSquared(origin)>.05**2)return false;
  const near=new THREE.Vector4(),far=new THREE.Vector4(),world=new THREE.Vector3();
  for(const glass of box.points) {
    if(!sample(near,glass,vp,w,h))return false;
    if(eye.equals(origin))continue;
    const t=3.7/Math.max(.00001,eye.z-glass.z);
    world.subVectors(glass,eye).multiplyScalar(t).add(glass);
    if(!sample(far,world,vp,w,h))return false;
    if(Math.max(Math.abs(far.x-near.x),Math.abs(far.y-near.y))>10)return false;
  }
  return true;
}

export function captureSchedule(plan) {
  let previous=-Infinity,average=16.7;
  return now=>{
    const dt=now-previous;
    previous=now;
    if(dt>0 && dt<60)average+=.15*(dt-average);
    const hz=!plan.constrained && average<12 ? 60 : 30;
    return {hz,period:1000/hz};
  };
}
