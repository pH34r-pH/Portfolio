// Photometric design values, in metres. These are representative levels
// after glazing, not a measurement of a particular room. Pre-expose the
// WHOLE rig together. Three evaluates cone falloff, distance and incidence
// per fragment before adding each unblocked contribution.
export function sourceBalance(day, dusk, cloud) {
  const clear = Math.max(0, 1 - cloud);
  const sky = day * (1 - 0.42 * cloud) * (1 - 0.48 * dusk) + 0.14 * dusk;
  const transmission = day * (1 - 0.84 * dusk) * clear ** 2.3;
  const beamLux = 10500 * transmission;
  const exposure = 1 / (65 + 520 * sky + 0.036 * beamLux);
  return {
    sky,
    sun: beamLux * exposure,
    lamp: 346 * exposure,
    hall: 146 * exposure,
    spill: 36 * exposure,
    oil: 5.6 * exposure,
    ring: 442 * exposure,
  };
}
