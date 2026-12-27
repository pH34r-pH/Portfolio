export const plaza = /* glsl */ `
uniform sampler2D uCanopy;
vec2 avenueAt(vec3 p) {
  vec2 q=p.xz-vec2(31.,-106.);
  return vec2(q.x+q.y,q.y-q.x)*.70710678;
}
bool onApproach(vec2 uv) {
  return uv.y< -8.25 && abs(uv.x-.06*min(.0,uv.y+17.))<14.;
}
vec2 laneAt(vec2 uv) {
  // The surveyed approach turns slightly at the crossing. Keep the
  // sub-pixel road strip aligned with the animated carriageways there.
  float branch=uv.x-.06*min(.0,uv.y+17.);
  return onApproach(uv) ? vec2(uv.y,branch) : uv;
}
float roadsideLight(vec2 uv) {
  vec2 road=laneAt(uv);
  vec2 q=vec2(mod(road.x+10.,20.)-10.,abs(road.y)-7.3);
  return exp(-.031*dot(q,q));
}
vec3 crown(vec3 p) {
  float seed = vSurface.y;
  vec2 uv = avenueAt(p);
  bool park = uv.x>132.;
  vec2 q=vCrown;
  vec2 field = vec2(seed*163.,seed*17.)+q*4.2;
  float tuft = .53*airNoise(field) + .31*airNoise(field*2.64) + .16*airNoise(field*6.2);
  float edge = dot(q,q);
  if (edge> .71+1.17*(tuft-.5)) discard;
  vec2 crop = vec2(1747.,1261.)+(seed-.5)*vec2(36.,14.)+vec2(1.,-1.)*q*17.;
  vec3 leaves = texture(uPlateDay,vec2(crop.x/SIZE.x,1.-crop.y/SIZE.y)).rgb;
  vec3 view=normalize(EYE-p);
  vec3 side=normalize(vec3(-view.z,0.,view.x));
  vec3 normal=side*q.x+cross(side,view)*q.y+view*sqrt(max(.0,1.-edge));
  float sun = cloudSun(p)*max(.0,dot(normal,uSunDir));
  vec3 tint = mix(vec3(.019,.049,.027),vec3(.105,.106,.029),seed);
  vec3 body = mix(leaves,tint,.48);
  float sky = .43+.65*max(.0,normal.y);
  body *= (.33+2.86*tuft*tuft)*(.65+.51*seed)*(1.-.31*edge);
  body += vec3(.34,.4,.456)*uSnow*max(.0,normal.y)*tuft;
  float spill=park ? .09*airNoise(p.xz*.058) : roadsideLight(uv);
  vec3 night=vec3(.066,.068,.099)+vec3(.68,.39,.126)*spill;
  vec3 light = mix(night,vec3(.56,.67,.79)*sky+sun*.97,uDay);
  return body*light;
}

float paintLine(float d, float width) {
  return 1.-smoothstep(width*.4,width*.4+max(.068,.63*fwidth(d)),abs(d));
}

vec3 boulevard(vec2 uv, float grain, float sun, vec3 base) {
  // T junction with two lanes per direction, a crosswalk on each
  // approach, stop lines, worn thermoplastic striping and stone kerbs.
  vec2 road=laneAt(uv);
  bool turning = onApproach(uv);
  float x = abs(road.x), y = abs(road.y);
  float crossing = 1.-smoothstep(1.56,1.7,abs(x-11.6));
  float stripes = crossing*paintLine(fract(road.y/.86)-.5,.49);
  float stopBar = paintLine(x-15.,.37)*step(0.,road.x*road.y);
  float dash = step(.47,fract((road.x+1.)/9.));
  float stripe = paintLine(y-3.55,.12)*dash;
  float mask = 1.-smoothstep(7.7,7.95,y);
  // Suppress through-lane markings and kerb at the side street mouth.
  float junction = (1.-smoothstep(7.7,8.05,x))*step(-8.3,uv.y)*step(uv.y,.0);
  float paint = (stripe+paintLine(y-7.18,.16)+paintLine(y,.14))*step(15.3,x);
  paint += stopBar+stripes;
  float tracks = abs(fract((y+.25)/3.55)-.5);
  float asphalt = .072 + grain*.028 - .009*cos(tracks*25.)+.017*airNoise(uv*.27);
  vec3 colour = vec3(.87,.92,1.)*asphalt + vec3(.53,.52,.48)*min(1.,paint)*(.55+.54*grain);
  vec2 slab = abs(fract(uv*vec2(1.13,.7))-.5);
  float seams = smoothstep(.41,.49,max(slab.x,slab.y));
  vec3 paving = vec3(.194,.15,.129)*(.68+.45*grain-.21*seams);
  float kerb = paintLine(y-7.91,.28)*(1.-junction);
  colour = mix(paving,colour,max(junction,mask))+kerb*.095;
  float grate = (1.-smoothstep(.29,.37,abs(mod(road.x+6.,12.)-6.)))*paintLine(y-7.55,.38);
  colour *= 1.-.74*grate;
  float treeShadow = smoothstep(6.3,11.,y)*(.61+.36*airNoise(uv*.29));
  colour *= 1.-.76*treeShadow;
  float pool = roadsideLight(uv);
  float wet = uWet*mask;
  vec3 night = vec3(.06,.091,.14)+vec3(1.42,.67,.27)*pool;
  vec3 day = vec3(.54,.67,.84)+sun*vec3(1.1,.96,.79);
  colour *= mix(night,day,uDay*(1.-.72*uTwilight));
  colour += wet*(.032*uDay+vec3(.14,.092,.058)*pool) + uSnow*uDay*(.37-.19*mask);
  float edge = 1.-smoothstep(10.,14.,y);
  float end = turning ? smoothstep(-310.,-285.,road.x) :
    smoothstep(-112.,-92.,road.x)*(1.-smoothstep(70.,83.,road.x));
  return mix(base,colour,edge*end);
}

vec3 courts(vec2 uv, float sun, float grain, vec3 base) {
  vec2 d = abs(uv-vec2(15.,70.));
  vec2 p = vec2(d.x,abs(d.y-7.85));
  float border = max(d.x-16.8,d.y-15.7);
  float inner = step(p.y,5.5)*step(p.x,11.9);
  float lines = paintLine(p.y-5.46,.095)+paintLine(p.y-4.12,.09)+paintLine(p.x-11.86,.10);
  lines += step(p.y,4.14)*paintLine(p.x-6.4,.085)+step(p.x,6.42)*paintLine(p.y,.084);
  float mesh = paintLine(p.x,.22)*step(p.y,6.);
  vec3 sport = mix(vec3(.06,.123,.096),vec3(.059,.14,.139),inner);
  sport *= .84+.21*grain+.07*airNoise(uv*.37);
  sport += .58*inner*min(1.,lines)+.18*mesh;
  sport *= .54+.54*smoothstep(-.2,2.8,-border);
  sport = mix(sport,vec3(.067,.063,.053),smoothstep(-.1,.14,border));
  sport += .19*paintLine(border-.26,.14);
  sport = (sport + .28*uSnow)*mix(vec3(.078,.096,.129),vec3(.48,.63,.75)+sun*.61,uDay);
  return mix(base,sport,1.-smoothstep(.41,1.6,border));
}

vec3 concourse(vec2 uv, float sun, float grain, vec3 base) {
  // The overhead photograph contains roofs and shadows displaced from
  // their footprints. Replace these double images on the near blocks.
  vec2 distanceToEdge = abs(uv-vec2(21.,-78.))-vec2(107.,118.);
  float edge = max(distanceToEdge.x,distanceToEdge.y);
  if (edge>22.) return base;
  vec2 slab = abs(fract(uv*vec2(.74,1.18))-.5);
  vec2 band = abs(mod(uv+4.,8.)-4.);
  float mortar = smoothstep(.415,.497,max(slab.x,slab.y));
  float stone = .094+.043*grain+.026*airNoise(uv*.17)-.023*mortar;
  stone += .042*paintLine(min(band.x,band.y),.36);
  vec3 tile = vec3(1.13,1.,.91)*stone;
  vec2 bed = abs(mod(uv-vec2(19.,4.)+vec2(8.,12.),vec2(16.,24.))-vec2(8.,12.));
  float planting = max(bed.x-2.,bed.y-8.);
  float avenue = step(.0,uv.x)*step(uv.x,24.)*step(uv.y,-24.);
  tile=mix(tile,vec3(.034,.054,.028)*(.51+grain),avenue*step(planting,.0));
  tile+=.08*avenue*paintLine(planting,.39);
  // Service loop around the office forecourt and visitor lot.
  vec2 loop = abs(uv-vec2(14.,28.))-vec2(23.,13.);
  float lane = abs(max(loop.x,loop.y));
  tile=mix(tile,vec3(.068,.071,.073)*(.8+.31*grain),1.-smoothstep(2.1,2.3,lane));
  tile+=.18*paintLine(lane-2.3,.14);
  vec3 lit = (tile+.34*uSnow)*(.49+.64*sun+.23*uWet);
  vec3 pools = (tile+.05*uWet)*(vec3(.086,.12,.14)+vec3(1.,.58,.24)*roadsideLight(uv));
  vec3 colour = mix(pools,lit,uDay*(1.-.72*uTwilight));
  return mix(colour,base,.13+.87*smoothstep(.0,22.,edge));
}

vec3 plazaGround(vec3 world, float sun, float grain, vec3 base) {
  vec2 uv = avenueAt(world);
  base = concourse(uv,sun,grain,base);
  vec2 map = (world.xz+vec2(128.,235.))/256.;
  vec2 border = smoothstep(vec2(.0),vec2(.04),min(map,1.-map));
  float ao = textureLod(uCanopy,map,0.).r*border.x*border.y;
  float shade = textureLod(uCanopy,map+uSunDir.xz*.026/max(.3,uSunDir.y),0.).r*border.x*border.y;
  float parking = max(abs(uv.x-13.)-18.,abs(uv.y-30.)-9.);
  vec2 bay = vec2(fract(uv.x/2.6),abs(uv.y-30.));
  float stripe = paintLine(bay.x-.5,.036)*step(3.5,bay.y)*step(bay.y,8.4);
  vec3 lot = vec3(.078,.081,.087)*(.74+.39*grain)+.28*stripe;
  lot *= mix(vec3(.1,.072,.055),vec3(.58,.65,.76)+sun*.44,uDay);
  base = mix(base,lot,1.-smoothstep(-.16,1.,parking));
  vec3 road = boulevard(uv,grain,sun,base);
  return courts(uv,sun,grain,road)*(1.-.67*ao)*(1.-.63*sun*shade);
}
`;
