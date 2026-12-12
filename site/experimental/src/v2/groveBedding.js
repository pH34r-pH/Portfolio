// Pebbles, flaking humus and shed needles at the boundary of the wet moss.
// Share the opaque soil batch so their cost is limited to the visible mound.
const { sin, cos } = Math;
const TAU = Math.PI * 2;

function grit(soil, point, seed, r, tint, angle) {
  const base = [],
    crown = [];
  const stretch = 0.69 + 0.3 * sin(seed);
  for (let i = 0; i < 5; i++) {
    const a = (TAU * i) / 5 + angle;
    const scale = r * (0.9 + 0.19 * cos(seed * 4 + i));
    const x = scale * cos(a);
    const z = scale * sin(a) * stretch;
    base.push(
      point(
        x,
        -0.0016,
        z,
        tint.map((c) => c * 0.17)
      )
    );
    const h = scale * (0.55 + 0.16 * sin(seed * 2 + i));
    crown.push(
      point(
        x * 0.74,
        h,
        z * 0.76,
        tint.map((c) => c * (0.65 + 0.25 * cos(a)))
      )
    );
  }
  const tip = point(r * 0.12, r * 0.83, 0, tint);
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    soil.tri(base[i], crown[i], base[j]);
    soil.tri(base[j], crown[i], crown[j]);
    soil.tri(crown[i], tip, crown[j]);
  }
}

function litter(soil, point, angle, seed) {
  const len = 0.0065 + 0.0032 * sin(seed);
  const w = 0.0006 + 0.00025 * cos(seed);
  const shade = [0.135, 0.054, 0.015].map((c) => c * (0.8 + 0.45 * sin(seed * 7)));
  const x = len * cos(angle),
    z = len * sin(angle);
  const sx = -w * sin(angle),
    sz = w * cos(angle);
  const a = point(x, 0.0003, z, shade);
  const b = point(
    sx,
    0.0006,
    sz,
    shade.map((c) => c * 0.8)
  );
  const c = point(-x, 0.0001, -z, shade);
  const d = point(
    -sx,
    0.00055,
    -sz,
    shade.map((c) => c * 0.55)
  );
  const mid = point(0.3 * sx, 0.00135, 0.3 * sz, shade);
  soil.tri(a, mid, b);
  soil.tri(b, mid, c);
  soil.tri(c, mid, d);
  soil.tri(d, mid, a);
}

export function edgeBedding(soil, radii, bed, ox, oz) {
  let seed = 79023;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 860; i++) {
    const u = random() * radii.length;
    const k = Math.floor(u);
    const a = (u * TAU) / radii.length;
    const radius = radii[k] + (u - k) * (radii[(k + 1) % radii.length] - radii[k]);
    const patch = 0.54 + 0.24 * sin(19 * a) + 0.17 * cos(37 * a) + 0.16 * sin(8 * a);
    const r = radius - 0.001 + random() ** 1.7 * (0.004 + patch * 0.018);
    const x = r * cos(a),
      z = r * sin(a);
    const point = (dx, dy, dz, rgb) =>
      soil.point(ox + x + dx, bed(x + dx, z + dz) - 0.005 + dy, oz + z + dz, rgb, 0, 0);
    const size = 0.0011 + random() ** 2 * (0.0011 + 0.0033 * patch);
    const t = random();
    const tint = t < 0.18 ? [0.08, 0.104, 0.027] : t < 0.72 ? [0.049, 0.026, 0.012] : [0.121, 0.089, 0.062];
    if (i % 8 === 0) litter(soil, point, a + 1.5 + random() - 0.5, i);
    else grit(soil, point, i, size, tint, a);
  }
}
