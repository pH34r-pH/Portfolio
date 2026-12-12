// Evaluate half-second intervals after the room loads. Keep the DOM and all
// input coordinates in CSS pixels. Don't resize in the middle of a gesture.
export function createRenderBudget(width, height, nativeRatio) {
  const floor = Math.min(nativeRatio, Math.max(0.72, Math.sqrt(640000 / (width * height))));
  let ratio = nativeRatio;
  let slow = 0;
  let spare = 0;
  return function sample(fps, eligible) {
    slow = eligible && fps < 28 ? slow + 1 : 0;
    spare = eligible && fps > 54 ? spare + 1 : 0;
    let next = ratio;
    if (slow >= 4) next = Math.max(floor, ratio * 0.78);
    if (spare >= 24) next = Math.min(nativeRatio, ratio / 0.78);
    if (Math.abs(next - ratio) < 0.025) return null;
    slow = spare = 0;
    ratio = next;
    return ratio;
  };
}
