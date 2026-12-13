import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createHistogram, addSample, mean, median, percentile, fractionAbove } from './cameraHistogram.js';
import { createExposureAdapter, createWhiteBalanceAdapter, EXPOSURE } from './cameraExposure.js';

// Sparse readings in scene-linear space. One 1 KiB transfer at a time.
// The log response caps the influence of the lamp, sun and passing lights.
const SIZE = 16;
const METER = /* glsl */ `
  uniform sampler2D radiance, zBuffer;
  uniform vec2 clipPlanes;
  varying vec2 screen;
  float ev(vec2 uv) {
    float y = dot(texture2D(radiance,uv).rgb,vec3(.2126,.7152,.0722));
    return clamp(log2(max(y,.002)), -8., 3.);
  }
  void main() {
    vec2 p = vec2(.28, .14) / ${SIZE}.;
    float average = .25 * (ev(screen+p) + ev(screen-p) +
      ev(screen+vec2(p.y,-p.x)) + ev(screen-vec2(p.y,-p.x)));
    float z = texture2D(zBuffer,screen).r;
    float diopters = mix(1./clipPlanes.x, 1./clipPlanes.y, z);
    vec3 rgb = texture2D(radiance,screen).rgb;
    // Ratios to green are in stops. Ignore black, clipped and intensely
    // coloured patches so a gemstone cannot recolour the entire room.
    vec2 channelBias = .5 + log2((rgb.rb+.0001)/(rgb.g+.0001))*.25;
    if (average< -6.6 || average>1.1 || any(greaterThan(abs(channelBias-.5),vec2(.27)))) channelBias=vec2(0.);
    gl_FragColor = vec4((average+8.)/11.,sqrt(min(1.,diopters/4.)),channelBias);
  }
`;

// Metering constants, all in stops of scene-linear luminance.
export const METER_LAW = {
  target: Math.log2(0.055), // mid-grey the camera aims for
  gain: 0.28, // partial compensation keeps dark rooms dark at night
  nearLimit: 5.2, // metres: beyond this a pixel is the distant window or sky
  clipEv: 1.6, // radiance that will saturate the sensor at nominal exposure
  highLimit: 2.6, // highlight percentile beyond which exposure backs off
  highPercentile: 0.92,
};

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;
const luminanceOf = (code) => code * (11 / 255) - 8;

function decodeSample(samples, i, focus) {
  const dx = ((i % SIZE) + 0.5) / SIZE - 0.5;
  const dy = (Math.floor(i / SIZE) + 0.5) / SIZE - 0.5;
  const r2 = dx * dx + dy * dy;
  const diopters = 4 * (samples[4 * i + 1] / 255) ** 2;
  const distance = 1 / Math.max(diopters, 1 / 38);
  // In a locked inspection view, meter the subject more strongly than
  // the visible window or wall. The wide field still protects highlights.
  const error = focus > 0 ? diopters * focus - 1 : 0;
  return {
    ev: luminanceOf(samples[4 * i]),
    weight: (0.18 + Math.exp(-14 * r2)) * (0.3 + 0.7 / (1 + 21 * error * error)),
    near: distance < METER_LAW.nearLimit,
    distance,
    r2,
    red: samples[4 * i + 2] / 255 - 0.5,
    blue: samples[4 * i + 3] / 255 - 0.5,
    neutral: Boolean(samples[4 * i + 2] && samples[4 * i + 3]),
  };
}

// Weighted neutral-patch statistics for the white point.
function createNeutralAccumulator() {
  const sums = { count: 0, weight: 0, red: 0, blue: 0, red2: 0, blue2: 0 };
  return {
    add(s) {
      if (!s.neutral) return;
      // The distant window carries the sky, not the room's illuminant.
      const w = s.weight * (s.near ? 1 : 0.4);
      sums.count++;
      sums.weight += w;
      sums.red += w * s.red;
      sums.blue += w * s.blue;
      sums.red2 += w * s.red * s.red;
      sums.blue2 += w * s.blue * s.blue;
    },
    result(totalWeight) {
      if (!sums.weight) return { red: 1, blue: 1, confidence: 0 };
      const mr = sums.red / sums.weight;
      const mb = sums.blue / sums.weight;
      const spread = Math.max(0, sums.red2 / sums.weight - mr * mr) + Math.max(0, sums.blue2 / sums.weight - mb * mb);
      // Many agreeing neutral patches give confidence. A few, or a patch set
      // that disagrees with itself, leaves the previous white point in place.
      const coverage = smooth(sums.weight / totalWeight, 0.03, 0.2) * smooth(sums.count, 8, 48);
      const consistency = 1 / (1 + spread / 0.012);
      const shrink = Math.min(1, sums.count / 40) * consistency;
      return {
        red: 2 ** clamp(-1.2 * mr * shrink, -0.13, 0.13),
        blue: 2 ** clamp(-1.2 * mb * shrink, -0.13, 0.13),
        confidence: coverage * consistency,
      };
    },
  };
}

function robustLevel(hist) {
  return hist.total > 0 ? 0.6 * median(hist) + 0.4 * mean(hist) : 0;
}

/**
 * Exposure compensation in stops for the metered scene. The subject level
 * drives it; the highlight percentile and clipped fraction can only reduce it.
 */
export function compensation(subject, high, clip) {
  const base = (METER_LAW.target - subject) * METER_LAW.gain;
  const over = Math.max(0, high + base - METER_LAW.highLimit);
  const protect = Math.min(0.9, over * 0.22 + smooth(clip, 0.04, 0.4) * 0.25);
  return clamp(base - protect, EXPOSURE.min, EXPOSURE.max);
}

export function meterReadings(samples, focus = 0) {
  const all = createHistogram();
  const near = createHistogram();
  const neutral = createNeutralAccumulator();
  const distances = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const s = decodeSample(samples, i, focus);
    addSample(all, s.ev, s.weight);
    if (s.near) addSample(near, s.ev, s.weight);
    neutral.add(s);
    if (s.r2 < 0.018) distances.push(s.distance);
  }
  distances.sort((a, b) => a - b);
  // Near interior surfaces set the exposure, with the whole field as the fallback.
  const nearFraction = near.total / all.total;
  const subject = THREE.MathUtils.lerp(robustLevel(all), robustLevel(near), smooth(nearFraction, 0.06, 0.25));
  const high = percentile(all, METER_LAW.highPercentile);
  const clip = fractionAbove(all, METER_LAW.clipEv);
  const white = neutral.result(all.total);
  return {
    ev: compensation(subject, high, clip),
    iso: clamp((-subject - 2.5) / 4.7, 0.12, 1),
    red: white.red,
    blue: white.blue,
    confidence: white.confidence,
    depth: distances[distances.length >> 1],
    subject,
    high,
    clip,
    nearFraction,
  };
}

function createReader(sceneTex, depthTex, postCam) {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false });
  const buffer = new Uint8Array(SIZE * SIZE * 4);
  const clip = new THREE.Vector2();
  const meter = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: {
        radiance: { value: sceneTex },
        zBuffer: { value: depthTex },
        clipPlanes: { value: clip },
      },
      vertexShader: 'varying vec2 screen; void main(){screen=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: METER,
      depthTest: false,
      depthWrite: false,
    })
  );
  meter.frustumCulled = false;
  return async (renderer, camera, focus) => {
    const previous = renderer.getRenderTarget();
    clip.set(camera.near, camera.far);
    try {
      renderer.setRenderTarget(target);
      renderer.render(meter, postCam);
    } finally {
      renderer.setRenderTarget(previous);
    }
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE, buffer);
    return meterReadings(buffer, focus);
  };
}

export function createMeter(sceneTex, depthTex, postCam, uniforms) {
  const read = createReader(sceneTex, depthTex, postCam);
  const exposure = createExposureAdapter();
  const whiteBalance = createWhiteBalanceAdapter();
  let pending = false,
    delay = 0;
  let target = { ev: 0, iso: 0.36, depth: 1.9, red: 1, blue: 1, confidence: 0 };

  function request(renderer, camera, focus, inspect) {
    pending = true;
    delay = 0.15;
    read(renderer, camera, inspect ? focus : 0)
      .then((next) => {
        target = next;
      })
      .catch(() => {
        delay = 5;
      }) // Keep the last valid setting on context loss.
      .finally(() => {
        pending = false;
      });
  }

  function adapt(dt) {
    const wb = uniforms.uBalance.value;
    const white = whiteBalance.update(target, dt);
    wb.x = white.red;
    wb.y = white.blue;
    uniforms.uAutoExposure.value = 2 ** exposure.update(target.ev, dt);
    uniforms.uIsoNoise.value = THREE.MathUtils.damp(uniforms.uIsoNoise.value, target.iso, 2, dt);
  }

  // Rack in optical power. Tripod views hold a subject lock when a
  // transparent sample or a passing handkerchief crosses the centre.
  function refocus(dt, focus, inspect) {
    const distance = focus > 0 ? focus : target.depth;
    const power = 1 / Math.max(distance, 0.27);
    const previous = 1 / uniforms.uFocusDist.value;
    uniforms.uFocusDist.value = 1 / THREE.MathUtils.damp(previous, power, focus > 0 ? 12 : 5, dt);
    const aperture = focus <= 0 ? 0.15 : inspect ? 1 : 0.38;
    uniforms.uAperture.value = THREE.MathUtils.damp(uniforms.uAperture.value, aperture, 6, dt);
  }

  function meter(renderer, camera, dt, focus, inspect) {
    delay -= dt;
    if (!pending && delay <= 0) request(renderer, camera, focus, inspect);
    adapt(dt);
    refocus(dt, focus, inspect);
    return uniforms.uAutoExposure.value;
  }
  meter.exposure = exposure;
  meter.whiteBalance = whiteBalance;
  meter.reset = () => {
    exposure.reset(Math.log2(uniforms.uAutoExposure.value));
    whiteBalance.reset();
  };
  return meter;
}
