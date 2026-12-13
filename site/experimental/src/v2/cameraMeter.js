import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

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

const clamp = THREE.MathUtils.clamp;
export function meterReadings(samples, focus = 0) {
  const distances = [];
  let red = 0, blue = 0, neutrals = 0;
  let weighted = 0,
    total = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    const dx = ((i % SIZE) + 0.5) / SIZE - 0.5;
    const dy = (Math.floor(i / SIZE) + 0.5) / SIZE - 0.5;
    const r2 = dx * dx + dy * dy;
    const diopters = 4 * (samples[4 * i + 1] / 255) ** 2;
    // In a locked inspection view, meter the subject more strongly than
    // the visible window or wall. The wide field still protects highlights.
    const error = focus > 0 ? diopters * focus - 1 : 0;
    const weight = (0.18 + Math.exp(-14 * r2)) * (0.3 + 0.7 / (1 + 21 * error * error));
    weighted += (samples[4 * i] * (11 / 255) - 8) * weight;
    total += weight;
    if (samples[4*i+2] && samples[4*i+3]) {
      red += samples[4*i+2]/255-.5;
      blue += samples[4*i+3]/255-.5;
      neutrals++;
    }
    if (r2 < 0.018) {
      distances.push(1 / Math.max(diopters, 1 / 38));
    }
  }
  distances.sort((a, b) => a - b);
  const luminanceEV = weighted / total;
  return {
    // Limit compensation so dark interiors remain dark at night.
    ev: clamp((Math.log2(0.055) - luminanceEV) * 0.28, -0.84, 0.48),
    iso: clamp((-luminanceEV - 2.5) / 4.7, 0.12, 1),
    red: balance(red,neutrals),
    blue: balance(blue,neutrals),
    depth: distances[distances.length >> 1],
  };
}

function balance(sum,count) {
  // Retain warm lamp light and cool moonlight. Fewer than a handful of
  // neutral samples should make almost no change to the white point.
  return 2 ** clamp(-1.2*sum/Math.max(40,count),-.13,.13);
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
  let pending = false,
    delay = 0,
    ev = 0;
  let target = { ev: 0, iso: 0.36, depth: 1.9, red: 1, blue: 1 };
  return function meter(renderer, camera, dt, focus, inspect) {
    delay -= dt;
    if (!pending && delay <= 0) {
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

    const wb = uniforms.uBalance.value;
    wb.x = THREE.MathUtils.damp(wb.x,target.red,.83,dt);
    wb.y = THREE.MathUtils.damp(wb.y,target.blue,.83,dt);
    // Exposure adapts faster toward bright windows than into the dark.
    ev = THREE.MathUtils.damp(ev, target.ev, target.ev < ev ? 3.6 : 1.75, dt);
    uniforms.uAutoExposure.value = 2 ** ev;
    uniforms.uIsoNoise.value = THREE.MathUtils.damp(uniforms.uIsoNoise.value, target.iso, 2, dt);

    // Rack in optical power. Tripod views hold a subject lock when a
    // transparent sample or a passing handkerchief crosses the centre.
    const distance = focus > 0 ? focus : target.depth;
    const power = 1 / Math.max(distance, 0.27);
    const previous = 1 / uniforms.uFocusDist.value;
    uniforms.uFocusDist.value = 1 / THREE.MathUtils.damp(previous, power, focus > 0 ? 12 : 5, dt);
    const aperture = focus <= 0 ? 0.15 : inspect ? 1 : 0.38;
    uniforms.uAperture.value = THREE.MathUtils.damp(uniforms.uAperture.value, aperture, 6, dt);
    return uniforms.uAutoExposure.value;
  };
}
