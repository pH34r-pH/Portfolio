import { WINDOW, windowSun, windowSunGLSL } from './roomGeometrySpec.js';

// The current solar track grazes just three edges in districtGeometry.
// Store each as a point and tangent in office metres. The tangent points
// along the edge so cross(tangent, point - receiver) faces the open sky.
// test-sanctuary-skyline-light.mjs checks against the full district mesh.
const island = [[-86.191, 43.341, -159.8], [0, -1, 0]];
const eave = [[226.351, 141.04, -260.373], [5.856, 0, 5.627]];
const corner = [[227.327, 141.04, -249.562], [0, 1, 0]];

// Signed angular distance from the edge in solar radii. Approximate
// the clear segment of a circular emitter by a cubic with matched centre
// slope, clamped at the limb. Evaluate at the receiver, never the camera.
function segment(point, dir, boundary) {
  const [a, b, c] = point, [sx, sy, sz] = dir;
  const [[x, y, z], [u, v, w]] = boundary;
  const i = v * (z - c) - w * (y - b);
  const j = w * (x - a) - u * (z - c);
  const k = u * (y - b) - v * (x - a);
  const d = (i * sx + j * sy + k * sz) / (WINDOW.solarHalfAngle * Math.hypot(i, j, k));
  if (d <= -1) return 0;
  if (d >= 1) return 1;
  return 0.5 + d * (0.637 - 0.137 * d * d);
}

export function skylineVisibility(p, dir) {
  if (dir[0] < 0) return segment(p, dir, island);
  // Approximate joint coverage at the crossing of the two silhouettes.
  return segment(p, dir, eave) * segment(p, dir, corner);
}

export function sunThroughWindow(p, dir) {
  return windowSun(p, dir) * skylineVisibility(p, dir);
}

// The bounce atlas represents the integrated flux through the window.
// Direct receivers resolve the moving penumbra separately in the shader.
const paneSamples = Array.from({ length: 32 }, (_, i) => [
  WINDOW.halfWidth * ((i % 8 + 0.5) / 4 - 1),
  WINDOW.centreY + WINDOW.halfHeight * ((Math.floor(i / 8) + 0.5) / 2 - 1),
  WINDOW.glassZ,
]);
export function skylineFlux(dir) {
  if (dir[0] > -0.38 && dir[0] < 0.52) return 1;
  let total = 0;
  for (const p of paneSamples) total += skylineVisibility(p, dir);
  return total / paneSamples.length;
}

const edge = ([point, tangent]) =>
  [point, tangent].map(v => 'vec3(' + v.map(x => x.toFixed(3)).join(',') + ')').join(',');

export const sunAperture = windowSunGLSL('windowFrameSun') + /* glsl */ `
  float solarSegment(vec3 P, vec3 S, vec3 cornerPoint, vec3 tangentDir) {
    vec3 edgeN = normalize(cross(tangentDir, cornerPoint - P));
    float d = clamp(dot(edgeN, S) / ${WINDOW.solarHalfAngle}, -1., 1.);
    return .5 + d * (.637 - .137 * d * d);
  }
  float windowSun(vec3 P, vec3 toSun) {
    float pane = windowFrameSun(P, toSun);
    if (toSun.x < -.38) return pane * solarSegment(P,toSun,${edge(island)});
    if (toSun.x < .52) return pane;
    return pane * solarSegment(P,toSun,${edge(eave)}) * solarSegment(P,toSun,${edge(corner)});
  }
`;
