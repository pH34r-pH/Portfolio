import { officeWeights } from './officeWeights.js';

// Two four-wide vectors per feature, baked into the shader. No per-frame
// model uploads, storage buffers, or new GPU feature requirements.
function vector(row,offset) {
  const i=row*8+offset;
  return 'vec4f('+officeWeights.slice(i,i+4).map(v=>v.toFixed(7)).join(',')+')';
}
function layer(offset) {
  const rows=['a.x','a.y','a.z','a.w','b.x','b.y','b.z','b.w'];
  const hidden=rows.map((v,i)=>v+'*'+vector(i,offset)).join('+\n    ');
  return 'dot(max(vec4f(0.),'+hidden+'),'+vector(8,offset)+')';
}

export const officeResolve=/* wgsl */ `
fn predict(a:vec4f,b:vec4f)->f32 {
  return ${layer(0)} + ${layer(4)};
}

// Both the replayed surface and the main pass map output pixels back
// to the exact subpixel lattice that generated this exposure.
fn sourcePoint(p:vec2f)->vec2f {
  return p*camera.lattice.xy+camera.lattice.zw;
}
fn reconstruct(point:vec2f,pixel:vec2i,centre:vec3f)->vec3f {
  if(camera.flags.x==0.){return centre;}
  let size=vec2f(textureDimensions(now));
  let rgb=textureSampleLevel(now,linearSample,point/size,0.).rgb;
  if(camera.flags.y==0. || any(min(point,size-point)<vec2f(1.))){return rgb;}
  let delta=point-(vec2f(pixel)+.5);
  let step=select(vec2i(1),vec2i(-1),delta<vec2f(0.));
  let x=vec2i(step.x,0);
  let y=vec2i(0,step.y);
  let luma=vec3f(.2126,.7152,.0722);
  let c=dot(centre,luma);
  let a=textureLoad(now,pixel+x,0).rgb;
  let b=textureLoad(now,pixel-x,0).rgb;
  let d=textureLoad(now,pixel+y,0).rgb;
  let e=textureLoad(now,pixel-y,0).rgb;
  let corner=textureLoad(now,pixel+step,0).rgb;
  let neighbours=vec4f(dot(a,luma),dot(b,luma),dot(d,luma),dot(e,luma))-c;
  let diagonal=dot(corner,luma)-c;
  let mn=min(neighbours.xy,neighbours.zw);
  let mx=max(neighbours.xy,neighbours.zw);
  let lo=min(0.,min(diagonal,min(mn.x,mn.y)));
  let hi=max(0.,max(diagonal,max(mx.x,mx.y)));
  let span=max(.0001,max(-lo,hi));
  let detail=predict(neighbours/span,vec4f(diagonal/span,abs(delta),1.));
  let level=dot(rgb,luma);
  let corrected=clamp(level+clamp(detail,-.20,.20)*span,c+lo,c+hi);
  // Adjust the brightness of the existing pigment. Adding white here
  // washes out saturated ink and turns coloured glints into grey fringes.
  // Bound individual channels too, especially where two materials meet.
  let low=min(min(centre,corner),min(min(a,b),min(d,e)));
  let high=max(max(centre,corner),max(max(a,b),max(d,e)));
  return clamp(rgb*(corrected/max(level,1e-8)),low,high);
}
`;
