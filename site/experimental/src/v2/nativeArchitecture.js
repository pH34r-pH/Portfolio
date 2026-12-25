// Large finishes of the room in WGSL. Match concrete.js, textileFinish.js
// and timber.js. Each works from the mean of its scan, so the grain keeps
// its contrast at the reflectance set by SCAN_GAIN in pbrTextures.js.
export const PILE=1<<18,CONCRETE=1<<19;

export const architectureWGSL = /* wgsl */ `
struct Finish { color:vec3f, rough:f32, normal:vec3f, polish:f32 }

fn cement_seed(id:vec2f)->vec3f {
  var p=fract(id.xyx*vec3f(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.xxy+p.yzz)*p.zyx);
}
fn cement_wash(p:vec2f)->f32 {
  let id=floor(p);
  let t=fract(p);
  let s=t*t*(3.-2.*t);
  return mix(mix(cement_seed(id).x,cement_seed(id+vec2f(1.,0.)).x,s.x),
    mix(cement_seed(id+vec2f(0.,1.)).x,cement_seed(id+1.).x,s.x),s.y);
}
// One sheet in metres: +z along the right wall, -x across the rear, -z on
// the left, then the ceiling.
fn cement_sheet(p:vec3f,n:vec3f)->vec2f {
  if(n.y<-.5){return vec2f(1.83+p.x,5.78+p.z);}
  if(n.x<-.5){return vec2f(1.83+p.z,p.y);}
  if(n.x>.5){return vec2f(9.15-p.z,p.y);}
  return vec2f(5.49-p.x,p.y);
}
// Slope and depth of trapped air. Fade each pit before it is a pixel wide.
fn cement_void(p:vec2f,pitch:f32,footprint:f32,density:f32,grain:vec2f)->vec3f {
  let cell=p/pitch;
  let seed=cement_seed(floor(cell));
  let radius=.026+.092*pow(fract(seed.z*47.),3.);
  var delta=fract(cell)-(.19+seed.xy*.62);
  delta+=radius*clamp(grain*2.35,vec2f(-.22),vec2f(.22));
  delta.x+=delta.y*(seed.x-.5)*.72;
  delta.y*=.92+.41*seed.y;
  let px=footprint/pitch;
  let r=length(delta);
  let edge=max(px*.65,radius*.24);
  let weight=(.53+.47*seed.y)*step(seed.z,density)*(1.-smoothstep(.42,1.95,px/radius));
  let pit=1.-smoothstep(radius-edge,radius+edge,r);
  let lip=max(0.,1.-abs(r-radius)/edge);
  return weight*vec3f(-delta*pit/radius,pit-.18*lip);
}
// Blend three rotated regions of the scan on a 32 cm lattice, so it never
// repeats, then restore the contrast lost in the blend.
fn concrete(p:vec3f,n:vec3f,dye:vec3f,rough:f32,scale:f32,honed:bool)->Finish {
  let metres=cement_sheet(p,n);
  let dx=dpdx(metres);
  let dy=dpdy(metres);
  let footprint=max(length(dx),length(dy));
  let grid=vec2f(metres.x-.57735027*metres.y,1.15470054*metres.y)/.32;
  let base=floor(grid);
  let f=fract(grid);
  let side=step(1.,f.x+f.y);
  let b=mix(f,1.-f,side);
  var weights=vec3f(1.-b.x-b.y,b);
  weights*=weights;
  weights/=dot(weights,vec3f(1.));
  let contrast=inverseSqrt(dot(weights,weights));
  var pigment=vec3f(0.);
  var slope=vec2f(0.);
  var matte=0.;
  for(var i=0;i<3;i++) {
    let corner=vec2f(f32(i==1),f32(i==2));
    let id=base+mix(corner,1.-corner,side);
    let seed=cement_seed(id);
    let origin=.32*vec2f(id.x+id.y*.5,id.y*.8660254);
    let a=seed.z*6.2831853;
    let rot=mat2x2f(cos(a),sin(a),-sin(a),cos(a));
    let uv=.28+seed.xy*.44+rot*(metres-origin)*.82;
    let du=rot*dx*.82;
    let dv=rot*dy*.82;
    pigment+=weights[i]*textureSampleGrad(tex0,repeatSampler,uv,du,dv).rgb;
    slope+=weights[i]*2.*((textureSampleGrad(tex1,repeatSampler,uv,du,dv).rg-138./255.)*rot);
    if(honed){matte+=weights[i]*textureSampleGrad(tex2,repeatSampler,uv,du,dv).g;}
  }
  let cure=cement_wash(metres*1.24+13.);
  let run=cement_wash(metres*vec2f(11.7,1.34)+7.);
  let pits=cement_void(metres,.023,footprint,.038+.19*cure,slope)+
    cement_void(metres+3.27,.082,footprint,.063,slope);
  // The scan's stains were exposed for a much darker wall. Halve them.
  let average=vec3f(.0142,.0159,.0176);
  pigment=average+.5*(pigment-average)*contrast;
  pigment*=(1.+.36*(cure-.5)+.12*(run-.5))*(1.-.62*pits.z);
  var paste=.22;
  if(honed){paste+=.78*(1.-smoothstep(.53,.91,.80+(matte-.80)*contrast));}
  paste*=1.-saturate(pits.z);
  let relief=scale*(slope*contrast+pits.xy*1.58);
  return Finish(dye*pigment,rough*clamp(1.02-.43*paste+.11*pits.z,.56,1.),
    mappedNormal(n,p,metres,vec3f(relief,1.)),mix(.48,.78,paste)*(1.-.51*saturate(pits.z)));
}

// Loop-pile wool in one black dye. The scan carries a woven check. Divide
// by its local average to keep the shading of the loops and lose the check.
// Crowns are smoother than the gaps. The route from the door is pressed flat.
fn loop_pile(p:vec3f,n0:vec3f,n:vec3f,uv:vec2f,dye:vec3f,weave:vec3f,rough:f32)->Finish {
  let observer=vec3f(.2126,.7152,.0722);
  let mean=textureSampleLevel(tex0,repeatSampler,uv,16.).rgb;
  let tone=dot(dye*mean,observer)*vec3f(.97,1.,1.09);
  // Average over about 5 mm, whatever size of scan the device loaded: wider
  // than a loop and narrower than a line of the check.
  let level=log2(f32(textureDimensions(tex0).x)/128.);
  let texel=log2(max(1e-6,128.*max(length(dpdx(uv)),length(dpdy(uv)))));
  let far=smoothstep(-1.6,.6,texel);
  let local=dot(textureSampleLevel(tex0,repeatSampler,uv,level).rgb,observer)/dot(mean,observer);
  let loops=mix(min(2.4,dot(weave,observer)/dot(mean,observer)/max(local,.25)),1.,far);
  let at=p.xz;
  let run=vec2f(1.65,.91);
  let path=at-vec2f(.17,.48);
  let offset=path-run*saturate(dot(path,run)/dot(run,run));
  let traffic=1.-smoothstep(.045,.36,length(offset));
  let lane=cement_wash(vec2f(at.x*3.1+at.y*.4,at.y*.7));
  let crown=saturate(.54+1.85*(.62-rough)-6.*(1.-dot(n,n0)));
  let color=tone*mix(1.,loops,.5)*mix(1.,local,.07)*(.94+.12*lane)*(1.+.08*traffic);
  return Finish(color,clamp(.7*rough+.285-.118*crown-.066*traffic,.5,.96),normalize(mix(n,n0,.9*far)),.42+.26*crown+.08*traffic);
}

// Oiled walnut. A wide sample of the same scan varies the stain from board
// to board. Open pores drink the oil, rubbed fibres hold a polish.
fn oiled_walnut(uv:vec2f,fibre:vec3f,dye:vec3f,rough:f32,scanned:f32,n:vec3f,polish:f32)->Finish {
  let weights=vec3f(.25,.65,.10);
  let at=uv*vec2f(.31,.094)+.19+vec2f(0.,sin(uv.x*4.8+3.*uv.y)*.0025);
  let figure=textureSample(tex0,repeatSampler,at).r;
  let board=dot(textureSampleBias(tex0,repeatSampler,uv,2.8).rgb,weights);
  let stain=clamp(.84+(figure-.24)*2.75+(fibre.r-.24)*1.24,.33,1.4);
  let ratio=dot(fibre,weights)/max(.035,board);
  let open=1.-smoothstep(.73,1.06,ratio);
  let oil=saturate(.56+(.57-scanned)*2.2+.2*smoothstep(1.,1.29,ratio)-.34*open);
  let tint=vec3f(1.1,.96,.81)*stain*mix(vec3f(1.),vec3f(.87,.83,.79),open);
  return Finish(dye*fibre*tint,clamp(.15+.78*rough+.1*(.5-oil),.255,.68),n,polish*mix(.72,1.02,oil));
}
`;
