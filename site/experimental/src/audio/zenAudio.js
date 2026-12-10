/**
 * Procedural WebAudio 45th-Floor Tokyo Sanctuary Soundscape & Foley Engine (0 KB of audio samples!).
 *
 * Acoustic layers (45 floors above street level — zero street traffic noise!):
 *  1. Quiet Late-Night Tokyo Lounge Jazz: warm room-filtered Rhodes/felt-piano 9th/13th chord
 *     voicings, soft plucked upright walking bass, and whisper-quiet brushed ride swing (~72 BPM).
 *  2. Muffled Hallway Conversation outside the frosted glass & solid walnut door (+X right pan,
 *     heavy 410 Hz glass/wood low-pass attenuation, two alternating human formant registers with
 *     natural syllable cadences and quiet pauses).
 *  3. Subtle 45th-Floor Interior HVAC Air-Handler Room Tone & Remote Mic Air (scaled by LIVE TOKYO).
 *  4. Tactile Zen Foley: desk water weir murmur & splashes, river-stone chimes, clock/barometer
 *     detents, and physical Ring Light toggle switch click.
 */

const JAZZ_PROGRESSION = [
  // [bassHz, chordHz[]] — lush Tokyo late-night ii9 - V13 - Imaj9 - VI7b9 turnaround
  { bass: [73.42, 82.41, 87.31, 92.50],   chord: [146.83, 174.61, 220.00, 261.63, 329.63] }, // Dm9
  { bass: [98.00, 110.00, 123.47, 116.54], chord: [174.61, 220.00, 246.94, 329.63] },         // G13
  { bass: [65.41, 73.42, 82.41, 98.00],   chord: [130.81, 164.81, 196.00, 246.94, 293.66] }, // Cmaj9
  { bass: [110.00, 98.00, 87.31, 82.41],  chord: [196.00, 233.08, 277.18, 329.63] },         // A7b9
  { bass: [87.31, 98.00, 110.00, 98.00],  chord: [164.81, 196.00, 220.00, 261.63, 329.63] }, // Fmaj9
  { bass: [82.41, 98.00, 110.00, 123.47], chord: [146.83, 196.00, 246.94, 293.66] },         // Em7
  { bass: [77.78, 87.31, 98.00, 87.31],   chord: [146.83, 174.61, 196.00, 233.08, 293.66] }, // Ebmaj9
  { bass: [73.42, 98.00, 82.41, 92.50],   chord: [174.61, 207.65, 246.94, 311.13] },         // G7b9#5
];

export class ZenAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.waterFilter = null;
    this.waterGain = null;
    this.roomMicGain = null;
    this.jazzBus = null;
    this.hallwayBus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.liveFeedMode = true;
    this.initialized = false;
    this._jazzTimer = null;
    this._hallwayTimer = null;
    this._jazzBarIdx = 0;
    this._jazzStep = 0;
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
    this.master.gain.value = this.muted ? 0 : 0.44;
    this.master.connect(this.ctx.destination);

    // Shared 4-second smooth pink-ish noise buffer for water, brushed jazz ride, HVAC & mic air
    const bufLen = this.ctx.sampleRate * 4;
    this.noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.08) * 0.35;
    }

    // 1. Continuous subtle flowing desk water weir bed
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuf;
    waterSrc.loop = true;

    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'bandpass';
    this.waterFilter.frequency.value = 620;
    this.waterFilter.Q.value = 1.4;

    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0.048;

    waterSrc.connect(this.waterFilter);
    this.waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.master);
    waterSrc.start();

    // 2. 45th-Floor Quiet Corporate HVAC Room Tone + Subtle Remote Mic Floor (ZERO street traffic!)
    const hvacSrc = this.ctx.createBufferSource();
    hvacSrc.buffer = this.noiseBuf;
    hvacSrc.loop = true;
    const hvacLp = this.ctx.createBiquadFilter();
    hvacLp.type = 'lowpass';
    hvacLp.frequency.value = 145;
    const hvacGain = this.ctx.createGain();
    hvacGain.gain.value = 0.038;
    hvacSrc.connect(hvacLp);
    hvacLp.connect(hvacGain);
    hvacGain.connect(this.master);
    hvacSrc.start();

    // Whisper-subtle remote broadcast mic room-air floor (active in FEED: LIVE TOKYO mode)
    const micSrc = this.ctx.createBufferSource();
    micSrc.buffer = this.noiseBuf;
    micSrc.loop = true;
    const micBp = this.ctx.createBiquadFilter();
    micBp.type = 'bandpass';
    micBp.frequency.value = 1450;
    micBp.Q.value = 0.7;
    this.roomMicGain = this.ctx.createGain();
    this.roomMicGain.gain.value = this.liveFeedMode ? 0.0085 : 0.0015;
    micSrc.connect(micBp);
    micBp.connect(this.roomMicGain);
    this.roomMicGain.connect(this.master);
    micSrc.start();

    // 3. Quiet Late-Night Tokyo Lounge Jazz Bus (warm room-filtered + soft acoustic echo!)
    this._setupJazzBus();
    this._startJazzLoop();

    // 4. Muffled Hallway Conversation Bus (+X frosted glass wall to the right of the desk!)
    this._setupHallwayBus();
    this._scheduleNextHallwayExchange(2.4);

    this.initialized = true;
  }

  _setupJazzBus() {
    this.jazzBus = this.ctx.createGain();
    this.jazzBus.gain.value = 0.24; // Quiet, tasteful background lounge level

    // Warm room-speaker distance filter (soft highs like a quality desk/bookshelf monitor across the room)
    const roomLp = this.ctx.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 1150;
    roomLp.Q.value = 0.65;

    // Gentle acoustic room reverberation via dual cross-damped short delays
    const delayA = this.ctx.createDelay(0.6);
    delayA.delayTime.value = 0.165;
    const delayB = this.ctx.createDelay(0.6);
    delayB.delayTime.value = 0.275;
    const fbA = this.ctx.createGain();
    fbA.gain.value = 0.24;
    const fbB = this.ctx.createGain();
    fbB.gain.value = 0.20;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.34;
    const wetLp = this.ctx.createBiquadFilter();
    wetLp.type = 'lowpass';
    wetLp.frequency.value = 820;

    let outNode = roomLp;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = -0.22; // Softly positioned toward rear-left lounge speaker
      roomLp.connect(pan);
      outNode = pan;
    }

    this.jazzBus.connect(roomLp);
    outNode.connect(this.master);

    // Connect warm room tail
    roomLp.connect(delayA);
    delayA.connect(fbA);
    fbA.connect(delayB);
    delayB.connect(fbB);
    fbB.connect(delayA);
    delayA.connect(wetLp);
    delayB.connect(wetLp);
    wetLp.connect(wetGain);
    wetGain.connect(this.master);
  }

  _playRhodesChord(freqs, startTime, durationSec) {
    if (!this.ctx || !this.jazzBus) return;
    freqs.forEach((hz, idx) => {
      const t0 = startTime + idx * (0.022 + Math.random() * 0.018); // Human rolled voicing stagger!
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const env = this.ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(hz, t0);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(hz * 2.0015, t0);

      const g2 = this.ctx.createGain();
      g2.gain.setValueAtTime(0.11, t0);
      g2.gain.exponentialRampToValueAtTime(0.008, t0 + 0.45);

      const peak = 0.055 / Math.sqrt(freqs.length);
      env.gain.setValueAtTime(0.0005, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + 0.032);
      env.gain.exponentialRampToValueAtTime(peak * 0.38, t0 + durationSec * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0004, t0 + durationSec);

      osc1.connect(env);
      osc2.connect(g2);
      g2.connect(env);
      env.connect(this.jazzBus);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + durationSec + 0.08);
      osc2.stop(t0 + durationSec + 0.08);
    });
  }

  _playUprightBass(hz, startTime, durationSec) {
    if (!this.ctx || !this.jazzBus) return;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz * 1.006, startTime);
    osc.frequency.exponentialRampToValueAtTime(hz, startTime + 0.045);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, startTime);
    lp.frequency.exponentialRampToValueAtTime(165, startTime + 0.35);

    env.gain.setValueAtTime(0.0005, startTime);
    env.gain.linearRampToValueAtTime(0.115, startTime + 0.020);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + durationSec);

    osc.connect(lp);
    lp.connect(env);
    env.connect(this.jazzBus);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.05);
  }

  _playBrushRide(startTime, accent = 1.0) {
    if (!this.ctx || !this.jazzBus || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 5400;
    hp.Q.value = 1.8;

    const env = this.ctx.createGain();
    const dur = 0.095 + accent * 0.06;
    env.gain.setValueAtTime(0.0004, startTime);
    env.gain.linearRampToValueAtTime(0.015 * accent, startTime + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0003, startTime + dur);

    src.connect(hp);
    hp.connect(env);
    env.connect(this.jazzBus);
    src.start(startTime, Math.random() * 2.5, dur + 0.03);
  }

  _startJazzLoop() {
    if (this._jazzTimer) return;
    const beatSec = 60 / 72; // Relaxed 72 BPM late-night Tokyo jazz tempo

    const tick = () => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + 0.04;
      const bar = JAZZ_PROGRESSION[this._jazzBarIdx % JAZZ_PROGRESSION.length];
      const beatInBar = this._jazzStep % 4;

      // Soft upright walking bass on every quarter beat (with gentle human micro-timing)
      const bassHz = bar.bass[beatInBar];
      this._playUprightBass(bassHz, now + Math.random() * 0.012, beatSec * 0.92);

      // Warm Rhodes chord on beat 1 and syncopated "and of 2" (classic Bill Evans comping!)
      if (beatInBar === 0) {
        this._playRhodesChord(bar.chord, now, beatSec * 2.6);
      } else if (beatInBar === 2 && Math.random() < 0.72) {
        // Gentle upper voicing comping stab on swung offbeat
        const compNotes = bar.chord.slice(1);
        this._playRhodesChord(compNotes, now + beatSec * 0.34, beatSec * 1.35);
      }

      // Whisper-quiet brushed ride swing ("ting — ting-a — ting — ting-a")
      this._playBrushRide(now, beatInBar === 0 || beatInBar === 2 ? 0.95 : 0.65);
      if (beatInBar === 1 || beatInBar === 3) {
        // Swung triplet skip beat (2/3 of a beat!)
        this._playBrushRide(now + beatSec * 0.66, 0.55);
      }

      this._jazzStep++;
      if (this._jazzStep % 4 === 0) {
        this._jazzBarIdx = (this._jazzBarIdx + 1) % JAZZ_PROGRESSION.length;
      }
    };

    // Start gently after a short breath
    this._jazzTimer = window.setInterval(tick, Math.round(beatSec * 1000));
  }

  _setupHallwayBus() {
    this.hallwayBus = this.ctx.createGain();
    this.hallwayBus.gain.value = 0.22;

    // Thick frosted glass + walnut door acoustic occlusion: kills everything above ~420 Hz!
    const wallLp1 = this.ctx.createBiquadFilter();
    wallLp1.type = 'lowpass';
    wallLp1.frequency.value = 415;
    wallLp1.Q.value = 0.85;

    const wallLp2 = this.ctx.createBiquadFilter();
    wallLp2.type = 'lowpass';
    wallLp2.frequency.value = 540;
    wallLp2.Q.value = 0.5;

    const wallHp = this.ctx.createBiquadFilter();
    wallHp.type = 'highpass';
    wallHp.frequency.value = 88;

    this.hallwayBus.connect(wallHp);
    wallHp.connect(wallLp1);
    wallLp1.connect(wallLp2);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panRight = this.ctx.createStereoPanner();
      panRight.pan.value = 0.72; // Positioned cleanly toward the frosted hallway window (+X right!)
      wallLp2.connect(panRight);
      panRight.connect(this.master);
    } else {
      wallLp2.connect(this.master);
    }
  }

  _triggerMuffledUtterance(speakerId, startTime) {
    if (!this.ctx || !this.hallwayBus) return 0;
    // Speaker 0: warm low baritone coworker; Speaker 1: softer mid-register coworker
    const baseF0 = speakerId === 0 ? 114 + Math.random() * 14 : 184 + Math.random() * 22;
    const syllables = 3 + Math.floor(Math.random() * 6);
    let cursor = startTime;

    for (let s = 0; s < syllables; s++) {
      const sylDur = 0.12 + Math.random() * 0.14;
      const gap = 0.035 + Math.random() * 0.085;
      const isLast = s === syllables - 1;
      // Natural conversational intonation: gentle lift mid-phrase, soft cadence drop on final syllable
      const pitchMult = isLast
        ? (Math.random() < 0.3 ? 1.10 : 0.86)
        : (0.94 + Math.sin(s * 1.1) * 0.08 + (Math.random() - 0.5) * 0.05);

      const glottal = this.ctx.createOscillator();
      glottal.type = 'sawtooth';
      glottal.frequency.setValueAtTime(baseF0 * pitchMult, cursor);
      glottal.frequency.linearRampToValueAtTime(baseF0 * pitchMult * (isLast ? 0.90 : 1.02), cursor + sylDur);

      // Dual vocal tract formants (F1 + F2) heavily muted by corridor glass
      const f1 = this.ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(290 + Math.random() * 140, cursor);
      f1.Q.value = 3.2;

      const f2 = this.ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(520 + Math.random() * 260, cursor);
      f2.Q.value = 4.0;

      const env = this.ctx.createGain();
      const vol = (0.042 + Math.random() * 0.025) * (isLast ? 0.85 : 1.0);
      env.gain.setValueAtTime(0.0004, cursor);
      env.gain.linearRampToValueAtTime(vol, cursor + sylDur * 0.28);
      env.gain.exponentialRampToValueAtTime(0.0004, cursor + sylDur);

      glottal.connect(f1);
      glottal.connect(f2);
      f1.connect(env);
      f2.connect(env);
      env.connect(this.hallwayBus);

      glottal.start(cursor);
      glottal.stop(cursor + sylDur + 0.02);
      cursor += sylDur + gap;
    }

    return cursor - startTime;
  }

  _scheduleNextHallwayExchange(delaySec) {
    if (this._hallwayTimer) window.clearTimeout(this._hallwayTimer);
    this._hallwayTimer = window.setTimeout(() => {
      if (this.ctx && this.ctx.state === 'running' && !this.muted) {
        let t = this.ctx.currentTime + 0.05;
        let speaker = Math.random() < 0.5 ? 0 : 1;
        const turns = 2 + Math.floor(Math.random() * 3); // 2 to 4 short muffled back-and-forth exchanges
        for (let i = 0; i < turns; i++) {
          const dur = this._triggerMuffledUtterance(speaker, t);
          t += dur + 0.35 + Math.random() * 0.75;
          speaker = 1 - speaker;
        }
      }
      // Natural quiet hallway pause (6.5s to 15s) before another muted corridor exchange drifts past
      this._scheduleNextHallwayExchange(6.5 + Math.random() * 8.5);
    }, Math.round(delaySec * 1000));
  }

  setLiveFeedMode(isLive) {
    this.liveFeedMode = !!isLive;
    if (this.roomMicGain && this.ctx) {
      this.roomMicGain.gain.setTargetAtTime(this.liveFeedMode ? 0.0085 : 0.0015, this.ctx.currentTime, 0.15);
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.44, this.ctx.currentTime, 0.06);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateWater(weirParam, dragSpeed) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freq = 480 + weirParam * 540 + Math.min(dragSpeed * 420, 600);
    const gain = 0.042 + weirParam * 0.032 + Math.min(dragSpeed * 0.075, 0.085);
    this.waterFilter.frequency.setTargetAtTime(freq, now, 0.08);
    this.waterGain.gain.setTargetAtTime(gain, now, 0.08);
  }

  playRingSwitch(isOn) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Crisp tactile physical anodized power rocker click!
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOn ? 1850 : 1220, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 620 : 340, now + 0.022);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.028);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.032);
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
