import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createPrecipitation } from './precipitation.js';

export const WEATHER_PRESETS = [
  {
    id: 'clear',
    label: 'CLEAR',
    pressure: 1024,
    cloudCover: 0.16,
    fogDensity: 0.08,
    rain: 0.0,
    snow: 0.0,
    wetness: 0.05,
    storm: 0.0,
  },
  {
    id: 'cloud',
    label: 'CLOUD',
    pressure: 1012,
    cloudCover: 0.78,
    fogDensity: 0.22,
    rain: 0.0,
    snow: 0.0,
    wetness: 0.14,
    storm: 0.0,
  },
  {
    id: 'fog',
    label: 'FOG',
    pressure: 1007,
    cloudCover: 0.85,
    fogDensity: 0.92,
    rain: 0.06,
    snow: 0.0,
    wetness: 0.45,
    storm: 0.0,
  },
  {
    id: 'rain',
    label: 'RAIN',
    pressure: 998,
    cloudCover: 0.9,
    fogDensity: 0.34,
    rain: 0.82,
    snow: 0.0,
    wetness: 0.92,
    storm: 0.0,
  },
  {
    id: 'storm',
    label: 'STORM',
    pressure: 981,
    cloudCover: 0.98,
    fogDensity: 0.5,
    rain: 1.0,
    snow: 0.0,
    wetness: 1.0,
    storm: 1.0,
  },
  {
    id: 'snow',
    label: 'SNOW',
    pressure: 1004,
    cloudCover: 0.82,
    fogDensity: 0.42,
    rain: 0.0,
    snow: 0.95,
    wetness: 0.35,
    storm: 0.0,
  },
];

export function mapWmoCodeToPresetIndex(code) {
  if ([0, 1].includes(code)) return 0; // CLEAR
  if ([2, 3].includes(code)) return 1; // CLOUD
  if ([45, 48].includes(code)) return 2; // FOG
  if (code >= 71 && code <= 77) return 5; // SNOW
  if ([85, 86].includes(code)) return 5; // SNOW
  if (code >= 95) return 4; // STORM
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 3; // RAIN
  return 1;
}

const CLIMATE_KEYS = ['pressure', 'cloudCover', 'fogDensity', 'rain', 'snow', 'wetness', 'storm'];

export class WeatherSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'weather-particles-stratified';
    this.presetIdx = 0;
    this.mode = 'manual';
    this.locationLabel = '';
    this.target = { ...WEATHER_PRESETS[0] };
    this.state = {
      ...this.target,
      lightning: 0, flashX: 0.5, wind: 0, travel: 0, film: 0, hour: 12, time: 0,
      sunDir: new THREE.Vector3(0, 0.55, -0.83).normalize(),
      strike: new THREE.Vector3(0, 235, -1200), strikeStart: false,
      distantRain: 0, front: 0,
    };
    this.lightningTimer = 3.5;
    this.flashAge = 1;
    this.setPrecipitation = createPrecipitation(this.group);
  }

  setPreset(idx, isLive = false) {
    this.presetIdx = ((idx % WEATHER_PRESETS.length) + WEATHER_PRESETS.length) % WEATHER_PRESETS.length;
    this.mode = isLive ? 'live' : 'manual';
    this.target = { ...WEATHER_PRESETS[this.presetIdx] };
    this.state.front = this.target.rain > this.state.rain+.15 ? 1 : 0;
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
    if (idx === 3 && Number.isFinite(cur.precipitation)) {
      // The reported rate distinguishes a drizzle from a heavy shower.
      this.target.rain = Math.min(1, 0.18 + 0.42 * Math.sqrt(Math.max(0, cur.precipitation)));
      this.target.wetness = Math.min(1, 0.32 + this.target.rain * 0.8);
    }
    this.locationLabel = `LIVE (${lat}°, ${lon}°)`;
    return { preset: WEATHER_PRESETS[idx], pressure: this.target.pressure, label: this.locationLabel };
  }

  updateLightning(dt) {
    const state = this.state;
    state.strikeStart = false;
    this.flashAge += dt;
    if (state.storm > 0.35) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.flashAge = 0;
        state.flashX = 0.16 + Math.random() * 0.68;
        // One source for the sky glow, the light entering the window and
        // the acoustic arrival. The return stroke shares the same source.
        const azimuth = (state.flashX - .5) * 1.78;
        const range = 535 + 1520 * Math.random();
        state.strike.set(range * Math.sin(azimuth), 125 + 185 * Math.random(), -range * Math.cos(azimuth));
        state.strikeStart = true;
        this.lightningTimer = 4.4 + Math.random() * 9.2;
      }
    }
    // A sharp return stroke followed by a weaker afterglow in the same cloud.
    const echo = Math.max(0, 1 - Math.abs(this.flashAge - 0.135) * 9);
    state.lightning = state.storm * (Math.exp(-22 * this.flashAge) + 0.32 * echo * echo);
  }

  update(dt, time, dayFactor, hour = 12) {
    const state = this.state;
    const rate = 1 - Math.exp(-dt * 1.85);
    state.front = Math.max(0, state.front - dt*.82);
    state.distantRain += (this.target.rain-state.distantRain)*(1-Math.exp(-dt*4.6));
    for (const key of CLIMATE_KEYS) {
      // The outer wards disappear first. Drops reach the glass only as
      // the approaching front passes the nearer roofs.
      if (state.front>.17 && key==='rain') continue;
      state[key] += (this.target[key] - state[key]) * rate;
    }
    state.label = this.target.label;
    state.id = this.target.id;
    state.hour = hour;
    state.time = time;
    const gust =
      0.34 * Math.sin(time * 0.69) + 0.21 * Math.sin(time * 1.37 + 0.8) + 0.16 * Math.cos(time * 0.32);
    state.wind = -(1.2 + state.rain + state.storm * 3.9) * (1 + gust);
    state.travel += state.wind * dt;
    // Attached beads build up after the shower starts and linger while drying.
    const drying = state.film > state.rain;
    state.film += (state.rain - state.film) * (1 - Math.exp(-dt * (drying ? 0.32 : 2.35)));
    this.updateLightning(dt);
    this.setPrecipitation(state, time, dayFactor);
    return state;
  }
}
