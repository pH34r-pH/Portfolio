/**
 * Procedural WebAudio 3D HRTF Spatial 45th-Floor Tokyo Sanctuary Soundscape (0 KB of audio samples!).
 *
 * Physically grounded 3D acoustic zones (updated every frame from the live Three.js camera!):
 *  1. PERVASIVE 45F BUILDING NOISE (non-spatialized, everywhere equally — zero street traffic):
 *     - Deep structural high-rise sub-hum & quiet pressurized interior air bed.
 *  2. CEILING HVAC SUPPLY VENT (3D HRTF PannerNode anchored to the visible ceiling diffuser):
 *     - Subtle airy supply-register rush that grows noticeably fuller & overhead when you stand near/under it.
 *  3. VISIBLE HI-FI MONITOR SPEAKER (3D HRTF PannerNode anchored to the physical walnut monitor):
 *     - Quiet late-night Tokyo lounge jazz (Rhodes/felt-piano 9th/13th voicings, plucked upright walking bass,
 *       whisper-quiet brushed ride swing at 72 BPM) + gentle non-directional room bounce tail so it fills
 *       the sanctuary softly while rooting the direct image physically to the speaker cabinet!
 *  4. MUFFLED HALLWAY CONVERSATION (3D HRTF PannerNode anchored outside the walnut door & frosted glass):
 *     - Heavy 415 Hz glass/wood acoustic occlusion; grows louder & closer as you walk toward the door/hallway
 *       window, and fades gently into a faint corridor murmur across the room.
 *  5. DESK WATER WEIR & STONE CONTROLS (3D HRTF PannerNode tracking the live desk weir & stone positions).
 *  6. CAMERA / VIEWPOINT SOUNDS (head-locked right at the viewpoint — never spatialized away!):
 *     - Live camera mic room-air floor, Ring Light power rocker click, hover pings, and glass UI slide.
 */

const JAZZ_PROGRESSION = [
  { bass: [73.42, 82.41, 87.31, 92.50],   chord: [146.83, 174.61, 220.00, 261.63, 329.63] }, // Dm9
  { bass: [98.00, 110.00, 123.47, 116.54], chord: [174.61, 220.00, 246.94, 329.63] },         // G13
  { bass: [65.41, 73.42, 82.41, 98.00],   chord: [130.81, 164.81, 196.00, 246.94, 293.66] }, // Cmaj9
  { bass: [110.00, 98.00, 87.31, 82.41],  chord: [196.00, 233.08, 277.18, 329.63] },         // A7b9
  { bass: [87.31, 98.00, 110.00, 98.00],  chord: [164.81, 196.00, 220.00, 261.63, 329.63] }, // Fmaj9
  { bass: [82.41, 98.00, 110.00, 123.47], chord: [146.83, 196.00, 246.94, 293.66] },         // Em7
  { bass: [77.78, 87.31, 98.00, 87.31],   chord: [146.83, 174.61, 196.00, 233.08, 293.66] }, // Ebmaj9
  { bass: [73.42, 98.00, 82.41, 92.50],   chord: [174.61, 207.65, 246.94, 311.13] },         // G7b9#5
];

function setPannerPosition(panner, pos, now) {
  if (!panner || !pos) return;
  if (panner.positionX) {
    panner.positionX.setTargetAtTime(pos.x, now, 0.04);
    panner.positionY.setTargetAtTime(pos.y, now, 0.04);
    panner.positionZ.setTargetAtTime(pos.z, now, 0.04);
  } else if (typeof panner.setPosition === 'function') {
    panner.setPosition(pos.x, pos.y, pos.z);
  }
}

export class ZenAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.waterFilter = null;
    this.waterGain = null;
    this.waterPanner = null;
    this.deskPanner = null;
    this.roomMicGain = null;
    this.jazzBus = null;
    this.jazzPanner = null;
    this.hallwayBus = null;
    this.hallwayPanner = null;
    this.hvacVentPanner = null;
    this.hvacVentGain = null;
    this.avPanner = null;
    this.avGain = null;
    this.avOscA = null;
    this.avOscB = null;
    this.avFilter = null;
    this.noiseBuf = null;
    this.muted = false;
    this.liveFeedMode = true;
    this.initialized = false;
    this._jazzTimer = null;
    this._hallwayTimer = null;
    this._jazzBarIdx = 0;
    this._jazzStep = 0;
    this._lastBassHitTime = -10;

    // Default 3D world-space anchor coordinates (overridable via setSourcePositions)
    this._anchors = {
      speaker: { x: -1.46, y: 0.72, z: 0.20 },
      hallway: { x: 1.96, y: 1.52, z: 0.92 },
      hvacVent: { x: 0.36, y: 2.92, z: 0.22 },
      water: { x: 0.0, y: 0.42, z: -0.22 },
      desk: { x: 0.0, y: 0.44, z: -0.35 },
    };
  }

  _createSpatialPanner(pos, { refDistance = 0.85, maxDistance = 12, rolloffFactor = 1.65, coneInner = 360, coneOuter = 360, coneOuterGain = 1.0, orientation = null } = {}) {
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = rolloffFactor;
    panner.coneInnerAngle = coneInner;
    panner.coneOuterAngle = coneOuter;
    panner.coneOuterGain = coneOuterGain;

    if (panner.positionX) {
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y;
      panner.positionZ.value = pos.z;
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(pos.x, pos.y, pos.z);
    }

    if (orientation) {
      if (panner.orientationX) {
        panner.orientationX.value = orientation.x;
        panner.orientationY.value = orientation.y;
        panner.orientationZ.value = orientation.z;
      } else if (typeof panner.setOrientation === 'function') {
        panner.setOrientation(orientation.x, orientation.y, orientation.z);
      }
    }
    return panner;
  }

  setSourcePositions({ speaker, hallway, hvacVent, water, desk } = {}) {
    if (speaker) this._anchors.speaker = { x: speaker.x, y: speaker.y, z: speaker.z };
    if (hallway) this._anchors.hallway = { x: hallway.x, y: hallway.y, z: hallway.z };
    if (hvacVent) this._anchors.hvacVent = { x: hvacVent.x, y: hvacVent.y, z: hvacVent.z };
    if (water) this._anchors.water = { x: water.x, y: water.y, z: water.z };
    if (desk) this._anchors.desk = { x: desk.x, y: desk.y, z: desk.z };

    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (speaker) setPannerPosition(this.jazzPanner, this._anchors.speaker, now);
    if (hallway) setPannerPosition(this.hallwayPanner, this._anchors.hallway, now);
    if (hvacVent) setPannerPosition(this.hvacVentPanner, this._anchors.hvacVent, now);
    if (water) setPannerPosition(this.waterPanner, this._anchors.water, now);
    if (desk) setPannerPosition(this.deskPanner, this._anchors.desk, now);
  }

  /**
   * Syncs the Web Audio 3D HRTF AudioListener to the live Three.js camera every frame!
   */
  updateSpatialListener(pos, fwd, up) {
    if (!this.initialized || !this.ctx || !pos || !fwd) return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;
    const ux = up ? up.x : 0;
    const uy = up ? up.y : 1;
    const uz = up ? up.z : 0;

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(pos.x, now, 0.025);
      listener.positionY.setTargetAtTime(pos.y, now, 0.025);
      listener.positionZ.setTargetAtTime(pos.z, now, 0.025);
      listener.forwardX.setTargetAtTime(fwd.x, now, 0.025);
      listener.forwardY.setTargetAtTime(fwd.y, now, 0.025);
      listener.forwardZ.setTargetAtTime(fwd.z, now, 0.025);
      listener.upX.setTargetAtTime(ux, now, 0.025);
      listener.upY.setTargetAtTime(uy, now, 0.025);
      listener.upZ.setTargetAtTime(uz, now, 0.025);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(pos.x, pos.y, pos.z);
      listener.setOrientation(fwd.x, fwd.y, fwd.z, ux, uy, uz);
    }
  }

  getBassPulse() {
    if (!this.initialized || !this.ctx || this.muted) return 0;
    const dt = this.ctx.currentTime - this._lastBassHitTime;
    if (dt < 0 || dt > 0.45) return 0;
    return Math.exp(-dt * 8.5);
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
    this.master.gain.value = this.muted ? 0 : 0.46;
    this.master.connect(this.ctx.destination);

    // Shared 4-second smooth pink-ish noise buffer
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

    // =========================================================================
    // 1. PERVASIVE 45F HIGH-RISE BUILDING ROOM TONE (Everywhere equally, NO street noise!)
    // =========================================================================
    const bldgSrc = this.ctx.createBufferSource();
    bldgSrc.buffer = this.noiseBuf;
    bldgSrc.loop = true;
    const bldgLp = this.ctx.createBiquadFilter();
    bldgLp.type = 'lowpass';
    bldgLp.frequency.value = 115; // Deep structural 45th-floor hum & quiet pressurized air
    const bldgGain = this.ctx.createGain();
    bldgGain.gain.value = 0.032;
    bldgSrc.connect(bldgLp);
    bldgLp.connect(bldgGain);
    bldgGain.connect(this.master);
    bldgSrc.start();

    // =========================================================================
    // 2. CEILING HVAC SUPPLY DIFFUSER (3D HRTF localized overhead — louder directly under vent!)
    // =========================================================================
    const ventSrc = this.ctx.createBufferSource();
    ventSrc.buffer = this.noiseBuf;
    ventSrc.loop = true;
    const ventBp = this.ctx.createBiquadFilter();
    ventBp.type = 'bandpass';
    ventBp.frequency.value = 390; // Soft laminar aluminum-louver airflow swoosh
    ventBp.Q.value = 0.85;
    const ventHigh = this.ctx.createBiquadFilter();
    ventHigh.type = 'lowpass';
    ventHigh.frequency.value = 1100;
    this.hvacVentGain = this.ctx.createGain();
    this.hvacVentGain.gain.value = 0.082;
    this.hvacVentPanner = this._createSpatialPanner(this._anchors.hvacVent, {
      refDistance: 1.05,
      rolloffFactor: 1.85,
      coneInner: 115,
      coneOuter: 210,
      coneOuterGain: 0.42,
      orientation: { x: 0, y: -1, z: 0 }, // Diffuser projects downward into the room!
    });
    ventSrc.connect(ventBp);
    ventBp.connect(ventHigh);
    ventHigh.connect(this.hvacVentGain);
    this.hvacVentGain.connect(this.hvacVentPanner);
    this.hvacVentPanner.connect(this.master);
    ventSrc.start();

    // =========================================================================
    // 3. CAMERA / VIEWPOINT MIC AIR FLOOR (Always close to viewpoint — head-locked!)
    // =========================================================================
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

    // =========================================================================
    // 4. DESK WATER WEIR & STONE INTERACTION PANNERS (Grounded to the Resolute desk!)
    // =========================================================================
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuf;
    waterSrc.loop = true;
    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'bandpass';
    this.waterFilter.frequency.value = 620;
    this.waterFilter.Q.value = 1.4;
    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0.072;
    this.waterPanner = this._createSpatialPanner(this._anchors.water, {
      refDistance: 0.95,
      rolloffFactor: 1.45,
    });
    waterSrc.connect(this.waterFilter);
    this.waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.waterPanner);
    this.waterPanner.connect(this.master);
    waterSrc.start();

    this.deskPanner = this._createSpatialPanner(this._anchors.desk, {
      refDistance: 1.15,
      rolloffFactor: 1.25,
    });
    this.deskPanner.connect(this.master);

    // =========================================================================
    // 5. QUIET TOKYO LOUNGE JAZZ (3D HRTF Rooted to the Visible Walnut Hi-Fi Speaker!)
    // =========================================================================
    this._setupJazzBus();
    this._startJazzLoop();

    // =========================================================================
    // 6. MUFFLED HALLWAY CONVERSATION (3D HRTF Rooted Outside Solid Wood Door & Frosted Glass!)
    // =========================================================================
    this._setupHallwayBus();
    this._scheduleNextHallwayExchange(2.4);

    // =========================================================================
    // 7. INFREQUENT AV FLYBY SUB-BASS RUMBLE (3D HRTF Outside Panoramic Window, Glass-Muffled!)
    // =========================================================================
    this._setupAvRumbleBus();

    this.initialized = true;
  }

  _setupAvRumbleBus() {
    this.avGain = this.ctx.createGain();
    this.avGain.gain.value = 0.0;

    // Thick double-pane 45th-floor curtain-wall glass only transmits low sub-bass turbine rumble (< 130 Hz)!
    this.avFilter = this.ctx.createBiquadFilter();
    this.avFilter.type = 'lowpass';
    this.avFilter.frequency.value = 128;
    this.avFilter.Q.value = 1.15;

    this.avOscA = this.ctx.createOscillator();
    this.avOscA.type = 'triangle';
    this.avOscA.frequency.value = 44.0;
    const gA = this.ctx.createGain();
    gA.gain.value = 0.36;

    this.avOscB = this.ctx.createOscillator();
    this.avOscB.type = 'sine';
    this.avOscB.frequency.value = 67.2; // Slight turbine beat interval
    const gB = this.ctx.createGain();
    gB.gain.value = 0.24;

    const jetNoise = this.ctx.createBufferSource();
    jetNoise.buffer = this.noiseBuf;
    jetNoise.loop = true;
    const gN = this.ctx.createGain();
    gN.gain.value = 0.55;

    this.avPanner = this._createSpatialPanner(
      { x: 0.0, y: 1.8, z: -3.2 },
      { refDistance: 2.2, maxDistance: 24, rolloffFactor: 1.1 }
    );

    this.avOscA.connect(gA);
    this.avOscB.connect(gB);
    jetNoise.connect(gN);
    gA.connect(this.avFilter);
    gB.connect(this.avFilter);
    gN.connect(this.avFilter);
    this.avFilter.connect(this.avGain);
    this.avGain.connect(this.avPanner);
    this.avPanner.connect(this.master);

    this.avOscA.start();
    this.avOscB.start();
    jetNoise.start();
  }

  /**
   * Updates the subtle 45F window-muffled sub-bass turbine rumble tracking the closest passing AV!
   */
  updateAvRumble(avPos, avVelX, proximity) {
    if (!this.initialized || !this.ctx || !this.avGain) return;
    const now = this.ctx.currentTime;
    const p = Math.max(0, Math.min(1, proximity || 0));
    // Quiet, tactile sub-bass presence (completely silent between infrequent passes!)
    this.avGain.gain.setTargetAtTime(p * 0.19, now, 0.22);
    if (avPos && p > 0.005) {
      // Clamp virtual acoustic plane just outside the panoramic window glass so stereo left-to-right panning tracks cleanly!
      const panX = Math.max(-4.5, Math.min(4.5, avPos.x * 0.32));
      setPannerPosition(this.avPanner, { x: panX, y: 1.55 + (avPos.y - 3.0) * 0.15, z: -2.6 }, now);
      // Gentle physical Doppler pitch shift as the AV approaches vs recedes past the tower!
      const approach = -Math.sign(avVelX || 1) * Math.max(-1, Math.min(1, avPos.x / 10.0));
      const doppler = 1.0 + approach * 0.075;
      this.avOscA.frequency.setTargetAtTime(44.0 * doppler, now, 0.15);
      this.avOscB.frequency.setTargetAtTime(67.2 * doppler, now, 0.15);
      this.avFilter.frequency.setTargetAtTime(95 + p * 65, now, 0.18);
    }
  }

  _setupJazzBus() {
    this.jazzBus = this.ctx.createGain();
    this.jazzBus.gain.value = 0.34;

    // Warm audiophile cabinet voicing filter
    const roomLp = this.ctx.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 1350;
    roomLp.Q.value = 0.65;

    // Direct 3D HRTF spatial image emanating straight from the visible walnut speaker cabinet!
    // Speaker is angled inward (+X ~ 0.96, -Z ~ -0.25) toward the desk & kotatsu
    this.jazzPanner = this._createSpatialPanner(this._anchors.speaker, {
      refDistance: 0.85,
      rolloffFactor: 1.55,
      coneInner: 110,
      coneOuter: 240,
      coneOuterGain: 0.45,
      orientation: { x: 0.96, y: 0.0, z: -0.25 },
    });

    // Subtle non-directional diffuse room reflection tail so jazz gently fills the 12x12 room
    const delayA = this.ctx.createDelay(0.6);
    delayA.delayTime.value = 0.165;
    const delayB = this.ctx.createDelay(0.6);
    delayB.delayTime.value = 0.275;
    const fbA = this.ctx.createGain();
    fbA.gain.value = 0.22;
    const fbB = this.ctx.createGain();
    fbB.gain.value = 0.18;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.20;
    const wetLp = this.ctx.createBiquadFilter();
    wetLp.type = 'lowpass';
    wetLp.frequency.value = 760;

    this.jazzBus.connect(roomLp);
    roomLp.connect(this.jazzPanner);
    this.jazzPanner.connect(this.master);

    // Diffuse room bounce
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
      const t0 = startTime + idx * (0.022 + Math.random() * 0.018);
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

      const peak = 0.058 / Math.sqrt(freqs.length);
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
    this._lastBassHitTime = startTime;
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
    env.gain.linearRampToValueAtTime(0.125, startTime + 0.020);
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
    env.gain.linearRampToValueAtTime(0.017 * accent, startTime + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0003, startTime + dur);

    src.connect(hp);
    hp.connect(env);
    env.connect(this.jazzBus);
    src.start(startTime, Math.random() * 2.5, dur + 0.03);
  }

  _startJazzLoop() {
    if (this._jazzTimer) return;
    const beatSec = 60 / 72;

    const tick = () => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime + 0.04;
      const bar = JAZZ_PROGRESSION[this._jazzBarIdx % JAZZ_PROGRESSION.length];
      const beatInBar = this._jazzStep % 4;

      const bassHz = bar.bass[beatInBar];
      this._playUprightBass(bassHz, now + Math.random() * 0.012, beatSec * 0.92);

      if (beatInBar === 0) {
        this._playRhodesChord(bar.chord, now, beatSec * 2.6);
      } else if (beatInBar === 2 && Math.random() < 0.72) {
        const compNotes = bar.chord.slice(1);
        this._playRhodesChord(compNotes, now + beatSec * 0.34, beatSec * 1.35);
      }

      this._playBrushRide(now, beatInBar === 0 || beatInBar === 2 ? 0.95 : 0.65);
      if (beatInBar === 1 || beatInBar === 3) {
        this._playBrushRide(now + beatSec * 0.66, 0.55);
      }

      this._jazzStep++;
      if (this._jazzStep % 4 === 0) {
        this._jazzBarIdx = (this._jazzBarIdx + 1) % JAZZ_PROGRESSION.length;
      }
    };

    this._jazzTimer = window.setInterval(tick, Math.round(beatSec * 1000));
  }

  _setupHallwayBus() {
    this.hallwayBus = this.ctx.createGain();
    this.hallwayBus.gain.value = 0.42; // Scaled cleanly by HRTF inverse-distance from door/frosted glass!

    // Thick frosted glass + solid walnut door acoustic occlusion: kills everything above ~420 Hz!
    const wallLp1 = this.ctx.createBiquadFilter();
    wallLp1.type = 'lowpass';
    wallLp1.frequency.value = 420;
    wallLp1.Q.value = 0.85;

    const wallLp2 = this.ctx.createBiquadFilter();
    wallLp2.type = 'lowpass';
    wallLp2.frequency.value = 540;
    wallLp2.Q.value = 0.5;

    const wallHp = this.ctx.createBiquadFilter();
    wallHp.type = 'highpass';
    wallHp.frequency.value = 88;

    // 3D HRTF Panner rooted directly outside the walnut door & frosted hallway glass (+X wall)!
    // Moving close to the door/glass makes it noticeably louder; walking to the opposite wall fades it softly.
    this.hallwayPanner = this._createSpatialPanner(this._anchors.hallway, {
      refDistance: 0.78,
      rolloffFactor: 1.90,
      coneInner: 140,
      coneOuter: 260,
      coneOuterGain: 0.35,
      orientation: { x: -1, y: 0, z: 0 }, // Projects inward through the door & glass into the office!
    });

    this.hallwayBus.connect(wallHp);
    wallHp.connect(wallLp1);
    wallLp1.connect(wallLp2);
    wallLp2.connect(this.hallwayPanner);
    this.hallwayPanner.connect(this.master);
  }

  _triggerMuffledUtterance(speakerId, startTime) {
    if (!this.ctx || !this.hallwayBus) return 0;
    const baseF0 = speakerId === 0 ? 114 + Math.random() * 14 : 184 + Math.random() * 22;
    const syllables = 3 + Math.floor(Math.random() * 6);
    let cursor = startTime;

    for (let s = 0; s < syllables; s++) {
      const sylDur = 0.12 + Math.random() * 0.14;
      const gap = 0.035 + Math.random() * 0.085;
      const isLast = s === syllables - 1;
      const pitchMult = isLast
        ? (Math.random() < 0.3 ? 1.10 : 0.86)
        : (0.94 + Math.sin(s * 1.1) * 0.08 + (Math.random() - 0.5) * 0.05);

      const glottal = this.ctx.createOscillator();
      glottal.type = 'sawtooth';
      glottal.frequency.setValueAtTime(baseF0 * pitchMult, cursor);
      glottal.frequency.linearRampToValueAtTime(baseF0 * pitchMult * (isLast ? 0.90 : 1.02), cursor + sylDur);

      const f1 = this.ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(290 + Math.random() * 140, cursor);
      f1.Q.value = 3.2;

      const f2 = this.ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(520 + Math.random() * 260, cursor);
      f2.Q.value = 4.0;

      const env = this.ctx.createGain();
      const vol = (0.046 + Math.random() * 0.025) * (isLast ? 0.85 : 1.0);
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
        const turns = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < turns; i++) {
          const dur = this._triggerMuffledUtterance(speaker, t);
          t += dur + 0.35 + Math.random() * 0.75;
          speaker = 1 - speaker;
        }
      }
      this._scheduleNextHallwayExchange(6.0 + Math.random() * 8.0);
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
      this.master.gain.setTargetAtTime(m ? 0 : 0.46, this.ctx.currentTime, 0.06);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  pauseWater() {
    if (!this.waterGain || this.waterPaused) return;
    this.waterPaused = true;
    this.waterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
  }

  updateWater(weirParam, dragSpeed, waterWorldPos = null) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.waterPaused = false;
    const freq = 480 + weirParam * 540 + Math.min(dragSpeed * 420, 600);
    const gain = 0.062 + weirParam * 0.044 + Math.min(dragSpeed * 0.095, 0.11);
    this.waterFilter.frequency.setTargetAtTime(freq, now, 0.08);
    this.waterGain.gain.setTargetAtTime(gain, now, 0.08);
    if (waterWorldPos) {
      this._anchors.water = { x: waterWorldPos.x, y: waterWorldPos.y, z: waterWorldPos.z };
      setPannerPosition(this.waterPanner, this._anchors.water, now);
    }
  }

  // The flash is immediate. The first low-frequency crack reaches the
  // pane at range / 343, followed by a more diffuse roll from the canyon.
  // Schedule on the audio clock so a frame-rate dip cannot delay the sound.
  playThunder(strike, listener) {
    if (!this.initialized || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const range = strike.distanceTo(listener);
    const arrival = this.ctx.currentTime + range / 343;
    const emitter = this._createSpatialPanner(strike, {
      refDistance: 450, maxDistance: 3200, rolloffFactor: .72,
    });
    emitter.connect(this.master);
    const length = 2.2 + range * .00086;
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(425 / (1 + .00094 * range), arrival);
    low.frequency.exponentialRampToValueAtTime(66, arrival + length);
    const roll = this.ctx.createGain();
    const peak = arrival + .045 + range * .000057;
    const echo = peak + .37 + .21 * Math.random();
    roll.gain.setValueAtTime(0, arrival);
    roll.gain.linearRampToValueAtTime(.41, peak);
    roll.gain.exponentialRampToValueAtTime(.093, peak + .27);
    roll.gain.linearRampToValueAtTime(.22, echo);
    roll.gain.exponentialRampToValueAtTime(.0001, arrival + length);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    noise.playbackRate.value = .67 + .17 * Math.random();
    noise.connect(low);
    low.connect(roll);
    roll.connect(emitter);
    noise.onended = () => emitter.disconnect();
    noise.start(arrival, Math.random() * this.noiseBuf.duration);
    noise.stop(arrival + length);
  }

  // Camera/viewpoint foley stays head-locked directly to `this.master` (close to the camera!)
  playRingSwitch(isOn) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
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

  // Desk stone & chime routed through the desk's 3D PannerNode so it rings from the Resolute desk!
  playStoneClick(noteIndex = 0) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const out = this.deskPanner || this.master;

    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(290 + noteIndex * 35, now);
    clickOsc.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    clickGain.gain.setValueAtTime(0.32, now);
    clickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
    clickOsc.connect(clickGain);
    clickGain.connect(out);
    clickOsc.start(now);
    clickOsc.stop(now + 0.07);

    const freqs = [587.33, 659.25, 880.0, 1046.5];
    const base = freqs[noteIndex % freqs.length];
    [1.0, 2.003].forEach((mult, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * mult, now);
      g.gain.setValueAtTime(idx === 0 ? 0.16 : 0.05, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + (idx === 0 ? 1.15 : 0.55));
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 1.2);
    });
  }

  // Camera UI / lens swap ping stays head-locked close to the viewpoint!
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
    const out = this.deskPanner || this.master;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);
    g.gain.setValueAtTime(0.10, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.026);
  }
}
