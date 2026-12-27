// Beyond the survey, use angular coverage at successively greater ranges.
// These are representative blocks lost in airlight, not surveyed addresses.
// Evaluate only in the horizon strip. No depth buffer or clip-range penalty.
export const distanceEffects = /* glsl */ `
bool horizonRow(vec4 viewArc, float distanceM, float pitch, out vec3 color) {
  float x = (viewArc.x*distanceM+viewArc.y)/pitch;
  float seed = airNoise(vec2(floor(x),distanceM*.00191));
  float band = airNoise(vec2(.085*x, .0006*distanceM));
  float height = 24. + seed*55. + 124.*pow(seed,10.) + 48.*(band-.5);
  float y = viewArc.z*distanceM+cameraPosition.y-EYE.y+102.;
  if (y>height || y<0.) return false;
  // Blend a resolved floor into its mean before one pixel crosses a
  // whole storey. The mean lit fraction is the integral of the lamp
  // threshold over a uniform pane seed, 1 - (.69 + .96) / 2.
  float angleWidth = airAngle(distanceM,uExtinction);
  float floors = length(vec2(viewArc.w,angleWidth))*distanceM*.27;
  float pane = .5, light = .175;
  if (floors<1.) {
    float v = airNoise(floor(vec2(x*6.,y*.27)));
    float detail = 1.-smoothstep(.35,1.,floors);
    pane = mix(pane,v,detail);
    light = mix(light,smoothstep(.69,.96,v),detail);
  }
  light *= .4+.61*seed;
  vec3 wall = vec3(.125,.147,.17)*(.48+.85*seed+.56*pane);
  vec3 night = vec3(.007,.014,.031)+light*vec3(.24,.155,.091);
  color = mix(night,wall,uDay*(1.-.64*uTwilight));
  return true;
}

void distantBlocks(vec3 ray, inout float rangeM, inout float sky, inout vec3 wall) {
  float pixel = fwidth(ray.y);
  if (rangeM<2070. || ray.y>.06 || ray.y<-.051) return;
  // All rows see the same angular footprint, including in the probe.
  vec2 tangent = normalize(vec2(-ray.z,ray.x));
  vec4 viewArc = vec4(atan(ray.x,-ray.z),dot(cameraPosition.xz,tangent),ray.y,pixel);
  vec3 row;
  if (horizonRow(viewArc,2070.,36.,row)) rangeM = 2070.;
  else if (rangeM>3260. && horizonRow(viewArc,3260.,31.,row)) rangeM = 3260.;
  else if (sky==1. && horizonRow(viewArc,6100.,47.,row)) rangeM = 6100.;
  else if (sky==1. && horizonRow(viewArc,11800.,48.,row)) rangeM = 11800.;
  else return;
  sky = 0.;
  wall = row;
}

// Vertical steam plumes rising from the mechanical penthouses. Intersect
// a plane at each stack, rejecting it behind the first visible surface.
// Warm buoyant exhaust entrains wind as it sheds its initial momentum.
float exhaust(vec3 ray, float rangeM, vec3 stack, float seed) {
  float t = (stack.z-cameraPosition.z)/min(-.001,ray.z);
  if (t<0. || t>rangeM+1.) return 0.;
  vec2 q = cameraPosition.xy+t*ray.xy-stack.xy;
  if (q.y<0. || q.y>29. || q.x>6. || q.x< -40.) return 0.;
  float h = q.y;
  float drift = (.14+.035*h)*h*(.47+.57*uCover);
  float radius = 1.+h*.27;
  float churn = airNoise(vec2(seed,h*.14-.43*uTime));
  float x = (q.x+drift)/radius + 1.25*(churn-.5);
  float gas = airNoise(vec2(x+seed,(h-.24*q.x)*.29-uTime*.61));
  return exp(-x*x*1.68)*(.21+.79*gas)*smoothstep(0.,1.,h)*(1.-smoothstep(3.,28.,h))
    * exp(-uExtinction*t);
}

vec3 steam(vec3 color, vec3 ray, float rangeM) {
  if (ray.z>-.83 || ray.y>.24 || ray.y<-.49) return color;
  float vapor = exhaust(ray,rangeM,vec3(-13.9,31.8,-469.8),17.);
  vapor += exhaust(ray,rangeM,vec3(-68.2,-90.3,-248.8),46.);
  vapor += exhaust(ray,rangeM,vec3(249.,21.4,-477.8),81.);
  vec3 lit = mix(vec3(.10,.092,.083),vec3(.88,.96,1.03),uDay);
  return mix(color,lit,vapor*(.16+.19*uSnow+.075*uCover));
}
`;
