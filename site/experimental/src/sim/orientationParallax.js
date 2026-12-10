/**
 * Subtle Phone Orientation Parallax (DeviceOrientationEvent + iOS/Android Permission Flow).
 * Auto-calibrates to the user's comfortable holding angle so tilting the phone produces
 * smooth, natural 3D window parallax without drifting off-center.
 */

import { Spring1D } from './springPhysics.js';

export class OrientationParallax {
  constructor() {
    this.supported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
    this.needsPermission =
      this.supported && typeof window.DeviceOrientationEvent.requestPermission === 'function';
    this.active = false;
    this.calibrated = false;
    this.baseBeta = 45;
    this.baseGamma = 0;

    this.yawSpring = new Spring1D(0, 48, 13);
    this.pitchSpring = new Spring1D(0, 48, 13);
    this._onOrientation = this._onOrientation.bind(this);
  }

  async enable() {
    if (!this.supported) return false;
    try {
      if (this.needsPermission) {
        const state = await window.DeviceOrientationEvent.requestPermission();
        if (state !== 'granted') return false;
      }
      this.calibrated = false;
      window.addEventListener('deviceorientation', this._onOrientation, true);
      this.active = true;
      return true;
    } catch {
      return false;
    }
  }

  disable() {
    window.removeEventListener('deviceorientation', this._onOrientation, true);
    this.active = false;
    this.calibrated = false;
    this.yawSpring.target = 0;
    this.pitchSpring.target = 0;
  }

  recenter() {
    this.calibrated = false;
  }

  _onOrientation(e) {
    if (e.beta === null || e.gamma === null) return;
    if (!this.calibrated) {
      this.baseBeta = e.beta;
      this.baseGamma = e.gamma;
      this.calibrated = true;
    }

    // Relative tilt clamped to a subtle ergonomic range
    const dGamma = Math.max(-28, Math.min(28, e.gamma - this.baseGamma));
    const dBeta = Math.max(-24, Math.min(24, e.beta - this.baseBeta));

    // Gently pull baseline toward sustained posture so holding angle stays natural
    this.baseGamma += (e.gamma - this.baseGamma) * 0.004;
    this.baseBeta += (e.beta - this.baseBeta) * 0.004;

    this.yawSpring.target = (dGamma / 28) * 0.20;
    this.pitchSpring.target = (dBeta / 24) * 0.12;
  }

  step(dt) {
    return {
      yaw: this.yawSpring.step(dt),
      pitch: this.pitchSpring.step(dt),
    };
  }
}
