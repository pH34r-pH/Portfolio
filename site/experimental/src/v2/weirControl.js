// Inspect can crop either end of the physical channel. Keep the full travel
// available in the existing value badge, including for keyboard users.
export function connectWeir({ seek, finish }) {
  const slider = document.getElementById('weir-control');
  let held = false;
  function release() {
    if (!held) return;
    held = false;
    finish();
  }
  slider.addEventListener('input', () => {
    held = true;
    seek(slider.valueAsNumber / 100);
  });
  for (const type of ['change', 'pointercancel', 'blur', 'lostpointercapture']) {
    slider.addEventListener(type, release);
  }
  slider.addEventListener('keydown', (event) => event.stopPropagation());
  return function sync(value, label, disabled) {
    if (disabled !== slider.disabled) {
      release();
      slider.disabled = disabled;
    }
    const pct = Math.round(1000 * value) / 10;
    if (!held && slider.valueAsNumber !== pct) slider.valueAsNumber = pct;
    if (slider.getAttribute('aria-valuetext') !== label) slider.setAttribute('aria-valuetext', label);
  };
}
