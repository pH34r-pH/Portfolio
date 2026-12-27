export const SLATE_SPAN = 1.68;

// Coordinates follow the cut, in metres. A grain on an exposed facet is
// pale and takes a polish. A plucked grain leaves a dark, rough socket.
// The same footprint controls colour, slope and finish in both renderers.
export const mineralGLSL = /* glsl */ `
vec4 mineralFacet(vec2 point, float pitch, float pixel, float exposed, float cleavage) {
  float px = pixel/pitch;
  if (px >= .48) { return vec4(0.); }
  vec2 cell = vec2(.933*point.x+.36*point.y,.933*point.y-.36*point.x)/pitch;
  vec3 h = fract(floor(cell).xyx*vec3(.1031,.1030,.0973));
  vec3 j = h+dot(h,h.yzx+33.33);
  vec3 seed = fract((j.xxy+j.yzz)*j.zyx);
  float size = .091+.154*fract(seed.x*17.+seed.y*7.);
  float visible = 1.-smoothstep(.52,1.95,px/size);
  vec2 centre = .5+(seed.xy-.5)*(.93-2.*size);
  vec2 localCell = fract(cell);
  vec2 delta = localCell-centre;
  vec2 grain = vec2(.933*delta.x-.36*delta.y,.933*delta.y+.36*delta.x);
  // Slaty cleavage favours aligned, narrow flakes. Aggregate in cast
  // concrete is less anisotropic and takes a wider spread of angles.
  float angle = (fract(seed.z*13.)-.5)*mix(3.14,.89,cleavage);
  vec2 axis = vec2(cos(angle),sin(angle));
  vec2 crossAxis = vec2(-axis.y,axis.x);
  vec2 q = vec2(dot(grain,axis),dot(grain,crossAxis)*(1.18+cleavage+.54*seed.y));
  float cut = max(max(abs(q.x),abs(q.y)),.72*abs(q.x+q.y)+.22*abs(q.x-q.y));
  float distanceToEdge = mix(length(q),cut,.51+.46*cleavage)-size;
  float feather = max(.17*size,.72*px);
  // Keep the filtered skirt continuous when a flake touches a cell edge.
  vec2 boundary = .5-abs(localCell-.5);
  float apron = smoothstep(0.,feather,min(boundary.x,boundary.y));
  float shape = apron*visible*(1.-smoothstep(-feather,feather,distanceToEdge));
  float kind = smoothstep(.31,.72,seed.z+.33*(exposed-.5));
  vec2 tilt = (seed.xy-.5)*.046;
  vec2 socket = -.056*grain/size;
  vec2 slope = mix(socket,tilt,kind)*mix(1.3,.66,cleavage);
  return vec4(slope,mix(-.29,.32,kind),mix(-.068,.078,kind))*shape;
}
`;

// The two scales are independently oriented. The finer pass costs no
// texture storage and exits before hashing outside the close view.
export const slateGLSL = /* glsl */ `
vec4 slateGrain(vec2 uv, float flats) {
  vec2 p = uv*${SLATE_SPAN};
  float pixel = max(length(dFdx(p)),length(dFdy(p)));
  vec4 flake = mineralFacet(p,.0028,pixel,flats,1.);
  vec4 dust = mineralFacet(vec2(-p.y,p.x)+.71,.00092,pixel,flats,.35);
  return flake+.58*vec4(dust.y,-dust.x,dust.zw);
}
`;

export const mineralWGSL = (mineralGLSL+slateGLSL)
  .replace('vec4 mineralFacet(vec2 point, float pitch, float pixel, float exposed, float cleavage)',
    'fn mineralFacet(point:vec2f,pitch:f32,pixel:f32,exposed:f32,cleavage:f32)->vec4f')
  .replace('vec4 slateGrain(vec2 uv, float flats)', 'fn slateGrain(uv:vec2f,flats:f32)->vec4f')
  .replace(/\b(?:float|vec[234]) (\w+) = /g,'let $1 = ')
  .replace(/\b(vec[234])\(/g,'$1f(')
  .replaceAll('dFdx','dpdx').replaceAll('dFdy','dpdy');
