import { CITY } from './cityProjection.js';

export const facades = /* wgsl */ `
fn sky_project(p:vec3f) -> vec2f {
  return vec2f(sky_size.x*.5,${CITY.horizon})+vec2f(p.x,-p.y)*(${CITY.focal}/max(.01,-p.z));
}

// A moving foreground edge uncovers the far side of the same photograph.
// Mirror only the occluded strip, keeping landmarks fixed to their meshes.
fn sky_reveal(px:vec2f,depth:f32,kind:f32) -> vec2f {
  if (kind>=3. && kind<=5.) { return px; }
  var x=px.x;
  if (depth>282. && px.y<1210.) {
    let a=904.-.006*px.y;
    let b=519.-.003*px.y;
    if (x>865. && x<a) { x=2.*a-x+1.; }
    if (x<554. && x>b) { x=2.*b-x-1.; }
  }
  if (depth>224. && px.y<1370.) {
    let a=1204.-.01*px.y;
    let b=1653.-.009*px.y;
    if (x>a && x<1260.) { x=2.*a-x-1.; }
    if (x>1595. && x<b) { x=2.*b-x+1.; }
  }
  return vec2f(x,px.y);
}

fn sky_plate(px:vec2f,span:f32) -> vec3f {
  let scale=f32(textureDimensions(tex0).x)/sky_size.x;
  return textureSampleLevel(tex0,clampSampler,vec2f(px.x/sky_size.x,1.-px.y/sky_size.y),log2(max(1.,span*scale))).rgb;
}

// GBA of the district height texture store a small light-transport atlas.
// Hardware derivatives would cross tile boundaries, so take the footprint
// from the continuous facade projection and stop at the 4-texel gutter.
fn sky_room(grid:vec2f,mitsui:bool,side:f32,blinds:f32,span:vec2f) -> vec3f {
  if (max(span.x,span.y)>=1.) { return vec3f(0); }
  let suite=floor(grid);
  let choice=fract(blinds*15.86+dot(suite,vec2f(.382,.717)));
  let jitter=fract(blinds*71.13);
  let stone=10.+clamp(floor(suite.y/9.+2.5+jitter),0.,5.);
  let ribbon=step(.5,side)*5.+clamp(floor(suite.y/11.+2.+jitter),0.,4.);
  let origin=vec2f(floor(choice*8.),select(stone,ribbon,mitsui))*vec2f(64,32);
  let local=saturate((fract(grid)-vec2f(0,.19))/vec2f(1,.65));
  let uv=(origin+vec2f(4)+local*vec2f(56,24))/512.;
  let lod=clamp(log2(max(1.,max(span.x*56.,span.y*37.))),0.,3.);
  return textureSampleLevel(tex4,clampSampler,uv,lod).gba;
}

fn sky_office(grid:vec2f,span:vec2f,glass:f32,w:SkyWeather,room:vec3f) -> vec3f {
  if (glass<=0.) { return vec3f(0); }
  let atlas=(floor(grid)+smoothstep(vec2f(.84),vec2f(1),fract(grid))+vec2f(.5))/128.;
  let seed=textureSampleLevel(tex2,repeatSampler,atlas,0.).r;
  let kelvin=textureSampleLevel(tex2,repeatSampler,vec2f(.96,atlas.y+.21),0.).r;
  let late=smoothstep(-.25,.91,cos((w.hour-2.)*.261799));
  let clock=w.time*(.0031+.007*kelvin)+seed*57.;
  let cycles=fract((vec2f(floor(clock)+seed*67.3)+vec2f(0,1))*.618034);
  let relay=mix(cycles.x,cycles.y,smoothstep(.994,1.,fract(clock)));
  let powered=smoothstep(.34,.51,seed-.36*late+.19*(relay-.5));
  let lamp=mix(vec3f(1.,.54,.24),vec3f(.61,.85,1.),smoothstep(.13,.87,kelvin));
  let level=sky_noise(vec2f(35.,floor(grid.y)));
  let spread=.19+.46*level;
  let bulb=.36+2.4*level;
  let mean=spread*(.14+.86*.505)+bulb*.1216*(.505-.55*(9./70.)+.28*(.26+.15*level-.5));
  var power=mean;
  if (room.r>0.) {
    let flux=spread*1.41*room.g+bulb*1.18*room.b;
    power=mix(flux,mean,smoothstep(.12,.62,max(span.x,span.y)));
  } else if (max(span.x*4.,span.y)<1.) {
    let pane=grid*vec2f(4,1);
    let at=fract(pane);
    let shade=smoothstep(.22,.77,sky_noise(floor(pane)+vec2f(19,37))+.28*(at.y-.5));
    let lit=(1.-smoothstep(.035,.125,abs(at.y-(.26+.15*level))))*smoothstep(.02,.22,min(at.x,1.-at.x));
    let strip=mix(lit,.1216,smoothstep(.08,.32,max(span.y,span.x*2.)));
    power=mix(spread*(.14+.86*shade)+bulb*shade*shade*strip,mean,smoothstep(.35,1.,max(span.x*4.,span.y)));
  }
  return lamp*glass*(.009+powered*power*(.42+.60*seed));
}

fn sky_windows(p:vec2f,luma:f32,mitsui:bool) -> vec3f {
  if (mitsui) {
    let x=p.x+.006*p.y;
    let core=smoothstep(763.,767.,x)-smoothstep(843.,847.,x);
    let roof=115.+max((694.-p.x)*.55,(p.x-694.)*.45);
    let base=1248.-abs(p.x-694.)*.48;
    let glass=(1.-core)*smoothstep(roof,roof+12.,p.y)*(1.-smoothstep(base-10.,base,p.y))*smoothstep(.024,.117,luma);
    let pitch=22.46-max((p.x-694.)*.0135,(694.-p.x)*.0201);
    let row=(p.y-727.)/pitch+.5-max(p.x-686.,0.)*.00066+.17*smoothstep(840.,1170.,p.y);
    let i=x-521.9;
    let pane=select(36.+(i-173.)/(5.64-.0057*(i-173.)),i/(3.96+.00485*i),i<173.);
    return vec3f(pane*.20,row,glass);
  }
  let x=p.x+.011*(p.y-650.);
  let face=smoothstep(1211.,1215.,x)-smoothstep(1497.,1501.,x);
  let glass=face*(1.-smoothstep(1330.,1380.,p.y))*(1.-smoothstep(.38,.78,luma/max(.155,.835-.00060*p.y)));
  let row=(p.y-720.)/(29.32-.0146*(1517.-p.x))+.95;
  return vec3f(((x-1220.)/(16.76+.0095*(x-1220.))+.5)*.5,row,glass);
}

fn sky_cluster(px:vec2f) -> f32 {
  return .68*sky_noise(px*vec2f(.0061,.0023))+.32*sky_noise(px*vec2f(.023,.011)+vec2f(17));
}

fn sky_wetting(p:vec2f,wet:f32) -> f32 {
  if (wet<.001) { return 0.; }
  let column=sky_noise(vec2f(p.x*.09,p.y*.0042+floor(p.x*.09)*3.1));
  let runoff=smoothstep(.55,.85,column)*smoothstep(.35,.65,sky_cluster(p-vec2f(0,60)));
  return smoothstep(1.-wet,1.08-.6*wet,max(sky_cluster(p),.8*runoff));
}

fn sky_lit(body:vec3f,direct:f32,w:SkyWeather) -> vec3f {
  let tint=mix(vec3f(.82,1.04,1.31),vec3f(.56,.73,.90),w.cover);
  let day=tint*(1.34-.66*w.cover-.21*w.rain)+vec3f(2.36,1.96,1.42)*direct;
  let sunset=vec3f(.24,.35,.60)+vec3f(1.46,.65,.22)*direct;
  return body*mix(day,sunset,w.dusk);
}

fn sky_facade(px:vec2f,ray:vec3f,span:f32,s:vec3f,sun:f32,w:SkyWeather) -> vec3f {
  let uv=px/sky_size;
  let mitsui=s.x==3.;
  var day=sky_plate(px,span);
  let luma=dot(day,sky_luma);
  let overcast=smoothstep(.16,.98,w.cover);
  var facing=.38;
  var glass=0.;
  var openness=1.-smoothstep(.43,.75,uv.y);
  var lamps=vec3f(0);
  if (mitsui || s.x==4.) {
    let side=select(smoothstep(1522.,1527.,px.x+.015*px.y),smoothstep(688.,694.,px.x+.005*px.y),mitsui);
    let direction=sin((clamp(w.hour,5.5,20.)-11.)*.207);
    facing=mix(.24-.62*direction,.22+.72*direction,side);
    openness=1.-smoothstep(.25,.85,uv.y);
    let grid=sky_windows(px,luma,mitsui);
    glass=grid.z;
    let blinds=sky_noise(floor(grid.xy));
    let pitch=select(vec2f(36,27),vec2f(23,21),mitsui);
    let footprint=vec2f(span)/pitch;
    var room=vec3f(0);
    if (glass>0.) { room=sky_room(grid.xy,mitsui,side,blinds,footprint); }
    let reflection=uv+vec2f(.75,.65)*(sky_project(ray)/sky_size-uv)+vec2f(.16*side,0);
    let cloud=textureSampleLevel(tex2,repeatSampler,reflection*vec2f(.32,.15),0.).r;
    let reflected=openness*(.46+.49*cloud)*(1.-.73*overcast)*(1.-.48*side);
    let wall=select(vec3f(1.12,1.05,.94),vec3f(1),mitsui);
    let detail=select(0.,1.-smoothstep(.12,.62,max(footprint.x,footprint.y)),room.r>0.);
    let shade=1.+.58*(room.r-.45)*detail*(1.-reflected);
    day*=mix(wall,mix(vec3f(.98,.98,.94),vec3f(.42,.77,1.12),reflected)*(.72+.43*blinds)*shade,glass);
    if (w.day<1. || w.dusk>.001) {
      let aperture=select(.89-1.22*luma,.19+1.62*luma,mitsui);
      let ambient=day*vec3f(.024,.032,.052)+vec3f(.006,.009,.016)*(.19+.81*reflected);
      lamps=ambient+sky_office(grid.xy,footprint,glass*max(.08,aperture),w,room);
    }
  } else if (w.day<1. || w.dusk>.001) {
    let lod=log2(max(1.,span*f32(textureDimensions(tex1).x)/sky_size.x));
    let night=textureSampleLevel(tex1,clampSampler,vec2f(uv.x,1.-uv.y),lod).rgb;
    let zone=sky_noise(px*vec2f(.034,.093));
    lamps=night*mix(vec3f(.59,.65,.84),vec3f(.15,.14,.16),smoothstep(.009,.30,dot(night,sky_luma)));
    lamps*=.24+.85*zone+2.1*smoothstep(.78,.94,zone);
    lamps+=day*vec3f(.011,.014,.023)*(.19+.81*openness);
  }
  let direct=max(0.,facing)*sun*openness*(1.-.75*glass);
  let daylight=w.day*(1.-.65*w.dusk);
  var col=sky_lit(day,direct,w);
  col+=s.z*smoothstep(.70,.93,uv.y)*(vec3f(.09,.13,.16)*w.wet+vec3f(.28,.31,.36)*w.snow);
  let wet=sky_wetting(px,w.wet);
  col*=1.-.26*wet*(1.-glass);
  col+=wet*glass*openness*mix(vec3f(.82,1.04,1.31),vec3f(.56,.73,.90),w.cover)*day*.18;
  return col*max(daylight,.37*w.dusk)*w.gain+lamps*(1.-daylight)*(1.-daylight)*(1.+.45*wet);
}

// Two Gaussian lobes per warning light, normalised to conserve flux as
// the lamp becomes smaller than a pixel.
fn sky_beacons(px:vec2f,footprint:vec2f,w:SkyWeather) -> vec3f {
  let halo=vec2f(1)/(vec2f(1./.027)+footprint/6.);
  let reach=4.*inverseSqrt(halo.y);
  if (px.y>660.+reach || px.y<19.-reach) { return vec3f(0); }
  let core=vec2f(1)/(vec2f(1./.33)+footprint/6.);
  let energy=vec2f(3.8/.33,.19/.027)*sqrt(vec2f(core.x*core.y,halo.x*halo.y));
  let beacons=array(
    vec3f(750,24,.11),vec3f(670,19,.11),vec3f(521,161,.11),vec3f(901,143,.11),vec3f(460,307,.84),
    vec3f(1144,598,.52),vec3f(1144,568,.52),vec3f(981,611,.37),vec3f(1798,645,.28),vec3f(952,616,.37),
    vec3f(1048,660,.06),vec3f(1952,646,.28),vec3f(349,654,.46),vec3f(1648,565,.78));
  var red=0.;
  for (var i=0; i<14; i++) {
    let lamp=beacons[i];
    let delta=px-lamp.xy;
    let d=delta*delta;
    let outer=dot(d,halo);
    if (outer<16.) {
      let pulse=1.-.64*smoothstep(.015,.19,abs(fract(w.time*.69+lamp.z)-.27));
      red+=pulse*dot(energy,exp(-vec2f(dot(d,core),outer)));
    }
  }
  return vec3f(1.,.012,.003)*red*(1.-w.day+.7*w.dusk);
}
`;

export const architecture = /* wgsl */ `
// Outside the calibrated photograph, rectify donor bays into world-space
// panels. Choose a whole run of windows, never stretch a full skyline.
fn sky_panel(grid:vec2f,span:vec2f,seed:f32,atEye:f32,stone:bool) -> vec3f {
  let count=select(8.,5.,stone);
  let tile=floor(grid/vec2f(count,4));
  let run=sky_noise(tile+vec2f(floor(seed*129.)));
  let level=floor(grid.y)-floor(atEye);
  let variation=sky_noise(vec2f(floor(grid.y),seed*71.+.5));
  let row=floor(clamp(.77*level,-16.,15.)+(variation-.5)*3.+.5)+fract(grid.y)-.5;
  if (stone) {
    let i=fract(grid.x/5.)*5.-.5+floor(10.99*run);
    let x=1221.25+16.76*i/(1.-.0095*i);
    let pitch=29.32-.0146*(1517.-x);
    let y=707.65+pitch*row;
    return sky_plate(vec2f(x-.011*(y-650.),y),max((16.76+.021*(x-1221.))*span.x,pitch*span.y));
  }
  let i=fract(grid.x/8.)*8.+1.+floor(26.99*run);
  let x=518.4+3.96*i/(1.-.00485*i);
  let pitch=22.46-.0201*(694.-x);
  let y=707.8-.018*(x-524.)+pitch*row-.006*row*row;
  return sky_plate(vec2f(x-.0056*(y-650.),y),max((3.96+.010*(x-518.))*span.x,pitch*span.y));
}

fn sky_cladding(p:vec3f,n:vec3f,s:vec3f,sun:f32,w:SkyWeather,spread:f32) -> vec3f {
  let seed=s.y;
  let island=s.x==5.;
  let east=abs(seed-.236068)<.0001;
  let west=abs(seed-.124612)<.0001;
  let stone=west || (!island && seed>.53);
  let along=normalize(vec2f(n.z,-n.x)+vec2f(.00001));
  let bay=select(.94+.71*seed,2.31+.65*seed,stone);
  var height=3.38+.71*seed;
  var atEye=seed*91.;
  var grid=vec2f(dot(p.xz,along)/bay,-p.y/height)+vec2f(atEye);
  var post=0.;
  var fascia=0.;
  if (east || west) {
    let x=select(dot(p.xz-vec2f(-120.809,-14.089),vec2f(-.164,-.98646)),dot(p.xz-vec2f(75.417,-93.949),vec2f(.7338,.6794)),east);
    let edge=select(min(min(x,52.8-x),abs(x-18.95)),min(x,59.797-x),east);
    post=1.-smoothstep(.33,.52,edge);
    let top=select(-7.96,11.64,east);
    let below=top-p.y;
    fascia=1.-smoothstep(.75,.90,below);
    height=select(4.165,3.97,east);
    atEye=(top-.85)/height;
    grid=vec2f(x/select(2.646,59.797/56.,east),(below-.85)/height);
  }
  // Convert the projected spread from metres to bay and storey intervals.
  // Preserve the perspective footprint along the return wall.
  let pitch=select(vec2f(bay,height),vec2f(1.76,4.039),island);
  let cellSpread=vec2f(spread)/select(pitch,vec2f(select(2.646,59.797/56.,east),height),east || west);
  let pixel=max(fwidth(grid),vec2f(.001));
  var span=sqrt(pixel*pixel+cellSpread*cellSpread);
  var body=vec3f(0);
  if (island) {
    let px=sky_project(p-sky_origin);
    let across=dot(p.xz-vec2f(-87.753,-125.59),vec2f(.98067,-.19565));
    var row=(1.044-p.y)/4.039;
    row+=.000515*row*row+(.000371*row-.000327)*clamp(px.x,-18.,55.);
    grid=vec2f(across/1.76,row+.5);
    let islandPixel=max(fwidth(grid),vec2f(.001));
    span=sqrt(islandPixel*islandPixel+cellSpread*cellSpread);
    if (px.x>44.) {
      body=sky_plate(abs(px),max(22.*span.x,43.*span.y));
    } else {
      let sx=1.+39.*abs(fract(across/6.1+.5)*2.-1.);
      let level=floor(row+.5);
      if (level < -9.) { row+=6.*ceil((-9.-level)/6.); }
      if (level > 14.) { row-=4.*ceil((level-14.)/4.); }
      let sy=708.45+.0154*sx+(47.137-.02324*sx)*row-.02424*row*row;
      body=sky_plate(vec2f(sx,sy),max(22.*span.x,47.*span.y))*(1.-.78*smoothstep(13.,20.,level));
    }
  } else {
    body=sky_panel(grid,span,seed,atEye,stone);
  }
  let cell=fract(grid)-vec2f(.5);
  let bounds=select(select(vec2f(.415,.32),vec2f(.257,.285),stone),vec2f(.48,.202),island);
  let inside=vec2f(1)-smoothstep(bounds-span*.55,bounds+span*.55,abs(cell));
  let mask=mix(inside,bounds*2.,smoothstep(vec2f(.35),vec2f(.95),span));
  var glass=mask.x*mask.y;
  if (!island && !stone) { glass*=smoothstep(.006,.054,dot(body,sky_luma)); }
  let suite=vec2f((grid.x+.5)*select(.25,.5,stone),grid.y)+vec2f(floor(seed*77.));
  let blinds=sky_noise(floor(suite)+vec2f(31));
  let pane=sky_noise(floor(grid)+vec2f(89));
  let level=sky_noise(vec2f(seed*47.,floor(grid.y)));
  let shade=smoothstep(.22,.68,blinds+.24*(level-.5));
  let down=1.-smoothstep(.86*shade-span.y,.88*shade+span.y,fract(grid.y));
  if (stone) {
    let reveal=smoothstep(-.32,-.15,cell.y)*smoothstep(-.27,-.18,cell.x);
    let tile=abs(fract(grid*vec2f(2,1)+vec2f(.23,0))-vec2f(.5));
    let seam=smoothstep(.43,.5,max(tile.x,tile.y));
    body*=mix(vec3f(.82,.78,.71),vec3f(.72,.86,.99),seed)*(.91+.19*level-.13*seam)*(1.-glass*.63*(1.-reveal));
  } else if (!island) {
    let edge=abs(fract(grid.x*.25+.5)-.5);
    body*=mix(vec3f(.57,.81,1.),vec3f(.82,.81,.76),seed)*(.64+.39*level+.12*blinds);
    body+=vec3f(.051,.059,.075)*(1.-smoothstep(.012,.032+span.x*.07,edge));
  }
  let trim=max(post,fascia);
  body=mix(body,select(vec3f(.029,.038,.049),vec3f(.21,.21,.19),stone)*(.6+.74*smoothstep(.57,.91,fascia)),trim);
  glass*=1.-trim;
  if (w.day>.001) {
    let ray=normalize(p-frame.eye.xyz);
    let r=reflect(ray,n);
    let px=vec2f(1024.+670.*dot(r.xz,along)+470.*(seed-.5),705.-1080.*r.y)+vec2f(7,4)*(pane-.5);
    let opposite=sky_plate(clamp(px,sky_size*.01,sky_size*.99),sky_size.x*(.00165+.009*span.y));
    let grazing=pow(1.-clamp(abs(dot(ray,n)),0.,1.),5.);
    let reflection=(.19+.53*grazing+.09*w.wet)*(1.-.71*w.cover);
    let glassTone=vec3f(.62,.77,.92)*(.59+.41*blinds+.19*pane);
    let behind=mix(body*glassTone,vec3f(.183,.172,.154)*(.41+.54*level),select(down*.57,0.,island));
    body=mix(body,mix(behind,opposite*glassTone,reflection),glass);
  }
  let direct=select(max(0.,dot(n,w.sun)),.38,island)*sun*smoothstep(-101.,32.,p.y)*(1.-.78*glass);
  let daylight=w.day*(1.-.65*w.dusk);
  var lamps=vec3f(0);
  if (daylight<1.) {
    let aperture=glass*(.24+.44*blinds)*(.78+.4*pane)*(1.-.47*down);
    lamps=sky_office(suite,span*vec2f(.25,1),aperture,w,vec3f(0))+body*vec3f(.018,.026,.047);
  }
  return sky_lit(body,direct,w)*max(daylight,.37*w.dusk)+lamps*(1.-daylight)*(1.-daylight);
}

fn sky_fitting(p:vec3f,n:vec3f,s:vec3f,foot:vec3f,sun:f32,w:SkyWeather) -> vec3f {
  let dusk=1.-w.day*(1.-.7*w.dusk);
  if (s.x==12.) {
    let glow=.07+pow(.5+.5*sin(4.11*w.time),8.);
    return select(vec3f(1.,.57,.25)*(.15+2.34*dusk+.23*sun),vec3f(1.7,.021,.009)*(.21+dusk*glow),s.y>0.);
  }
  let grit=sky_noise(p.xz*.9+vec2f(p.y*.18));
  let along=dot(p.xz,vec2f(n.z,-n.x));
  var albedo=vec3f(.39,.38,.355);
  var lamp=vec3f(0);
  if (s.x==9.) { albedo=vec3f(.053,.058,.063); }
  if (s.x==10. || s.x==13.) {
    let intake=mix(.27+.73*(.5+.5*cos(p.y*18.)),.71,smoothstep(.065,.25,foot.y));
    albedo=mix(vec3f(.31,.33,.34),vec3f(.09,.11,.117),step(.11,fract(along*.32))*intake);
    if (s.x==13.) { albedo*=1.3; }
  }
  if ((s.x==11. || s.x==2.) && s.z<.5) {
    let grid=vec2f(along*.67,p.y*.27);
    let aa=min(vec2f(length(foot.xz)*.67,foot.y*.27)*.54,vec2f(.28));
    let panes=vec2f(1)-smoothstep(vec2f(.39,.31)-aa,vec2f(.44,.36)+aa,abs(fract(grid)-vec2f(.5)));
    let glass=panes.x*panes.y;
    let blind=sky_noise(floor(grid)*.63);
    albedo=mix(vec3f(.412,.397,.359),mix(vec3f(.036,.052,.065),vec3f(.108,.135,.168),blind),glass);
    lamp=vec3f(.52,.34,.19)*glass*(.24+.83*blind);
  }
  if (s.x==14.) { albedo=vec3f(.072,.041,.022)*(.52+grit); lamp=vec3f(.014,.008,.004)*smoothstep(1.,5.,p.y+100.66); }
  let ambient=albedo*mix(.75,1.12,grit)*s.y;
  let sky=mix(vec3f(.38,.45,.54),vec3f(.69,.82,1.),smoothstep(0.,105.,p.y+100.66))*(.97-.43*w.cover);
  let diffuse=ambient*(sky+max(0.,dot(w.sun,n))*sun*vec3f(1.38,1.18,.86));
  let wet=vec3f(.04,.055,.08)*w.wet+vec3f(.45,.51,.57)*w.snow;
  return mix(diffuse+wet*s.z,ambient*vec3f(.031,.047,.074)+lamp,dusk);
}
`;
