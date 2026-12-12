import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The phone tier omits the lamp shadow map. Trace the lamp ray against
// the four instrument silhouettes and pencil on the worktop instead.
// Penumbras expand with distance from the blocker to the receiving slate.
const blockers = /* glsl */ `
  const vec3 lampOrigin = vec3(-1.24, 1.18, -.18);
  float dialVisibility(vec3 p, vec3 ray, vec3 center) {
    float scale = (center.y - .42) / .078;
    vec3 axis = vec3(-sign(center.x)*.33349, .20574, .92003);
    vec3 d = center - p;
    float slope = max(.04, dot(ray,axis));
    float plane = dot(d,axis) / slope;
    float depth = .019 * scale / slope;
    float t = clamp(dot(d,ray)/dot(ray,ray), plane-depth, plane+depth);
    if (t <= 0.) return 1.;
    vec3 q = ray*t - d;
    float radius = length(q-axis*dot(q,axis)) - .071*scale;
    float blur = .001 + .103*t;
    return smoothstep(-blur, blur, radius);
  }
  float lampVisibility(vec3 p) {
    if (p.y < .416 || p.z > -.39) return 1.;
    vec3 ray = lampOrigin-p;
    vec2 lead = p.xz + ray.xz*(.0055/.76) - pencilBase.xz;
    float pencil = length(vec2(max(0.,abs(lead.x-.003)-.078),lead.y));
    float vis = smoothstep(.003, .007, pencil);
    if (p.z > -.48) return vis;
    if (p.x < -.42) {
      vec2 cup = vec2(-.64,-.70)-p.xz;
      float t = clamp(dot(cup,ray.xz)/dot(ray.xz,ray.xz), 0., .073/.76);
      float r = length(cup-ray.xz*t) - (.026+.013*smoothstep(0.,.09,t));
      float blur = .001 + .103*t;
      vis *= smoothstep(-blur, blur, r);
    }
    if (p.x > .54) {
      vec2 pad = p.xz + ray.xz*(.016/.76) - vec2(.64,-.675);
      float edge = edgeDistance(pad, vec2(.076,.10), vec2(.99281,.11971));
      vis *= smoothstep(0.,.005,edge);
    }
    if (p.z < -.53 && p.x < .02) vis *= dialVisibility(p, ray, barometerBase);
    if (p.z < -.53 && p.x > .30) vis *= dialVisibility(p, ray, clockBase);
    return .08 + .92*vis;
  }
`;

// Modulate just this spotlight before Three evaluates its lobes. A dark
// contact must still admit daylight, the hallway spot and the ring light.
const spot = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
  spot,
  `${spot}
  if (directLight.visible && distance(spotLight.position, (viewMatrix * vec4(lampOrigin,1.)).xyz) < .002)
    directLight.color *= lampVisibility(cameraPosition + vec3(vec4(geometryPosition,0.) * viewMatrix));`
);

export function mobileLampShadows(fragmentShader) {
  return blockers + fragmentShader.replace('#include <lights_fragment_begin>', lights);
}
