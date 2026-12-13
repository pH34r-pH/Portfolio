// Beyond the survey, use angular coverage at successively greater ranges.
// These are representative blocks lost in airlight, not surveyed addresses.
// Evaluate only in the horizon strip. No depth buffer or clip-range penalty.
export const distanceEffects = /* glsl */ `
bool horizonRow(vec3 ray, float distanceM, float pitch, out vec3 color) {
  float angle = atan(ray.x,-ray.z);
  vec2 tangent = vec2(cos(angle),sin(angle));
  float x = (angle*distanceM+dot(cameraPosition.xz,tangent))/pitch;
  float seed = airNoise(vec2(floor(x),distanceM*.00191));
  float band = airNoise(vec2(.085*x, .0006*distanceM));
  float height = 24. + seed*55. + 124.*pow(seed,10.) + 48.*(band-.5);
  float y = ray.y*distanceM+cameraPosition.y-EYE.y+102.;
  if (y>height || y<0.) return false;
  float pane = airNoise(floor(vec2(x*6.,y*.27)));
  float light = smoothstep(.69,.96,pane)*(.4+.61*seed);
  vec3 wall = vec3(.125,.147,.17)*(.48+.85*seed+.56*pane);
  vec3 night = vec3(.007,.014,.031)+light*vec3(.24,.155,.091);
  color = mix(night,wall,uDay*(1.-.64*uTwilight));
  return true;
}

void distantBlocks(vec3 ray, inout float rangeM, inout float sky, inout vec3 wall) {
  if (rangeM<2070. || ray.y>.06 || ray.y<-.051) return;
  vec3 row;
  if (horizonRow(ray,2070.,36.,row)) rangeM = 2070.;
  else if (rangeM>3260. && horizonRow(ray,3260.,31.,row)) rangeM = 3260.;
  else if (sky==1. && horizonRow(ray,6100.,47.,row)) rangeM = 6100.;
  else if (sky==1. && horizonRow(ray,11800.,48.,row)) rangeM = 11800.;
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
