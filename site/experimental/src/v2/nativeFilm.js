import { DESK } from './roomGeometrySpec.js';
import { WET_MIN_X, WET_MIN_Z, WET_SPAN_X, WET_SPAN_Z } from './wetBounds.js';

// Same metres as SurfaceFilm and the handkerchief contact solver. The mesh
// only bounds rasterization. Its UV origin and extents differ from the grid.
export const filmWGSL = /* wgsl */ `
fn graniteFilm(p:vec3f)->vec4f {
  let rim=abs(p.xz-vec2f(0.,${DESK.z+.285}))-vec2f(.5275,.084);
  let edge=vec2f(.775,.408)-abs(p.xz-vec2f(0.,${DESK.z+.003}));
  let slab=smoothstep(0.,.007,max(rim.x,rim.y))*smoothstep(0.,.008,min(edge.x,edge.y));
  let extent=vec2f(${WET_SPAN_X},${WET_SPAN_Z});
  let uv=(p.xz-vec2f(${WET_MIN_X},${WET_MIN_Z}))/extent;
  let depth=textureSampleLevel(tex0,clampSampler,uv,0.).g;
  if(depth*slab<=.001){discard;}

  let cell=1./vec2f(textureDimensions(tex0));
  let x=vec2f(cell.x,0.);
  let z=vec2f(0.,cell.y);
  let l=textureSampleLevel(tex0,clampSampler,uv-x,0.).gb;
  let r=textureSampleLevel(tex0,clampSampler,uv+x,0.).gb;
  let b=textureSampleLevel(tex0,clampSampler,uv-z,0.).gb;
  let f=textureSampleLevel(tex0,clampSampler,uv+z,0.).gb;
  let heights=vec2f(.00085,.0013);
  let slope=vec2f(dot(r-l,heights),dot(f-b,heights))/(2.*cell*extent);
  let n=normalize(vec3f(-slope.x,1.,-slope.y));
  let v=normalize(frame.eye.xyz-p);
  let d=reflect(-v,n);
  let fresnel=.0204+.9796*pow(1.-saturate(dot(n,v)),5.);
  let wet=mix(depth,.25*(l.x+r.x+b.x+f.x),.36)*smoothstep(0.,.16,depth)*slab;
  let source=visibility(p,vec3f(0.,1.,0.));
  let film=environment(p,d,mix(.19,.063,depth))*fresnel+water_light(p,d,source,fresnel);
  // Straight-alpha blending. Keep absorption independent of specular return
  // so the stone remains visible through the film even at grazing angles.
  let loss=.32+.68*fresnel;
  return vec4f(film/loss,wet*loss);
}
`;
