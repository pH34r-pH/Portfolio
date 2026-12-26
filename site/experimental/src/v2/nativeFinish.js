import { instrumentWGSL } from './instrumentOptics.js';
import { glazingWGSL } from './nativeGlazing.js';
import { filmWGSL } from './nativeFilm.js';
import { cradleFootprint } from './instrumentLayout.js';
import { standContact } from './hotei.js';
import { rosewoodWGSL } from './rosewood.js';
import { stoneWGSL } from './nativeStone.js';
import { variantWGSL } from './nativeVariants.js';
import { linenWGSL } from './nativeLinen.js';
import { architectureWGSL, CONCRETE, PILE } from './nativeArchitecture.js';

export const finishWGSL = variantWGSL + rosewoodWGSL + stoneWGSL + instrumentWGSL + architectureWGSL + /* wgsl */ `
${standContact(true)}
${linenWGSL}
${filmWGSL}
fn footAccess(d:vec2f,extent:vec2f,axis:vec2f,reach:f32)->f32 {
  let p=vec2f(dot(d,axis),dot(d,vec2f(-axis.y,axis.x)));
  let r=length(max(abs(p)-extent,vec2f(0.)));
  let a=exp2(-r/reach);
  return 1.-a*(.43+.47*a*a*a*a);
}
fn worktopAccess(p:vec2f,dials:vec4f,pad:vec4f)->f32 {
  if(abs(p.x)<.18 || p.y>-.43){return 1.;}
  let origin=select(dials.zw,dials.xy,p.x>0.);
  let dial=footAccess(vec2f(abs(p.x),p.y)-origin,${cradleFootprint('vec2f')},.013);
  if(p.x<0.){
    let stack=footAccess(p-vec2f(-.65,-.878),vec2f(.095,.073),vec2f(.99639,-.0849),.012);
    let cup=1.-.88*exp2(-max(0.,length(p-vec2f(-.64,-.70))-.026)/.012);
    return dial*stack*cup;
  }
  return dial*standLight(p)*footAccess(p-pad.xy,vec2f(.0785,.105),pad.zw,.012);
}
fn mapped(uv:vec2f,t:vec4f)->vec2f {return uv*t.xy+t.zw;}
fn mappedNormal(n:vec3f,p:vec3f,uv:vec2f,tangent:vec3f)->vec3f{
  let a=cross(dpdy(p),n);
  let b=cross(n,dpdx(p));
  let t=a*dpdx(uv.x)+b*dpdy(uv.x);
  let u=a*dpdx(uv.y)+b*dpdy(uv.y);
  let scale=inverseSqrt(max(max(dot(t,t),dot(u,u)),1e-20));
  let signUV=select(-1.,1.,dot(a,dpdx(p))>=0.);
  return normalize(n*tangent.z+signUV*scale*(t*tangent.x+u*tangent.y));
}
fn normalAt(v:Varying,m:u32,n:vec3f,flags:u32)->vec3f{
  if((flags&2u)!=0u){
    let uv=mapped(v.uv,materials[m].p[2]);
    let sample=textureSample(tex1,repeatSampler,uv).xyz*2.-1.;
    return mappedNormal(n,v.world,uv,vec3f(sample.xy*materials[m].p[0].yz,max(sample.z,.25)));
  }
  if((flags&1024u)!=0u){
    let h=textureSample(tex5,repeatSampler,mapped(v.uv,materials[m].p[6])).r*materials[m].p[0].w;
    let scale=max(.00002,length(fwidth(v.world)));
    return mappedNormal(n,v.world,v.uv,vec3f(-dpdx(h)/scale,dpdy(h)/scale,1.));
  }
  return n;
}
fn printStock(v:Varying,atlas:vec4f)->vec4f {
  let pt=v.extra.xyz;
  let kind=v.extra.w;
  let side=.5*v.trim.x-abs(pt.x);
  let hinge=1.-smoothstep(.01,1.65,abs(10.+pt.z));
  let fine=1.-smoothstep(.2,1.15,length(fwidth(pt)));
  let weave=sin(pt.x*14.3)*sin(pt.y*12.2)*fine;
  if(kind<.5 || kind>4.5){
    let crease=1.-smoothstep(.12,.63,abs(side-1.18-.02*v.trim.x));
    let dye=atlas.rgb*(1.-.31*crease)*(.59+.41*smoothstep(.06,2.2,side));
    return vec4f(dye*(1.+.048*weave),saturate(2.*(1.-atlas.a)));
  }
  let leaves=1.+fine*(.052*sin(pt.x*13.44)+.049*sin(pt.x*3.2));
  return vec4f(vec3f(select(.91-.24*hinge,leaves,kind>1.5)),0.);
}
// One channel of the lathe map is a signed slope across the tool path.
// Normalize the V axis independently so long rails and short bezel lips
// respond identically despite their very different UV aspect ratios.
fn brushedNormal(v:Varying,n:vec3f,uv:vec2f,slope:f32)->vec3f {
  let a=cross(dpdy(v.world),n);
  let b=cross(n,dpdx(v.world));
  let across=a*dpdx(uv.y)+b*dpdy(uv.y);
  let axis=across*inverseSqrt(max(1e-18,dot(across,across)));
  return normalize(n+axis*sign(dot(a,dpdx(v.world)))*.035*(slope-.5));
}
fn solidFinish(v:Varying,m:u32,n0:vec3f)->vec4f {
  facing=dot(n0,normalize(frame.eye.xyz-v.world));
  let flags=finishFlags(materials[m].p[0].x);
  let uv=mapped(v.uv,materials[m].p[1]);
  var base=materials[m].base*v.color;
  var r=materials[m].finish.x;
  var metal=materials[m].finish.y;
  var polish=materials[m].p[7].y;
  var ao=1.;
  if((flags&131072u)!=0u){
    // Match printedDye in handkerchiefPrint.js. The print spans the whole
    // sheet once, before the repeating hemp weave and wetness are applied.
    let slub=sin(v.uv.yx*356.+sin(v.uv.yx*57.)*3.);
    let pigment=textureSample(tex6,clampSampler,v.uv+.00048*slub).rgb;
    base=vec4f(mix(pigment*2.6,base.rgb,.017),base.a);
  }
  if((flags&${CONCRETE}u)!=0u) {
    let panel=concrete(v.world,n0,base.rgb,r,materials[m].p[0].y,(flags&4u)!=0u);
    return vec4f(lightSurface(v.world,panel.normal,panel.color,panel.rough,0.,1.,visibility(v.world,n0),panel.polish,false),1.);
  }
  var fibre=vec3f(1.);
  if((flags&1u)!=0u) {
    var sample=textureSample(tex0,repeatSampler,uv);
    if((flags&256u)!=0u){sample=textureSample(tex0,clampSampler,uv);}
    if((flags&128u)!=0u) {
      let book=printStock(v,sample);
      base*=vec4f(book.rgb,1.);
      metal=book.a*.85;
      r=mix(fract(v.trim.z),.25,book.a);
    }else{
      fibre=sample.rgb;
      base*=sample;
    }
  }
  if(cutoutFeature() && base.a<materials[m].flags.x){discard;}
  if(unlitFeature(materials[m].finish.w)){return base;}
  var n=normalAt(v,m,n0,flags);
  if(stoneFeature(materials[m].extra.y)){return stone_finish(v,materials[m].extra.y,n,base.rgb,uv);}
  if(rosewoodFeature(materials[m].extra.z)){
    let timber=rosewood(v.local);
    ao=base.r;
    base*=vec4f(timber.rgb,1.);
    r=timber.w;
    polish=.79+.29*ao;
  }
  if((flags&4u)!=0u){
    let metalUV=mapped(v.uv,materials[m].p[3]);
    let finish=textureSample(tex2,repeatSampler,metalUV);
    r*=finish.g;
    if((flags&8192u)!=0u){
      let patina=finish.r*materials[m].extra.x;
      base*=vec4f(mix(vec3f(1.),vec3f(.43,.24,.16),patina),1.);
      metal-=.37*patina;
      r+=.15*patina*smoothstep(.18,.31,r);
      n=brushedNormal(v,n,metalUV,finish.b);
    }
  }
  if((flags&8u)!=0u){ao=mix(1.,textureSample(tex3,repeatSampler,mapped(v.uv,materials[m].p[4])).r,materials[m].p[7].x);}
  if(slabFeature(materials[m].extra.w)){
    let wear=textureSample(tex6,clampSampler,uv*vec2f(1.,2.)-vec2f(0.,.5)).r-128./255.;
    let average=textureSampleBias(tex0,repeatSampler,uv,3.7).g;
    let flats=smoothstep(.53,1.59,base.g/max(.007,materials[m].base.g*average));
    let hone=saturate(.51+(.95-r/.41)*3.4+.29*(flats-.5)-wear);
    r=clamp(r+.105*(.5-hone)+wear*.31,.225,.57);
    base=vec4f(mix(base.rgb,materials[m].base.rgb*vec3f(.020,.023,.027),.28)*(1.+min(0.,wear)*.26),base.a);
    polish=mix(.725,1.025,hone);
    if(v.world.y>.416){ao*=worktopAccess(v.world.xz,materials[m].p[5],materials[m].p[6]);}
  }
  let dye=materials[m].base.rgb*v.color.rgb;
  if((flags&64u)!=0u){
    let scanned=select(.57,r/max(.01,materials[m].finish.x),(flags&4u)!=0u);
    let oiled=oiled_walnut(uv,fibre,dye,r,scanned,n,polish);
    base=vec4f(oiled.color,base.a);
    r=oiled.rough;
    polish=oiled.polish;
  }
  if((flags&${PILE}u)!=0u){
    let wool=loop_pile(v.world,n0,n,uv,dye,fibre,r);
    base=vec4f(wool.color,1.);
    r=wool.rough;
    polish=wool.polish;
  }
  var fuzz=vec3f(0.);
  var transmitted=vec3f(0.);
  if((flags&2048u)!=0u){
    let cloth=linenSurface(v,n0,n,base.rgb,r,(flags&131072u)!=0u);
    base=vec4f(cloth.pigment,base.a);
    n=cloth.normal;
    r=cloth.width;
    polish*=cloth.polish;
    ao*=cloth.access;
    fuzz=cloth.fuzz;
    transmitted=cloth.pigment*cloth.transmission;
  }
  let spread=dot(fwidth(n),fwidth(n));
  r=clamp(sqrt(r*r+min(.13,.07*spread)),.105,1.);
  r=mix(r,max(.14,materials[m].p[7].z),.29*materials[m].finish.z);
  polish+=.44*materials[m].finish.z;
  var emission=materials[m].emission.rgb*materials[m].emission.w;
  if((flags&16u)!=0u){emission*=textureSample(tex4,repeatSampler,mapped(v.uv,materials[m].p[5])).rgb;}
  // Needles and moss are finer than any penumbra they receive.
  crispShadow=(flags&512u)!=0u;
  let s=visibility(v.world,n0);
  if((flags&16384u)!=0u){return dialGlass(v,n,s);}
  if((flags&65536u)!=0u){
    ao*=faceAccess(v.uv,materials[m].p[2],materials[m].p[3]);
    // Reach past the red cradle, which fills the nearest cells. By day the
    // window backlights both dials. Return some light, as a card would.
    bounceReach=.2;
    base*=vec4f(vec3f(1.+1.3*frame.time.z),1.);
  }
  var c=lightSurface(v.world,n,base.rgb,r,metal,ao,s,polish,(flags&32768u)!=0u);
  if((flags&2048u)!=0u){c+=linenScatter(v.world,n,n0,s,fuzz,transmitted);}
  if((flags&128u)!=0u){
    let shelfY=fract((v.world.y-.059)*2.5)*.4;
    let led=exp2(-9.*(.4-shelfY)-23.*abs(v.world.x-1.546));
    let contact=(.27+.73*smoothstep(.004,.032,shelfY))*(.54+.46*exp2(.018*v.extra.z));
    c=(c+base.rgb*vec3f(.42,.31,.19)*led)*contact;
  }
  if((flags&512u)!=0u){
    let through=saturate(dot(-n,frame.sun.xyz))*s.x*frame.sun.w;
    c+=base.rgb*vec3f(.126,.153,.061)*through;
  }
  let transparency=base.a*(1.-.83*materials[m].p[7].w);
  return vec4f(c+emission,transparency);
}
${glazingWGSL}
fn overlay(v:Varying,m:u32,kind:i32)->vec4f{
  if(kind==7){return pane(v,m);}
  if(kind==12){return graniteFilm(v.world);}
  if(kind==13){
    let h=v.local.y*.5+.5;
    let depth=abs(dot(normalize(v.normal),normalize(frame.eye.xyz-v.world)));
    let mantle=smoothstep(.04,.26,h+.24*(1.-depth))*(1.-smoothstep(.36,1.,h));
    let cone=smoothstep(.08,.4,h+.46*(1.-depth));
    let c=mix(vec3f(.17,.33,1.7),vec3f(3.8,.62,.035),smoothstep(.06,.24,h));
    let alpha=smoothstep(.01,.42,depth)*(.2+.78*cone)*(1.-smoothstep(.68,1.,h));
    return vec4f(c+vec3f(10.,4.7,.95)*mantle*cone,smoothstep(.02,.35,materials[m].p[0].x)*alpha);
  }
  if(kind==14){return vec4f(.008,.006,.004,textureSample(tex0,clampSampler,v.uv).r);}
  return parcel(v,m,kind);
}

@fragment fn ordinary(v:Varying,@builtin(front_facing) face:bool)->@location(0) vec4f{
  let m=v.id;
  // Variants are opaque and leave hidden faces to the rasterizer.
  if(behindPane(v.world)){discard;}
  let front=face!=REFLECTED;
  if(VARIANT==GENERIC){
    let kind=i32(materials[m].finish.w);
    if(kind>1){return overlay(v,m,kind);}
    let side=materials[m].flags.y;
    if((side==0. && !front) || (side==1. && front)){discard;}
  }
  let result=solidFinish(v,m,select(-1.,1.,front)*normalize(v.normal));
  // Reserve opaque alpha for static geometry in the temporal pass.
  // Keep real opacity on blended surfaces, which mask history in hardware.
  let moves=(finishFlags(materials[m].p[0].x)&(512u|2048u))!=0u || stoneFeature(materials[m].extra.y);
  if(moves && materials[m].flags.z==0. && materials[m].p[7].w==0.){return vec4f(result.rgb,0.);}
  return result;
}
@fragment fn crystalline(v:Varying,@builtin(front_facing) face:bool)->@location(0) vec4f{
  if(face==REFLECTED || behindPane(v.world)){discard;}
  let m=v.id;
  if(materials[m].finish.w==4.){
    let crest=optics_crest(v,m);
    return ferro(v,m,crest,visibility(v.world,crest));
  }
  let n=normalize(v.normal);
  return gem(v,m,n,visibility(v.world,n));
}
// Depth pre-pass. The colour target is masked off.
@fragment fn nothing() {}
@fragment fn liquid(v:Varying)->@location(0) vec4f{
  if(behindPane(v.world)){discard;}
  let m=v.id;
  let n=normalize(v.normal);
  return water(v,m,n,visibility(v.world,n));
}
@fragment fn exterior(v:Varying)->@location(0) vec4f{
  return district(v,v.id);
}
`;
