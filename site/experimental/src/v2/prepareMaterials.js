import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createRenderInstrumentation } from './renderBudget.js';

export { createRenderInstrumentation };

// Only synchronous GPU submission runs inside the guard. Never leave a
// scratch framebuffer bound while compileAsync waits for the driver.
export function withSavedRendererState(renderer, camera, fn) {
  if (!renderer.getRenderTarget) return fn();
  const prior = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace?.() ?? 0;
  const mip = renderer.getActiveMipmapLevel?.() ?? 0;
  const restore = captureState(renderer, camera);
  try {
    return fn();
  } finally {
    restore();
    renderer.setRenderTarget(prior, face, mip);
  }
}

function captureState(renderer, camera) {
  const viewport = renderer.getViewport?.(new THREE.Vector4());
  const scissor = renderer.getScissor?.(new THREE.Vector4());
  const test = renderer.getScissorTest?.();
  const color = renderer.getClearColor?.(new THREE.Color());
  const alpha = renderer.getClearAlpha?.();
  const flags = ['autoClear', 'autoClearColor', 'autoClearDepth', 'autoClearStencil', 'toneMappingExposure'];
  const state = Object.fromEntries(flags.map(key => [key, renderer[key]]));
  const shadow = renderer.shadowMap;
  const saved = shadow && { enabled: shadow.enabled, autoUpdate: shadow.autoUpdate, needsUpdate: shadow.needsUpdate };
  const pose = camera?.clone(false);
  return () => {
    Object.assign(renderer, state);
    if (shadow) Object.assign(shadow, saved);
    if (color) renderer.setClearColor(color, alpha);
    // The default viewport and scissor are in CSS pixels. Rebinding the
    // previous target last restores its own pixel-space viewport and clip.
    if (viewport) renderer.setViewport(viewport);
    if (scissor) renderer.setScissor(scissor);
    if (test !== undefined) renderer.setScissorTest(test);
    if (pose) camera.copy(pose, false);
  };
}

function attributes(geometry) {
  return Object.keys(geometry.attributes).sort().map(key => {
    const a = geometry.attributes[key];
    return [key, a.itemSize, a.normalized, a.array.constructor.name, !!a.isInstancedBufferAttribute];
  });
}

export function computeVariantKey(object, material, pass = 'hdr', environment = true) {
  const g = object.geometry;
  return JSON.stringify([pass, environment, material.uuid, material.version, material.customProgramCacheKey(),
    material.vertexColors, material.transparent, material.transmission, material.side,
    object.type, !!object.isInstancedMesh, !!object.instanceColor, !!object.morphTexture,
    object.receiveShadow, object.castShadow, object.customDepthMaterial?.uuid,
    object.customDistanceMaterial?.uuid, attributes(g), !!g.index,
    Object.entries(g.morphAttributes).map(([name, entries]) => [name, entries.length])]);
}

function proxyFor(node, material) {
  let mesh;
  if (node.isInstancedMesh) {
    mesh = new THREE.InstancedMesh(node.geometry, material, 1);
    if (node.instanceMatrix.count) mesh.instanceMatrix.copyAt(0, node.instanceMatrix, 0);
    if (node.instanceColor) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(node.instanceColor.array.slice(0, 3), 3);
    }
  } else if (node.isLine) mesh = new THREE.Line(node.geometry, material);
  else if (node.isPoints) mesh = new THREE.Points(node.geometry, material);
  else mesh = new THREE.Mesh(node.geometry, material);
  mesh.receiveShadow = node.receiveShadow;
  mesh.castShadow = node.castShadow;
  mesh.customDepthMaterial = node.customDepthMaterial;
  mesh.customDistanceMaterial = node.customDistanceMaterial;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(node.matrixWorld);
  return mesh;
}

function passFor(node, material, pass, hero) {
  if (pass !== 'hdr') return pass;
  if (material.transmission || node === hero.waterMesh || node.parent === hero.prismGroup) return 'transmission';
  return material.transparent ? 'transparent' : pass;
}

function environmentKey(scene) {
  const env = scene.environment;
  return [env?.mapping, env?.type, env?.image?.height, scene.fog?.isFogExp2].join('/');
}

function enumerate(roots, context, seen, hero) {
  const batches = [];
  const { scene, target, pass } = context;
  const format = [target.texture.type, target.texture.format, target.texture.colorSpace, target.samples];
  const env = environmentKey(scene);
  function collect(node, material) {
    if (!material) return;
    const kind = passFor(node, material, pass, hero);
    const key = computeVariantKey(node, material, [kind, ...format], env);
    if (seen.has(key)) return;
    seen.add(key);
    node.updateWorldMatrix(true, false);
    let batch = batches.at(-1);
    if (!batch || batch.kind !== kind || batch.group.children.length >= 5) {
      const center = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
      batch = { ...context, kind, group: new THREE.Group(), center };
      batches.push(batch);
    }
    batch.group.add(proxyFor(node, material));
    // A bare mesh is already a light-free compilation root. Draw only
    // its detached proxy, never move the original into a scratch scene.
    if (node === hero.ferroMesh && !node.children.length && batch.group.children.length === 1) batch.compileRoot = node;
    else delete batch.compileRoot;
  }
  function visit(node) {
    if (!(node.isMesh || node.isPoints || node.isLine) || !node.geometry) return;
    for (const material of [].concat(node.material)) collect(node, material);
  }
  for (const root of roots) root?.traverse(visit);
  return batches;
}

function scratchScene(source) {
  const stage = new THREE.Scene();
  source.traverseVisible(node => {
    if (!node.isLight) return;
    const light = node.clone(false);
    node.getWorldPosition(light.position);
    if (light.target) {
      node.target.getWorldPosition(light.target.position);
      stage.add(light.target);
    }
    // Preserve light counts, types and shadow samplers without touching
    // production shadow cameras, dirty flags or depth attachments.
    if (light.castShadow) {
      light.shadow.mapSize.set(16, 16);
      light.shadow.autoUpdate = true;
      light.shadow.needsUpdate = true;
    }
    stage.add(light);
  });
  return stage;
}

function warmRig(renderer, options) {
  const texture = options.target?.texture;
  const hdr = new THREE.WebGLRenderTarget(16, 16, {
    type: texture?.type ?? THREE.HalfFloatType, format: texture?.format,
    colorSpace: texture?.colorSpace, samples: options.target?.samples ?? 0,
  });
  const ldr = new THREE.WebGLRenderTarget(16, 16);
  const stages = new Map();
  function draw(job) {
    if (!renderer.render) return;
    const { scene, group, camera } = job;
    if (!stages.has(scene)) stages.set(scene, scratchScene(scene));
    const stage = stages.get(scene);
    stage.environment = scene.environment;
    stage.environmentIntensity = scene.environmentIntensity;
    stage.environmentRotation.copy(scene.environmentRotation);
    stage.fog = scene.fog;
    const view = camera.clone(false);
    if (view.isPerspectiveCamera && view.position.distanceToSquared(job.center) > 0.001) view.lookAt(job.center);
    stage.add(group);
    try {
      withSavedRendererState(renderer, null, () => {
        renderer.autoClear = true;
        renderer.shadowMap.autoUpdate = true;
        renderer.setRenderTarget(job.target);
        renderer.render(stage, view);
      });
    } finally {
      stage.remove(group);
      for (const mesh of group.children) if (mesh.isInstancedMesh) mesh.dispose();
    }
  }
  function dispose() {
    hdr.dispose();
    ldr.dispose();
    for (const stage of stages.values()) stage.traverse(node => node.shadow?.dispose());
    stages.clear();
  }
  return { hdr, ldr, draw, dispose };
}

function takeNearest(queue, hint) {
  if (!hint || queue.length < 2) return queue.shift();
  const { position, forward, velocity } = hint;
  let index = 0, best = -Infinity;
  for (const [i, { center }] of queue.entries()) {
    const dx = center.x - position.x - velocity.x * .65;
    const dz = center.z - position.z - velocity.z * .65;
    const distance = Math.hypot(dx, dz) + .25;
    const score = (dx * forward.x + dz * forward.z) / distance - distance * .2 - i * .01;
    if (score > best) { best = score; index = i; }
  }
  return queue.splice(index, 1)[0];
}

function createQueues(scene, camera, hero, options, rig) {
  const seen = new Set(), room = [], desk = [], urgent = [];
  const main = { scene, camera, target: rig.hdr, pass: 'hdr' };
  function add(roots, context = main) {
    return enumerate(roots, context, seen, hero);
  }
  function populate() {
    desk.push(...add([hero.ferroMesh]), ...add([hero.prismGroup, options.cutSample, hero.incense?.group]));
    const { mirrorView, filters, postScene, postCam } = options;
    if (mirrorView) {
      mirrorView.environment = scene.environment;
      mirrorView.environmentRotation.copy(scene.environmentRotation);
      desk.push(...add([mirrorView], { ...main, pass: 'mirror', scene: mirrorView }));
    }
    if (filters) desk.push(...add([filters], { scene: filters, camera, target: rig.ldr, pass: 'filter' }));
    room.push(...add([options.tripod, options.speaker, options.garden, options.room, options.desk,
      options.cloth, options.city, options.weather, hero.group]));
    if (postScene) room.push(...add([postScene], {
      scene: postScene, camera: postCam, target: rig.ldr, pass: 'post',
    }));
  }
  function prioritize(roots) {
    // Receivers may have changed their shader hooks after initial enumeration.
    const jobs = add(roots);
    return Promise.all(jobs.map(job => new Promise((resolve, reject) => {
      urgent.push({ ...job, resolve, reject });
    })));
  }
  return { seen, room, desk, urgent, populate, prioritize };
}

function submit(renderer, job, metrics) {
  return withSavedRendererState(renderer, null, () => {
    renderer.setRenderTarget?.(job.target);
    return metrics.measure('compileCalls', () =>
      renderer.compileAsync(job.compileRoot ?? job.group, job.camera, job.scene));
  });
}

function runDraw(job, rig, metrics) {
  try {
    metrics.measure('initialDraws', () => rig.draw(job), true);
    job.resolve?.();
  } catch (error) {
    if (job.reject) job.reject(error);
    else console.warn('Deferred warm draw', error);
  }
}

function generation(renderer, scene, camera, hero, options, metrics) {
  const rig = warmRig(renderer, options);
  const queues = createQueues(scene, camera, hero, options, rig);
  const { room, desk, urgent } = queues;
  const limit = renderer.extensions.has('KHR_parallel_shader_compile') ? 3 : 1;
  const draws = [], running = new Set(), passes = {};
  let pending = 0, busy = false, initialized = false, cancelled = false, completed = 0;
  async function compile(job, toy) {
    pending++;
    running.add(job);
    if (toy) busy = true;
    const submitted = performance.now();
    try {
      await submit(renderer, job, metrics);
      if (!cancelled) {
        const pass = passes[job.kind] ??= { batches: 0, linkWallMs: 0 };
        pass.batches++;
        pass.linkWallMs += performance.now() - submitted;
        completed += job.group.children.length;
        if (job.resolve) draws.unshift(job);
        else draws.push(job);
      }
    } catch (error) {
      if (job.reject) job.reject(error);
      else console.warn('Deferred compilation', error);
    } finally {
      running.delete(job);
      pending--;
      if (toy) busy = false;
    }
  }
  function step(atDesk, hint) {
    if (!initialized) {
      queues.populate();
      initialized = true;
    }
    if (draws.length) runDraw(draws.shift(), rig, metrics);
    if (pending >= limit) return;
    const toy = !urgent.length && atDesk && !busy && desk.length > 0;
    const job = urgent.shift() || (toy ? desk.shift() : takeNearest(room, hint));
    if (job) compile(job, toy);
  }
  function stats() {
    return { passes: structuredClone(passes), uniqueVariantsQueued: queues.seen.size, completedVariants: completed, pendingCompiles: pending,
      remainingRoomBatches: room.length, remainingToys: desk.length, urgent: urgent.length,
      remainingWarmDraws: draws.length, parallelCompileSupported: limit > 1 };
  }
  function dispose() {
    cancelled = true;
    for (const job of [...running, ...urgent, ...draws]) job.reject?.(new Error('Context invalidated'));
    rig.dispose();
  }
  return { step, stats, refresh: queues.populate, prioritize: queues.prioritize, dispose };
}

export function prepareMaterials(renderer, scene, camera, hero, options = {}) {
  const metrics = options.instrumentation ?? createRenderInstrumentation(renderer);
  const start = () => generation(renderer, scene, camera, hero, options, metrics);
  let current = start(), lost = false, env, inclusions = hero.prismUniforms?.uInclusions?.value;
  const previous = new THREE.Vector3(), velocity = new THREE.Vector3();
  function region(forward) {
    if (forward.x < -.35) return 'botany';
    if (forward.x > .35) return 'library';
    return forward.z > .35 ? 'garden' : 'desk';
  }
  function prepare(atDesk, forward, dt) {
    if (lost) return;
    metrics.poll();
    const key = environmentKey(scene);
    if (env !== undefined && key !== env) {
      current.refresh();
    }
    env = key;
    velocity.subVectors(camera.position, previous).divideScalar(Math.max(dt || 0, 1 / 120));
    velocity.clampLength(0, 1.5);
    previous.copy(camera.position);
    if (forward) options.textures?.prioritize(region(forward));
    if (inclusions && atDesk) {
      metrics.measure('textureUploads', () => renderer.initTexture(inclusions), true);
      inclusions = null;
    } else options.textures?.warmBatch({ instrumentation: metrics });
    current.step(atDesk, forward && { position: camera.position, forward, velocity });
  }
  prepare.prioritize = roots => current.prioritize(roots);
  prepare.stats = () => ({ ...current.stats(), contextLost: lost, stages: metrics.snapshot() });
  prepare.onContextLost = () => {
    lost = true;
    current.dispose();
    metrics.onContextLost();
    options.textures?.onContextLost();
  };
  prepare.invalidate = () => {
    if (!lost) current.dispose();
    lost = false;
    env = undefined;
    inclusions = hero.prismUniforms?.uInclusions?.value;
    metrics.onContextRestored();
    options.textures?.invalidate();
    current = start();
  };
  return prepare;
}
