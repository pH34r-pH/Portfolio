// The room, inspection and shadow passes share the same seeded skeleton.
// Match canopyLight.js and the visibility bake at each socket and tip,
// including the lower triangle-count folded outlines.
export const foliageFrameWGSL = /* wgsl */ `
struct Shoot { point:vec3f, normal:vec3f }
fn sprigFrame(origin:vec3f,n:vec3f,bladeT:f32,seed:f32) -> Shoot {
  let curl=sin(seed*131.7+origin.z*5.3+origin.x*2.1);
  let p=origin+vec3f(.01,.027,-.009)*curl*max(0.,bladeT);
  let z=clamp(p.z,0.,1.2);
  let arc=vec2f(sin(seed*62.8318),cos(seed*43.173));
  let bend=arc*vec2f(.14,.12);
  let offset=sin(seed*91.412+p.z*7.5+p.x*9.);
  let xy=p.xy+z*z*bend+vec2f(.011*z*offset,-.06*arc.x*abs(p.x));
  let twist=z*arc.y*.34;
  let turn=mat2x2f(cos(twist),sin(twist),-sin(twist),cos(twist));
  return Shoot(vec3f(turn*xy,p.z),vec3f(turn*n.xy,n.z-dot(n.xy,2.*z*bend)));
}

fn sprigPigment(c:vec3f,hue:f32)->vec3f {
  var leaf=mix(vec3f(.009,.032,.012),vec3f(.123,.243,.034),smoothstep(.14,1.,c.r));
  leaf*=mix(vec3f(.70,.79,1.),vec3f(1.22,1.12,.8),hue);
  leaf=mix(leaf,vec3f(.147,.213,.134),.39*(1.-smoothstep(.55,.83,c.g)));
  if(c.r>1.05){leaf=vec3f(.142,.056,.015);}
  return mix(leaf,vec3f(.096,.055,.024),c.b)*mix(.76,1.02,c.g);
}

fn tuftFrame(c:vec3f,hue:f32) -> vec4f {
  let detailed=step(.001,c.b);
  let seed=fract(vec2f(17.13,5.73)*hue+vec2f(5.01,19.42)*c.g);
  let turn=detailed*(seed.x-.5)*.76;
  let spread=mix(.84,1.13,hue)*(1.+detailed*(seed.y-.5)*.46);
  let lift=1.+detailed*(seed.x-seed.y)*.28;
  return vec4f(normalize(vec2f(1.,turn)),spread,lift);
}

fn mossFrame(p:vec3f,n:vec3f,color:vec3f,hue:f32) -> Shoot {
  let f=tuftFrame(color,hue);
  let turn=mat2x2f(f.xy,vec2f(-f.y,f.x));
  let rotated=turn*p.xz*f.z;
  let side=turn*n.xz/f.z;
  let point=vec3f(rotated.x+.12*p.y*p.y*(hue-.5),p.y*f.w,rotated.y);
  return Shoot(point,vec3f(side.x,n.y/f.w,side.y));
}

fn tuftPigment(c:vec3f,hue:f32,ao:f32) -> vec3f {
  let seed=fract(19.4*hue+7.1*c.g);
  let mature=step(.001,c.b)*(1.-smoothstep(.12,.79,c.b));
  let straw=mature*smoothstep(.52,.94,seed)*smoothstep(.46,.95,c.r);
  let base=mix(vec3f(.036,.025,.008),vec3f(.034,.078,.012),smoothstep(.03,.52,c.r));
  let tip=mix(vec3f(.062,.192,.039),vec3f(.295,.386,.052),hue);
  let fresh=mix(base,tip,smoothstep(.08,.97,c.r)*(.62+.38*seed));
  let worn=mix(fresh,vec3f(.211,.104,.022),straw);
  return worn*mix(.68,1.13,c.g)*clamp(ao,.16,1.)*mix(.35,1.,c.r);
}
`;

// The inspection shader supplies the Skin, noise and bump functions.
export const foliageWGSL = foliageFrameWGSL + /* wgsl */ `
// Width in the phyllid mesh pinches to zero at the socket and apex.
// Resolve the central costa first, followed by elongated cell fields.
fn phyllidSkin(p:vec3f,n:vec3f,uv:vec2f,base:vec3f,tip:vec2f) -> Skin {
  let s=uv.x/max(.025,uv.y);
  let span=abs(s);
  let t=tip.x;
  let px=fwidth(s);
  let resolved=smoothstep(.02,.23,uv.y)*(1.-smoothstep(.23,.55,px));
  let costa=(1.-smoothstep(.035,.125+px,span))*smoothstep(.08,.42,t);
  let rim=smoothstep(.77,.98,span);
  let st=vec2f(s,3.4*t-.21*span)+vec2f(tip.y*29.);
  let islands=noise(st*3.)-.5;
  let cells=(noise(st*13.)-.5)*(1.-smoothstep(.021,.13,px));
  let depth=(.53*costa+.11*rim+.24*cells+.18*islands)*resolved;
  let chlorophyll=base*(1.+resolved*(.46*islands+.48*cells+.21*rim));
  let color=chlorophyll+resolved*costa*vec3f(.092,.076,.018);
  let rough=clamp(.49+resolved*(.14*islands+.10*cells-.09*costa),.32,.71);
  let throughFlux=.10+resolved*(.12+.12*rim-.17*costa-.10*islands);
  return Skin(color,bump(n,p,depth*.000049),rough,clamp(throughFlux,.04,.38));
}

fn fernSkin(p:vec3f,n:vec3f,uv:vec2f,base:vec3f) -> Skin {
  let blade=step(.5,uv.x);
  let t=uv.x-1.;
  let s=abs(uv.y);
  let mottled=noise(p.xy*684.+vec2f(p.z*381.))-.5;
  let phase=(t-.078*s-.082*s*s)*5.6+.12*uv.y+.064*mottled;
  let fork=smoothstep(.27,.96,s);
  let branch=abs(abs(fract(phase)-.5)-.185*fork);
  let px=fwidth(phase)+.27*fwidth(s);
  let resolved=(1.-smoothstep(.24,.67,px))*blade;
  let veins=(1.-smoothstep(.005,.084+px*.33,branch))*(1.-.54*s);
  let costa=(1.-smoothstep(.012,.11-.067*t,s))*(1.-smoothstep(.76,.98,t));
  let rib=costa+.51*veins;
  let rim=smoothstep(.76,1.,s);
  let pores=(noise(p.xz*6750.+vec2f(p.y*3720.))-.5)*(1.-smoothstep(.021,.12,px));
  let tint=vec3f(.46,.28,.06)*rib+vec3f(.32*mottled+.37*pores-.12*rim);
  let relief=resolved*(rib+.17*pores+.29*mottled);
  let color=base*(vec3f(1.)+resolved*tint);
  let throughFlux=blade*(.17+.095*smoothstep(.06,.27,base.g)+.05*rim)*max(.21,1.-.71*resolved*rib);
  return Skin(color,bump(n,p,relief*.000034),.46+.08*rim+.08*rib+.15*mottled,throughFlux);
}

fn leafSkin(moss:bool,world:vec3f,n:vec3f,uv:vec2f,albedo:vec3f,extras:vec2f) -> Skin {
  if (moss) { return phyllidSkin(world,n,uv,albedo,extras); }
  return fernSkin(world,n,uv,albedo);
}
`;
