// Photometric design values, in metres. These are representative levels
// after glazing, not a measurement of a particular room. Pre-expose the
// WHOLE optical image together: interior emitters, skylight, the room's
// environment fill and the photographic exterior all share one exposure.
// Three evaluates cone falloff, distance and incidence per fragment before
// adding each unblocked contribution.
//
// Scene-linear convention (Track A):
//   * Punctual and directional intensities are illuminance-like, scaled by
//     the common pre-exposure E = 1 / meteredIlluminance.
//   * Stored irradiance (room atlas, Cycles transport, SH probes) is E/pi.
//     Shaders multiply it by the diffuse albedo exactly once.
//   * `sky` is the pre-exposed sky radiance relative to its value at clear
//     noon, so the window, the environment and the exterior plate agree.
export const PHOTOMETRY = Object.freeze({
  sunBeamLux: 10500,
  // Weight of each source in the metered illuminance.
  meterArtificial: 65,
  meterSky: 520,
  meterSun: 0.036,
  lamp: 346,
  hall: 146,
  spill: 36,
  oil: 5.6,
  ring: 442,
  // Exposure coupling of skylight and the exterior plate, in log space.
  // The legacy sky factor keeps a 14% afterglow at dusk, far above a
  // measured twilight sky, while the meter floor (65) limits how far E can
  // rise. Full coupling (1) would over-expose dusk by that error, none (0)
  // is the legacy independent curve. A square root keeps the art-tuned
  // evening balance and makes noon, overcast and dusk agree with the room.
  skyCoupling: 0.5,
});

// How much of Track B's screen-space AO should remain once the analytic
// and baked contact terms ground the furniture. Multiply the existing AO
// strength by this. Major blockers, the desk footprints and the stand
// contacts are resolved in the lighting. Small moving props are not.
export const RESIDUAL_AO_STRENGTH = 0.35;

function skyFactor(day, dusk, cloud) {
  return day * (1 - 0.42 * cloud) * (1 - 0.48 * dusk) + 0.14 * dusk;
}
function beam(day, dusk, cloud) {
  const clear = Math.max(0, 1 - cloud);
  return PHOTOMETRY.sunBeamLux * day * (1 - 0.84 * dusk) * clear ** 2.3;
}
export function preExposure(day, dusk, cloud) {
  const P = PHOTOMETRY;
  return 1 / (P.meterArtificial + P.meterSky * skyFactor(day, dusk, cloud) + P.meterSun * beam(day, dusk, cloud));
}
// Clear noon, the calibration anchor for the coupled sky and the plate.
export const NOON_EXPOSURE = preExposure(1, 0, 0);

export function sourceBalance(day, dusk, cloud) {
  const P = PHOTOMETRY;
  const legacySky = skyFactor(day, dusk, cloud);
  const beamLux = beam(day, dusk, cloud);
  const exposure = preExposure(day, dusk, cloud);
  // Relative to clear noon. Skylight inside and the exterior plate share
  // one gain, so the window and the light it casts stay coherent.
  const relative = exposure / NOON_EXPOSURE;
  // Twilight plates and the evening room were balanced by eye against
  // the lamps. Hand the coupling over to them as the sun sets.
  const skyGain = relative ** (P.skyCoupling * (1 - dusk));
  const sky = legacySky * skyGain;
  return {
    sky,
    sun: beamLux * exposure,
    lamp: P.lamp * exposure,
    hall: P.hall * exposure,
    spill: P.spill * exposure,
    oil: P.oil * exposure,
    ring: P.ring * exposure,
    // Additional, optional fields for integration (Track B / C).
    exposure,
    ev: Math.log2(relative),
    legacySky,
    // Gain for the photographic exterior. Matches exteriorExposure() GLSL.
    exterior: skyGain,
    // Suggested scene.environmentIntensity and hemisphere fill. The
    // window and bounce are explicit in the room shaders, so only the
    // residual, non-directional part remains in the global terms.
    environment: 0.086 * P.meterArtificial * exposure + 0.52 * sky,
    hemisphere: 0.004 * P.meterArtificial * exposure + 0.052 * sky,
    // Artificial emitters (hall, coves, shelf LEDs) relative to night.
    artificial: P.meterArtificial * exposure,
    residualAoStrength: RESIDUAL_AO_STRENGTH,
  };
}

const f = (v) => {
  const s = Number(v).toPrecision(7);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};

// GLSL twin of preExposure() and the exterior gain, generated from the
// same constants. `cloud` is the smoothstep(.16,.98,cover) used by main.js.
export const exposureGLSL = /* glsl */ `
float sanctuaryExposure(float day, float dusk, float cloud) {
  float sky = day * (1. - .42 * cloud) * (1. - .48 * dusk) + .14 * dusk;
  float beamLux = ${f(PHOTOMETRY.sunBeamLux)} * day * (1. - .84 * dusk) * pow(max(0., 1. - cloud), 2.3);
  return 1. / (${f(PHOTOMETRY.meterArtificial)} + ${f(PHOTOMETRY.meterSky)} * sky + ${f(PHOTOMETRY.meterSun)} * beamLux);
}
float exteriorExposure(float day, float dusk, float cloud) {
  return pow(sanctuaryExposure(day, dusk, cloud) / ${f(NOON_EXPOSURE)}, ${f(PHOTOMETRY.skyCoupling)} * (1. - dusk));
}
`;
