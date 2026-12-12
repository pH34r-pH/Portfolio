// Evaluate half-second intervals after the room loads. Keep the DOM and all
// input coordinates in CSS pixels. Don't resize in the middle of a gesture.
export function createRenderBudget(width, height, nativeRatio) {
  const floor = Math.min(nativeRatio, Math.max(0.72, Math.sqrt(640000 / (width * height))));
  let ratio = nativeRatio;
  let slow = 0;
  let spare = 0;
  // Use the measured time budget instead of inferring quality from the UA.
  // Drop expensive close samples before changing the number of pixels.
  let pressure = 0;
  let recovery = 0;
  function sample(fps, eligible) {
    pressure = eligible && fps < 38 ? pressure + 1 : 0;
    recovery = eligible && fps > 49 ? recovery + 1 : 0;
    if (pressure >= 2) {
      sample.detail = Math.max(0.34, sample.detail - 0.23);
      pressure = 0;
    }
    if (recovery >= 6) {
      sample.detail = Math.min(1, sample.detail + 0.23);
      recovery = 0;
    }
    slow = eligible && fps < 28 ? slow + 1 : 0;
    spare = eligible && fps > 54 ? spare + 1 : 0;
    let next = ratio;
    if (slow >= 4) next = Math.max(floor, ratio * 0.78);
    if (spare >= 24) next = Math.min(nativeRatio, ratio / 0.78);
    if (Math.abs(next - ratio) < 0.025) return null;
    slow = spare = 0;
    ratio = next;
    return ratio;
  }
  sample.detail = 1;
  return sample;
}

// Retain temporal antialiasing at high DPI. Bound the full-resolution HDR
// buffers even for a window on an ultrawide or external Retina display.
export function renderRatio(width, height, dpr, mobile) {
  const pixels = mobile ? 2097152 : 4194304;
  return Math.min(dpr, Math.sqrt(pixels / Math.max(1, width * height)));
}
