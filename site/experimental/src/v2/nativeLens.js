import { distantPupil } from './cameraOptics.js';

// Each bilinear sample covers a block of adjacent sensor pixels. At the
// largest aperture, group the five positions on either axis into the
// centre, +/-1.5 and +/-3.25. Taper the outer blocks to round the disk.
// Rotate each quartet so every kernel, including the small one, centres
// a single bright point without producing a ring of separate pinpricks.
const blocks=[[1.5,0,2],[1.5,1.5,4],[3.25,0,1.2],[3.18,1.43,1.85],[1.43,3.18,1.85]];
const points=blocks.flatMap(([x,y,w])=>[[x,y],[-y,x],[-x,-y],[y,-x]].map(([a,b])=>
  'vec4f('+[a/3.8,b/3.8,Math.hypot(a,b)/3.8,w].map(v=>v.toFixed(6)).join(',')+')'));

export const lensWGSL=/* wgsl */ `
const pupil=array<vec4f,20>(${points.join(',\n')});

${distantPupil
  .replace('float subjectPupil(float z,float lens)', 'fn subjectPupil(z:f32,lens:f32)->f32')
  .replace('float background =', 'let background =')}
fn blurRadius(z:f32)->f32 {
  let error=max(0.,abs(1./max(.2,z)-f.focus.x)-.095);
  return f.focus.y*min(3.8,error*subjectPupil(z,f.focus.z)*min(10.,.012*f.output.y));
}

// A point on the focal plane can still see a nearby out-of-focus object
// through part of the pupil. Only search if a nearer point could reach us.
fn pupilReach(p:vec2f,z:f32,radius:f32)->f32 {
  let limit=blurRadius(.2);
  if(limit<=max(.75,radius)){return radius;}
  let x=vec2f(.72*limit,0.);
  let near=min(min(metres(p-x),metres(p+x)),min(metres(p-x.yx),metres(p+x.yx)));
  return max(radius,blurRadius(min(z,near)));
}

// Integrate in scene light. Distant colour is visible through the clear
// fraction of a blurred silhouette. A nearer tap covers only as much of
// that fraction as its own circle of confusion permits. Normalising all
// the taps together would give a distant blur control of a focused edge.
fn defocus(rgb:vec3f,p:vec2f,z:f32,radius:f32)->vec4f {
  let reach=pupilReach(p,z,radius);
  if(reach<=.44){return vec4f(rgb,0.);}
  let wide=select(smoothstep(1.45,2.65,reach),0.,f.focal.w>.5);
  let taps=select(8,20,wide>0.);
  var total=1.;
  var field=vec4f(rgb,1.);
  var front=vec4f(0.);
  for(var i=0;i<taps;i++){
    let block=pupil[i];
    let weight=mix(select(0.,1.,i<8),block.w,wide);
    let scale=reach*select(1.,mix(1.40,1.,wide),i<8);
    let at=p+block.xy*scale;
    let d=metres(at);
    let near=smoothstep(.035,.14,(z-d)/max(.3,d));
    let distance=block.z*scale;
    let lightAt=vec4f(read(at),1.)*weight;
    total+=weight;
    let other=blurRadius(d);
    let spill=near*smoothstep(.44,1.2,other);
    // If the two disks differ in size, trace this pupil ray back to the
    // nearer plane. Simply dropping the outer taps would underweight the
    // smaller disk and cut a hard line through a gradual focus pull.
    if(spill>0. && other<reach-.04){
      let hit=p+(at-p)*(other/reach);
      let frontZ=metres(hit);
      let visible=smoothstep(.035,.14,(z-frontZ)/max(.3,frontZ));
      front+=vec4f(read(hit),1.)*(weight*spill*visible);
    }else{
      front+=lightAt*spill;
    }
    let inside=smoothstep(distance-.45,min(distance+.45,reach),radius);
    field+=lightAt*((1.-near)*inside);
  }
  let blur=smoothstep(.44,1.2,radius);
  let behind=mix(rgb,field.rgb/field.a,blur);
  let color=behind+(front.rgb-behind*front.a)/total;
  return vec4f(color,max(blur,saturate(front.a)));
}
`;
