import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Pulling back from portrait Inspect can reveal previously culled materials.
// Compile those versions with the room lights while the lens is at rest.
// The temporary group shares geometry and materials and is never rendered.
export function prepareMaterials(renderer, scene, camera, hero, mirrorView) {
  const queue = [hero.ferroMesh, hero.prismGroup, hero.incense.group];
  let busy = false;
  let collected = false;
  function collect() {
    const seen = new Set();
    const variants = new THREE.Group();
    scene.traverseVisible((mesh) => {
      if (!mesh.isMesh || !mesh.material?.isMeshPhysicalMaterial || seen.has(mesh.material)) return;
      seen.add(mesh.material);
      variants.add(mesh.clone(false));
    });
    queue.push(variants, mirrorView);
    collected = true;
  }
  return function prepare() {
    if (!collected) collect();
    if (busy || !queue.length) return;
    busy = true;
    const object = queue.shift();
    // The reflected subject uses a smaller light set and no shadow map.
    if (object === mirrorView) {
      mirrorView.environment = scene.environment;
      mirrorView.environmentRotation.copy(scene.environmentRotation);
    }
    renderer
      .compileAsync(object, camera, object === mirrorView ? mirrorView : scene)
      .catch((error) => console.warn('Deferred shader compilation', error))
      .finally(() => {
        busy = false;
      });
  };
}
