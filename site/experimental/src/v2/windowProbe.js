import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { CITY } from './cityProjection.js';

const eye = [0, 0.67, -0.63];
const fov = 126, aspect = 4 / 3;
const focal = .5 / Math.tan(THREE.MathUtils.degToRad(fov / 2));

// Invert the camera's actual projection. A reflected ray from elsewhere
// on the desk reaches a facade at a different pixel than a parallel ray
// from the probe centre. Inverse Z makes that correction vanish for sky.
export const windowView = /* glsl */ `
  uniform sampler2D uWindowMap;
  const vec2 cityFocal = vec2(${focal / aspect}, ${focal});
  vec3 cityLightAt(vec3 p, vec3 ray, float lod) {
    vec2 slope = ray.xy / max(.001, -ray.z);
    vec2 uv = .5 + cityFocal * slope;
    // A wide footprint already covers the shift; save the depth lookup.
    if (lod < 3.) {
      vec3 offsetEye = p - vec3(${eye.join(',')});
      float invZ = textureLod(uWindowMap, uv, 0.).a;
      uv += cityFocal * (offsetEye.xy + offsetEye.z * slope) * invZ * (1. - smoothstep(2., 3., lod));
    }
    // Oblique rays beyond the finite capture see a blurred edge, avoiding
    // stretched, high-frequency columns along the walls.
    float excess = max(abs(uv.x-.5), abs(uv.y-.5)) - .5;
    return textureLod(uWindowMap, clamp(uv,.001,.999), max(lod, 5. * smoothstep(0., .25, excess))).rgb;
  }
`;

export function createWindowProbe(sky) {
  const target = new THREE.WebGLRenderTarget(256, 192, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, CITY.far);
  camera.position.set(...eye);
  const backdrop = sky.clone();
  const capture = backdrop.material.uniforms.uWindowProbe;
  let next = 0,
    lastFlash = false;
  return {
    texture: target.texture,
    dispose: () => target.dispose(),
    update(renderer, time, flash, parked) {
      // Preserve flash edges but avoid an extra city draw on each frame.
      if (time < next && lastFlash === flash) return;
      lastFlash = flash;
      next = time + (parked ? 0.6 : 0.16);
      const previous = renderer.getRenderTarget();
      try {
        capture.value = true;
        renderer.setRenderTarget(target);
        renderer.render(backdrop, camera);
      } finally {
        capture.value = false;
        renderer.setRenderTarget(previous);
      }
    },
  };
}
