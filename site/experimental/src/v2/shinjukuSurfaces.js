import { cladding } from './shinjukuCladding.js';
import { exposureGLSL } from './sourceBalance.js';

// Correlated wetting. Rain does not wet a facade or a pane uniformly:
// sheltered bays stay dry, ledges collect water and runoff follows the
// same columns down a building. A low-frequency field sets where water
// adheres, a column term carries it downward, and evaporation retreats
// from the exposed edges first as uWet falls. airNoise is the shared
// value noise of shinjukuAir.js. Also usable by the glazing shaders
// (windowWeather) to cluster drops: wetCluster(p) in [0,1].
export const wettingGLSL = /* glsl */ `
float wetCluster(vec2 p) {
  float broad = airNoise(p * vec2(.0061, .0023));
  float detail = airNoise(p * vec2(.023, .011) + 17.);
  return clamp(.68 * broad + .32 * detail, 0., 1.);
}
// p in plate pixels (y down), wet in [0,1]. Returns coverage in [0,1].
float wetField(vec2 p, float wet) {
  if (wet<.001) return 0.;
  float adhesion = wetCluster(p);
  // Runoff columns: narrow in x, long in y, seeded at the wet bays above.
  float column = airNoise(vec2(p.x * .09, p.y * .0042 + floor(p.x * .09) * 3.1));
  float runoff = smoothstep(.55, .85, column) * smoothstep(.35, .65, wetCluster(p - vec2(0., 60.)));
  float coverage = max(adhesion, .8 * runoff);
  // Drying retreats toward the most adhesive areas.
  return smoothstep(1. - wet, 1.08 - .6 * wet, coverage);
}
`;

// Scene-linear daylight and registered night exposures, including the
// neighbouring streets outside the photograph's 71-degree horizontal field.
export const surfaces = /* glsl */ `
// The plate shares the room's pre-exposure (sourceBalance.js). Skylight on
// the interior and the sky seen through the glass use one gain, so a bright
// exterior genuinely out-exposes the charcoal room instead of being dimmed
// on its own curve.
${exposureGLSL}
${wettingGLSL}
// Fit to the mullions on the 2048x1536 plate. Each floor has a different
// screen-space pitch on either side of the Mitsui corner. Keep emitters in
// facade coordinates so the lights stick to the glass during parallax.
vec2 windowGrid(vec2 px, bool mitsui) {
  if (mitsui) {
    float pitch = 22.46 - max((px.x-694.)*.0135,(694.-px.x)*.0201);
    float row = (px.y-727.)/pitch+.5 - max(px.x-686.,0.)*.00066
              + .17*smoothstep(840.,1170.,px.y);
    float x = px.x + .006*(px.y-650.) - 518.;
    float pane = x < 173. ? x/(3.96+.00485*x) : 36.+(x-173.)/(5.64-.0057*(x-173.));
    return vec2(pane*.20, row);
  }
  float x = px.x-1220.+.011*(px.y-650.);
  float row = (px.y-720.)/(29.32-.0146*(1517.-px.x))+.95;
  return vec2((x/(16.76+.0095*x)+.5)*.5, row);
}

// The black tower has reflective ribbons behind dark mullions. The stone
// tower is the inverse, with dark punched windows in pale concrete. Use the
// photo for the fine aperture edges and exclude opaque service cores.
float glazing(vec2 px, float luma, bool mitsui) {
  if (mitsui) {
    float x = px.x+.006*px.y;
    float core = smoothstep(763.,767.,x)-smoothstep(843.,847.,x);
    float roof = 115.+max((694.-px.x)*.55,(px.x-694.)*.45);
    float base = 1248.-abs(px.x-694.)*.48;
    return (1.-core)*smoothstep(roof,roof+12.,px.y)*(1.-smoothstep(base-10.,base,px.y))
         * smoothstep(.024,.117,luma);
  }
  float x = px.x+.011*(px.y-650.);
  float face = smoothstep(1211.,1215.,x)-smoothstep(1497.,1501.,x);
  // Measured local stone reflectance drops by nearly 2.5 stops toward
  // the street. A fixed threshold makes that shaded cladding emit light.
  float concrete = max(.155,.835-.00060*px.y);
  return face*(1.-smoothstep(1330.,1380.,px.y))*(1.-smoothstep(.38,.78,luma/concrete));
}

// One suite spans five ribbons at Mitsui or two punched openings at Sumitomo.
// Select an oblique view per suite, dithering between adjacent elevations
// in building coordinates so that the ceiling never switches as we walk.
vec3 officeTransfer(vec2 grid, bool mitsui, float side, float blinds, vec2 span) {
  if (max(span.x,span.y)>=1.) return vec3(0.);
  vec2 suite = floor(grid);
  float choice = fract(blinds*15.86+dot(suite,vec2(.382,.717)));
  float jitter = fract(blinds*71.13);
  float band = mitsui ? step(.5,side)*5.+clamp(floor(suite.y/11.+2.+jitter),0.,4.)
                      : 10.+clamp(floor(suite.y/9.+2.5+jitter),0.,5.);
  vec2 tile = vec2(floor(choice*8.),band);
  vec2 local = clamp((fract(grid)-vec2(0.,.19))/vec2(1.,.65),0.,1.);
  // Four replicated texels isolate each tile through mip 3. Derive LOD
  // before fract(), including optical broadening in rain and fog.
  vec2 uv = (tile*vec2(64.,32.)+4.+local*vec2(56.,24.))/512.;
  float lod = clamp(log2(max(1.,max(span.x*56.,span.y*37.))),0.,3.);
  return textureLod(uHeights,uv,lod).gba;
}

// The off-plate district and the loading fallback retain analytic lamps.
// Both representations converge to the same floor-averaged energy.
float suitePower(vec2 suite, vec2 footprint, vec3 room) {
  float level = airNoise(vec2(35.,floor(suite.y)));
  float spread = .19+.46*level;
  float bulb = .36+2.4*level;
  float stripArea = .16*.76;
  // Integrated shade transmittance across a uniformly varied blind.
  float mean = spread*(.14+.86*.505)+bulb*stripArea*(.505-.55*(9./70.)+.28*(.26+.15*level-.5));
  if (room.r>0.) {
    float flux = spread*1.41*room.g+bulb*1.18*room.b;
    return mix(flux,mean,smoothstep(.12,.62,max(footprint.x,footprint.y)));
  }
  vec2 paneSpan = footprint*vec2(4.,1.);
  float panes = 1.-smoothstep(.35,1.,max(paneSpan.x,paneSpan.y));
  if (panes<=0.) return mean;
  vec2 pane = suite*vec2(4.,1.);
  float cover = airNoise(floor(pane)+vec2(19.,37.));
  vec2 at = fract(pane);
  float fixtures = 1.-smoothstep(.08,.32,max(paneSpan.y,paneSpan.x*.5));
  float strip = 1.-smoothstep(.035,.125,abs(at.y-(.26+.15*level)));
  float lit = strip*smoothstep(.02,.22,min(at.x,1.-at.x));
  float shade = smoothstep(.22,.77,cover+.28*(at.y-.5));
  float power = spread*(.14+.86*shade)+bulb*shade*shade*mix(stripArea,lit,fixtures);
  return mix(mean,power,panes);
}

vec3 officeLight(vec2 suite, float aperture, vec2 footprint, vec3 room) {
  if (aperture<=0.) return vec3(0.);
  // Desks share a circuit. Keep an independently varied colour temperature
  // on each floor, with fewer occupied suites after midnight.
  vec2 atlas = (floor(suite)+smoothstep(.84,1.,fract(suite))+.5)/128.;
  float seed = textureLod(uClouds,atlas,0.).r;
  float kelvin = textureLod(uClouds,vec2(.75,atlas.y)+.21,0.).r;
  float late = smoothstep(-.25,.91,cos((uHour-2.)*.261799));
  // Independent occupancy intervals, stable within each suite. Crossfade
  // a relay over a fraction of a second without a building-wide pulse.
  float clock = uTime*(.0031+.007*kelvin) + seed*57.;
  float shift = floor(clock);
  vec2 cycles = fract((shift+vec2(0.,1.)+seed*67.3)*.618034);
  float change = mix(cycles.x,cycles.y,smoothstep(.994,1.,fract(clock)));
  float on = smoothstep(.34,.51,seed-.36*late+.19*(change-.5));
  vec3 lamp = mix(vec3(1.,.54,.24),vec3(.61,.85,1.),smoothstep(.13,.87,kelvin));
  float power = on>0. ? suitePower(suite,footprint,room) : 0.;
  return lamp * aperture * (.009+on*power*(.42+.60*seed));
}

vec3 facade(vec2 p, vec2 base, vec3 day, vec3 night, float field, float pixelWidth) {
  vec2 px = p * vec2(2048.,1536.);
  bool mitsui = vSurface.x==3.;
  bool stone = vSurface.x==4.;
  float luma = dot(day,LUMA);
  float sun = sin((clamp(uHour,5.5,20.)-11.)*.207);
  float overcast = smoothstep(.16,.98,uCover);
  float facing = .38;
  float glass = 0.;
  float openSky = 1.-smoothstep(.43,.75,p.y);
  // Suppress traced white rooflines on the distant plate. Keep a few
  // high-luminance signs, and preserve the blue skylight on unlit masonry.
  vec3 lamps = vec3(0.);
  if (!mitsui && !stone && (uDay<1. || uTwilight>.001)) {
    float intensity = dot(night,LUMA);
    float zone = airNoise(px*vec2(.034,.093));
    lamps = night*mix(vec3(.59,.65,.84),vec3(.15,.14,.16),smoothstep(.009,.30,intensity));
    lamps *= .24+.85*zone+2.1*smoothstep(.78,.94,zone);
    lamps += day*vec3(.011,.014,.023)*(.19+.81*openSky);
  }
  if (mitsui || stone) {
    float side = mitsui ? smoothstep(688.,694.,px.x+.005*px.y)
                        : smoothstep(1522.,1527.,px.x+.015*px.y);
    facing = mix(.24-.62*sun,.22+.72*sun,side);
    openSky = 1.-smoothstep(.25,.85,p.y);
    glass = glazing(px,luma,mitsui);
    vec2 grid = windowGrid(px,mitsui);
    float blinds = textureLod(uClouds,(floor(grid)+.5)/128.,0.).r;
    vec2 span = pixelWidth/(mitsui ? vec2(23.,21.) : vec2(36.,27.));
    vec3 room = glass>0. ? officeTransfer(grid,mitsui,side,blinds,span) : vec3(0.);
    // Offset the sky seen through the glass relative to the tower itself.
    // Thicker low cloud reduces the blue cast and contrast of the reflection.
    vec2 reflection = vec2(p.x+.75*(base.x-p.x)+.16*side, p.y+.65*(base.y-p.y));
    float cloud = textureLod(uClouds,reflection*vec2(.32,.15),0.).r;
    float reflected = openSky*(.46+.49*cloud)*(1.-.73*overcast)*(1.-.48*side);
    float detail = room.r>0. ? 1.-smoothstep(.12,.62,max(span.x,span.y)) : 0.;
    float shade = 1.+.58*(room.r-.45)*detail*(1.-reflected);
    vec3 wall = stone ? vec3(1.12,1.05,.94) : vec3(1.);
    day *= mix(wall,mix(vec3(.98,.98,.94),vec3(.42,.77,1.12),reflected)
             * (.72+.43*blinds)*shade,glass);
    if (uDay < 1. || uTwilight > .001) {
      float aperture = mitsui ? .19+1.62*luma : .89-1.22*luma;
      vec3 ambient = day*vec3(.024,.032,.052) + vec3(.006,.009,.016)*(.19+.81*reflected);
      lamps = ambient + officeLight(grid,glass*max(.08,aperture),span,room);
    }
  }
  // Daylight reaches the tops of the towers, while the street stays in
  // skylight. Occlusion rolls off independently on each side of the canyon.
  float direct = max(0.,facing)*field*openSky*(1.-.75*glass);
  vec3 tint = mix(vec3(.82,1.04,1.31),vec3(.56,.73,.90),uCover);
  vec3 lit = day * (tint*(1.34-.66*uCover-.21*uRain) + vec3(2.36,1.96,1.42)*direct);
  vec3 sunset = day * (vec3(.24,.35,.60) + vec3(1.46,.65,.22)*direct);
  float daylight = uDay * (1.-uTwilight*.65);
  vec3 col = mix(lit,sunset,uTwilight);
  float floors = vSurface.z*smoothstep(.70,.93,p.y);
  // Wet asphalt retains a cool sky reflection around the warmer sodium lamps.
  col += floors * (vec3(.09,.13,.16)*uWet + vec3(.28,.31,.36)*uSnow);
  // Wet masonry darkens where water adheres and glass gains a sky sheen.
  // Night catchlights brighten the same clusters, so streaks read as one
  // body of water by day and night.
  float wetting = wetField(px, uWet);
  col *= 1. - .26 * wetting * (1. - glass);
  col += wetting * glass * openSky * tint * day * .18;
  float lightLevel = (1.-daylight)*(1.-daylight);
  lamps *= 1. + .45 * wetting;
  float exposure = exteriorExposure(uDay, uTwilight, overcast);
  return col*max(daylight,.37*uTwilight)*exposure + lamps * lightLevel;
}


${cladding}

struct BeaconFilter {
  vec2 core;
  vec2 halo;
  vec2 energy;
};

float beacon(vec2 delta, float offset, BeaconFilter filterShape) {
  vec2 d = delta*delta;
  float halo = dot(d,filterShape.halo);
  // At this radius both lobes together contribute less than 3e-8.
  if (halo>=16.) return 0.;
  float cycle = fract(uTime*.69+offset);
  float pulse = .36+.64*(1.-smoothstep(.015,.19,abs(cycle-.27)));
  return pulse*dot(filterShape.energy,exp(-vec2(dot(d,filterShape.core),halo)));
}

vec3 obstructionLights(vec2 px, vec2 footprint) {
  // Approximate the pixel box by its second moments. For exp(-a*x*x),
  // convolution adds twice the pixel variance to the inverse coefficient.
  // Renormalise both lobes so a subpixel lamp retains its integrated flux.
  vec2 variance = footprint/6.;
  vec2 wide = 1./.027+variance;
  float reach = 4.*sqrt(wide.y);
  if (px.y>660.+reach || px.y<19.-reach) return vec3(0.);
  vec2 core = 1./(1./.33+variance), halo = 1./wide;
  vec2 energy = vec2(3.8/.33,.19/.027)*sqrt(vec2(core.x*core.y,halo.x*halo.y));
  BeaconFilter f = BeaconFilter(core,halo,energy);
  float red = 0.;
  // Bands overlap for a broad footprint. Each lamp retains its own phase.
  if (px.y<=161.+reach) {
    red += beacon(px-vec2(750.,24.),.11,f)+beacon(px-vec2(670.,19.),.11,f);
    red += beacon(px-vec2(521.,161.),.11,f)+beacon(px-vec2(901.,143.),.11,f);
  }
  if (abs(px.y-307.)<=reach) red += beacon(px-vec2(460.,307.),.84,f);
  if (px.y>=565.-reach) {
    red += beacon(px-vec2(1144.,598.),.52,f)+beacon(px-vec2(1144.,568.),.52,f);
    red += beacon(px-vec2(981.,611.),.37,f)+beacon(px-vec2(1798.,645.),.28,f);
    red += beacon(px-vec2(952.,616.),.37,f)+beacon(px-vec2(1048.,660.),.06,f);
    red += beacon(px-vec2(1952.,646.),.28,f)+beacon(px-vec2(349.,654.),.46,f);
    red += beacon(px-vec2(1648.,565.),.78,f);
  }
  return vec3(1.,.012,.003) * red * (1.-uDay+.7*uTwilight);
}
`;
