import { DESK, KOTATSU, OIL } from './roomGeometrySpec.js';

// 2:1 spherical images. The centre column looks towards Shinjuku.
// Keep movable toys and the ring out of all static captures.
export const STATIONS = [
  [0, .64, DESK.z], [-.43, .503, -.295], [0, 1.12, .22],
];
export const FIXED_LIGHTS = [OIL.position, [KOTATSU.x, KOTATSU.heaterY, KOTATSU.z]];
export const PROBE_W = 256, PROBE_H = 128;
export const SHADOW_LAYER = STATIONS.length * 3;
export const PROBE_BYTES = PROBE_W * PROBE_H * 4 * (SHADOW_LAYER + 1);
export function probeDirection(u,v) {
  const longitude=(u-.5)*2*Math.PI, latitude=(v-.5)*Math.PI;
  const h=Math.cos(latitude);
  return [h*Math.sin(longitude),Math.sin(latitude),-h*Math.cos(longitude)];
}
// Log encoding preserves shadow detail at night and highlights above 1.0.
export const radianceByte = x=>Math.round(255*Math.min(1,Math.log2(1+128*x)/10));
export const rangeByte = t=>Math.round(255*Math.min(1,Math.log2(1+32*t)/8));
