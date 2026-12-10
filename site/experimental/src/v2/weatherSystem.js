/**
 * V7 Hyperrealistic Weather Engine + Live Geolocation Open-Meteo Lookup
 * + Multi-Depth Exponentially Stratified 3D Rain & Soft-Sprite Snow Curtains!
 *
 * Near, mid, and far weather curtains layer true parallax precipitation density between the
 * glass window (-2.2m) and distant Shinjuku canyons (-28m), matching the Beer-Lambert depth
 * extinction shader on the skyline behind them.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export const WEATHER_PRESETS = [
  { id: 'clear', label: 'CLEAR', pressure: 1024, cloudCover: 0.16, fogDensity: 0.08, rain: 0.0, snow: 0.0, wetness: 0.05, storm: 0.0 },
  { id: 'cloud', label: 'CLOUD', pressure: 1012, cloudCover: 0.78, fogDensity: 0.22, rain: 0.0, snow: 0.0, wetness: 0.14, storm: 0.0 },
  { id: 'fog',   label: 'FOG',   pressure: 1007, cloudCover: 0.85, fogDensity: 0.92, rain: 0.06, snow: 0.0, wetness: 0.45, storm: 0.0 },
  { id: 'rain',  label: 'RAIN',  pressure: 998,  cloudCover: 0.90, fogDensity: 0.34, rain: 0.82, snow: 0.0, wetness: 0.92, storm: 0.0 },
  { id: 'storm', label: 'STORM', pressure: 981,  cloudCover: 0.98, fogDensity: 0.50, rain: 1.00, snow: 0.0, wetness: 1.00, storm: 1.0 },
  { id: 'snow',  label: 'SNOW',  pressure: 1004, cloudCover: 0.82, fogDensity: 0.42, rain: 0.0, snow: 0.95, wetness: 0.35, storm: 0.0 },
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

function createSoftSnowflakeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
  g.addColorStop(0.38, 'rgba(232, 244, 255, 0.72)');
  g.addColorStop(1.0, 'rgba(210, 232, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WeatherSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'weather-particles-stratified';

    this.presetIdx = 0;
    this.mode = 'manual';
    this.locationLabel = '';
    this.target = { ...WEATHER_PRESETS[0] };
    this.state = { ...WEATHER_PRESETS[0], lightning: 0 };

    this.lightningTimer = 3.5;
    this.lightningFlash = 0;

    // =========================================================================
    // 1. MULTI-DEPTH STRATIFIED 3D RAIN CURTAINS (Near / Mid / Far exponential density!)
    // =========================================================================
    const rainLayerSpecs = [
      { count: 160, zMin: -2.2, zMax: -6.0,  xSpan: 10, streakBase: 0.42, opacityMul: 0.24, speedBase: 14 },
      { count: 380, zMin: -6.0, zMax: -15.0, xSpan: 22, streakBase: 0.76, opacityMul: 0.36, speedBase: 18 },
      { count: 620, zMin: -15.0, zMax: -25.0, xSpan: 36, streakBase: 1.15, opacityMul: 0.46, speedBase: 22 },
    ];
    this.rainLayers = rainLayerSpecs.map((spec) => {
      const pos = new Float32Array(spec.count * 2 * 3);
      const seeds = new Float32Array(spec.count * 4);
      for (let i = 0; i < spec.count; i++) {
        const x = (Math.random() - 0.5) * spec.xSpan;
        const y = -16 + Math.random() * 30;
        const z = spec.zMin + Math.random() * (spec.zMax - spec.zMin);
        const spd = spec.speedBase + Math.random() * 8;
        seeds[i * 4 + 0] = x;
        seeds[i * 4 + 1] = y;
        seeds[i * 4 + 2] = z;
        seeds[i * 4 + 3] = spd;
        pos[i * 6 + 0] = x;
        pos[i * 6 + 1] = y;
        pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x - 0.10;
        pos[i * 6 + 4] = y - spec.streakBase;
        pos[i * 6 + 5] = z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xb4d2f0,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.visible = false;
      this.group.add(lines);
      return { spec, seeds, lines, mat };
    });

    // =========================================================================
    // 2. MULTI-DEPTH STRATIFIED SOFT-SPRITE 3D SNOW CURTAINS (Near / Mid / Far!)
    // =========================================================================
    const snowTex = createSoftSnowflakeTexture();
    const snowLayerSpecs = [
      { count: 140, zMin: -2.2, zMax: -6.5,  xSpan: 11, size: 0.095, opacityMul: 0.62, fallSpeed: 1.05 },
      { count: 320, zMin: -6.5, zMax: -15.5, xSpan: 24, size: 0.145, opacityMul: 0.78, fallSpeed: 1.45 },
      { count: 520, zMin: -15.5, zMax: -25.0, xSpan: 36, size: 0.215, opacityMul: 0.88, fallSpeed: 1.85 },
    ];
    this.snowLayers = snowLayerSpecs.map((spec) => {
      const pos = new Float32Array(spec.count * 3);
      const seeds = new Float32Array(spec.count * 4);
      for (let i = 0; i < spec.count; i++) {
        const x = (Math.random() - 0.5) * spec.xSpan;
        const y = -15 + Math.random() * 28;
        const z = spec.zMin + Math.random() * (spec.zMax - spec.zMin);
        seeds[i * 4 + 0] = x;
        seeds[i * 4 + 1] = y;
        seeds[i * 4 + 2] = z;
        seeds[i * 4 + 3] = Math.random() * Math.PI * 2;
        pos[i * 3 + 0] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({
        map: snowTex,
        color: 0xecf5ff,
        size: spec.size,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const points = new THREE.Points(geo, mat);
      points.visible = false;
      this.group.add(points);
      return { spec, seeds, points, mat };
    });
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

    if (this.state.storm > 0.35) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 0.85 + Math.random() * 0.55;
        this.lightningTimer = 3.2 + Math.random() * 5.8;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 5.5);
    this.state.lightning = this.lightningFlash;

    // Update Near/Mid/Far 3D rain curtains
    const rainActive = this.state.rain > 0.03;
    const windX = -1.6 - this.state.storm * 3.6;
    for (const layer of this.rainLayers) {
      layer.lines.visible = rainActive;
      if (!rainActive) continue;
      layer.mat.opacity = Math.min(0.62, this.state.rain * layer.spec.opacityMul * (0.72 + 0.42 * dayFactor));
      const pos = layer.lines.geometry.attributes.position;
      const arr = pos.array;
      const seeds = layer.seeds;
      const n = layer.spec.count;
      const streakLen = layer.spec.streakBase + this.state.storm * 0.42;
      for (let i = 0; i < n; i++) {
        let x = seeds[i * 4 + 0];
        let y = seeds[i * 4 + 1];
        const z = seeds[i * 4 + 2];
        const spd = seeds[i * 4 + 3] * (0.85 + 0.45 * this.state.storm);
        y -= spd * dt;
        x += windX * dt;
        if (y < -16) {
          y = 14;
          x = (Math.random() - 0.5) * layer.spec.xSpan;
        }
        seeds[i * 4 + 0] = x;
        seeds[i * 4 + 1] = y;
        arr[i * 6 + 0] = x;
        arr[i * 6 + 1] = y;
        arr[i * 6 + 2] = z;
        arr[i * 6 + 3] = x + windX * 0.038;
        arr[i * 6 + 4] = y - streakLen;
        arr[i * 6 + 5] = z;
      }
      pos.needsUpdate = true;
    }

    // Update Near/Mid/Far soft-sprite 3D snow curtains
    const snowActive = this.state.snow > 0.03;
    for (const layer of this.snowLayers) {
      layer.points.visible = snowActive;
      if (!snowActive) continue;
      layer.mat.opacity = Math.min(0.88, this.state.snow * layer.spec.opacityMul);
      const pos = layer.points.geometry.attributes.position;
      const arr = pos.array;
      const seeds = layer.seeds;
      const n = layer.spec.count;
      for (let i = 0; i < n; i++) {
        let x = seeds[i * 4 + 0];
        let y = seeds[i * 4 + 1];
        const z = seeds[i * 4 + 2];
        const ph = seeds[i * 4 + 3];
        y -= (layer.spec.fallSpeed + 0.45 * Math.sin(ph)) * dt;
        x += Math.sin(time * 0.85 + ph) * 0.48 * dt;
        if (y < -15) {
          y = 13;
          x = (Math.random() - 0.5) * layer.spec.xSpan;
        }
        seeds[i * 4 + 0] = x;
        seeds[i * 4 + 1] = y;
        arr[i * 3 + 0] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      pos.needsUpdate = true;
    }

    return this.state;
  }
}
