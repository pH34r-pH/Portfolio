// Weighted log-luminance histogram over the meter's 256 samples. Each bin keeps
// its weighted centroid, so a scene holding one value reports that value
// exactly instead of the bin centre.
export const EV_MIN = -8;
export const EV_MAX = 3;
const BINS = 128;
const WIDTH = (EV_MAX - EV_MIN) / BINS;

export function createHistogram() {
  return { weight: new Float64Array(BINS), moment: new Float64Array(BINS), total: 0, sum: 0 };
}

export function addSample(hist, ev, weight) {
  if (!(weight > 0)) return;
  const bin = Math.min(BINS - 1, Math.max(0, Math.floor((ev - EV_MIN) / WIDTH)));
  hist.weight[bin] += weight;
  hist.moment[bin] += weight * ev;
  hist.total += weight;
  hist.sum += weight * ev;
}

export const mean = (hist) => (hist.total > 0 ? hist.sum / hist.total : EV_MIN);

/** Weighted percentile (0..1). Interpolates inside the bin around its centroid. */
export function percentile(hist, p) {
  if (hist.total <= 0) return EV_MIN;
  const target = Math.min(1, Math.max(0, p)) * hist.total;
  let below = 0;
  for (let i = 0; i < BINS; i++) {
    const w = hist.weight[i];
    if (w > 0 && below + w >= target) {
      const centroid = hist.moment[i] / w;
      const position = (target - below) / w;
      return centroid + (position - 0.5) * WIDTH;
    }
    below += w;
  }
  return EV_MAX;
}

export const median = (hist) => percentile(hist, 0.5);

/** Fraction of the weight above `ev`. */
export function fractionAbove(hist, ev) {
  if (hist.total <= 0) return 0;
  const cut = Math.floor((ev - EV_MIN) / WIDTH);
  let above = 0;
  for (let i = Math.max(0, cut + 1); i < BINS; i++) above += hist.weight[i];
  return above / hist.total;
}
