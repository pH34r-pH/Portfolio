import { SIDE } from './handkerchiefDynamics.js';

// Match the material-space dimensions in handkerchiefSurface and textileFinish.
// Keep derivatives in the fragment pass. A specular thread should soften as
// it recedes instead of disappearing at a fixed distance from the camera.
export const linenWGSL=/* wgsl */ `
struct Linen {
  pigment:vec3f, normal:vec3f, width:f32, polish:f32, access:f32,
  fuzz:vec3f, transmission:f32,
}
struct Yarn {
  slope:vec2f, dye:f32, sheen:f32, alignment:f32,
}
// Material coordinates in metres. Weave and twist stay attached to a
// particular pick as a fold rolls across it, or a cushion turns.
fn spunYarn(v:Varying,point:vec2f)->Yarn {
  let uv=v.uv;
  let yarn=point*vec2f(710.,740.);
  let span=fwidth(yarn);
  let resolved=vec2f(1.)-smoothstep(vec2f(.17),vec2f(.47),span);
  let bundle=sin(yarn*1.12+sin(yarn.yx*.089));
  let streak=bundle*(vec2f(1.)-smoothstep(vec2f(.7),vec2f(2.75),span));
  let crown=cos(yarn*3.141593+bundle*.235);
  let over=crown.x*crown.y*min(resolved.x,resolved.y);
  let exposed=vec2f(1.+over,1.-over);
  let ridge=resolved*sin(yarn*6.283185+bundle*.47)*exposed;
  // Three finer plies follow each bundle. The twist couples both axes,
  // so include the transverse footprint when filtering at a grazing angle.
  let plySpan=3.3*span+.42*span.yx;
  let visible=vec2f(1.)-smoothstep(vec2f(.17),vec2f(.47),plySpan);
  var strands=vec2f(0.);
  if(any(visible>vec2f(.001))){
    strands=visible*exposed*sin(yarn*18.84956+yarn.yx*vec2f(2.3,-2.3)+1.48*bundle);
  }
  let lint=dot(strands,vec2f(.025,.022));
  let tint=dot(streak,vec2f(.036,.023))+lint+.105*over*(crown.x*crown.x-crown.y*crown.y);
  // Tangent to the woven warp, independent of how the folded triangle
  // happens to be oriented on screen.
  let warp=dpdx(v.world)*dpdy(uv.y)-dpdy(v.world)*dpdx(uv.y);
  let axis=warp*inverseSqrt(max(1e-22,dot(warp,warp)));
  let along=dot(normalize(frame.eye.xyz-v.world),axis);
  return Yarn(.135*ridge+.044*strands,tint,dot(streak,vec2f(.15))+3.*lint,.89+.31*along*along);
}
fn linenStripe(x:f32,width:f32,aa:f32)->f32 {
  let inside=min(x+aa,width)-max(x-aa,-width);
  return saturate(inside/(2.*aa));
}
fn linenSurface(v:Varying,face:vec3f,n:vec3f,dye:vec3f,rough:f32,printed:bool)->Linen {
  let uv=v.uv;
  let hem=min(uv,vec2f(1.)-uv);
  let edge=min(hem.x,hem.y);
  let ticks=select(uv.x,uv.y,hem.x<hem.y);
  let aa=max(.0002,.55*fwidth(edge));
  let detail=1.-smoothstep(.007,.026,aa);
  let line=edge-.015+.00048*sin(ticks*76.);
  let stitch=linenStripe(line,.00155,aa);
  let turn=linenStripe(edge,.009,aa);
  let thread=detail*stitch*mix(.62,smoothstep(.12,.35,abs(fract(ticks*126.)-.5)),
    1.-smoothstep(.003,.007,fwidth(ticks)));
  let band=max(linenStripe(edge-.043,.0045,aa),linenStripe(edge-.058,.0017,aa));
  let border=mix(vec3f(1.),vec3f(.15,.26,.43),select(band*detail,0.,printed));
  var pigment=dye*border*(1.-detail*(.29*stitch+.19*turn))+thread*vec3f(.18,.15,.095);
  let slub=sin(212.*uv.x+8.*uv.y)*sin(183.*uv.y);
  let damp=smoothstep(.014,.63,v.extra.x*(1.+.24*slub*detail));
  let loft=1.-.81*damp;

  // A different hemisphere is enclosed on each side of a fold. The
  // opposite one limits the light that can pass through the fabric.
  let front=dot(v.normal,face)>0.;
  let cover=vec2f(1.)-exp2(-1.72*select(v.extra.wz,v.extra.zw,front));
  let bend=v.extra.y*select(-1.,1.,front);
  let metal=materials[v.id].finish.y;
  pigment*=clamp(1.-.68*bend,.53,1.08)*(1.-.35*cover.x)*(1.-(.48-.38*metal)*damp);

  let yarn=spunYarn(v,uv*${SIDE});
  pigment*=1.+loft*yarn.dye;

  let inward=select(vec2f(0.,1.),vec2f(1.,0.),hem.x<hem.y)*sign(vec2f(.5)-uv);
  let seam=clamp(line*510.,-1.,1.)*linenStripe(line,.0028,aa);
  let buckle=sin(285.*ticks+2.*sin(ticks*33.))*linenStripe(edge-.021,.015,aa);
  let relief=(-.15*turn+.27*seam+.072*buckle)*(1.-smoothstep(.002,.009,aa));
  let normal=mappedNormal(n,v.world,uv,vec3f(loft*yarn.slope+inward*relief,1.));

  let width=materials[v.id].finish.x;
  let fibre=clamp((.72-rough/max(.01,width))*2.6+yarn.sheen,-.65,.65);
  let film=smoothstep(.55,.98,damp-.115*fibre);
  let dry=mix(width,rough,.58)-.075*thread;
  let gloss=mix(dry*(1.-.19*damp),.245-.047*fibre,film);
  let specular=(1.-.71*cover.x)*mix(.46+.32*(1.-smoothstep(.45,.82,width))+.19*fibre,.55,film);

  let nap=loft*yarn.alignment*(1.+.34*fibre+.31*thread);
  let sheen=materials[v.id].p[5];
  let fuzz=sheen.rgb*(sheen.w*nap*(1.-.71*cover.x));
  let thin=(1.-metal)*smoothstep(.002,.025,edge)*(1.-.84*cover.y)*(1.-.63*cover.x);
  return Linen(pigment,normal,gloss,specular,1.-.58*cover.x,fuzz,.094*thin);
}

// Cloth's broad grazing return, weighted by the projected yarn area.
// The back side receives only light unblocked by the other folds.
fn linenLight(n:vec3f,eye:vec3f,source:vec3f,vis:vec2f)->vec2f {
  let nl=dot(n,source);
  let nv=saturate(dot(n,eye));
  let h=source+eye;
  let nh=dot(n,h)*inverseSqrt(max(dot(h,h),1e-8));
  let sine2=max(0.,1.-nh*nh);
  let distribution=.568*pow(sine2,.78125);
  let front=saturate(nl);
  let lobe=distribution*front/max(.01,4.*(front+nv-front*nv));
  return vis*vec2f(lobe,saturate(-nl));
}
fn linenScatter(p:vec3f,n:vec3f,face:vec3f,lit:vec3f,fuzz:vec3f,through:vec3f)->vec3f {
  let eye=normalize(frame.eye.xyz-p);
  let task=frame.lamp.xyz-p;
  let led=frame.ring.xyz-p;
  let light=frame.solar.rgb*frame.sun.w;
  let lamp=vec3f(1.,.46,.18)*(frame.lamp.w/max(.018,dot(task,task)));
  let ring=vec3f(1.,.925,.85)*(frame.ring.w/max(.08,dot(led,led)));
  // Bias towards the rear when looking for transmitted light. This
  // avoids self-shadowing a single sheet while still blocking a stack.
  var rear=vec3f(0.);
  // A padded seat has no back lighting. Avoid three extra shadow reads.
  if(any(through>vec3f(0.))){
    crispShadow=true;
    rear=visibility(p,-face);
  }
  let sun=linenLight(n,eye,frame.sun.xyz,vec2f(lit.x,rear.x));
  let bulb=linenLight(n,eye,normalize(task),vec2f(lit.y,rear.y));
  let studio=linenLight(n,eye,normalize(led),vec2f(lit.z,rear.z));
  return fuzz*(light*sun.x+lamp*bulb.x+ring*studio.x)
    +through*(light*sun.y+lamp*bulb.y+ring*studio.y);
}
`;
