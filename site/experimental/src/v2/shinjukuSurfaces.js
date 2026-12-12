import { cladding } from './shinjukuCladding.js';

// Scene-linear daylight and registered night exposures, including the
// neighbouring streets outside the photograph's 71-degree horizontal field.
export const surfaces = /* glsl */ `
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

vec3 officeLight(vec2 suite, float aperture) {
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
  return lamp * aperture * (.017+on*(.34+.76*seed));
}

vec3 facade(vec2 p, vec2 base, vec3 day, vec3 night, float field) {
  vec2 px = p * vec2(2048.,1536.);
  bool mitsui = vSurface.x==3.;
  bool stone = vSurface.x==4.;
  float luma = dot(day,LUMA);
  float sun = sin((clamp(uHour,5.5,20.)-11.)*.207);
  float overcast = smoothstep(.16,.98,uCover);
  float facing = .38;
  float glass = 0.;
  float openSky = 1.-smoothstep(.43,.75,p.y);
  vec3 lamps = night * mix(vec3(.85,.96,1.12),vec3(.37,.40,.43),smoothstep(.018,.40,dot(night,LUMA)));
  if (mitsui || stone) {
    float side = mitsui ? smoothstep(688.,694.,px.x+.005*px.y)
                        : smoothstep(1522.,1527.,px.x+.015*px.y);
    facing = mix(.24-.62*sun,.22+.72*sun,side);
    openSky = 1.-smoothstep(.25,.85,p.y);
    glass = glazing(px,luma,mitsui);
    vec2 grid = windowGrid(px,mitsui);
    float blinds = textureLod(uClouds,(floor(grid)+.5)/128.,0.).r;
    // Offset the sky seen through the glass relative to the tower itself.
    // Thicker low cloud reduces the blue cast and contrast of the reflection.
    vec2 reflection = vec2(p.x+.75*(base.x-p.x)+.16*side, p.y+.65*(base.y-p.y));
    float cloud = textureLod(uClouds,reflection*vec2(.32,.15),0.).r;
    float reflected = openSky*(.46+.49*cloud)*(1.-.73*overcast)*(1.-.48*side);
    vec3 wall = stone ? vec3(1.12,1.05,.94) : vec3(1.);
    day *= mix(wall,mix(vec3(.98,.98,.94),vec3(.42,.77,1.12),reflected)
             * (.72+.43*blinds),glass);
    if (uDay < 1. || uTwilight > .001) {
      float aperture = mitsui ? .19+1.62*luma : .89-1.22*luma;
      vec3 ambient = day*vec3(.022,.032,.055);
      lamps = ambient + officeLight(grid,glass*max(.08,aperture));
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
  float lightLevel = (1.-daylight)*(1.-daylight);
  return col*max(daylight,.37*uTwilight) + lamps * lightLevel;
}


${cladding}

float beacon(vec2 delta, float offset) {
  float cycle = fract(uTime*.69+offset);
  float pulse = .08+.92*(1.-smoothstep(.01,.15,abs(cycle-.27)));
  float d = dot(delta,delta);
  return pulse*(1.85*exp(-.62*d)+.16*exp(-.022*d));
}

vec3 obstructionLights(vec2 px) {
  float red = beacon(px-vec2(750.,24.),.11)+beacon(px-vec2(670.,19.),.11);
  red += beacon(px-vec2(1144.,598.),.52)+beacon(px-vec2(1144.,568.),.52);
  red += beacon(px-vec2(981.,611.),.37)+beacon(px-vec2(1798.,645.),.28);
  return vec3(1.,.019,.006) * red * (1.-uDay+.7*uTwilight);
}
`;
