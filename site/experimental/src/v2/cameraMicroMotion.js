// Low-frequency, band-limited pose variation for the physical camera. It is a
// principal-point shift applied to the render projection before the exposure,
// so the temporal reprojection, the displayed pose and picking all see it.
// A pure rotation about the nodal point is equivalent to this shift for
// displacements well under one pixel.
const TAU = Math.PI * 2;

// Spectrum in Hz with amplitude falling as 1/f: slow drift dominates.
const BANDS = [
  { hz: 0.23, amp: 1.0 },
  { hz: 0.61, amp: 0.62 },
  { hz: 1.37, amp: 0.34 },
  { hz: 2.9, amp: 0.15 },
];

// Deterministic phases, one set per axis.
const PHASES = [
  [0.4, 2.1, 4.7, 1.3],
  [3.3, 0.8, 5.5, 2.6],
];

const NORM = 1 / Math.sqrt(BANDS.reduce((sum, b) => sum + (b.amp * b.amp) / 2, 0));

export const MICRO = {
  tripodRms: 0.03,
  handheldRms: 0.16,
  // Seconds for the gate to close while dragging and to reopen afterwards.
  closeTau: 0.1,
  openTau: 0.6,
};

/** Unit-RMS displacement of one axis at time t seconds. */
export function bandSignal(t, axis) {
  let sum = 0;
  for (let i = 0; i < BANDS.length; i++) sum += BANDS[i].amp * Math.sin(TAU * BANDS[i].hz * t + PHASES[axis][i]);
  return sum * NORM;
}

let reducedQuery = null;
/** Live preference: re-read on every call so a settings change applies at once. */
export function prefersReducedMotion() {
  try {
    if (!reducedQuery && typeof matchMedia === 'function') reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
    return Boolean(reducedQuery?.matches);
  } catch {
    return false;
  }
}

export function createMicroMotion(options = {}) {
  // An explicit option pins the preference; otherwise follow the live setting.
  let followPreference = options.reducedMotion === undefined;
  const pose = {
    rms: options.rms ?? MICRO.tripodRms,
    reducedMotion: options.reducedMotion ?? prefersReducedMotion(),
    dragging: false,
    clean: false,
    gate: 1,
    time: 0,
    x: 0,
    y: 0,
  };
  return {
    pose,
    configure(settings) {
      Object.assign(pose, settings);
      if (settings && settings.reducedMotion !== undefined) followPreference = false;
    },
    reset() {
      pose.gate = 1;
      pose.x = 0;
      pose.y = 0;
    },
    /**
     * Advance by dt seconds. `suppressed` is true while the camera is being
     * moved. Returns the displacement in output pixels.
     */
    advance(dt, suppressed = false) {
      pose.time += Math.min(0.25, Math.max(0, dt));
      if (followPreference) pose.reducedMotion = prefersReducedMotion();
      // Reduced motion and the Unfiltered control never move, not even fading.
      if (pose.reducedMotion || pose.clean) {
        pose.gate = 0;
        pose.x = 0;
        pose.y = 0;
        return pose;
      }
      const closed = pose.dragging || suppressed;
      const tau = closed ? MICRO.closeTau : MICRO.openTau;
      pose.gate += ((closed ? 0 : 1) - pose.gate) * (1 - Math.exp(-dt / tau));
      const scale = pose.rms * pose.gate;
      pose.x = scale * bandSignal(pose.time, 0);
      pose.y = scale * bandSignal(pose.time, 1);
      return pose;
    },
  };
}

/**
 * Shift the projection principal point by `shift` output pixels for `render`.
 * Restores the matrices even if rendering throws.
 */
export function withProjectionShift(camera, shift, raster, render) {
  const e = camera.projectionMatrix.elements;
  const x = e[8],
    y = e[9];
  if (shift.x === 0 && shift.y === 0) return render();
  try {
    e[8] = x + (2 * shift.x) / raster.x;
    e[9] = y + (2 * shift.y) / raster.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return render();
  } finally {
    e[8] = x;
    e[9] = y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
}
