import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { CITY } from './cityProjection.js';

// A desk-height view through the glass, reusing just the live exterior
// shader. Match the 126-degree, 4:3 projection from the centre of the desk.
export const windowView = /* glsl */ `
  uniform sampler2D uWindowMap;
  vec3 cityLight(vec3 ray, float lod) {
    vec2 uv = .5 + ray.xy * vec2(.191073,.254763) / max(.001, -ray.z);
    return textureLod(uWindowMap, clamp(uv,.001,.999), lod).rgb;
  }
`;

export function createWindowProbe(sky) {
  const target = new THREE.WebGLRenderTarget(256, 192, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.PerspectiveCamera(126, 4 / 3, 0.1, CITY.far);
  camera.position.set(0, 0.67, -0.63);
  const backdrop = sky.clone();
  let next = 0,
    lastFlash = false;
  return {
    texture: target.texture,
    update(renderer, time, flash, parked) {
      // Preserve flash edges but avoid an extra city draw on each frame.
      if (time < next && lastFlash === flash) return;
      lastFlash = flash;
      next = time + (parked ? 0.6 : 0.16);
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(backdrop, camera);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
  };
}
