import { ShaderChunk } from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK, ROOM, WINDOW } from './roomGeometrySpec.js';
import { windowView } from './windowProbe.js';

// Project the ray from the actual reflecting point, then look up that
// location from the Cycles camera in build_v4_cycles_room.py. A downwards
// ray from a bezel or gemstone can meet the worktop before the floor.
export const roomProjection = /* glsl */ `
  const vec3 officeEye = vec3(0., .92, -.15);
  vec3 roomHit(vec3 p, vec3 d) {
    vec3 bound = mix(vec3(-${ROOM.halfWidth}, 0., -${ROOM.depth / 2}),
                     vec3(${ROOM.halfWidth}, ${ROOM.height}, ${ROOM.depth / 2}), step(vec3(0.), d));
    vec3 plane = abs(bound - p) / max(abs(d), vec3(.00001));
    float t = min(min(plane.x, plane.y), plane.z);
    if (p.y > ${DESK.y} + .0001 && d.y < -.0001) {
      float top = (${DESK.y} - p.y) / d.y;
      vec2 offset = p.xz + d.xz * top - vec2(0., ${DESK.z});
      if (abs(offset.x) < ${DESK.top[0] / 2} && abs(offset.y) < ${DESK.top[2] / 2}) t = min(t, top);
    }
    return p + t * d;
  }

  // Aperture and transmission are separate. Integrate the two edges of
  // each mullion over the same projected lobe, so a rough surface averages
  // across a narrow bar instead of reflecting a broad dark stripe.
  vec2 reflectedPane(vec3 p, vec3 d, float angle) {
    if (d.z >= -.01) return vec2(0.);
    float path = (p.z - (${WINDOW.glassZ})) / max(.001, -d.z);
    vec2 at = abs(p.xy + d.xy * path - vec2(0., ${WINDOW.centreY}));
    vec2 slope = abs(d.xy) / max(.001, -d.z);
    vec2 radius = clamp(angle * path * sqrt(1. + slope * slope), .001, 1.35);
    vec2 edge = vec2(${WINDOW.halfWidth}, ${WINDOW.halfHeight}) - at
      - slope * vec2(${WINDOW.revealX}, ${WINDOW.revealY});
    vec2 mask = smoothstep(-radius, radius, edge);
    float bar = ${WINDOW.mullionHalf} + ${WINDOW.mullionReveal} * slope.x;
    float centre = at.x - ${WINDOW.mullionX};
    float steel = smoothstep(-radius.x, radius.x, centre + bar)
                - smoothstep(-radius.x, radius.x, centre - bar);
    float pane = mask.x * mask.y;
    return vec2(pane, pane * (1. - steel));
  }
`;

// Keep Three's prefiltered indoor radiance, BRDF, anisotropy, AO and
// clearcoat evaluation. Replace just the part of the panorama covered by
// the live window, before the Fresnel term, so the baked skyline cannot
// show through or brighten areas behind mullions.
const localRadiance = /* glsl */ `
  vec3 origin = cameraPosition - vec3(vec4(vViewPosition, 0.) * viewMatrix);
  vec3 hit = roomHit(origin, reflectVec);
  vec3 localRay = normalize(hit - officeEye);
  vec3 indoor = textureCubeUV(envMap, envMapRotation * localRay, roughness).rgb * envMapIntensity;
  if (reflectVec.z >= -.01 || (reflectVec.y < 0. && abs(hit.y - ${DESK.y}) < .0001)) return indoor;
  float spread = max(.004, roughness * roughness);
  vec2 pane = reflectedPane(origin, reflectVec, spread);
  if (pane.x <= .0) return indoor;
  // Two lobe radii in the 192-pixel-high probe, including oblique stretch.
  float lod = log2(1. + 384. * cityFocal.y * spread / max(.12, reflectVec.z * reflectVec.z));
  vec3 live = cityLightAt(origin, reflectVec, lod);
  return indoor * (1. - .94 * pane.x) + .91 * pane.y * live;
`;

const sample = /vec4 envMapColor = textureCubeUV\( envMap, envMapRotation \* reflectVec, roughness \);\s+return envMapColor.rgb \* envMapIntensity;/;
const physical = ShaderChunk.envmap_physical_pars_fragment;
if (!sample.test(physical)) throw new Error('Missing Three environment reflection hook');
const reflection = '#define OFFICE_REFLECTION\n' + windowView + roomProjection + physical.replace(sample, localRadiance);

export function installRoomReflection(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', reflection);
}
