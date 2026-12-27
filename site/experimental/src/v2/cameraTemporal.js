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
  uniform mat4 previousClip;
  uniform bool moving;
  varying vec2 screen;
  float meters(vec2 uv) {
    float z = texture2D(zBuffer, uv).r;
    return 1. / mix(1./clipPlanes.x, 1./clipPlanes.y, z);
  }
  // Five-tap Catmull-Rom. The weights sum to one, so energy is conserved.
  vec3 sharpHistory(vec2 uv) {
    vec2 size = 1. / pixel;
    vec2 position = uv * size;
    vec2 centre = floor(position - .5) + .5;
    vec2 f = position - centre;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = -.5 * f3 + f2 - .5 * f;
    vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.;
    vec2 w3 = .5 * f3 - .5 * f2;
    vec2 w2 = 1. - w0 - w1 - w3;
    vec2 w12 = w1 + w2;
    vec2 t0 = (centre - 1.) * pixel;
    vec2 t3 = (centre + 2.) * pixel;
    vec2 t12 = (centre + w2 / w12) * pixel;
    vec3 sum = texture2D(previous, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y)
             + texture2D(previous, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y)
             + texture2D(previous, t12).rgb * (w12.x * w12.y)
             + texture2D(previous, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y)
             + texture2D(previous, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
    float norm = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return max(sum / norm, vec3(0.));
  }
  void main() {
    vec3 centre = texture2D(current,screen).rgb;
    float depth = meters(screen);
    if (retention == 0.) {
      gl_FragColor = vec4(centre,depth);
      return;
    }
    vec2 uv = screen;
    float expected = depth;
    if (moving) {
      float z = texture2D(zBuffer,screen).r;
      vec4 last = previousClip * vec4(screen*2.-1.,z*2.-1.,1.);
      uv = .5+.5*last.xy/max(.001,last.w);
      expected *= last.w;
      if (any(greaterThan(abs(uv-.5),vec2(.5)))) {
        gl_FragColor = vec4(centre,depth);
        return;
      }
    }
    vec4 old = texture2D(previous,uv);
    // Repeated bilinear reprojection would soften a still scene under
    // sub-pixel micro-motion. Fetch colour with a Catmull-Rom kernel; depth
    // stays bilinear because it must not ring across a silhouette.
    if (moving) old.rgb = sharpHistory(uv);
    vec2 x = vec2(pixel.x,0.);
    vec2 y = vec2(0.,pixel.y);
    vec3 a = texture2D(current,screen-x).rgb;
    vec3 b = texture2D(current,screen+x).rgb;
    vec3 c = texture2D(current,screen-y).rgb;
    vec3 d = texture2D(current,screen+y).rgb;

    // Disocclusions reject history. A subpixel silhouette may legitimately
    // alternate between two depths, but only along an existing edge.
    float dz = abs(expected - old.a);
    float tolerance = .002 + min(depth, old.a)*.006;
    float weight = retention;
    if (moving) weight *= 1.-smoothstep(tolerance,3.*tolerance,dz);
    else if (dz > tolerance) {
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
    previousClip: { value: null },
    moving: { value: false },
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
  function resolve(renderer, camera, source, age, motion) {
    write.setSize(source.width, source.height);
    uniforms.pixel.value.set(1 / source.width, 1 / source.height);
    uniforms.clipPlanes.value.set(camera.near, camera.far);
    uniforms.previous.value = age > 0 ? read.texture : sceneTex;
    // A principal-point shift (camera micro-motion) must be reprojected even
    // though the pose is still, or the history would blur between frames.
    uniforms.moving.value = motion.speed > 0 || motion.shifted;
    uniforms.previousClip.value = motion.transform;
    uniforms.retention.value = Math.min(motion.speed>0 ? .61 : .84,age/(age+1));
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
  return { resolve, release, get prior(){return write.texture;} };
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

// Transform current clip coordinates into the preceding exposure. Keeping
// the unjittered projection here makes a locked tripod completely still.
export function createMotion() {
  const last = new THREE.Matrix4(), current = new THREE.Matrix4();
  const inverse = new THREE.Matrix4(), transform = new THREE.Matrix4();
  const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
  let width=0, height=0, fov=0, shiftX=0, shiftY=0;
  return {
    transform, speed:0, shifted:false,
    update(camera,target,dt) {
      const e = camera.projectionMatrix.elements;
      this.shifted = Math.abs(e[8]-shiftX)+Math.abs(e[9]-shiftY) > 1e-9;
      shiftX = e[8];
      shiftY = e[9];
      const angle = rotation.angleTo(camera.quaternion);
      const travel = position.distanceTo(camera.position);
      const zoom = Math.abs(camera.fov-fov);
      const valid = width===target.width && height===target.height && dt>0 && dt<.09 &&
        travel<.22 && angle<.16 && zoom<5;
      current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      inverse.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
      transform.multiplyMatrices(last,inverse);
      last.copy(current);
      width=target.width;
      height=target.height;
      fov=camera.fov;
      rotation.copy(camera.quaternion);
      position.copy(camera.position);
      const rate = (angle+.25*travel+zoom*.012)/Math.max(.001,dt);
      this.speed = valid && rate>.0002 ? Math.min(1,rate*1.9) : 0;
      return valid;
    },
  };
}

// Exposure time in units of frames, shared by the two camera backends.
export function shutterFraction(dt,live) {
  return Math.min(1.8,(live ? 1/60 : 1/110)/dt);
}

export function createTemporal(sceneTex, depthTex, postCam, uniforms) {
  const stationary = createStabilityTest();
  const history = createResolver(sceneTex, depthTex, postCam);
  const motion = createMotion();
  let age = 0;
  return {
    enabled: true,
    trackMotion: false,
    motion,
    get active() {
      return age > 0 || this.native?.active === true;
    },
    // Forget the accumulated exposure after a cut, resize or suspension.
    reset() {
      age = 0;
      this.native?.reset();
    },
    render(renderer, scene, camera, dt) {
      this.native?.reset();
      const target = renderer.getRenderTarget();
      // Bound the two RGBA16F histories to 32 MiB on phones and 64 on desktop.
      const limit = uniforms.uMobile.value > 0 ? 2097152 : 4194304;
      const available = this.enabled && target.width * target.height <= limit;
      const still = stationary(camera,target);
      const continuous = motion.update(camera,target,dt);
      uniforms.uPreviousClip.value = motion.transform;
      const shutter = this.trackMotion && continuous && !uniforms.uClean.value
        ? shutterFraction(dt,uniforms.uLiveFeed.value) : 0;
      uniforms.uShutter.value = motion.speed>0 ? shutter : 0;
      uniforms.uSubjectExposure.value = 0;
      uniforms.uPrior.value = sceneTex;
      if (!available) history.release();
      if (!available || !(this.trackMotion ? continuous : still)) {
        age = 0;
        uniforms.uSceneTex.value = sceneTex;
        renderer.render(scene,camera);
        return;
      }
      renderSample(renderer,scene,camera,target,age);
      uniforms.uSceneTex.value = history.resolve(renderer,camera,target,age,motion);
      if (age>0 && shutter>0 && motion.speed===0) {
        uniforms.uPrior.value = history.prior;
        uniforms.uSubjectExposure.value = Math.min(.45,.5*shutter);
      }
      age++;
    },
  };
}
