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

// The first level caps each quadrant separately. Subsequent exact 2:1
// reductions can average the four source centres with one bilinear fetch.
const DOWN = /* glsl */ `
  uniform sampler2D source;
  uniform vec2 quarter;
  uniform bool firstLevel, exactHalf, foldBox;
  varying vec2 screen;
  vec3 tap(vec2 uv) {
    vec3 s = texture2D(source, uv).rgb;
    if (!firstLevel) return s;
    s = max(s, vec3(0.));
    float l = dot(s, vec3(.2126, .7152, .0722));
    return s * min(1., ${SCATTER.cap.toFixed(1)} / max(l, 1e-4));
  }
  vec3 reduceAt(vec2 uv) {
    if (exactHalf) return texture2D(source, uv).rgb;
    vec2 o = quarter;
    return .25 * (tap(uv + o) + tap(uv - o) +
                  tap(uv + vec2(o.x, -o.y)) + tap(uv + vec2(-o.x, o.y)));
  }
  void main() {
    if (!foldBox) {
      gl_FragColor = vec4(reduceAt(screen), 1.);
      return;
    }
    // The four half-texel-shifted reads of the original box all have
    // their interpolation knots on cell corners. Store their mean once
    // on that grid (one extra row and column), clamping at the boundary.
    vec2 d = 2. * quarter;
    vec2 corner = (gl_FragCoord.xy - .5) * 4. * quarter;
    vec2 lo = max(d, corner - d), hi = min(1. - d, corner + d);
    vec3 c = reduceAt(lo) + reduceAt(hi) + reduceAt(vec2(lo.x, hi.y)) + reduceAt(vec2(hi.x, lo.y));
    gl_FragColor = vec4(.25 * c, 1.);
  }
`;

export const scatterGLSL = /* glsl */ `
uniform sampler2D uScatter1;
uniform sampler2D uScatter2;
uniform sampler2D uScatter3;
uniform vec3 uScatterWeight;
uniform vec2 uScatterPitch;

// Map the coarse cell boundaries to the centres of the stored box averages.
vec3 scatterField(vec2 uv) {
  vec3 s = uScatterWeight.x * texture(uScatter1, uv).rgb + uScatterWeight.y * texture(uScatter2, uv).rgb;
  return s + uScatterWeight.z * texture(uScatter3, uv + (.5 - uv) * uScatterPitch).rgb;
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
    firstLevel: { value: true },
    exactHalf: { value: false },
    foldBox: { value: false },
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

  // Run once per exposure, before the post pass that reads the pyramid.
  function render(renderer) {
    const { x, y } = uniforms.uRaster.value;
    for (let i = 0; i < level.length; i++) {
      const [w, h] = levelSize([x, y], i);
      const previous = level[i - 1], target = level[i];
      const corners = i === level.length - 1;
      target.setSize(corners ? w + 1 : w, corners ? h + 1 : h);
      params.source.value = previous ? previous.texture : uniforms.uSceneTex.value;
      params.quarter.value.set(0.25 / w, 0.25 / h);
      params.firstLevel.value = i === 0;
      params.exactHalf.value = i > 0 && previous.width === 2 * w && previous.height === 2 * h;
      params.foldBox.value = corners;
      renderer.setRenderTarget(target);
      renderer.render(quad, postCam);
    }
    uniforms.uScatterPitch.value.set(1 / level[2].width, 1 / level[2].height);
  }

  function release() {
    level.forEach((rt) => rt.setSize(1, 1));
  }

  return { render, release, level };
}
