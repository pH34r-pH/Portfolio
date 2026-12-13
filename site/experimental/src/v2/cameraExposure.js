// Exposure and white-balance adaptation. Pure state machines, driven by the
// meter's targets, so a static camera never hunts and a neutral patch must
// persist before the white point moves.
export const EXPOSURE = {
  min: -1.4,
  max: 0.85,
  // Time constants in seconds: the camera stops down quickly toward bright
  // windows and opens up slowly into the dark.
  brightTau: 0.24,
  darkTau: 0.75,
  // Start moving when the target leaves this band, settle inside the release.
  hysteresis: 0.03,
  release: 0.008,
};

export const WHITE = {
  tau: 3.2,
  // Neutral evidence below this confidence holds the previous estimate.
  hold: 0.2,
  limit: 0.13,
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function createExposureAdapter(settings = {}) {
  const k = { ...EXPOSURE, ...settings };
  const state = { ev: 0, moving: false };
  return {
    state,
    reset(ev = 0) {
      state.ev = ev;
      state.moving = false;
    },
    update(target, dt) {
      const goal = clamp(target, k.min, k.max);
      const error = goal - state.ev;
      if (!state.moving && Math.abs(error) > k.hysteresis) state.moving = true;
      else if (state.moving && Math.abs(error) < k.release) state.moving = false;
      if (state.moving) {
        const tau = error < 0 ? k.brightTau : k.darkTau;
        state.ev += error * (1 - Math.exp(-Math.max(0, dt) / tau));
      }
      return state.ev;
    },
  };
}

export function createWhiteBalanceAdapter(settings = {}) {
  const k = { ...WHITE, ...settings };
  const state = { red: 1, blue: 1 };
  return {
    state,
    reset() {
      state.red = 1;
      state.blue = 1;
    },
    // Confidence scales the step. Below the hold threshold nothing moves.
    update(target, dt) {
      const confidence = clamp(target.confidence ?? 0, 0, 1);
      if (confidence < k.hold) return state;
      const strength = (confidence - k.hold) / (1 - k.hold);
      const blend = 1 - Math.exp((-Math.max(0, dt) * strength) / k.tau);
      state.red += (clamp(target.red, 1 - k.limit, 1 + k.limit) - state.red) * blend;
      state.blue += (clamp(target.blue, 1 - k.limit, 1 + k.limit) - state.blue) * blend;
      return state;
    },
  };
}
