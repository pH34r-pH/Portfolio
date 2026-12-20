import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { addLedge } from './facadeLedge.js';
import { createSkyline } from './shinjuku.js';
import { createTraffic } from './cityTraffic.js';

export { createStreetVisibility } from './cityTraffic.js';

export function buildDowntownCity(textures, detailPlate = false) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'Shinjuku';
  const updateLedge = addLedge(cityGroup, textures.slate);
  const { sky, updateSky } = createSkyline(cityGroup, detailPlate);
  const updateTraffic = createTraffic(cityGroup);

  // Keep street motion on wall time when an expensive frame slows simulation.
  let seconds = 0;
  function update(time, dayFactor, twilight, weatherState, elapsed, camera) {
    seconds += elapsed;
    const nightVis = Math.max(0.08, 1.0 - dayFactor * 0.88 + twilight * 0.45);
    cityGroup.visible = updateTraffic(seconds, camera, dayFactor, nightVis, weatherState);
    updateLedge(weatherState);
    updateSky(time, dayFactor, twilight, weatherState);
  }

  return { group: cityGroup, update, sky };
}
