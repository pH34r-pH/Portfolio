export const plaza = /* glsl */ `
uniform sampler2D uCanopy;
vec3 crown(vec3 p) {
  vec2 offset = p.xz - vSurface.yz;
  float seed = airNoise(vSurface.yz);
  vec2 crop = vec2(1747.,1261.) + (seed-.5)*vec2(33.,12.) + offset*6.2;
  vec3 leaves = texture(uPlateDay,vec2(crop.x/SIZE.x,1.-crop.y/SIZE.y)).rgb;
  float tuft = airNoise(p.xz*1.35) + .55*airNoise(p.xz*5.58);
  float skirt = smoothstep(.0,2.85,p.y-EYE.y+96.);
  if (tuft+.66*skirt<.63) discard;
  float rim = 1.-smoothstep(.48,3.8,length(offset)+.75*dot(uSunDir.xz,-offset));
  float sun = cloudSun(p);
  vec3 body = mix(leaves,vec3(.063,.087,.018),.39);
  body *= (.28+tuft*tuft)*(.53+.77*seed)*(.5+1.03*rim);
  body += vec3(.34,.4,.456)*uSnow*rim*tuft;
  vec3 light = mix(vec3(.023,.026,.037),vec3(.5,.61,.72)+sun*.67,uDay);
  return body*light;
}

float paintLine(float d, float width) {
  return 1.-smoothstep(width*.4,width*.4+max(.068,.63*fwidth(d)),abs(d));
}

vec3 boulevard(vec2 uv, float grain, float sun, vec3 base) {
  // T junction with two lanes per direction, a crosswalk on each
  // approach, stop lines, worn thermoplastic striping and stone kerbs.
  bool turning = uv.y< -8.25 && abs(uv.x)<13.5;
  vec2 road = turning ? vec2(uv.y,uv.x) : uv;
  float x = abs(road.x), y = abs(road.y);
  float crossing = 1.-smoothstep(1.56,1.7,abs(x-11.6));
  float stripes = crossing*paintLine(fract(road.y/.86)-.5,.49);
  float stopBar = paintLine(x-15.,.37)*step(0.,road.x*road.y);
  float dash = step(.47,fract((road.x+1.)/9.));
  float stripe = paintLine(y-3.55,.12)*dash;
  float mask = 1.-smoothstep(7.7,7.95,y);
  float paint = (stripe+paintLine(y-7.18,.16)+paintLine(y,.14))*step(15.3,x);
  paint += stopBar+stripes;
  float tracks = abs(fract((y+.25)/3.55)-.5);
  float asphalt = .072 + grain*.028 - .009*cos(tracks*25.)+.017*airNoise(uv*.27);
  vec3 colour = vec3(.87,.92,1.)*asphalt + vec3(.53,.52,.48)*min(1.,paint)*(.55+.54*grain);
  vec2 slab = abs(fract(uv*vec2(1.13,.7))-.5);
  float seams = smoothstep(.41,.49,max(slab.x,slab.y));
  vec3 paving = vec3(.194,.15,.129)*(.68+.45*grain-.21*seams);
  float kerb = paintLine(y-7.91,.28);
  colour = mix(paving,colour,mask)+kerb*.095;
  float treeShadow = smoothstep(6.3,11.,y)*(.61+.36*airNoise(uv*.29));
  colour *= 1.-.76*treeShadow;
  vec2 lamp = vec2(mod(road.x+10.,20.)-10.,y-7.3);
  float pool = exp(-.046*dot(lamp,lamp));
  float wet = uWet*mask;
  vec3 night = vec3(.06,.091,.14)+vec3(1.42,.67,.27)*pool;
  vec3 day = vec3(.54,.67,.84)+sun*vec3(1.1,.96,.79);
  colour *= mix(night,day,uDay*(1.-.72*uTwilight));
  colour += wet*(.032*uDay+vec3(.14,.092,.058)*pool) + uSnow*uDay*(.37-.19*mask);
  float edge = 1.-smoothstep(10.,14.,y);
  float end = turning ? smoothstep(-101.,-81.,road.x) :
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

vec3 plazaGround(vec3 world, float sun, float grain, vec3 base) {
  vec2 p = world.xz-vec2(31.,-106.);
  vec2 uv = vec2(p.x+p.y,p.y-p.x)*.70710678;
  vec2 map = (world.xz+vec2(128.,235.))/256.;
  float ao = textureLod(uCanopy,map,0.).r;
  float shade = textureLod(uCanopy,map+uSunDir.xz*.026/max(.3,uSunDir.y),0.).r;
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
