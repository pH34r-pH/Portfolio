import assert from 'node:assert/strict';
import { ZenAudioEngine } from '../site/experimental/src/audio/zenAudio.js';
import { WeatherSystem, WEATHER_PRESETS } from '../site/experimental/src/v2/weatherSystem.js';
import {
  cloudPixels, cloudShadow, cloudTransmission, extinction,
} from '../site/experimental/src/v2/shinjukuAir.js';

const weather = new WeatherSystem();
const [rain, snow] = weather.group.children;
const eye = weather.state.sunDir.clone().set(0, 1.34, -1.8);
const sun = weather.state.sunDir;
const climate = Object.fromEntries(WEATHER_PRESETS.map((p) => [p.id, p]));
const through = (preset, metres) => Math.exp(-extinction(climate[preset]) * metres);

for (const { id } of WEATHER_PRESETS) {
  assert(1 > through(id, 120) && through(id, 120) > through(id, 1000), id);
}
assert(through('clear', 120) > .968,'Clear air preserves nearby contrast');
assert(through('clear', 500) < .92,'Half-kilometre facades lose contrast in clear air');
assert(through('clear', 3600) > .45);
assert(through('fog', 120) > .4 && through('fog', 1000) < .02);
assert(through('cloud', 1000) > through('rain', 1000));
assert(through('rain', 1000) > through('storm', 1000));
assert(through('snow', 1000) < through('cloud', 1000));

assert.equal(cloudPixels().length, 128 * 128);
const shadows = [];
for (let t = 0; t < 180; t++) {
  const wx = { ...climate.cloud, travel: -1.2 * t };
  const light = cloudShadow(wx, sun, t, eye);
  assert(0 < light && light <= 1);
  assert(cloudTransmission(wx, sun, t, eye) <= light);
  shadows.push(light);
}
assert(Math.max(...shadows) - Math.min(...shadows) > .15, 'clouds traverse the room');
weather.setPreset(3);
for (let i=0; i<30; i++) weather.update(1/60,i/60,1);
assert(weather.state.distantRain>.6 && !rain.visible, 'distant showers precede the near rain');
for (let i=30; i<150; i++) weather.update(1/60,i/60,1);
assert(weather.state.rain>.6 && rain.visible && weather.state.film>.3);
assert.equal(cloudTransmission({ ...climate.storm, travel: 0 }, sun, 1, eye), 0);

Object.assign(weather.state, weather.setPreset(4));
weather.lightningTimer = 0;
const wx = weather.update(.016, 2.5, .7, 17);
assert(wx.strikeStart && wx.lightning > .9);
const source = wx.strike.clone();
assert(source.z < 0 && source.y > 120 && source.length() > 530 && source.length() < 2100);
const wet = rain.material.uniforms;
assert(wet.uStrike.value.equals(source) && wet.uFlash.value === wx.lightning);
assert.equal(wet.uExtinction.value, extinction(wx));
assert(wet.uSunDir.value.equals(sun));
weather.update(.135, 2.635, .7, 17);
assert(!wx.strikeStart && wx.strike.equals(source) && wx.lightning > .25, 'same return stroke');
Object.assign(weather.state, weather.setPreset(5));
weather.update(.1, 2.735, .7, 17);
assert(snow.visible && !rain.visible);
assert.equal(snow.material.uniforms.uExtinction.value, extinction(wx));

// Verify Web Audio scheduling independently of device playback or frame timing.
function checkThunder() {
  const engine = new ZenAudioEngine();
  let arrival, end, emitter;
  const param = {
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  };
  const noise = {
    connect() {}, playbackRate: {},
    start(at) { arrival = at; }, stop(at) { end = at; },
  };
  engine.ctx = {
    currentTime: 4, state: 'running',
    createBufferSource: () => noise,
    createBiquadFilter: () => ({ connect() {}, frequency: param }),
    createGain: () => ({ connect() {}, gain: param }),
    createPanner: () => ({ connect() {}, setPosition(...p) { emitter = p; } }),
  };
  engine.initialized = true;
  engine.noiseBuf = { duration: 4 };
  engine.muted = true;
  engine.playThunder(source, eye);
  assert.equal(arrival, undefined);
  engine.muted = false;
  engine.playThunder(source, eye);
  assert.deepEqual(emitter, source.toArray());
  assert.equal(arrival, engine.ctx.currentTime + source.distanceTo(eye) / 343);
  assert(end > arrival + 2);
}
checkThunder();
console.log('Visibility, cloud transport, precipitation, lightning and acoustic delay passed.');
