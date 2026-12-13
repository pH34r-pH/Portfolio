import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Broad, low-energy optical scatter from a bounded three-level pyramid at
// 1/2, 1/4 and 1/8 of the output sensor raster. Sizing from the raster rather
// than the render target keeps the glare extent identical across device pixel
// ratios. Level weights sum to one and every pass is a unit-sum box filter, so
// `mix(sharp, scatter, fraction)` conserves energy.
export const SCATTER = {
  levels: 3,
  // Half, quarter and eighth resolution contributions.
  weights: [0.5, 0.3, 0.2],
  // Per-tap luminance ceiling in scene-linear units. It trims a sun glint or a
  // specular spark so one pixel cannot light the whole frame.
  cap: 12,
  floorSize: 4,
};

/** Size of pyramid level `index` (0 is half resolution) for a raster. */
export function levelSize(raster, index) {
  const divisor = 2 ** (index + 1);
  return [Math.max(SCATTER.floorSize, Math.ceil(raster[0] / divisor)), Math.max(SCATTER.floorSize, Math.ceil(raster[1] / divisor))];
}

/** CPU reference of one unit-sum 2x downsample (used by the unit tests). */
export function downsample2(image, width, height) {
  const w = Math.ceil(width / 2),
    h = Math.ceil(height / 2);
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(width - 1, 2 * x + dx),
            sy = Math.min(height - 1, 2 * y + dy);
          sum += image[sy * width + sx];
        }
      }
      out[y * w + x] = sum / 4;
    }
  }
  return out;
}

const VERTEX = 'varying vec2 screen; void main(){screen=uv;gl_Position=vec4(position.xy,0.,1.);}';

// Four bilinear taps, one per quadrant of the destination texel, average a
// 4x4 source footprint with tent weights.
const DOWN = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 quarter;
  uniform float cap;
  varying vec2 screen;
  vec3 tap(vec2 uv) {
    vec3 s = max(texture2D(source, uv).rgb, vec3(0.));
    float l = dot(s, vec3(.2126, .7152, .0722));
    return s * min(1., cap / max(l, 1e-4));
  }
  void main() {
    vec2 o = quarter;
    vec3 c = .25 * (tap(screen + o) + tap(screen - o) +
                    tap(screen + vec2(o.x, -o.y)) + tap(screen + vec2(-o.x, o.y)));
    gl_FragColor = vec4(c, 1.);
  }
`;

export const scatterGLSL = /* glsl */ `
uniform sampler2D uScatter1;
uniform sampler2D uScatter2;
uniform sampler2D uScatter3;
uniform vec3 uScatterWeight;
uniform vec2 uScatterPitch;

// Normalised broad scatter around uv. The coarsest level is smoothed with a
// small box so its bilinear footprint does not show.
vec3 scatterField(vec2 uv) {
  vec3 s = uScatterWeight.x * texture(uScatter1, uv).rgb + uScatterWeight.y * texture(uScatter2, uv).rgb;
  vec2 p = .5 * uScatterPitch;
  vec3 coarse = .25 * (texture(uScatter3, uv + p).rgb + texture(uScatter3, uv - p).rgb +
                       texture(uScatter3, uv + vec2(p.x, -p.y)).rgb + texture(uScatter3, uv + vec2(-p.x, p.y)).rgb);
  return s + uScatterWeight.z * coarse;
}
`;

function targets() {
  return Array.from(
    { length: SCATTER.levels },
    () => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType })
  );
}

export function createScatter(uniforms, postCam) {
  const level = targets();
  const params = {
    source: { value: null },
    quarter: { value: new THREE.Vector2() },
    cap: { value: SCATTER.cap },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: params,
      vertexShader: VERTEX,
      fragmentShader: DOWN,
      depthTest: false,
      depthWrite: false,
    })
  );
  quad.frustumCulled = false;
  uniforms.uScatter1 = { value: level[0].texture };
  uniforms.uScatter2 = { value: level[1].texture };
  uniforms.uScatter3 = { value: level[2].texture };
  uniforms.uScatterWeight = { value: new THREE.Vector3(...SCATTER.weights) };
  uniforms.uScatterPitch = { value: new THREE.Vector2(1, 1) };

  function resize(raster) {
    level.forEach((rt, i) => {
      const [w, h] = levelSize([raster.x, raster.y], i);
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    });
    uniforms.uScatterPitch.value.set(1 / level[2].width, 1 / level[2].height);
  }

  function pass(renderer, source, destination, cap) {
    params.source.value = source;
    params.quarter.value.set(0.25 / destination.width, 0.25 / destination.height);
    params.cap.value = cap;
    renderer.setRenderTarget(destination);
    renderer.render(quad, postCam);
  }

  // Run once per exposure, before the post pass that reads the pyramid.
  function render(renderer) {
    resize(uniforms.uRaster.value);
    const source = uniforms.uSceneTex.value;
    pass(renderer, source, level[0], SCATTER.cap);
    for (let i = 1; i < level.length; i++) pass(renderer, level[i - 1].texture, level[i], 1e6);
  }

  function release() {
    level.forEach((rt) => rt.setSize(1, 1));
  }

  return { render, release, level };
}
