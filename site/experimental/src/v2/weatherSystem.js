/**
 * Hyperrealistic Weather Engine + Live Geolocation Open-Meteo Lookup + 3D Rain/Snow Particles.
 *
 * Driven either by:
 *  - Interactive 3D Brass/Gunmetal Desk Barometer (tap or drag dial to cycle 6 weather regimes)
 *  - Optional user-approved geolocation -> live Open-Meteo API (free, keyless) syncing real
 *    local WMO weather conditions, cloud cover, and barometric pressure (hPa).
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export const WEATHER_PRESETS = [
  { id: 'clear', label: 'CLEAR', pressure: 1024, cloudCover: 0.16, fogDensity: 0.08, rain: 0.0, snow: 0.0, wetness: 0.05, storm: 0.0 },
  { id: 'cloud', label: 'CLOUD', pressure: 1012, cloudCover: 0.78, fogDensity: 0.20, rain: 0.0, snow: 0.0, wetness: 0.14, storm: 0.0 },
  { id: 'fog',   label: 'FOG',   pressure: 1007, cloudCover: 0.85, fogDensity: 0.88, rain: 0.08, snow: 0.0, wetness: 0.45, storm: 0.0 },
  { id: 'rain',  label: 'RAIN',  pressure: 998,  cloudCover: 0.90, fogDensity: 0.36, rain: 0.78, snow: 0.0, wetness: 0.92, storm: 0.0 },
  { id: 'storm', label: 'STORM', pressure: 981,  cloudCover: 0.98, fogDensity: 0.48, rain: 1.00, snow: 0.0, wetness: 1.00, storm: 1.0 },
  { id: 'snow',  label: 'SNOW',  pressure: 1004, cloudCover: 0.82, fogDensity: 0.42, rain: 0.0, snow: 0.92, wetness: 0.35, storm: 0.0 },
];

export function mapWmoCodeToPresetIndex(code) {
  if (code === 0 || code === 1) return 0; // CLEAR
  if (code === 2 || code === 3) return 1; // CLOUD
  if (code === 45 || code === 48) return 2; // FOG
  if (code >= 71 && code <= 77) return 5; // SNOW
  if (code === 85 || code === 86) return 5; // SNOW
  if (code >= 95) return 4; // STORM
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 3; // RAIN
  return 1;
}

export class WeatherSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'weather-particles';

    this.presetIdx = 0; // Default CLEAR until barometer cycled or live geo synced
    this.mode = 'manual'; // 'manual' | 'live'
    this.locationLabel = '';
    this.target = { ...WEATHER_PRESETS[0] };
    this.state = { ...WEATHER_PRESETS[0], lightning: 0 };

    this.lightningTimer = 3.5;
    this.lightningFlash = 0;

    // --- 3D Falling Rain Streaks outside the panoramic window (Z from -2.2 to -34m) ---
    const RAIN_N = 900;
    const rainPos = new Float32Array(RAIN_N * 2 * 3);
    this.rainSeeds = new Float32Array(RAIN_N * 4);
    for (let i = 0; i < RAIN_N; i++) {
      const x = (Math.random() - 0.5) * 34;
      const y = -18 + Math.random() * 34;
      const z = -2.4 - Math.random() * 28;
      const spd = 16 + Math.random() * 10;
      this.rainSeeds[i * 4 + 0] = x;
      this.rainSeeds[i * 4 + 1] = y;
      this.rainSeeds[i * 4 + 2] = z;
      this.rainSeeds[i * 4 + 3] = spd;
      rainPos[i * 6 + 0] = x;
      rainPos[i * 6 + 1] = y;
      rainPos[i * 6 + 2] = z;
      rainPos[i * 6 + 3] = x - 0.14;
      rainPos[i * 6 + 4] = y - 0.85;
      rainPos[i * 6 + 5] = z;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xa8c8e8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.visible = false;
    this.group.add(this.rainLines);

    // --- 3D Drifting Snowflakes outside the window ---
    const SNOW_N = 650;
    const snowPos = new Float32Array(SNOW_N * 3);
    this.snowSeeds = new Float32Array(SNOW_N * 4);
    for (let i = 0; i < SNOW_N; i++) {
      const x = (Math.random() - 0.5) * 30;
      const y = -16 + Math.random() * 30;
      const z = -2.2 - Math.random() * 26;
      this.snowSeeds[i * 4 + 0] = x;
      this.snowSeeds[i * 4 + 1] = y;
      this.snowSeeds[i * 4 + 2] = z;
      this.snowSeeds[i * 4 + 3] = Math.random() * Math.PI * 2;
      snowPos[i * 3 + 0] = x;
      snowPos[i * 3 + 1] = y;
      snowPos[i * 3 + 2] = z;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xe6f2ff,
      size: 0.14,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.snowPoints.visible = false;
    this.group.add(this.snowPoints);
  }

  setPreset(idx, isLive = false) {
    this.presetIdx = ((idx % WEATHER_PRESETS.length) + WEATHER_PRESETS.length) % WEATHER_PRESETS.length;
    this.mode = isLive ? 'live' : 'manual';
    this.target = { ...WEATHER_PRESETS[this.presetIdx] };
    return this.target;
  }

  cyclePreset() {
    return this.setPreset(this.presetIdx + 1, false);
  }

  /**
   * Requests browser geolocation (only on explicit user gesture/approval) and fetches live
   * current weather from Open-Meteo (free, no API key).
   */
  async syncFromGeolocation() {
    if (!('geolocation' in navigator)) {
      throw new Error('Geolocation unavailable');
    }
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 9000,
        maximumAge: 300000,
      });
    });
    const lat = pos.coords.latitude.toFixed(4);
    const lon = pos.coords.longitude.toFixed(4);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=weather_code,cloud_cover,precipitation,surface_pressure`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
    const data = await res.json();
    const cur = data.current || {};
    const code = Number(cur.weather_code ?? 0);
    const idx = mapWmoCodeToPresetIndex(code);
    this.setPreset(idx, true);
    if (typeof cur.surface_pressure === 'number') {
      this.target.pressure = Math.max(970, Math.min(1040, cur.surface_pressure));
    }
    if (typeof cur.cloud_cover === 'number') {
      this.target.cloudCover = Math.max(this.target.cloudCover * 0.4, cur.cloud_cover / 100);
    }
    this.locationLabel = `LIVE (${lat}°, ${lon}°)`;
    return { preset: WEATHER_PRESETS[idx], pressure: this.target.pressure, label: this.locationLabel };
  }

  update(dt, time, dayFactor) {
    const lerpRate = Math.min(1, dt * 2.2);
    for (const k of ['pressure', 'cloudCover', 'fogDensity', 'rain', 'snow', 'wetness', 'storm']) {
      this.state[k] += (this.target[k] - this.state[k]) * lerpRate;
    }
    this.state.label = this.target.label;

    // Realistic sporadic sheet lightning during STORM weather
    if (this.state.storm > 0.35) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 0.85 + Math.random() * 0.55;
        this.lightningTimer = 3.2 + Math.random() * 5.8;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 5.5);
    this.state.lightning = this.lightningFlash;

    // Animate 3D rain streaks
    if (this.state.rain > 0.03) {
      this.rainLines.visible = true;
      this.rainMat.opacity = Math.min(0.55, this.state.rain * (0.28 + 0.24 * dayFactor));
      const pos = this.rainLines.geometry.attributes.position;
      const arr = pos.array;
      const n = this.rainSeeds.length / 4;
      const windX = -1.6 - this.state.storm * 3.4;
      for (let i = 0; i < n; i++) {
        let x = this.rainSeeds[i * 4 + 0];
        let y = this.rainSeeds[i * 4 + 1];
        const z = this.rainSeeds[i * 4 + 2];
        const spd = this.rainSeeds[i * 4 + 3] * (0.85 + 0.45 * this.state.storm);
        y -= spd * dt;
        x += windX * dt;
        if (y < -18) {
          y = 16;
          x = (Math.random() - 0.5) * 34;
        }
        this.rainSeeds[i * 4 + 0] = x;
        this.rainSeeds[i * 4 + 1] = y;
        const streakLen = 0.72 + this.state.storm * 0.45;
        arr[i * 6 + 0] = x;
        arr[i * 6 + 1] = y;
        arr[i * 6 + 2] = z;
        arr[i * 6 + 3] = x + windX * 0.04;
        arr[i * 6 + 4] = y - streakLen;
        arr[i * 6 + 5] = z;
      }
      pos.needsUpdate = true;
    } else {
      this.rainLines.visible = false;
    }

    // Animate 3D drifting snowflakes
    if (this.state.snow > 0.03) {
      this.snowPoints.visible = true;
      this.snowMat.opacity = Math.min(0.82, this.state.snow * 0.78);
      const pos = this.snowPoints.geometry.attributes.position;
      const arr = pos.array;
      const n = this.snowSeeds.length / 4;
      for (let i = 0; i < n; i++) {
        let x = this.snowSeeds[i * 4 + 0];
        let y = this.snowSeeds[i * 4 + 1];
        const z = this.snowSeeds[i * 4 + 2];
        const ph = this.snowSeeds[i * 4 + 3];
        y -= (1.4 + 0.6 * Math.sin(ph)) * dt;
        x += Math.sin(time * 0.9 + ph) * 0.42 * dt;
        if (y < -16) {
          y = 14;
          x = (Math.random() - 0.5) * 30;
        }
        this.snowSeeds[i * 4 + 0] = x;
        this.snowSeeds[i * 4 + 1] = y;
        arr[i * 3 + 0] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      pos.needsUpdate = true;
    } else {
      this.snowPoints.visible = false;
    }

    return this.state;
  }
}
