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

// Filter each bedding plane across its projected thickness. A grazing
// view can cover centimetres *along* a layer but still resolve its edge.
// The derivative of the same cubic supplies the physical relief slope.
export const slateGLSL = /* glsl */ `
// Recover a second, finer mineral scale from the measured slate. Remove
// the mean so zooming in can't change the apparent colour of the stone.
// The oblique cut and slow warp break up repetition along a straight lip.
float slateSplit(vec2 uv) {
  vec2 p = uv*${SLATE_SPAN};
  vec2 cut = vec2(.817*p.x+.577*p.y,.817*p.y-.577*p.x);
  vec2 q = 7.2*cut+.037*sin(57.*cut.yx+23.*cut);
  vec2 dx = dFdx(q);
  vec2 dy = dFdy(q);
  float pixel = max(length(dFdx(p)),length(dFdy(p)));
  float weight = 1.-smoothstep(.00021,.00132,pixel);
  if(weight<=0.){return 0.;}
  float detail = textureGrad(map,q,dx,dy).g;
  float mean = textureGrad(map,q,dx*9.85,dy*9.85).g;
  return weight*clamp((detail-mean)/max(.009,mean),-.72,1.12);
}

vec2 slateLayer(float t) {
  float weight = 1.-smoothstep(.28,.94,fwidth(t));
  vec2 cells = floor(t)+vec2(0.,1.);
  vec2 h = fract(cells*.1031);
  vec2 seed = fract(h*(h+31.79)*(h+12.37))-.5;
  float s = fract(t);
  float value = mix(seed.x,seed.y,s*s*(3.-2.*s));
  return weight*vec2(value,6.*s*(1.-s)*(seed.y-seed.x));
}

// A single inclined, folded cleavage field through the solid. The top
// skims through it, the upright sawn faces reveal the thin cross section.
// Re-register the removable lid in the original blank as it slides.
vec4 slateBedding(vec3 localPoint, vec2 uv) {
  float lid = step(.15,(.5-uv.y)*${SLATE_SPAN}-localPoint.z);
  vec3 p = localPoint+lid*vec3(0.,.020,.285);
  vec3 tilt = vec3(.047,1.,-.026);
  vec3 a = vec3(37.,14.,-25.);
  vec3 b = vec3(-89.,-39.,154.);
  float u = dot(a,p);
  float v = dot(b,p);
  float depth = dot(tilt,p)+.00093*sin(u)+.00019*sin(v);
  vec3 axis = tilt+.00093*cos(u)*a+.00019*cos(v)*b;
  vec2 coarse = slateLayer(depth/.00137);
  vec2 fine = slateLayer(depth/.00043+41.7);
  vec3 slope = axis*(.0048*coarse.y+.0061*fine.y);
  return vec4(slope,.21*coarse.x+.14*fine.x);
}

// Split the footprint along its longer axis only for oblique closeups.
// Wider footprints exit before hashing. The third grain size resolves
// sub-millimetre mica without a higher-resolution scan on mobile.
vec4 slateFlakes(vec2 p, float pixel, float flats) {
  vec4 flake = mineralFacet(p,.0028,pixel,flats,1.);
  vec4 dust = mineralFacet(vec2(-p.y,p.x)+.71,.00092,pixel,flats,.35);
  vec4 silt = mineralFacet(p+.293,.00036,pixel,flats,.76);
  return .78*flake+.54*vec4(dust.y,-dust.x,dust.zw)+.45*silt;
}

vec4 slateGrain(vec2 uv, float flats) {
  vec2 p = uv*${SLATE_SPAN};
  vec2 dx = dFdx(p);
  vec2 dy = dFdy(p);
  // Principal axes of the UV footprint. Comparing dx and dy directly
  // loses all anisotropy as the edge rotates through 45 degrees.
  float x = dot(dx,dx);
  float y = dot(dy,dy);
  float xy = dot(dx,dy);
  float delta = length(vec2(x-y,2.*xy));
  float majorSq = .5*(x+y+delta);
  float major = sqrt(majorSq);
  if (major >= .00269) { return vec4(0.); }
  float minor = sqrt(max(0.,.5*(x+y-delta)));
  float split = smoothstep(1.55,2.,major/max(minor,1e-9));
  vec2 axis = mix(vec2(majorSq-y,xy),vec2(xy,majorSq-x),step(x,y));
  vec2 shift = .25*split*(dx*axis.x+dy*axis.y)/max(1e-18,length(axis));
  float pixel = major*(1.-.5*split);
  vec4 first = slateFlakes(p-shift,pixel,flats);
  if (split == 0.) { return first; }
  return .5*(first+slateFlakes(p+shift,pixel,flats));
}
`;

export const mineralWGSL = (mineralGLSL+slateGLSL)
  .replace('float slateSplit(vec2 uv)', 'fn slateSplit(uv:vec2f)->f32')
  .replaceAll('textureGrad(map,q,', 'textureSampleGrad(tex0,repeatSampler,q,')
  .replace('vec4 mineralFacet(vec2 point, float pitch, float pixel, float exposed, float cleavage)',
    'fn mineralFacet(point:vec2f,pitch:f32,pixel:f32,exposed:f32,cleavage:f32)->vec4f')
  .replace('vec4 slateGrain(vec2 uv, float flats)', 'fn slateGrain(uv:vec2f,flats:f32)->vec4f')
  .replace('vec4 slateFlakes(vec2 p, float pixel, float flats)', 'fn slateFlakes(p:vec2f,pixel:f32,flats:f32)->vec4f')
  .replace('vec2 slateLayer(float t)', 'fn slateLayer(t:f32)->vec2f')
  .replace('vec4 slateBedding(vec3 localPoint, vec2 uv)', 'fn slateBedding(localPoint:vec3f,uv:vec2f)->vec4f')
  .replace(/\b(?:float|vec[234]) (\w+) = /g,'let $1 = ')
  .replace(/\b(vec[234])\(/g,'$1f(')
  .replaceAll('dFdx','dpdx').replaceAll('dFdy','dpdy');
