export const glazingWGSL = /* wgsl */ `
// Reflection color stays in linear HDR. The alpha channel stores the distance
// behind the reflecting plane, used to separate the second glass return.
@fragment fn mirrorCapture(v:Varying,@builtin(front_facing) face:bool)->@location(0) vec4f {
  let depth=v.world.z-frame.eye.w;
  if(depth<0.){discard;}
  let m=v.id;
  let kind=materials[m].finish.w;
  // The negative determinant of the reflected eye reverses winding.
  let n=select(1.,-1.,face)*normalize(v.normal);
  if(kind>=3.) {
    let r=reflect(normalize(v.world-frame.eye.xyz),n);
    let reflectance=select(vec3f(.31),vec3f(.045),kind==4.);
    return vec4f(environment(v.world,r,.20)*reflectance,depth);
  }
  if(materials[m].flags.z>.5) {
    return vec4f(frame.pane.rgb*(.84+.11*v.world.y),depth);
  }
  let flags=u32(materials[m].p[0].x);
  var albedo=materials[m].base.rgb*v.color.rgb;
  if((flags&1u)!=0u) {
    let uv=mapped(v.uv,materials[m].p[1]);
    let pigment=textureSample(tex0,repeatSampler,uv);
    if(pigment.a<materials[m].flags.x){discard;}
    albedo*=pigment.rgb;
  }
  if((flags&131072u)!=0u) {albedo*=textureSample(tex6,clampSampler,v.uv).rgb*2.6;}
  if(kind==1.){return vec4f(albedo,depth);}
  crispShadow=true;
  let visible=visibility(v.world,n);
  let lamp=frame.lamp.xyz-v.world;
  let led=frame.ring.xyz-v.world;
  var light=bounceFill(bounceAt(v.world+.11*n),n);
  light+=frame.solar.rgb*(frame.sun.w*visible.x*.31831*saturate(dot(n,frame.sun.xyz)));
  light+=vec3f(1.,.46,.18)*(.31831*visible.y*frame.lamp.w*saturate(dot(n,normalize(lamp)))/max(.018,dot(lamp,lamp)));
  light+=vec3f(1.,.925,.85)*(.31831*visible.z*frame.ring.w*saturate(dot(n,normalize(led)))/max(.08,dot(led,led)));
  return vec4f(light*albedo+materials[m].emission.rgb*materials[m].emission.w,depth);
}

fn paneHash(p:vec2f)->f32 {
  let uv=fract(p*vec2f(123.34,456.21));
  let t=uv+dot(uv,uv+45.32);
  return fract(t.x*t.y);
}

// Small pinned beads, with the meniscus and footprint in pane metres.
fn paneBeads(p:vec2f,scale:f32,px:f32,film:f32,mass:f32)->vec3f {
  let grid=p*scale;
  let cell=floor(grid);
  let seed=paneHash(cell);
  let center=vec2f(paneHash(cell+31.4),paneHash(cell+12.5));
  let radius=(.043+.104*seed*seed)*(.56+.44*film)*(.63+.57*sqrt(mass));
  var q=(fract(grid)-(.20+.60*center))/radius;
  q.x+=.19*q.y*(2.*center.x-1.)+.047*sin(4.*q.y+6.28*seed);
  q.y*=.78+.36*center.y+.10*clamp(q.x,-1.,1.);
  let footprint=px*scale/radius;
  let aa=clamp(footprint*.59,.09,.94);
  let cover=1.-smoothstep(1.-aa,1.+aa,length(q));
  let attached=smoothstep(.77-.62*film,.94-.62*film,paneHash(cell-8.7));
  return vec3f(q,saturate(2.1/max(footprint,.001))*cover*attached);
}

// The descending head drains a wider track behind it. Trail fragments
// stay on the glass while the head breaks free and accelerates again.
fn paneRunoff(p:vec2f,px:f32,water:vec4f,wind:f32)->vec4f {
  let x=p.x*33.;
  let column=floor(x);
  let n=paneHash(vec2f(column,11.));
  // Continue the 20 Hz physical step smoothly between uploads.
  let advance=max(0.,water.a-.26)*.52*fract(frame.time.x*20.);
  let dy=(fract(p.y*33.)+1.-3.*water.b+advance)/33.;
  var dx=(fract(x)-.38-.24*n)/33.;
  dx+=.0016*sin(32.*p.y+column)+.00074*sin(73.*p.y+n);
  dx+=wind*.0007*sin(9.*p.y+column);
  let radius=.0035+.003*water.a;
  let q=vec2f(dx,dy*.68)/radius;
  let aa=clamp(px*.58/radius,.08,.92);
  let body=(1.-smoothstep(1.-aa,1.+aa,length(q)))*smoothstep(.08,.26,water.a);
  let trail=water.g*select(1.,smoothstep(0.,.012,dy),water.a>.0);
  let streak=trail*(1.-smoothstep(.04,.48,abs(q.x)));
  let beads=smoothstep(.03,.27,paneHash(vec2f(column,floor(p.y*126.))));
  let breakup=beads*(1.-smoothstep(.28,.5,abs(fract(p.y*126.)-.5)));
  let film=body+streak*(.26+.56*breakup);
  let clearPath=1.-smoothstep(.3,1.4,abs(q.x));
  return vec4f(q.x,select(q.y,0.,streak>.01),film,clearPath*trail);
}

fn paneWater(p:vec2f,px:f32,params:vec4f,wind:f32)->vec3f {
  let field=p+vec2f(.004,.003)*sin(18.*p.yx+6.*p);
  let water=textureLoad(tex1,vec2i(floor(field*33.))+vec2i(64,0),0);
  var drop=paneBeads(field,33.,px,params.x,water.r);
  drop.z*=smoothstep(.04,.36,water.r);
  let small=paneBeads(field+.24,68.,px,params.x,.42);
  if(small.z>drop.z){drop=small;}
  let run=paneRunoff(field,px,water,wind);
  drop.z*=1.-run.w;
  let normal=mix(drop.xy,run.xy,run.z/max(.001,run.z+drop.z));
  let unionCover=saturate(max(run.z,drop.z)+.52*min(run.z,drop.z));
  return vec3f(clamp(normal,vec2f(-1.),vec2f(1.)),unionCover*smoothstep(.02,.21,params.x));
}

// Offset only the transmitted light. The two reflections on the room
// side of the glass are independent of exterior water.
fn paneLens(uv:vec2f,n:vec2f,ray:vec3f,night:f32)->vec3f {
  let rim=smoothstep(.36,1.,dot(n,n));
  let bent=frame.vp*vec4f(ray-vec3f(n,0.)*(.020+.011*rim),0.);
  let coord=bent.xy/max(.001,bent.w)*vec2f(.5,-.5)+.5;
  let margin=min(coord,1.-coord);
  let sampleUV=mix(uv,coord,smoothstep(.0,.008,min(margin.x,margin.y)));
  let lens=textureSampleLevel(background,clampSampler,sampleUV,0.).rgb;
  let caustic=n-vec2f(.10,-.55)+.28*ray.xy;
  let sky=mix(1.,.18,saturate(night));
  let glow=exp(-dot(caustic,caustic)*17.)*1.23+max(0.,-n.y)*.16;
  return lens*(.83-.66*rim)+vec3f(.93,.98,1.)*(sky*glow);
}

fn mistAtSeal(p:vec2f,snow:f32,fog:f32)->f32 {
  let edge=min(p,1.-p);
  let jamb=min(edge.x,abs(abs(p.x-.5)-1.16/3.58));
  let grain=p*vec2f(223.,146.);
  let c=floor(grain);
  let f=smoothstep(vec2f(0.),vec2f(1.),fract(grain));
  let facets=mix(mix(paneHash(c),paneHash(c+vec2f(1.,0.)),f.x),
                 mix(paneHash(c+vec2f(0.,1.)),paneHash(c+1.),f.x),f.y);
  let width=.007*sin(155.*p.x+sin(41.*p.y)*2.)+.009*facets;
  let frost=1.-smoothstep(.001,.036+width,min(jamb,edge.y));
  let sill=1.-smoothstep(.0,.088+width,p.y);
  return ((frost*.37+sill*.28)*snow+smoothstep(.36,.87,fog)*(.10*frost+.11*sill))*(.69+facets*.53);
}

fn pane(v:Varying,m:u32)->vec4f {
  let params=materials[m].p[0];
  let air=materials[m].p[1];
  let vp=mat4x4f(materials[m].p[2],materials[m].p[3],materials[m].p[4],materials[m].p[5]);
  let ray=normalize(v.world-frame.eye.xyz);
  let cosine=clamp(-ray.z,.04,1.);
  let front=.036+.83*pow(1.-cosine,5.);
  let rear=.44*front*(1.-front);
  let pos=vp*vec4f(v.world,1.);
  let uv=pos.xy/pos.w*vec2f(.5,-.5)+.5;
  let room=textureSampleLevel(tex0,clampSampler,uv,0.);
  // Two passes through 6 mm float glass and a 10 mm air cavity.
  let depth=frame.eye.z-v.world.z;
  let path=.006/sqrt(1.52*1.52-dot(ray.xy,ray.xy))+.010/cosine;
  let offset=2.*path*ray.xy*depth/max(.001,depth+room.a);
  let secondary=pos+vp*vec4f(offset,0.,0.);
  let ghostUV=secondary.xy/max(.001,secondary.w)*vec2f(.5,-.5)+.5;
  let separation=length((ghostUV-uv)*vec2f(textureDimensions(tex0)));
  let ghost=textureSampleLevel(tex0,clampSampler,ghostUV,0.).rgb;
  let margin=min(ghostUV,1.-ghostUV)*vec2f(textureDimensions(tex0));
  let inside=smoothstep(0.,2.,min(margin.x,margin.y))*(1.-smoothstep(4.,7.,separation));
  var color=room.rgb*front+rear*vec3f(.91,.992,.968)*mix(room.rgb,ghost,inside);
  var alpha=1.-(1.-front-rear)*.986;
  let px=max(length(dpdx(v.world)),length(dpdy(v.world)));
  if(params.x>.02){
    let drop=paneWater(v.world.xy+ray.xy*path,px,params,air.x);
    if(drop.z>.005){
      let cover=(1.-alpha)*drop.z*.91;
      color+=cover*paneLens(v.position.xy/frame.size.xy,drop.xy,ray,params.w);
      alpha+=cover;
    }
  }
  if(params.z>.02 || air.y>.36) {
    let mist=(1.-alpha)*mistAtSeal(v.uv,params.z,air.y);
    color+=vec3f(.58,.73,.82)*mist*(1.-.77*saturate(params.w));
    alpha+=mist*.69;
  }
  // Native transparent passes use straight-alpha compositing.
  return vec4f(color/alpha,alpha);
}
`;
