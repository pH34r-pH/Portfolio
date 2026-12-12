import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Pulling back from portrait Inspect can reveal previously culled materials.
// Compile those versions with the room lights while the lens is at rest.
// The temporary group shares geometry and materials and is never rendered.
export function prepareMaterials(renderer, scene, camera, hero, options) {
  const { mirrorView, filters, cutSample, garden } = options;
  // The six tray samples share one finish. All are hidden during ordinary
  // desk warmup and would otherwise compile during the drawer movement.
  const queue = [hero.ferroMesh, hero.prismGroup, filters, cutSample, hero.incense.group];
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
    // Portrait mode hides most walls, lamps and the bookcase. Prepare their
    // individual finishes in small batches, including the multi-material
    // bindings. Keep exterior blocks and unstreamed botany out of this pass.
    const room = scene.getObjectByName('executive-office-10x10');
    let batch;
    function warm(mesh, material) {
      if (!material?.isMeshStandardMaterial || seen.has(material)) return;
      seen.add(material);
      if (!batch || batch.children.length === 3) {
        batch = new THREE.Group();
        queue.push(batch);
      }
      const proxy = mesh.isInstancedMesh ? mesh.clone(false) : new THREE.Mesh(mesh.geometry, material);
      proxy.material = material;
      batch.add(proxy);
    }
    // The portrait tray can reveal a corner of the garden. It is culled
    // at startup, so prepare its floor and grate with the room lights.
    for (const mesh of garden.children) {
      if (mesh.isMesh) warm(mesh, mesh.material);
    }
    room?.traverseVisible((mesh) => {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => warm(mesh, m));
      else if (mesh.isMesh) warm(mesh, mesh.material);
    });
    collected = true;
  }
  return function prepare() {
    if (!collected) collect();
    if (busy || !queue.length) return;
    busy = true;
    const object = queue.shift();
    if (object === hero.prismGroup) renderer.initTexture(hero.prismUniforms.uInclusions.value);
    // The reflected subject uses a smaller light set and no shadow map.
    if (object === mirrorView) {
      mirrorView.environment = scene.environment;
      mirrorView.environmentRotation.copy(scene.environmentRotation);
    }
    renderer
      .compileAsync(object, camera, object.isScene ? object : scene)
      .catch((error) => console.warn('Deferred shader compilation', error))
      .finally(() => {
        busy = false;
      });
  };
}
