import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The desk projector resolves close contacts at full worktop resolution.
// Keep room-scale blockers and self-shadowing on phone WebGL as well.
export function configureLampShadow(lamp, { mobile, shadowSize }) {
  const size = mobile ? 512 : shadowSize;
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(size, size);
  lamp.shadow.radius = 2.8 * (size / 1024);
}

// A camera movement changes only the LED light. Keep its shadow allocation
// across toggles so Three does not relink all room materials on a button tap.
export function createShadowRefresh(renderer, sun, lamp, ring, mobile) {
  ring.castShadow = true;
  const size = mobile ? 512 : 1024;
  ring.shadow.mapSize.set(size, size);
  ring.shadow.camera.near = 0.055;
  ring.shadow.camera.far = ring.distance;
  ring.shadow.bias = -0.00004;
  ring.shadow.normalBias = 0.0018;
  ring.shadow.radius = size * 0.006;
  ring.shadow.intensity = 0.86;

  const origin = new THREE.Vector3(),
    aim = new THREE.Vector3();
  let previous = null,
    solar = null,
    ready = false;
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    ready = false;
    previous = null;
  });
  for (const light of [sun, lamp, ring]) light.shadow.autoUpdate = false;
  return (pose, solarStep) => {
    const moved = pose === null || previous !== pose;
    previous = pose;
    const on = ring.intensity > 0.002;
    const track =
      moved ||
      origin.distanceToSquared(ring.position) > 4e-7 ||
      aim.distanceToSquared(ring.target.position) > 1e-6;
    // Draw one valid initial map even with the source off. The WebGL2
    // depth sampler must never fall back to an RGBA placeholder.
    ring.shadow.needsUpdate = !ready || (on && track);
    if (ring.shadow.needsUpdate) {
      origin.copy(ring.position);
      aim.copy(ring.target.position);
    }
    if (!on && moved) aim.set(Infinity, 0, 0);
    ready = true;
    sun.shadow.needsUpdate = moved || solarStep !== solar;
    solar = solarStep;
    lamp.shadow.needsUpdate = moved && lamp.castShadow;
    renderer.shadowMap.autoUpdate = sun.shadow.needsUpdate || ring.shadow.needsUpdate;
  };
}
