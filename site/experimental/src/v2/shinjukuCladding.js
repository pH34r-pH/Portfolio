// Neighbouring elevations reuse the district's existing registered plate.
// Coordinates are in original 2048 × 1536 pixels on both texture tiers.
export const cladding = /* glsl */ `
// Derivatives are taken on the continuous facade, before choosing a run
// of windows. Otherwise one pixel that straddles the join samples a mip
// containing half of Tokyo.
vec2 broaden(vec2 gradient, vec2 spread) {
  float norm = max(1.e-12,dot(gradient,gradient));
  vec2 width = gradient*spread;
  return gradient*sqrt(1.+dot(width,width)/(norm*norm));
}

vec3 bayPhoto(vec2 pixel, vec2 grid, vec2 pitch, vec2 spread) {
  vec2 scale = pitch / vec2(SIZE.x,-SIZE.y);
  return textureGrad(uPlateDay,vec2(pixel.x/SIZE.x,1.-pixel.y/SIZE.y),
                     scale*broaden(dFdx(grid),spread),scale*broaden(dFdy(grid),spread)).rgb;
}

// Rectify the two neighbouring elevations independently. Bay spacing is a
// rational function of column number under perspective. The rise in floor
// pitch across the image and the small vertical lean are both measurable.
vec3 panelPhoto(vec2 grid, float seed, float atEye, bool stone, vec2 spread) {
  vec2 tile = floor(grid/vec2(stone ? 5. : 8., 4.));
  float run = airNoise(tile + floor(seed*129.));
  // Preserve the donor's broad vertical lighting gradient. Select a
  // complete floor at a time, independent of the facade's random origin.
  float level = floor(grid.y)-floor(atEye);
  float variation = airNoise(vec2(floor(grid.y),seed*71.+.5));
  float source = clamp(.77*level,-16.,15.) + (variation-.5)*3.;
  float row = floor(source+.5)+fract(grid.y)-.5;
  if (stone) {
    float i = mod(grid.x,5.)-.5 + floor(10.99*run);
    float x = 1221.25 + 16.76*i/(1.-.0095*i);
    float pitch = 29.32 - .0146*(1517.-x);
    float y = 707.65 + pitch*row;
    x -= .011*(y-650.);
    return bayPhoto(vec2(x,y),grid,vec2(16.76+.021*(x-1221.),pitch),spread);
  }
  float i = mod(grid.x,8.) + 1. + floor(26.99*run);
  float x = 518.4 + 3.96*i/(1.-.00485*i);
  float pitch = 22.46 - .0201*(694.-x);
  float y = 707.8 - .018*(x-524.) + pitch*row - .006*row*row;
  x -= .0056*(y-650.);
  return bayPhoto(vec2(x,y),grid,vec2(3.96+.010*(x-518.),pitch),spread);
}

// The plate cuts through a white spandrel on Island Tower. Measured over
// 25 floors, its ribbon centres at the left edge are 708.45 + 47.137*n
// - .02424*n*n pixels. Invert at the edge, then continue in metres.
vec3 islandPhoto(vec3 world, out vec2 grid, vec2 spread) {
  float x = CENTER.x + 1444.52*world.x/max(.1,EYE.z-world.z);
  float across = dot(world.xz-vec2(-87.753,-125.59),vec2(.98067,-.19565));
  float row = (1.044-world.y)/4.039;
  row += .000515*row*row + (.000371*row-.000327)*clamp(x,-18.,55.);
  grid = vec2(across/1.76,row+.5);
  // Above the frame the same vertical core and vents continue up
  // the return wall, mirrored around its uppermost horizontal joint.
  if (x>44.) {
    vec2 px = CENTER + vec2(world.x,EYE.y-world.y)*1444.52/(EYE.z-world.z);
    px.y = abs(px.y);
    return bayPhoto(px,grid,vec2(22.,43.),spread);
  }
  float sx = 1. + 39.*abs(fract(across/6.1+.5)*2.-1.);
  float n = floor(row+.5);
  if (n < -9.) row += 6.*ceil((-9.-n)/6.);
  if (n > 14.) row -= 4.*ceil((n-14.)/4.);
  float sy = 708.45+.0154*sx+(47.137-.02324*sx)*row-.02424*row*row;
  vec3 photo = bayPhoto(vec2(sx,sy),grid,vec2(22.,47.),spread);
  return photo*(1.-.78*smoothstep(13.,20.,n));
}

// A ray reflected in a pane moves against the opposite skyline. Give it
// its own footprint and optical blur, independent of the in-focus frame.
vec3 paneReflection(vec3 ray, vec3 normal, float seed, float glassSeed, float footprint) {
  vec3 r = reflect(ray,normal);
  float azimuth = dot(r.xz,vec2(normal.z,-normal.x));
  vec2 px = vec2(1024.+670.*azimuth+470.*(seed-.5),705.-1080.*r.y);
  px += vec2(7.,4.)*(glassSeed-.5);
  vec2 uv = clamp(px/SIZE,.01,.99);
  float width = float(textureSize(uPlateDay,0).x);
  float blur = log2(max(1.,width*(.00165+.009*footprint)));
  return textureLod(uPlateDay,vec2(uv.x,1.-uv.y),blur).rgb;
}

vec3 cladding(vec3 world, vec3 normal, float sun, float spread) {
  float seed = vSurface.y;
  bool island = vSurface.x==5.;
  // The two faces immediately alongside the window. Align the corner
  // posts to their surveyed 59.8 m frontage and 18.8 + 33.6 m setback.
  bool east = abs(seed-.236068)<.0001;
  bool west = abs(seed-.124612)<.0001;
  bool stone = west || (!island && seed>.53);
  vec2 along = normalize(vec2(normal.z,-normal.x)+.00001);
  float bay = stone ? 2.31+.65*seed : .94+.71*seed;
  float height = 3.38+.71*seed;
  float atEye = seed*91.;
  vec2 grid = vec2(dot(world.xz,along)/bay, -world.y/height) + atEye;
  float post = 0.;
  float fascia = 0.;
  if (east || west) {
    float x = east ? dot(world.xz-vec2(75.417,-93.949),vec2(.7338,.6794))
                   : dot(world.xz-vec2(-120.809,-14.089),vec2(-.164,-.98646));
    float edge = east ? min(x,59.797-x) : min(min(x,52.8-x),abs(x-18.95));
    post = 1.-smoothstep(.33,.52,edge);
    float top = east ? 11.64 : -7.96;
    float below = top-world.y;
    fascia = 1.-smoothstep(.75,.90,below);
    height = east ? 3.97 : 4.165;
    atEye = (top-.85)/height;
    grid = vec2(x/(east ? 59.797/56. : 2.646),(below-.85)/height);
  }
  vec2 pitch = island ? vec2(1.76,4.039) : vec2(bay,height);
  if (east || west) pitch.x = east ? 59.797/56. : 2.646;
  vec2 cellSpread = spread/pitch;
  vec3 photo = vec3(.0);
  if (island) photo = islandPhoto(world,grid,cellSpread);
  else photo = panelPhoto(grid,seed,atEye,stone,cellSpread);

  // Match the recessed openings in the donor, including the shadow
  // beneath the lintel. Fade all sub-pixel profiles towards area coverage.
  vec2 pixel = max(fwidth(grid),.001);
  vec2 w = sqrt(pixel*pixel+cellSpread*cellSpread);
  vec2 cell = fract(grid)-.5;
  vec2 bounds = island ? vec2(.48,.202) : stone ? vec2(.257,.285) : vec2(.415,.32);
  vec2 mask = 1.-smoothstep(bounds-w*.55,bounds+w*.55,abs(cell));
  mask = mix(mask,bounds*2.,smoothstep(vec2(.35),vec2(.95),w));
  float glass = mask.x*mask.y;
  float light = dot(photo,LUMA);
  if (!island && !stone) glass *= smoothstep(.006,.054,light);
  vec2 suite = vec2((grid.x+.5)*(stone ? .5 : .25),grid.y)+floor(seed*77.);
  float blinds = airNoise(floor(suite)+31.);
  float pane = airNoise(floor(grid)+89.);
  float elevation = smoothstep(-101.,32.,world.y);
  vec3 ray = normalize(world-cameraPosition);
  float grazing = pow(1.-clamp(abs(dot(ray,normal)),0.,1.),5.);
  vec3 finish = stone ? mix(vec3(.82,.78,.71),vec3(.72,.86,.99),seed)
                      : mix(vec3(.57,.81,1.),vec3(.82,.81,.76),seed);
  vec3 body = island ? photo : photo*finish;
  // Alternate courses of recessed glazing, end bays and pale piers.
  // Keep the west concrete wall warm and pitted and the east office
  // cooler, with roller blinds at different drops on each circuit.
  float level=airNoise(vec2(seed*47.,floor(grid.y)));
  float shade = smoothstep(.22,.68,blinds+.24*(level-.5));
  float down = 1.-smoothstep(.86*shade-w.y,.88*shade+w.y,fract(grid.y));
  if (!island) {
    float reveal = smoothstep(-.32,-.15,cell.y)*smoothstep(-.27,-.18,cell.x);
    if (stone) {
      vec2 tile = abs(fract(grid*vec2(2.,1.)+vec2(.23,.0))-.5);
      float seam = smoothstep(.43,.5,max(tile.x,tile.y));
      body *= (.91+.19*level-.13*seam)*mix(vec3(1.06,.996,.93),vec3(.94,.97,1.),seed);
      body *= 1.-glass*.63*(1.-reveal);
    } else {
      // A steel vertical at each group of four bays catches the sky.
      float edge = abs(fract(grid.x*.25+.5)-.5);
      float postLine = 1.-smoothstep(.012,.032+w.x*.07,edge);
      body *= .64+.39*level+.12*blinds;
      body += vec3(.051,.059,.075)*postLine;
    }
  }
  float frame = max(post,fascia);
  if (frame>0.) {
    // A metal coping catches the sky above a dark seal at the roof line.
    float lip = smoothstep(.57,.91,fascia);
    body = mix(body,(stone ? vec3(.21,.21,.19) : vec3(.029,.038,.049))*(.6+.74*lip),frame);
    glass *= 1.-frame;
  }
  if (uDay>.001) {
    vec3 opposite = paneReflection(ray,normal,seed,pane,w.y);
    float reflection = (.19+.53*grazing+.09*uWet)*(1.-.71*uCover);
    vec3 glassTone = vec3(.62,.77,.92)*(.59+.41*blinds+.19*pane);
    vec3 inside = body*glassTone;
    if (!island) inside = mix(inside,vec3(.183,.172,.154)*(.41+.54*level),down*.57);
    body = mix(body,mix(inside,opposite*glassTone,reflection),glass);
  }

  float exposure = island ? .38 : max(0.,dot(normal,uSunDir));
  float direct = exposure*sun*elevation*(1.-.78*glass);
  vec3 sky = mix(vec3(.82,1.04,1.31),vec3(.56,.73,.90),uCover);
  vec3 day = body*(sky*(1.34-.66*uCover-.21*uRain) + vec3(2.36,1.96,1.42)*direct);
  vec3 sunset = body*(vec3(.24,.35,.60) + vec3(1.46,.65,.22)*direct);
  float daylight = uDay*(1.-.65*uTwilight);
  vec3 lamps = vec3(0.);
  if (daylight<1.) {
    float aperture = glass*(.24+.44*blinds)*(.78+.4*pane)*(1.-.47*down);
    lamps = officeLight(suite,aperture,w*vec2(stone ? .5 : .25,1.),vec3(0.))+body*vec3(.018,.026,.047);
  }
  return mix(day,sunset,uTwilight)*max(daylight,.37*uTwilight)+lamps*(1.-daylight)*(1.-daylight);
}
`;
