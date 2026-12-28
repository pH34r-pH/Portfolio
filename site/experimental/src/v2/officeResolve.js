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

fn luminanceAt(pixel:vec2i)->f32 {
  return dot(textureLoad(now,pixel,0).rgb,vec3f(.2126,.7152,.0722));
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
  let neighbours=vec4f(luminanceAt(pixel+x),luminanceAt(pixel-x),
                       luminanceAt(pixel+y),luminanceAt(pixel-y))-c;
  let diagonal=luminanceAt(pixel+step)-c;
  let mn=min(neighbours.xy,neighbours.zw);
  let mx=max(neighbours.xy,neighbours.zw);
  let lo=min(0.,min(diagonal,min(mn.x,mn.y)));
  let hi=max(0.,max(diagonal,max(mx.x,mx.y)));
  let span=max(.0001,max(-lo,hi));
  let detail=predict(neighbours/span,vec4f(diagonal/span,abs(delta),1.));
  let level=dot(rgb,luma);
  let corrected=clamp(level+clamp(detail,-.20,.20)*span,c+lo,c+hi);
  // An achromatic residual keeps hue differences intact and cannot add
  // detail to an empty patch. Avoid negative HDR values in saturated ink.
  return max(vec3f(0.),rgb+(corrected-level));
}
`;
