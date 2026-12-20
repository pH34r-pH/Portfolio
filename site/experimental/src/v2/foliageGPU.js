// Local phyllid coordinates are shared with the instanced WebGL batches.
// Keep the same bend for the colour and depth draws. The parent supplies
// the common Skin, noise and surface-gradient bump functions.
export const foliageWGSL = /* wgsl */ `
fn tuftFrame(c:vec3f,hue:f32) -> vec4f {
  let detailed=step(.001,c.b);
  let seed=fract(vec2f(17.13,5.73)*hue+vec2f(5.01,19.42)*c.g);
  let turn=detailed*(seed.x-.5)*.76;
  let spread=mix(.84,1.13,hue)*(1.+detailed*(seed.y-.5)*.46);
  let lift=1.+detailed*(seed.x-seed.y)*.28;
  return vec4f(normalize(vec2f(1.,turn)),spread,lift);
}

fn tuftPoint(p:vec3f,color:vec3f,hue:f32) -> vec3f {
  let f=tuftFrame(color,hue);
  let rotated=mat2x2f(f.xy,vec2f(-f.y,f.x))*p.xz*f.z;
  return vec3f(rotated.x+.12*p.y*p.y*(hue-.5),p.y*f.w,rotated.y);
}

fn tuftNormal(n:vec3f,color:vec3f,hue:f32) -> vec3f {
  let f=tuftFrame(color,hue);
  let side=mat2x2f(f.xy,vec2f(-f.y,f.x))*n.xz/f.z;
  return vec3f(side.x,n.y/f.w,side.y);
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
