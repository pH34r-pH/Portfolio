import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Rotated four-point pattern, zero mean in both axes. Keep this out of
// raycasting, the reflection camera and the cached splat projection.
const PATTERN = [
  [-0.125, -0.375],
  [0.125, 0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
];

const RESOLVE = /* glsl */ `
  uniform sampler2D current, previous, zBuffer;
  uniform vec2 pixel, clipPlanes;
  uniform float retention;
  varying vec2 screen;
  float meters(vec2 uv) {
    float z = texture2D(zBuffer, uv).r;
    return 1. / mix(1./clipPlanes.x, 1./clipPlanes.y, z);
  }
  void main() {
    vec3 centre = texture2D(current,screen).rgb;
    float depth = meters(screen);
    if (retention == 0.) {
      gl_FragColor = vec4(centre,depth);
      return;
    }
    vec4 old = texture2D(previous, screen);
    vec2 x = vec2(pixel.x,0.);
    vec2 y = vec2(0.,pixel.y);
    vec3 a = texture2D(current,screen-x).rgb;
    vec3 b = texture2D(current,screen+x).rgb;
    vec3 c = texture2D(current,screen-y).rgb;
    vec3 d = texture2D(current,screen+y).rgb;

    // Disocclusions reject history. A subpixel silhouette may legitimately
    // alternate between two depths, but only along an existing edge.
    float dz = abs(depth - old.a);
    float tolerance = .002 + min(depth, old.a)*.006;
    float weight = retention;
    if (dz > tolerance) {
      float edge = min(min(abs(meters(screen-x)-old.a),abs(meters(screen+x)-old.a)),
                       min(abs(meters(screen-y)-old.a),abs(meters(screen+y)-old.a)));
      weight *= 1.-smoothstep(tolerance,2.*tolerance,edge);
    }
    // Clamp against this frame's colour range. HDR sparkles on water and
    // glass can travel even when the underlying depth is stationary.
    vec3 lo = min(centre,min(min(a,b),min(c,d)));
    vec3 hi = max(centre,max(max(a,b),max(c,d)));
    vec3 history = clamp(old.rgb,lo,hi);
    // Weight large linear-radiance differences in a compressed space.
    // This keeps a moving specular highlight from leaving a bright tail.
    vec3 luma = vec3(.2126,.7152,.0722);
    float aWeight = (1.-weight) / (1. + max(0.,dot(centre,luma)));
    float bWeight = weight / (1. + max(0.,dot(history,luma)));
    weight = bWeight / (aWeight + bWeight);
    gl_FragColor = vec4(mix(centre,history,weight),depth);
  }
`;

function historyBuffer() {
  return new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
}

function createResolver(sceneTex, depthTex, postCam) {
  let write = historyBuffer(),
    read = historyBuffer();
  const uniforms = {
    current: { value: sceneTex },
    previous: { value: null },
    zBuffer: { value: depthTex },
    pixel: { value: new THREE.Vector2() },
    clipPlanes: { value: new THREE.Vector2() },
    retention: { value: 0 },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 screen; void main(){screen=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: RESOLVE,
    })
  );
  quad.frustumCulled = false;
  function resolve(renderer, camera, source, age) {
    write.setSize(source.width, source.height);
    uniforms.pixel.value.set(1 / source.width, 1 / source.height);
    uniforms.clipPlanes.value.set(camera.near, camera.far);
    uniforms.previous.value = age > 0 ? read.texture : sceneTex;
    uniforms.retention.value = Math.min(0.84, age / (age + 1));
    try {
      renderer.setRenderTarget(write);
      renderer.render(quad, postCam);
    } finally {
      renderer.setRenderTarget(source);
    }
    const swap = read;
    read = write;
    write = swap;
    return read.texture;
  }
  function release() {
    // Release large allocations after an orientation or resolution change.
    write.setSize(1, 1);
    read.setSize(1, 1);
  }
  return { resolve, release };
}

function createStabilityTest() {
  const position = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  let width = 0,
    height = 0,
    fov = 0;
  return function stationary(camera, source) {
    // Use the last reset pose to catch a slow drift below the per-frame threshold.
    if (
      width === source.width &&
      height === source.height &&
      camera.fov === fov &&
      camera.position.distanceToSquared(position) < 1e-8 &&
      1 - Math.abs(camera.quaternion.dot(rotation)) < 1e-10
    )
      return true;
    width = source.width;
    height = source.height;
    fov = camera.fov;
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    return false;
  };
}

function renderSample(renderer, scene, camera, target, age) {
  const [dx, dy] = PATTERN[age % PATTERN.length];
  const projection = camera.projectionMatrix.elements;
  const x = projection[8],
    y = projection[9];
  try {
    projection[8] = x + (2 * dx) / target.width;
    projection[9] = y + (2 * dy) / target.height;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.render(scene, camera);
  } finally {
    projection[8] = x;
    projection[9] = y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
}

export function createTemporal(sceneTex, depthTex, postCam, uniforms) {
  const stationary = createStabilityTest();
  const history = createResolver(sceneTex, depthTex, postCam);
  let age = 0;
  return {
    enabled: true,
    get active() {
      return age > 0;
    },
    render(renderer, scene, camera) {
      const target = renderer.getRenderTarget();
      // Bound the two RGBA16F histories to 32 MiB on phones and 64 on desktop.
      // Moving views skip the extra pass and reset accumulation immediately.
      const limit = uniforms.uMobile.value > 0 ? 2097152 : 4194304;
      const available = this.enabled && target.width * target.height <= limit;
      if (!available) history.release();
      if (!available || !stationary(camera, target)) {
        age = 0;
        uniforms.uSceneTex.value = sceneTex;
        renderer.render(scene, camera);
        return;
      }
      renderSample(renderer, scene, camera, target, age);
      uniforms.uSceneTex.value = history.resolve(renderer, camera, target, age);
      age++;
    },
  };
}
