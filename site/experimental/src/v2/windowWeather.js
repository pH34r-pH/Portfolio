// World-space capillary beads, larger moving drops and the clear tracks
// they leave. All lengths are measured on the outside of the glazing.
export const WINDOW_WEATHER = /* glsl */ `
vec3 bead(vec2 p, float frequency, float pixelSize) {
  vec2 field = p * frequency;
  vec2 cell = floor(field);
  float n = hash21(cell);
  vec2 center = vec2(hash21(cell+31.4),hash21(cell+12.5));
  vec2 q = fract(field)-(.20+.60*center);
  float radius = (.043 + .104*n*n)*(.56+.44*uFilm);
  q /= radius;
  q.x += .19*q.y*(2.*center.x-1.) + .047*sin(4.*q.y+6.28*n);
  q.y *= .78+.36*center.y+.10*clamp(q.x,-1.,1.);
  float px = pixelSize * frequency / radius;
  float aa = clamp(px*.59,.09,.94);
  float cover = 1.-smoothstep(1.-aa,1.+aa,length(q));
  float attached = smoothstep(.77-.62*uFilm,.94-.62*uFilm,hash21(cell-8.7));
  return vec3(q, min(1.,2.1/max(px,.001))*cover*attached);
}

vec4 runoff(vec2 p, float pixelSize) {
  float x = p.x * 9.5;
  float column = floor(x);
  float n = hash21(vec2(column,11.));
  float t = uTime * (.084 + .18*n);
  float y = p.y + t + .024*sin(12.*t+n*16.);
  vec2 cell = vec2(column,floor(y));
  float seed = hash21(cell);
  float dy = fract(y)-.285;
  float dx = (fract(x)-.25-.50*seed)/9.5;
  dx += .002*sin(32.*p.y+column) + .00074*sin(73.*p.y+seed);
  dx += uWind*.019*clamp(dy,-.03,.14);
  float radius = .0038+.0027*n;
  vec2 q = vec2(dx,dy*.68) / radius;
  float aa = clamp(pixelSize*.58/radius,.08,.92);
  float body = 1.-smoothstep(1.-aa,1.+aa,length(q));
  float trail = smoothstep(0.,.014,dy)*(1.-smoothstep(.065,.42,dy));
  float taper = smoothstep(.62-.55*uRainAmt, .8-.55*uRainAmt,seed);
  float streak = trail*(1.-smoothstep(.04,.48,abs(q.x)));
  // Tail fragments remain fixed on the pane as the head accelerates.
  float beads = smoothstep(.03,.27,hash21(vec2(column,floor(p.y*126.))));
  float breakup = beads*(1.-smoothstep(.28,.5,abs(fract(p.y*126.)-.5)));
  float film = body + streak*(.26+.56*breakup);
  float cleared = 1.-smoothstep(.3,1.4,abs(q.x));
  return vec4(q.x, mix(q.y,0.,step(.01,streak)),film,cleared*trail)*vec4(1.,1.,taper,taper);
}

void wetGlass(vec2 pane, float size, vec3 ray, inout vec3 col, inout float alpha) {
  // Stagger the pinned beads and break up the alignment of adjacent
  // runners. This field stays put while the water moves down the glass.
  pane += vec2(.004,.003)*sin(18.*pane.yx + 6.*pane.xy);
  vec3 drops = bead(pane,33.,size);
  vec3 small = bead(pane+.24,68.,size);
  if (small.z > drops.z) drops = small;
  vec4 run = runoff(pane,size);
  // Coalesce the two menisci as a runner touches a pinned bead.
  // Blend slopes in the neck, then clear small drops along its wake.
  float dry = smoothstep(.02,.32,uFilm)*max(0.,uFilm-uRainAmt);
  float edge = smoothstep(.65,1.,length(drops.xy))*drops.z*dry;
  col += vec3(.064,.059,.053)*edge;
  alpha += (1.-alpha)*.13*edge;
  drops.z *= 1.-run.w;
  float neck = min(run.z,drops.z);
  float join = run.z/max(.001,run.z+drops.z);
  drops.xy = mix(drops.xy,run.xy,join);
  drops.z = min(1.,max(run.z,drops.z)+.52*neck);
  float cover = drops.z*smoothstep(.02,.21,uFilm);
  if (cover < .005) return;
  vec2 uv = gl_FragCoord.xy / max(uResolution,vec2(1.));
  vec2 n = clamp(drops.xy,-1.,1.);
  // Project a deflected ray in the camera basis, so the lens rotates
  // with each bead and its optical power tracks the zoom of the camera.
  float rim = smoothstep(.36,1.,dot(n,n));
  vec3 bent = ray - vec3(n,0.)*(.020+.011*rim);
  vec4 projected = uMirrorVP*vec4(bent,0.);
  vec2 coord = uv + .5*(projected.xy/projected.w - mirrorPos.xy/mirrorPos.w);
  vec2 margin = min(coord,1.-coord);
  vec3 lens = texture2D(uRefractTex,mix(uv,coord,smoothstep(.0,.008,min(margin.x,margin.y)))).rgb;
  vec2 caustic = n - vec2(.10,-.55) + .28*ray.xy;
  float catchlight = exp(-dot(caustic,caustic)*17.);
  float sky = mix(1.,.18,clamp(uNightVis,0.,1.));
  lens *= .83-.66*rim;
  lens += vec3(.93,.98,1.)*sky*(catchlight*1.23+max(0.,-n.y)*.16);
  // Beads are outside the sealed unit. Displace only transmitted light,
  // retaining the reflection from the dry interior glass over each bead.
  float transmission = (1.-alpha)*cover*.91;
  col += lens*transmission;
  alpha += transmission;
}

void condensation(vec2 p, inout vec3 col, inout float alpha){
  vec2 edge = min(p,1.-p);
  float frame = min(edge.x,abs(abs(p.x-.5)-.32));
  float facets = hash21(floor(p*vec2(223.,146.)));
  float pattern = .007*sin(155.*p.x+sin(41.*p.y)*2.)+.009*facets;
  float frost = 1.-smoothstep(.001,.036+pattern,min(frame,edge.y));
  float sill = 1.-smoothstep(.0,.088+pattern,p.y);
  float fog = smoothstep(.36,.87,uFogAmt);
  float band = (frost*.37+sill*.28)*uSnowAmt + fog*(.10*frost+.11*sill);
  band *= 1.-alpha;
  col += vec3(.58,.73,.82)*band*(.69+facets*.53)*(1.-.77*clamp(uNightVis,0.,1.));
  alpha += band*.69;
}
`;
