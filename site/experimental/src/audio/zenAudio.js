/**
 * Procedural WebAudio Zen Foley Synthesizer (0 KB of audio samples!).
 * Synthesizes river-stone clacks, pentatonic glass harmonics, sliding glass air,
 * and dynamic water stream murmur modulated by the stone weir slider.
 */

export class ZenAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.waterFilter = null;
    this.waterGain = null;
    this.muted = false;
    this.initialized = false;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;
    this.master.connect(this.ctx.destination);

    // Continuous subtle flowing water bed (filtered pink-ish noise)
    const bufLen = this.ctx.sampleRate * 3;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.08) * 0.35;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'bandpass';
    this.waterFilter.frequency.value = 620;
    this.waterFilter.Q.value = 1.4;

    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0.055;

    src.connect(this.waterFilter);
    this.waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.master);
    src.start();

    this.initialized = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.06);
    }
  }

  updateWater(weirParam, dragSpeed) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freq = 480 + weirParam * 540 + Math.min(dragSpeed * 420, 600);
    const gain = 0.045 + weirParam * 0.035 + Math.min(dragSpeed * 0.08, 0.09);
    this.waterFilter.frequency.setTargetAtTime(freq, now, 0.08);
    this.waterGain.gain.setTargetAtTime(gain, now, 0.08);
  }

  playStoneClick(noteIndex = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Tactile stone-on-slate transient click
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(290 + noteIndex * 35, now);
    clickOsc.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    clickGain.gain.setValueAtTime(0.28, now);
    clickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    clickOsc.connect(clickGain);
    clickGain.connect(this.master);
    clickOsc.start(now);
    clickOsc.stop(now + 0.07);

    // 2. Zen cyberpunk harmonic crystal chime (cool D-minor/Hirajoshi intervals)
    const freqs = [587.33, 659.25, 880.0, 1046.5];
    const base = freqs[noteIndex % freqs.length];
    [1.0, 2.003].forEach((mult, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * mult, now);
      g.gain.setValueAtTime(idx === 0 ? 0.14 : 0.045, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + (idx === 0 ? 1.15 : 0.55));
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 1.2);
    });
  }

  playHoverPing() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now);
    osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.09);
    g.gain.setValueAtTime(0.025, now);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.14);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playGlassSlide() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.22);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.032, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.28);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.30);
  }

  playClockTick() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.026);
  }
}
