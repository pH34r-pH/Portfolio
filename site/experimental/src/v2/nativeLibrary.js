import { libraryContactWGSL } from './bookOcclusion.js';

export const LIBRARY = 1 << 21;

// The group faces -X. Transform light directions as well as the shading
// point into shelf coordinates. The board is 14 mm above each shelf centre.
export const libraryWGSL = libraryContactWGSL + /* wgsl */ `
fn libraryPoint(p:vec3f,fixture:vec4f)->vec4f {
  let row=floor((p.y-.05)/.4);
  return vec4f(p.z-fixture.y,p.y-.064-row*.4,fixture.x-p.x,row);
}
fn libraryHeight(row:f32)->f32 {return select(.372,.382,row>4.5);}

// Short shadow rays within the case resolve objects smaller than the
// footprint of the room's light maps. R bounds a horizontal step while
// GB allows a ray to pass above a stack or beneath a leaning volume.
fn bookRay(point:vec4f,ray:vec3f,endDistance:f32,spread:f32)->f32 {
  var travel=.0015;
  var lit=1.;
  for(var k=0;k<18;k++){
    if(travel>=endDistance || lit<.002){break;}
    let q=point.xyz+ray*travel;
    let cell=textureSampleLevel(tex6,clampSampler,libraryUV(q,point.w),0.);
    let outward=cell.x*.06375;
    let limits=cell.yz*.425;
    if(limits.y>.0001){
      let gap=max(outward,max(limits.x-q.y,q.y-limits.y));
      lit=min(lit,smoothstep(.0002,min(.012,.0016+travel*spread),gap));
    }
    travel+=max(.002,outward*.96);
  }
  return lit;
}

fn libraryPass(p:vec4f,worldRay:vec3f,spread:f32,wood:bool)->f32 {
  let ray=vec3f(worldRay.z,worldRay.y,-worldRay.x);
  if(ray.z<=.0001 || p.y<-.001 || p.y>libraryHeight(p.w)+.001){return 0.;}
  let t=(.15-p.z)/ray.z;
  let exitXY=p.xy+ray.xy*t;
  let edge=min(.524-abs(exitXY.x),min(exitXY.y,libraryHeight(p.w)-exitXY.y));
  let width=.0003+spread*t;
  let aperture=smoothstep(-width,width,edge);
  if(wood && aperture>.001 && (p.y<.005 || p.z<-.126 || abs(p.x)>.523)){
    return aperture*bookRay(p,ray,t,2.*spread);
  }
  return aperture;
}

fn libraryVisibility(world:vec3f,n:vec3f,vis:vec3f,fixture:vec4f)->vec4f {
  let p=libraryPoint(world,fixture);
  let margin=select(.001,.004,p.z<-.126);
  let head=libraryHeight(p.w)-p.y;
  if(p.w<0. || p.w>=6. || abs(p.x)>=.525 || p.z>=.1499 || min(head,p.y)<-margin){
    return vec4f(vis,1.);
  }
  var s=vis;
  let wood=fixture.z>.5;
  if(s.x>0. && dot(n,frame.sun.xyz)>0.){s.x*=libraryPass(p,frame.sun.xyz,.00465,wood);}
  if(s.y>0.){s.y*=libraryPass(p,normalize(frame.lamp.xyz-world),.024,wood);}
  if(s.z>0.){s.z*=libraryPass(p,normalize(frame.ring.xyz-world),.055,wood);}
  return vec4f(s,libraryAccess(p,wood,head));
}

fn libraryBook(world:vec3f,depth:f32,pigment:vec3f,color:vec3f,fixture:vec4f)->vec3f {
  let p=libraryPoint(world,fixture);
  let led=exp2(-9.*(.395-p.y)-23.*abs(p.z-.114));
  let foot=length(p.xz-vec2f(.265,.042));
  let vase=(1.-smoothstep(.033,.059,foot))*(1.-smoothstep(0.,.004,abs(world.y-.960)));
  let base=(.27+.73*smoothstep(0.,.027,p.y))*(.54+.46*exp2(.018*depth));
  let access=bookContact(p)*(1.-.84*vase);
  return (color+pigment*vec3f(.42,.31,.19)*led)*base*access;
}
`;
