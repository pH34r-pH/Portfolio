import { walnutWGSL } from './walnutGrain.js';
import { trayStockWGSL } from './incenseStock.js';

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
  // Sand grains are exposed where the cement paste is thin. Keep them
  // off the inside of the larger bugholes and below the trowelled film.
  let sand=mineralFacet(metres,.0023,footprint,cure,0.)*(1.-.65*paste)*(1.-saturate(pits.z));
  let relief=scale*(slope*contrast+pits.xy*1.58)+sand.xy;
  let width=rough*clamp(1.02-.43*paste+.11*pits.z-sand.w,.56,1.);
  let polish=mix(.48,.78,paste)*(1.-.51*saturate(pits.z))*(1.+sand.w);
  return Finish(dye*pigment*(1.+sand.z),width,mappedNormal(n,p,metres,vec3f(relief,1.)),polish);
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

${walnutWGSL}

// Match the underside shadow, rounded arris, nick and coffee ring on the
// 680 mm slab in kotatsu.js. The residue follows the grain on the top.
fn coffeeFinish(p:vec3f,uv:vec2f,wood:Finish)->Finish {
  let edgeDist=.34-max(abs(p.x),abs(p.z));
  let burnish=(1.-smoothstep(.001,.016,edgeDist))*smoothstep(.002,.016,p.y);
  let contact=smoothstep(-.018,-.005,p.y);
  let top=smoothstep(.012,.018,p.y);
  let spot=p.xz-vec2f(.166,-.153);
  let grain=textureSample(tex0,repeatSampler,uv*3.1).r;
  let rim=length(spot)-.04+.00024*sin(480.*spot.y)-grain*.002;
  let aa=max(.00024,fwidth(rim));
  let wet=.58+.26*sin(124.*spot.x+55.*spot.y)+.14*sin(367.*spot.y);
  let traced=1.-smoothstep(.00065,.0011+aa+.0022*wet,abs(rim));
  let haze=(1.-smoothstep(.001,.006+aa,abs(rim+.002)))*wet;
  let coffee=traced*(.16+.93*wet)*min(1.,.004/aa)+.18*haze+.16*(1.-smoothstep(-.004,.001,rim));
  let drip=min(length(spot+vec2f(.047,.037))-.003,length(spot+vec2f(.058,.041))-.00155);
  let mark=top*(coffee+.62*(1.-smoothstep(-aa,aa,drip)));
  let chip=length((p.xz-vec2f(-.108,-.337))*vec2f(.4,1.));
  let nick=(1.-smoothstep(.001,.005+aa,chip+grain*.004))*burnish;
  let blush=top*(1.-smoothstep(.0001,.0016+aa,abs(rim-.003)));
  let board=wood.color*(mix(.45,1.,contact)+burnish*vec3f(.10,.13,.17));
  let tone=board*mix(vec3f(1.),vec3f(.38,.19,.08),min(mark,1.));
  let stain=tone+vec3f(.046,.026,.008)*blush*wet+nick*vec3f(.14,.08,.04);
  let rough=clamp(wood.rough+.32*mark+.23*nick-.085*burnish,.235,.79);
  return Finish(stain,rough,wood.normal,wood.polish);
}

${trayStockWGSL}
// The same packed deposit map as incenseWear.js. Surface gradients have
// millimetre units so small changes in camera distance do not alter relief.
fn trayFinish(v:Varying,wood:Finish)->Finish {
  let wear=textureSample(tex6,clampSampler,.5+v.local.xz/vec2f(.32,.08));
  let face=normalize(v.normal);
  let localFace=normalize(transpose(materials[v.id].normal)*face);
  let cut=trayCut(v.local,abs(localFace.x));
  let stock=materials[v.id].base.rgb*v.color.rgb*vec3f(.274,.183,.107);
  let color=mix(wood.color,stock,.17+.83*cut.w)*cut.x;
  let rough=mix(wood.rough,.46,cut.w)+cut.y;
  let normal=normalize(mix(wood.normal,face,cut.w));
  let upperFace=smoothstep(.05,.52,localFace.y);
  let heat=upperFace*wear.r;
  let powder=upperFace*wear.g;
  let handling=smoothstep(-.32,.16,localFace.y)*wear.b;
  let score=upperFace*wear.a;
  let scorch=color*mix(vec3f(1.),vec3f(.22,.115,.08),heat);
  let tone=mix(scorch*(1.+.48*score-.09*handling),vec3f(.29,.268,.236),powder);
  let matte=max(heat*.75,max(score*.6,powder));
  let oil=mix(rough,max(.21,.55*rough),handling);
  let polish=mix(mix(wood.polish,1.075,handling),.35,matte);
  let dx=dpdx(v.world)*1000.;
  let dy=dpdy(v.world)*1000.;
  let u=cross(dy,normal);
  let t=cross(normal,dx);
  let area=dot(dx,u);
  let raised=cut.z+.09*powder-.12*score-.055*heat;
  let scrape=u*dpdx(raised)+t*dpdy(raised);
  let n=normalize(mix(normal,face,.47*handling)-sign(area)*scrape/max(.001,abs(area)));
  return Finish(tone,mix(oil,.92,matte),n,polish);
}

// Oiled walnut. A wide sample of the same scan varies the stain from board
// to board. Open pores drink the oil, rubbed fibres hold a polish.
fn oiled_walnut(v:Varying,uv:vec2f,fibre:vec3f,dye:vec3f,rough:f32,scanned:f32,n:vec3f,polish:f32)->Finish {
  let weights=vec3f(.25,.65,.10);
  let at=uv*vec2f(.31,.094)+.19+vec2f(0.,sin(uv.x*4.8+3.*uv.y)*.0025);
  let figure=textureSample(tex0,repeatSampler,at).r;
  let board=dot(textureSampleBias(tex0,repeatSampler,uv,2.8).rgb,weights);
  let stain=clamp(.84+(figure-.24)*2.75+(fibre.r-.24)*1.24,.33,1.4);
  let ratio=dot(fibre,weights)/max(.035,board);
  let open=1.-smoothstep(.73,1.06,ratio);
  let cuts=walnutDetail(uv,open);
  let oil=saturate(.56+(.57-scanned)*2.2+.2*smoothstep(1.,1.29,ratio)-.34*open-.34*cuts.x+.17*cuts.y);
  let tint=vec3f(1.1,.96,.81)*stain*mix(vec3f(1.),vec3f(.87,.83,.79),open);
  let tone=(1.-.43*cuts.x)*(1.+vec3f(.21,.15,.08)*cuts.y);
  let slope=mappedNormal(n,v.world,uv,vec3f(0.,.113*cuts.z,1.));
  let satin=clamp(.15+.78*rough+.1*(.5-oil)+.098*cuts.x-.024*cuts.y,.255,.68);
  let boardFinish=Finish(dye*fibre*tint*tone,satin,slope,polish*mix(.72,1.02,oil));
  let wear=materials[v.id].extra.x;
  if(wear<-.5){
    // A bead stands just 1–2 mm proud of a much wider front. Its rear
    // hemisphere terminates in walnut even with the drawer pulled out.
    let eye=normalize(frame.eye.xyz-v.world);
    let ray=reflect(-eye,slope);
    let forward=normalize(materials[v.id].normal[2]);
    let aperture=smoothstep(-.06,.32,dot(ray,forward));
    let groove=1.-smoothstep(.52,.96,dot(slope,forward));
    probeVisibility=mix(.018,1.-.55*groove,aperture);
    return Finish(boardFinish.color,max(satin,.38+.1*groove),slope,boardFinish.polish);
  }
  if(wear>1.5){return trayFinish(v,boardFinish);}
  if(wear>.5){return coffeeFinish(v.local,uv,boardFinish);}
  return boardFinish;
}
`;
