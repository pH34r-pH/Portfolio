import { ROOM, WINDOW } from './roomGeometrySpec.js';

// Weakly scattering indoor aerosols, in inverse metres. Even a four
// metre sight line through this air transmits over 98% of the scene.
export const AIR_LIGHT = Object.freeze({ scatter: .0032, extinction: .0042, g: .45 });
export const airMin = [-ROOM.halfWidth, 0, WINDOW.glassZ];
export const airMax = [ROOM.halfWidth, ROOM.height, ROOM.halfWidth];
export const airResolution = mobile => mobile ? [32, 24, 32] : [56, 44, 56];

// Composite Simpson 3/8 weights, with adjacent panels sharing an end.
// A constant field must integrate to its value times the path length.
export function airWeights(panels) {
  const n = 3 * panels;
  return Array.from({length:n+1}, (_,i) => (i===0 || i===n ? 1 : i%3 ? 3 : 2) / (8*panels));
}
