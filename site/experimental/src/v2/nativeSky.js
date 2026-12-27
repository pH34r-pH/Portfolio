import { facades, architecture } from './nativeFacades.js';
import { CITY } from './cityProjection.js';
import { airSpread } from './shinjukuAir.js';
import { sourceBalance } from './sourceBalance.js';

// These are live references from createSkyline. Repack on updates so that
// weather, cloud advection and the room lights share one clock and meter.
export function districtMaterial(material) {
  const u = material.uniforms;
  const day = u.uDay.value, dusk = u.uTwilight.value, cover = u.uCover.value;
  const c = Math.min(1, Math.max(0, (cover - .16) / .82));
  const gain = sourceBalance(day, dusk, c * c * (3 - 2 * c)).exterior;
  const sun = u.uSunDir.value, strike = u.uStrike.value;
  return {
    textures: [u.uPlateDay.value, u.uPlateNight.value, u.uClouds.value,
      u.uGround.value, u.uHeights.value, u.uCanopy.value],
    params: [
      day, dusk, cover, u.uFog.value,
      u.uRain.value, u.uSnow.value, u.uWet.value, u.uExtinction.value,
      u.uTime.value, u.uWindTravel.value, u.uHour.value, gain,
      sun.x, sun.y, sun.z, u.uFlash.value,
      strike.x, strike.y, strike.z, u.uDistantRain.value,
      u.uFront.value, Number(u.uWindowProbe.value), 0, 0,
    ],
  };
}

const heading = CITY.azimuth * Math.PI / 180;
const atmosphere = /* wgsl */ `
${airSpread
  .replace('float airAngle(float metresAway,float extinctionRate)', 'fn airAngle(metresAway:f32,extinctionRate:f32)->f32')
  .replace('float pathLength =','let pathLength =')}
const sky_size = vec2f(${CITY.width}, ${CITY.height});
const sky_origin = vec3f(0, ${CITY.eye}, ${CITY.pane});
const sky_luma = vec3f(.2126,.7152,.0722);
const sky_turn = mat2x2f(2.3,1.48,-1.48,2.3);

struct SkyWeather {
  day:f32, dusk:f32, cover:f32, fog:f32,
  rain:f32, snow:f32, wet:f32, extinction:f32,
  time:f32, drift:vec2f, hour:f32, gain:f32,
  sun:vec3f, flash:f32, strike:vec3f, distantRain:f32, front:f32,
}

fn sky_weather(m:u32) -> SkyWeather {
  let a=materials[m].p[0]; let b=materials[m].p[1]; let c=materials[m].p[2];
  return SkyWeather(a.x,a.y,a.z,a.w,b.x,b.y,b.z,b.w,c.x,
    vec2f(1.75*c.y-1.7*c.x,.4*c.y),c.z,c.w,materials[m].p[3].xyz,materials[m].p[3].w,materials[m].p[4].xyz,materials[m].p[4].w,materials[m].p[5].x);
}

fn sky_noise(p:vec2f) -> f32 {
  let q=floor(p)+smoothstep(vec2f(0),vec2f(1),fract(p));
  return textureSampleLevel(tex2,repeatSampler,(q+vec2f(.5))/128.,0.).r;
}

fn sky_deck(at:vec2f) -> f32 {
  let p=at+vec2f(14,2);
  return .69*sky_noise(p)+.31*sky_noise(sky_turn*p);
}

fn sky_sun(p:vec3f,w:SkyWeather) -> f32 {
  let t=max(0.,800.-340.*w.cover-p.y)/max(.065,w.sun.y);
  let shade=smoothstep(.628,.878,sky_deck((p.xz+w.sun.xz*t-w.drift)*.0052)+.48*w.cover);
  return (1.-smoothstep(.16,.98,w.cover))*(1.-(.19+.75*w.cover)*shade);
}

// Two cloud layers advect at independent heights. The lower one also
// modulates the sun on the towers and the interior's directional light.
fn sky_clouds(ray:vec3f,air:vec3f,mu:f32,w:SkyWeather) -> vec3f {
  let h=max(0.,ray.y);
  let bloom=exp(-3.4*(1.-mu));
  let dome=mix(mix(vec3f(.009,.014,.034),vec3f(.052,.259,.882),w.day),vec3f(.025,.061,.212),w.dusk);
  let horizon=mix(air,vec3f(1.18,1.50,1.86),.84*w.day*(1.-w.dusk));
  var clear=mix(horizon,dome,pow(smoothstep(0.,.93,h),.30));
  clear+=vec3f(1.97,.55,.17)*bloom*w.dusk*exp(-10.*abs(h-.063));
  clear+=vec3f(1.,.878,.692)*w.day*(.31*bloom+1.8*exp(-84.*(1.-mu))+12.*smoothstep(.99998,.999997,mu));
  let slope=ray.xz/max(.02,h);
  let ice=(frame.eye.xz+slope*(3150.-frame.eye.y)-w.drift*2.75)*vec2f(.00038,.0016);
  let cirrus=.57*sky_noise(ice)+.27*sky_noise(ice*2.4)+.16*sky_noise(ice*5.1);
  let ember=vec3f(1.68,.64,.22)*bloom;
  let cloud=mix(mix(vec3f(.036,.046,.069),vec3f(1.25,1.37,1.51),w.day),vec3f(.25,.19,.27)+ember,w.dusk);
  clear=mix(clear,cloud,.53*smoothstep(.44,.84,cirrus)*smoothstep(.045,.32,h));
  let p=(frame.eye.xz+slope*(800.-340.*w.cover-frame.eye.y)-w.drift)*.0052;
  let q=sky_turn*sky_turn*p;
  let detail=.66*sky_noise(q+vec2f(.018,-.006)*w.time)+.34*sky_noise(sky_turn*q);
  let body=mix(sky_deck(p),detail,.23*smoothstep(.035,.21,h));
  let limb=body-sky_deck(p+.42*w.sun.xz);
  let edge=body+.52*w.cover-.676;
  let opacity=max(smoothstep(-.093,.098,edge),.99*smoothstep(.61,.95,w.cover));
  var shade=cloud*max(.18,1.03-.60*body-.19*w.rain+.62*limb);
  shade+=(vec3f(1.44,1.18,.93)*w.day+ember*w.dusk)*exp(-17.*abs(edge))*bloom;
  shade+=vec3f(.053,.034,.019)*w.cover*(1.-w.day);
  let sky=mix(clear,shade,opacity*smoothstep(.008,.091,h));
  return mix(sky,air,.94*smoothstep(.50,.92,w.fog)*(1.-smoothstep(.027,.54,h)));
}

fn sky_rain(ray:vec3f,d:f32,z:f32,width:f32,seed:f32,w:SkyWeather) -> f32 {
  let forward=max(.08,-ray.z+.21*ray.x);
  let t=(z+frame.eye.z-.21*frame.eye.x+.37*width*sin(.004*w.drift.x+seed))/forward;
  let span=width/forward;
  let path=clamp(d-t,0.,span)-clamp(-t,0.,span);
  if (path<=0.) { return 0.; }
  let p=frame.eye.xyz+ray*(t+.46*span);
  let x=(p.x-w.drift.x*.55-.34*p.y)*.006;
  let broad=sky_noise(vec2f(x,seed+p.y*.0016));
  let veil=sky_noise(vec2f(5.4*x,seed+p.y*.005+.056*w.time));
  return path*smoothstep(.38,.74,.74*broad+.26*veil)*(.68+.32*veil);
}

fn sky_air(wall:vec3f,ray:vec3f,d:f32,dome:bool,roof:f32,w:SkyWeather) -> vec3f {
  let mu=clamp(dot(ray,w.sun),-1.,1.);
  let mist=max(w.cover,w.fog);
  let sunward=exp(-3.7*(1.-mu));
  let belt=exp(-6.7*abs(ray.y+.063));
  let night=vec3f(.009,.018,.040)+vec3f(.118,.073,.045)*belt*(.32+.74*mist);
  var day=mix(vec3f(.61,.88,1.25),vec3f(.57,.72,.84),mist);
  day+=vec3f(.29,.29,.25)*w.snow+vec3f(.63,.44,.24)*sunward*(1.-mist);
  let dusk=vec3f(.15,.158,.248)+vec3f(.87,.268,.092)*sunward*belt;
  let air=mix(mix(night,day*(1.-.32*w.rain),w.day),dusk,w.dusk);
  var tau=d*w.extinction;
  let density=smoothstep(.23,.88,w.fog)+.33*w.rain;
  if (density>.001) {
    let r=min(d,1250.);
    let p=frame.eye.xyz+ray*r;
    let base=166.-137.*w.fog-25.*w.rain+120.*(sky_deck((p.xz-.76*w.drift)*.007)-.5);
    tau+=.009*density*r*(.35*smoothstep(base-38.,base+44.,p.y)+.65*smoothstep(base-45.,base+58.,.5*(p.y+frame.eye.y)));
  }
  let falling=max(w.rain,w.distantRain)+.44*w.snow;
  if (falling>.01) {
    let bands=sky_rain(ray,d,79.+w.front*857.,91.,16.,w)+sky_rain(ray,d,351.,172.,37.,w)+sky_rain(ray,d,760.,266.,92.,w);
    tau+=.0046*falling*bands+.0021*max(0.,w.distantRain-w.rain)*max(0.,d-850.*w.front);
  }
  let trans=exp(-tau*mix(vec3f(1),vec3f(.83,.99,1.21),w.day*(1.-w.cover)));
  var radiance=mix(air,wall,trans);
  if (dome) {
    let veil=max(smoothstep(.38,.92,w.fog),max(.51*w.rain,.42*w.snow));
    radiance=mix(air,sky_clouds(ray,air,mu,w),exp(-tau*(.13+.87*veil)/(1.+9.*max(0.,ray.y))));
  }
  if (w.flash>.0001) {
    let bolt=w.strike-frame.eye.xyz;
    let offset=bolt-clamp(dot(bolt,ray),0.,d)*ray;
    let scatter=1./(1.+dot(offset,offset)*.000017);
    let reflected=(.23+.16*roof)/(1.+dot(bolt,bolt)*.00000089);
    radiance+=vec3f(.67,.82,1.16)*w.flash*(reflected+scatter*(.2+1.87*(1.-trans.g)));
  }
  return radiance;
}
`;

const street = /* wgsl */ `
const sky_mapMatrix=mat2x2f(${-Math.sin(heading)},${-Math.cos(heading)},${-Math.cos(heading)},${Math.sin(heading)});
fn sky_map(p:vec3f) -> vec2f {
  return vec2f(.5)+(vec2f(${CITY.east},${CITY.north})+sky_mapMatrix*(p.xz-sky_origin.xz))/1600.;
}

// Trace the sun across the north-up roof survey. More distant occluders
// cast a broader penumbra. Crown shadows use the planted canopy mask.
fn sky_streetSun(p:vec3f,sun:f32,w:SkyWeather) -> f32 {
  if (sun<.005 || length(p.xz)>690.) { return sun; }
  let uv=sky_map(p);
  let axis=sky_mapMatrix*w.sun.xz/1600.;
  var d=4.;
  var shade=0.;
  for (var i=0; i<12; i++) {
    let h=textureSampleLevel(tex4,clampSampler,uv+d*axis,min(.016*d,2.)).r*255.;
    let width=2.+.16*d;
    shade=max(shade,smoothstep(-width,width,h-(p.y-sky_origin.y+${CITY.drop}.)-w.sun.y*d));
    d=1.33*d+4.;
  }
  return sun*(1.-.91*shade);
}

fn sky_avenue(p:vec3f) -> vec2f {
  let q=p.xz-vec2f(31,-106);
  return vec2f(q.x+q.y,q.y-q.x)*.70710678;
}

fn sky_lane(uv:vec2f) -> vec3f {
  let branch=uv.x-.06*min(0.,uv.y+17.);
  return select(vec3f(uv,0),vec3f(uv.y,branch,1),uv.y < -8.25 && abs(branch)<14.);
}

fn sky_roadside(road:vec2f) -> f32 {
  let d=vec2f(fract(road.x/20.+.5)*20.-10.,abs(road.y)-7.3);
  return exp(-.031*dot(d,d));
}

fn sky_crown(p:vec3f,q:vec2f,seed:f32,sun:f32,w:SkyWeather) -> vec3f {
  let uv=sky_avenue(p);
  let field=vec2f(seed*163.,seed*17.)+q*4.2;
  let tuft=.53*sky_noise(field)+.31*sky_noise(field*2.64)+.16*sky_noise(field*6.2);
  let edge=dot(q,q);
  if (edge>.71+1.17*(tuft-.5)) { discard; }
  let crop=vec2f(1747,1261)+(seed-.5)*vec2f(36,14)+vec2f(1,-1)*q*17.;
  let view=normalize(sky_origin-p);
  let side=normalize(vec3f(-view.z,0,view.x));
  let normal=side*q.x+cross(side,view)*q.y+view*sqrt(max(0.,1.-edge));
  let tint=mix(vec3f(.019,.049,.027),vec3f(.105,.106,.029),seed);
  var body=mix(sky_plate(crop,1.),tint,.48);
  body*=(.33+2.86*tuft*tuft)*(.65+.51*seed)*(1.-.31*edge);
  body+=vec3f(.34,.4,.456)*w.snow*max(0.,normal.y)*tuft;
  let spill=select(sky_roadside(sky_lane(uv).xy),.09*sky_noise(p.xz*.058),uv.x>132.);
  let night=vec3f(.066,.068,.099)+vec3f(.68,.39,.126)*spill;
  let day=vec3f(.56,.67,.79)*(.43+.65*max(0.,normal.y))+vec3f(.97*sun*max(0.,dot(normal,w.sun)));
  return body*mix(night,day,w.day);
}

fn sky_line(d:f32,width:f32,aa:f32) -> f32 {
  return 1.-smoothstep(.4*width,.4*width+max(.068,.63*aa),abs(d));
}

fn sky_road(uv:vec2f,base:vec3f,grain:f32,sun:f32,aa:f32,w:SkyWeather) -> vec3f {
  let road=sky_lane(uv);
  let x=abs(road.x); let y=abs(road.y);
  let end=select(smoothstep(-112.,-92.,road.x)*(1.-smoothstep(70.,83.,road.x)),smoothstep(-310.,-285.,road.x),road.z>0.);
  if (y>=14. || end==0.) { return base; }
  let crossing=1.-smoothstep(1.56,1.7,abs(x-11.6));
  let stripes=crossing*sky_line(fract(road.y/.86)-.5,.49,aa);
  let stopBar=sky_line(x-15.,.37,aa)*step(0.,road.x*road.y);
  let stripe=sky_line(y-3.55,.12,aa)*step(.47,fract((road.x+1.)/9.));
  let mask=1.-smoothstep(7.7,7.95,y);
  let junction=(1.-smoothstep(7.7,8.05,x))*step(-8.3,uv.y)*step(uv.y,0.);
  let paint=(stripe+sky_line(y-7.18,.16,aa)+sky_line(y,.14,aa))*step(15.3,x)+stopBar+stripes;
  let tracks=abs(fract((y+.25)/3.55)-.5);
  let asphalt=.072+grain*.028-.009*cos(tracks*25.)+.017*sky_noise(uv*.27);
  var color=vec3f(.87,.92,1.)*asphalt+vec3f(.53,.52,.48)*min(1.,paint)*(.55+.54*grain);
  let slab=abs(fract(uv*vec2f(1.13,.7))-vec2f(.5));
  let paving=vec3f(.194,.15,.129)*(.68+.45*grain-.21*smoothstep(.41,.49,max(slab.x,slab.y)));
  color=mix(paving,color,max(junction,mask))+vec3f(.095*sky_line(y-7.91,.28,aa)*(1.-junction));
  let grate=(1.-smoothstep(.29,.37,abs(fract(road.x/12.+.5)*12.-6.)))*sky_line(y-7.55,.38,aa);
  color*=(1.-.74*grate)*(1.-.76*smoothstep(6.3,11.,y)*(.61+.36*sky_noise(uv*.29)));
  let pool=sky_roadside(road.xy);
  let night=vec3f(.06,.091,.14)+vec3f(1.42,.67,.27)*pool;
  let day=vec3f(.54,.67,.84)+sun*vec3f(1.1,.96,.79);
  color*=mix(night,day,w.day*(1.-.72*w.dusk));
  color+=w.wet*mask*(vec3f(.032*w.day)+vec3f(.14,.092,.058)*pool)+vec3f(w.snow*w.day*(.37-.19*mask));
  return mix(base,color,(1.-smoothstep(10.,14.,y))*end);
}

fn sky_plaza(p:vec3f,photo:vec3f,grain:f32,sun:f32,aa:f32,w:SkyWeather) -> vec3f {
  let uv=sky_avenue(p);
  var base=photo;
  let d=abs(uv-vec2f(21,-78))-vec2f(107,118);
  let edge=max(d.x,d.y);
  if (edge<22.) {
    let slab=abs(fract(uv*vec2f(.74,1.18))-vec2f(.5));
    let band=abs(fract(uv/8.+vec2f(.5))*8.-vec2f(4));
    let mortar=smoothstep(.415,.497,max(slab.x,slab.y));
    let stone=.094+.043*grain+.026*sky_noise(uv*.17)-.023*mortar+.042*sky_line(min(band.x,band.y),.36,aa);
    var tile=vec3f(1.13,1.,.91)*stone;
    let bed=abs(fract((uv-vec2f(19,4))/vec2f(16,24)+vec2f(.5))*vec2f(16,24)-vec2f(8,12));
    let planting=max(bed.x-2.,bed.y-8.);
    let avenue=step(0.,uv.x)*step(uv.x,24.)*step(uv.y,-24.);
    tile=mix(tile,vec3f(.034,.054,.028)*(.51+grain),avenue*step(planting,0.));
    tile+=vec3f(.08*avenue*sky_line(planting,.39,aa));
    let route=abs(uv-vec2f(14,28))-vec2f(23,13);
    let lane=abs(max(route.x,route.y));
    tile=mix(tile,vec3f(.068,.071,.073)*(.8+.31*grain),1.-smoothstep(2.1,2.3,lane));
    tile+=vec3f(.18*sky_line(lane-2.3,.14,aa));
    let day=(tile+vec3f(.34*w.snow))*(.49+.64*sun+.23*w.wet);
    let night=(tile+vec3f(.05*w.wet))*(vec3f(.086,.12,.14)+vec3f(1.,.58,.24)*sky_roadside(sky_lane(uv).xy));
    base=mix(mix(night,day,w.day*(1.-.72*w.dusk)),base,.13+.87*smoothstep(0.,22.,edge));
  }
  let lotEdge=max(abs(uv.x-13.)-18.,abs(uv.y-30.)-9.);
  let stripe=sky_line(fract(uv.x/2.6)-.5,.036,aa)*step(3.5,abs(uv.y-30.))*step(abs(uv.y-30.),8.4);
  var lot=vec3f(.078,.081,.087)*(.74+.39*grain)+vec3f(.28*stripe);
  lot*=mix(vec3f(.1,.072,.055),vec3f(.58,.65,.76)+vec3f(sun*.44),w.day);
  base=sky_road(uv,mix(base,lot,1.-smoothstep(-.16,1.,lotEdge)),grain,sun,aa,w);
  let offset=abs(uv-vec2f(15,70));
  let court=max(offset.x-16.8,offset.y-15.7);
  if (court<1.6) {
    let q=vec2f(offset.x,abs(offset.y-7.85));
    let inner=step(q.y,5.5)*step(q.x,11.9);
    var lines=sky_line(q.y-5.46,.095,aa)+sky_line(q.y-4.12,.09,aa)+sky_line(q.x-11.86,.10,aa);
    lines+=step(q.y,4.14)*sky_line(q.x-6.4,.085,aa)+step(q.x,6.42)*sky_line(q.y,.084,aa);
    var sport=mix(vec3f(.06,.123,.096),vec3f(.059,.14,.139),inner)*(.84+.21*grain+.07*sky_noise(uv*.37));
    sport+=vec3f(.58*inner*min(1.,lines)+.18*sky_line(q.x,.22,aa)*step(q.y,6.));
    sport*=.54+.54*smoothstep(-.2,2.8,-court);
    sport=mix(sport,vec3f(.067,.063,.053),smoothstep(-.1,.14,court));
    sport+=vec3f(.19*sky_line(court-.26,.14,aa)+.28*w.snow);
    sport*=mix(vec3f(.078,.096,.129),vec3f(.48,.63,.75)+vec3f(sun*.61),w.day);
    base=mix(base,sport,1.-smoothstep(.41,1.6,court));
  }
  let uvMask=(p.xz+vec2f(128,235))/256.;
  let border=smoothstep(vec2f(0),vec2f(.04),min(uvMask,vec2f(1)-uvMask));
  let ao=textureSampleLevel(tex5,clampSampler,uvMask,0.).r*border.x*border.y;
  let shade=textureSampleLevel(tex5,clampSampler,uvMask+w.sun.xz*.026/max(.3,w.sun.y),0.).r*border.x*border.y;
  return base*(1.-.67*ao)*(1.-.63*sun*shade);
}

fn sky_ground(p:vec3f,s:vec3f,foot:vec3f,sun:f32,w:SkyWeather) -> vec3f {
  let uv=vec2f(1)-abs(fract(.5*sky_map(p))*2.-vec2f(1));
  let aa=max(foot.x,foot.z);
  let lod=log2(max(1.,aa*f32(textureDimensions(tex3).x)/1600.));
  let color=textureSampleLevel(tex3,clampSampler,uv,lod).rgb;
  let luma=dot(color,sky_luma);
  let trees=smoothstep(.003,.042,color.g-.5*(color.r+color.b));
  let asphalt=1.-smoothstep(.025,.18,luma);
  let grain=sky_noise(p.xz*1.3);
  var lit=color*((.34+.13*w.cover)*vec3f(.75,.86,1.)+sun*vec3f(.94,.84,.72))*(.82+.36*grain);
  lit+=vec3f(.058*w.wet*asphalt)+vec3f(.36,.41,.47)*w.snow*(1.-.56*trees);
  let q=p.xz*.061;
  let pool=pow(sky_noise(q),5.)+.34*pow(sky_noise(q*2.91),8.);
  let glow=mix(vec3f(.64,.24,.063),vec3f(.44,.57,.72),smoothstep(.58,.87,sky_noise(q*.41)));
  let night=color*vec3f(.016,.029,.058)+glow*(.13+.6*luma)*pool*(1.-.86*trees)*(.8+.28*w.wet);
  let day=w.day*(1.-.72*w.dusk);
  var base=mix(night,lit,day);
  if (s.x==1. && length(p.xz)<438.) { return sky_plaza(p,base,grain,sun,aa,w); }
  if (s.x==6. && length(p.xz)<255.) {
    let at=p.xz+vec2f(64.*s.y);
    let pitch=abs(fract(at/vec2f(2.71,5.42))-vec2f(.5));
    let joint=smoothstep(.42,.499,max(pitch.x,pitch.y));
    let slab=vec3f(.19,.195,.20)*(.84+.095*sky_noise(at*.61)+.085*grain-.21*joint);
    let roof=slab*(vec3f(.54,.61,.71)+vec3f(.78*sun))+vec3f(.37*w.snow);
    base=mix(base,mix(night,roof,day),.69);
  }
  return base;
}
`;

const skyline = /* wgsl */ `
fn sky_row(ray:vec3f,rangeM:f32,pixel:f32,dome:bool,w:SkyWeather) -> vec4f {
  if (rangeM<2070. || ray.y>.06 || ray.y < -.051) { return vec4f(0); }
  let rows=array(vec2f(2070,36),vec2f(3260,31),vec2f(6100,47),vec2f(11800,48));
  let angle=atan2(ray.x,-ray.z);
  let side=dot(frame.eye.xz,normalize(vec2f(-ray.z,ray.x)));
  for (var i=0; i<4; i++) {
    let d=rows[i].x;
    if (!dome && (i>=2 || d>rangeM)) { break; }
    let x=(angle*d+side)/rows[i].y;
    let seed=sky_noise(vec2f(floor(x),d*.00191));
    let band=sky_noise(vec2f(.085*x,.0006*d));
    let height=24.+seed*55.+124.*pow(seed,10.)+48.*(band-.5);
    let y=ray.y*d+frame.eye.y-sky_origin.y+${CITY.drop}.;
    if (y<0. || y>height) { continue; }
    let angleWidth=airAngle(d,w.extinction);
    let detail=1.-smoothstep(.35,1.,sqrt(pixel*pixel+angleWidth*angleWidth)*d*.27);
    let value=sky_noise(floor(vec2f(x*6.,y*.27)));
    let pane=mix(.5,value,detail);
    let light=mix(.175,smoothstep(.69,.96,value),detail)*(.4+.61*seed);
    let day=vec3f(.125,.147,.17)*(.48+.85*seed+.56*pane);
    let night=vec3f(.007,.014,.031)+light*vec3f(.24,.155,.091);
    return vec4f(mix(night,day,w.day*(1.-.64*w.dusk)),d);
  }
  return vec4f(0);
}

fn sky_exhaust(ray:vec3f,d:f32,w:SkyWeather) -> f32 {
  if (ray.z > -.83 || ray.y>.24 || ray.y < -.49) { return 0.; }
  let outlets=array(vec4f(-13.9,31.8,-469.8,17),vec4f(-68.2,-90.3,-248.8,46),vec4f(249,21.4,-477.8,81));
  var steam=0.;
  for (var i=0;i<3;i++) {
    let vent=outlets[i];
    let t=(vent.z-frame.eye.z)/ray.z;
    if (t<0. || t>d+1.) { continue; }
    let q=frame.eye.xy+t*ray.xy-vent.xy;
    if (q.y<0. || q.y>29. || q.x>6. || q.x < -40.) { continue; }
    let drift=(.14+.035*q.y)*q.y*(.47+.57*w.cover);
    let churn=sky_noise(vec2f(vent.w,q.y*.14-.43*w.time));
    let x=(q.x+drift)/(1.+q.y*.27)+1.25*(churn-.5);
    let gas=sky_noise(vec2f(x+vent.w,(q.y-.24*q.x)*.29-w.time*.61));
    steam+=exp(-x*x*1.68-t*w.extinction)*(.21+.79*gas)*smoothstep(0.,1.,q.y)*(1.-smoothstep(3.,28.,q.y));
  }
  return steam*(.16+.19*w.snow+.075*w.cover);
}

fn sky_heat(ray:vec3f,w:SkyWeather,rangeM:f32) -> vec3f {
  let angle=(1.-smoothstep(.036,.17,ray.y))*smoothstep(-.68,-.21,ray.y);
  let heat=w.day*(1.-w.dusk)*(1.-w.cover)*(1.-w.wet)*angle*smoothstep(8.,12.,w.hour)*(1.-smoothstep(14.,17.,w.hour));
  if (heat<.06) { return vec3f(0); }
  let p=ray.xy*vec2f(86,311)-vec2f(.14*(w.drift.y/.4),.83*w.time);
  let jitter=vec2f(sky_noise(p),sky_noise(1.56*p+vec2f(42,13)))-vec2f(.5);
  let pathHeat=heat*rangeM/(rangeM+260.);
  return normalize(ray+vec3f(jitter*vec2f(.00038,.00125)*pathHeat,0))-ray;
}

fn sky_surface(v:Varying,ray:vec3f,rangeM:f32,w:SkyWeather) -> vec3f {
  let s=v.flatExtra.xyz;
  let p=v.world;
  let dx=dpdx(p); let dy=dpdy(p);
  // Screen Y runs downward in WebGPU. Keep the visible face camera-facing.
  let n=normalize(cross(dy,dx));
  let foot=abs(dx)+abs(dy);
  var sun=sky_sun(p,w);
  if (s.x==7.) {
    let seed=abs(s.y);
    return sky_crown(p,v.extra.yz/vec2f(max(.00001,seed),1),seed,sun,w);
  }
  if (s.z>.5) { sun=sky_streetSun(p,sun,w); }
  if (s.x>=8.) { return sky_fitting(p,n,s,foot,sun,w); }
  let depth=sky_origin.z-p.z;
  let px=sky_project(p-sky_origin+sky_heat(ray,w,rangeM)*rangeM);
  let angleWidth=airAngle(rangeM,w.extinction);
  let plateWidth=angleWidth*${CITY.focal};
  // Derive the mip from the continuous pinhole projection before revealing
  // a background sliver or shifting the upper floors by whole window runs.
  let du=dpdx(px); let dv=dpdy(px);
  let span=sqrt(max(dot(du,du),dot(dv,dv))+plateWidth*plateWidth);
  var uv=sky_reveal(px,depth,s.x);
  let border=min(px,sky_size-px);
  var coverage=smoothstep(0.,55.,min(border.x,border.y))*smoothstep(20.,110.,depth);
  if (s.x==4. && px.y<55.) {
    if (uv.y<1.) { uv+=vec2f(-.013,1)*5.*(29.32-.0146*(1517.-min(uv.x,1517.))); }
    coverage=1.;
  }
  var wall=vec3f(0);
  if (coverage<1.) {
    if (s.x==2. && s.y>.5) { wall=sky_fitting(p,n,s,foot,sun,w); }
    else if (s.z>.5) { wall=sky_ground(p,s,foot,sun,w); }
    else { wall=sky_cladding(p,n,s,sun,w,rangeM*angleWidth); }
  }
  if (coverage>0.) {
    var photo=sky_facade(uv,ray,span,s,sun,w);
    if (s.z>.5) { photo*=.82+.45*sun; }
    if (s.x==4. && px.y<0.) {
      let cap=-27.-min(px.x-1290.,198.)*.39+max(0.,px.x-1488.)*.24;
      photo*=.56+.44*smoothstep(cap+2.,cap+7.,px.y);
    }
    if (w.day<1. || w.dusk>.01) { photo+=sky_beacons(px,du*du+dv*dv+vec2f(plateWidth*plateWidth),w); }
    wall=mix(wall,photo,coverage);
  }
  return wall;
}

fn district(v:Varying,m:u32) -> vec4f {
  let w=sky_weather(m);
  let delta=v.world-frame.eye.xyz;
  let rangeM=length(delta);
  let ray=delta/max(.0001,rangeM);
  var dome=v.flatExtra.x==0.;
  let row=sky_row(ray,rangeM,fwidth(ray.y),dome,w);
  var wall=vec3f(0);
  var d=rangeM;
  if (row.w>0.) {
    wall=row.xyz;
    d=row.w;
    dome=false;
  } else if (!dome) {
    wall=sky_surface(v,ray,rangeM,w);
  }
  let roof=select(max(v.flatExtra.z,0.),0.,v.flatExtra.x==7.);
  let color=sky_air(wall,ray,select(d,1800.,dome),dome,roof,w);
  let steam=mix(vec3f(.10,.092,.083),vec3f(.88,.96,1.03),w.day);
  let alpha=select(1.,select(1.,0.,dome)/max(.1,-delta.z),materials[m].p[5].y>.5);
  return vec4f(mix(color,steam,sky_exhaust(ray,d,w)),alpha);
}
`;

export const skyWGSL = atmosphere + facades + architecture + street + skyline;
