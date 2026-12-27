// Veneer UVs stay attached to each cut board while its drawer moves.
// Warp all three maps together. At the casework scale one unit runs
// along 718 mm of fibre and across 583 mm of the board.
export const walnutGLSL = /* glsl */ `
vec2 walnutUv(vec2 uv) {
  float bow=sin(5.6*uv.x+13.1*uv.y)+.58*sin(9.7*uv.x-24.3*uv.y);
  float curl=sin(73.1*uv.y+7.31*uv.x+1.06*bow);
  float ripple=sin(218.3*uv.y+35.8*uv.x+.55*bow);
  return uv+vec2(.0019*curl,.0065*bow+.0032*curl+.00078*ripple);
}

// Taper each pore along the grain. Keep the support inside its cell,
// including the shoulders that catch light from the side. Y is a ray
// fleck in the polished wood. Z is the signed slope across the fibre.
vec3 walnutMark(vec2 p,vec2 pixel) {
  // Even the largest possible pore is fully filtered beyond this point.
  if (pixel.x>.84 || pixel.y>.48) { return vec3(0.); }
  vec3 q=fract(floor(p).xyx*vec3(.1031,.1030,.0973));
  vec3 h=q+dot(q,q.yzx+33.33);
  vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
  vec2 offset=fract(p)-vec2(.5)-vec2(.21,.39)*(seed.xy-.5);
  vec2 span=vec2(.14,.072)+vec2(.23,.14)*seed.yx;
  vec2 local=vec2(offset.x,offset.y+.22*offset.x*(seed.y-.5))/span;
  vec2 footprint=pixel/span;
  float visible=1.-smoothstep(.58,2.25,max(footprint.x,footprint.y));
  float weight=visible*max(0.,1.-dot(local,local));
  float ray=smoothstep(.71,.87,seed.z);
  float pit=(1.-ray)*weight;
  return vec3(pit,ray*weight,-local.y*pit);
}

vec3 walnutDetail(vec2 uv,float recessed) {
  vec2 pixel=fwidth(uv);
  vec2 coarse=vec2(97.,357.);
  vec2 fine=vec2(311.,836.);
  vec3 cuts=walnutMark(uv*coarse,pixel*coarse);
  vec3 vessels=walnutMark(uv*fine+5.2,pixel*fine);
  vec3 relief=.69*cuts+vessels;
  float uptake=.52+.61*recessed;
  return relief*vec3(uptake,1.-.77*recessed,uptake);
}
`;

// As for the rosewood carving, share the expressions across both renderers.
export const walnutWGSL = walnutGLSL
  .replace(/vec([23]) (walnut\w+)\(([^)]*)\) \{/g, (_, n, name, args) =>
    'fn '+name+'('+args.replace(/vec2 (\w+)/g,'$1:vec2f').replace(/float (\w+)/g,'$1:f32')+')->vec'+n+'f {')
  .replace(/\b(?:float|vec[23]) (\w+)=/g,'let $1=')
  .replace(/\b(vec[23])\(/g,'$1f(');
