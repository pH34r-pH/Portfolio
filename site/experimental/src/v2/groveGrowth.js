import * as THREE from 'three';

const { sin, cos, min, max, pow } = Math;
const V = THREE.Vector3;

function whorlLayout(h) {
  return h > 0.45 ? 8 : h > 0.33 ? 7 : 5;
}

function boughCount(h, level, tiers) {
  return h > 0.36 && level < tiers - 1 ? 4 : 3;
}

function growth(i, height, tier) {
  return height * (0.027 * sin(2.93 * i + tier) + 0.013 * cos(1.41 * i)) * (tier > 6 ? 0.73 : 1);
}

// Adjust each fork as a unit before building either the instanced needles
// or the matching wood. The eight upward crown sprigs stay on the apex.
export function staggerShoots(layout, trees) {
  if (layout.length !== 2633 * 14) throw new Error('Unexpected redwood sprig layout');
  let offset = 0;
  for (const [, , height] of trees) {
    const tiers = whorlLayout(height);
    for (let tier = 0; tier < tiers; tier++) {
      for (let b = 0; b < boughCount(height, tier, tiers); b++, offset += 13) {
        const dy = growth(offset, height, tier);
        for (let j = 0; j < 13; j++) layout[14 * (offset + j) + 1] += dy;
      }
    }
    offset += 8;
  }
  if (offset * 14 !== layout.length) throw new Error('Unattached redwood sprigs');
}

export function leader(tree, origin) {
  const [, , h, r0, r1, dx, dz, , phase, sway] = tree;
  const count = h > 0.36 ? 48 : 30;
  const stem = [],
    radii = [];
  for (let j = 0; j < count; j++) {
    const t = j / (count - 1);
    const wind = h * sin(Math.PI * t) * (1 - THREE.MathUtils.smoothstep(t, 0.85, 0.97));
    const leanX = 0.019 * sin(t * 11 + sway) + 0.005 * cos(t * 31 - phase);
    const leanZ = 0.016 * cos(t * 10 - sway) + 0.004 * sin(t * 27 + phase);
    const px = dx * pow(t, 1.15) + sin(t * Math.PI * 1.4 + sway) * 0.006 * (1 - 0.3 * t);
    const pz = dz * pow(t, 1.15) + cos(t * Math.PI * 1.2 + sway) * 0.005 * (1 - 0.3 * t);
    stem.push(new V(origin.x + px + wind * leanX, origin.y + h * t, origin.z + pz + wind * leanZ));
    const buttress = 1 + 0.64 * max(0, 1 - t / 0.18) ** 2;
    const scar = 1 + 0.036 * sin(37 * t + phase) + 0.021 * cos(54 * t - sway);
    const taper = r0 * pow(1 - t, 0.91) + r1 * t * THREE.MathUtils.smoothstep(1 - t, 0, 0.137);
    radii.push(max(0.00016, taper * buttress * scar));
  }
  return { stem, radii };
}

function fork(tube, base, radius, phase, anchor) {
  const first = anchor(8);
  const tip = anchor(12);
  const reach = first.distanceTo(base);
  const side = new V(first.z - base.z, 0, base.x - first.x).normalize();
  const r = max(0.00084, radius * (0.33 + 0.063 * cos(phase * 4.4)));
  const collar = base.clone().lerp(first, min(0.27, radius / max(0.001, reach)));
  const elbow = base.clone().lerp(first, 0.4);
  const mid = base.clone().lerp(first, 0.7);
  // A slight upward collar, sideward kink and a gravity-loaded bend.
  collar.y += r * 0.58;
  elbow.addScaledVector(side, reach * 0.055 * cos(phase));
  elbow.y += reach * (0.058 * sin(phase) - 0.035);
  mid.addScaledVector(side, reach * 0.039 * sin(phase));
  mid.y -= 0.075 * reach;
  tube(
    [base, collar, elbow, mid, first, anchor(9), anchor(11), tip],
    [r * 2.2, r * 1.27, r * 0.83, r * 0.61, r * 0.39, r * 0.3, r * 0.21, 0.00039],
    7,
    phase
  );
  for (const start of [0, 4]) {
    const root = start ? mid : elbow.clone().lerp(mid, 0.63);
    const limb = [root, anchor(start), anchor(start + 1), anchor(start + 2), anchor(start + 3)];
    tube(limb, [r * 0.53, r * 0.34, r * 0.28, r * 0.22, 0.00036], 4, phase + start);
  }
  // The middle terminal shoot sits 5 mm above its four neighbours.
  tube([anchor(9), anchor(10)], [0.00076, 0.00035], 4);
}

export function addCrown(tube, tree, leader, layout, offset) {
  const h = tree[2],
    tiers = whorlLayout(h);
  const { stem, radii } = leader;
  const anchor = (i) => new V().fromArray(layout, (offset + i) * 14);
  for (let tier = 0; tier < tiers; tier++) {
    const t = 0.32 + (0.66 * tier) / (tiers - 1);
    for (let b = 0; b < boughCount(h, tier, tiers); b++, offset += 13) {
      const phase = offset * 2.39996 + tree[8];
      const shift = growth(offset, h, tier) / h;
      const p = min(0.97, t + shift * 0.78 + 0.018 * cos(phase)) * (stem.length - 1);
      const j = Math.floor(p);
      const base = stem[j].clone().lerp(stem[j + 1], p - j);
      fork(tube, base, radii[j], phase, anchor);
    }
  }
  const apex = anchor(0);
  apex.y += 0.014;
  if (apex.distanceTo(stem.at(-1)) > 0.001) throw new Error('Changed redwood sprig layout');
  // Crown shoots share two sockets. Connect both to the tapering leader.
  tube([stem.at(-3), anchor(0), anchor(1), apex], [0.001, 0.00072, 0.00042, 0.00012], 5, tree[8], 1);
  return offset + 8;
}
