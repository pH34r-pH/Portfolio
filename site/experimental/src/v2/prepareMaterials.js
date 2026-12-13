import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Room preparation can run independently of the drawer queue. A user who
// starts walking immediately should never have to wait for five toy shaders
// before the compiler sees a single material outside the portrait view.
function roomBatches(scene, options) {
  const seen = new Set(), queue = [];
  let batch;
  function warm(mesh, material) {
    if (!material || seen.has(material)) return;
    if (!material.isMeshStandardMaterial && !material.isMeshBasicMaterial && !material.isShaderMaterial) return;
    seen.add(material);
    if (!batch || batch.children.length === 5) {
      batch = new THREE.Group();
      queue.push(batch);
    }
    const proxy = mesh.isInstancedMesh ? mesh.clone(false) : new THREE.Mesh(mesh.geometry, material);
    proxy.material = material;
    batch.add(proxy);
  }
  function collect(mesh) {
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => warm(mesh, m));
    else warm(mesh, mesh.material);
  }
  // The mirror, hidden tripod and cullable garden can all enter the frame
  // on a single turn. Keep unstreamed botany and exterior blocks out.
  const room = options.room;
  for (const part of [options.tripod,options.speaker,room.getObjectByName('Counterbalanced architect lamp'),
    options.garden,room.getObjectByName('Executive library')]) part?.traverse(collect);
  room.traverseVisible(collect);
  scene.traverseVisible(mesh=>{
    if (mesh.material?.isMeshPhysicalMaterial) collect(mesh);
  });
  return queue;
}

// Queue a small group per frame. Bound jobs in flight and avoid scheduling
// more toy work when walking. Proxies are never added to the real scene.
export function prepareMaterials(renderer, scene, camera, hero, options) {
  const { mirrorView, filters, cutSample } = options;
  const queue = [hero.ferroMesh, hero.prismGroup, filters, cutSample, hero.incense.group, mirrorView];
  const limit = renderer.extensions.has('KHR_parallel_shader_compile') ? 3 : 1;
  let interior, pending=0, deskBusy=false;
  return function prepare(atDesk) {
    if (!interior) interior=roomBatches(scene,options);
    if (pending>=limit) return;
    const toy=atDesk && !deskBusy && queue.length>0;
    const object=toy ? queue.shift() : interior.shift();
    if (!object) return;
    pending++;
    if (toy) deskBusy=true;
    if (object===hero.prismGroup) renderer.initTexture(hero.prismUniforms.uInclusions.value);
    if (object===mirrorView) {
      mirrorView.environment=scene.environment;
      mirrorView.environmentRotation.copy(scene.environmentRotation);
    }
    renderer.compileAsync(object,camera,object.isScene ? object : scene)
      .catch(error=>console.warn('Deferred shader compilation',error))
      .finally(()=>{
        pending--;
        if (toy) deskBusy=false;
      });
  };
}
