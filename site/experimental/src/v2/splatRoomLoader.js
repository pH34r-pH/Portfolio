// Two independently culled subjects. Only the lantern needs a night capture.
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { attachSplatTransport } from './splatTransport.js';
import { createDeskFilm } from './deskFilm.js';

const SPLAT_BASE = new URL('../../assets/v17_splats/', import.meta.url).href;

function createRenderer(scene, renderer, isMobile) {
  const spark = new SparkRenderer({
    renderer,
    sortRadial: true,
    minSortIntervalMs: isMobile ? 24 : 0,
    maxStdDev: isMobile ? Math.sqrt(6.8) : Math.sqrt(8.0),
    minPixelRadius: isMobile ? 1.0 : 0.85,
    blurAmount: 0.17,
    maxPixelRadius: isMobile ? 110 : 180,
    minAlpha: 0.008,
    clipXY: 1.18,
  });
  spark.renderOrder = 1;
  scene.add(spark);

  return spark;
}

export function createSplatSanctuary(scene, renderer, deskWetTex, isMobile, showFallback) {
  const group = new THREE.Group();
  group.name = 'v17-3dgs-sanctuary';
  const spark = createRenderer(scene, renderer, isMobile);
  const overlay = createDeskFilm(deskWetTex);
  group.add(overlay);
  const garden = new Map();
  let tree;
  let ready = false;
  const cull = regionVisibility();
  const light = new THREE.Color();
  const shade = new THREE.Color(0.91, 0.95, 0.86);

  function update(dayFactor, twilight, lightning, ringVal, heroShadow, camera, state) {
    const { coverage } = state;
    updateFilm(overlay.material.uniforms, dayFactor, ringVal, heroShadow);
    const visible = cull(camera);
    if (visible.tree && !tree) tree = streamRedwood(group);
    const day = Math.round(dayFactor * 512) / 512;
    const mix = visible.garden ? twilightBlend(group, garden, day) : 0;
    colorLight(light, day, Math.round(twilight * 512) / 512, lightning, Math.round(ringVal * 512) / 512);
    lightGarden(garden, visible.garden, mix, day, light);
    if (tree) {
      tree.mesh.visible = tree.ready && visible.tree && coverage < 1;
      if (tree.mesh.visible) {
        tree.mesh.opacity = 1 - coverage;
        tree.mesh.recolor.copy(shade);
        if (tree.relight) tree.relight(camera, state.weather, ringVal, twilight, lightning);
        else tree.mesh.recolor.multiply(light).multiplyScalar(0.46 + 0.54 * day);
      }
    }
    // Sorting is asynchronous. A newly in-view subject may need another
    // frame after decoding, or a network failure may leave only its mesh.
    const mapped = spark.display?.mapping;
    const needTree = visible.tree && coverage < 1 && !inBuffer(tree, mapped);
    const needSand = visible.garden && !gardenMapped(garden, mapped);
    showFallback(needTree, needSand);
    // An offscreen region is never a loading barrier for the desk.
    if (!ready) ready = settled(needTree, tree, needSand, garden);
  }

  return {
    group,
    spark,
    overlay,
    film: overlay.material.uniforms,
    get daySplat() {
      return garden.get('day')?.mesh;
    },
    get nightSplat() {
      return garden.get('night')?.mesh;
    },
    isReady: () => ready,
    update,
  };
}

function inBuffer(record, mapped) {
  return record?.ready && record.mesh.visible && mapped?.some(({ node }) => node === record.mesh);
}

function gardenMapped(garden, mapped) {
  return inBuffer(garden.get('day'), mapped) || inBuffer(garden.get('night'), mapped);
}

function settled(needTree, tree, needSand, garden) {
  if (needTree && !tree?.failed) return false;
  if (needSand) return [...garden.values()].every(({ failed }) => failed);
  return true;
}

function twilightBlend(group, garden, day) {
  const mix = THREE.MathUtils.smoothstep(day, 0.44, 0.56);
  if (mix < 1 && !garden.has('night')) garden.set('night', stream(group, 'garden_night'));
  if (mix > 0 && !garden.has('day')) garden.set('day', stream(group, 'garden_day'));
  return mix;
}

function stream(group, name, asset = name) {
  const mesh = new SplatMesh({ url: SPLAT_BASE + asset + '.spz', raycastable: false });
  mesh.name = name;
  mesh.visible = false;
  group.add(mesh);
  const record = { mesh, ready: false, failed: false };
  mesh.initialized
    .then(() => {
      record.ready = true;
    })
    .catch((error) => {
      record.failed = true;
      console.warn('Using solid fallback for ' + name, error);
    });
  return record;
}

// Loading the transport must never hold up the fitted tree. Only apply
// the sidecar after checking the packed order against this exact capture.
function streamRedwood(group) {
  const tree = stream(group, 'redwood', 'domoto');
  tree.mesh.initialized
    .then(async () => {
      tree.relight = await attachSplatTransport(tree.mesh, SPLAT_BASE + 'domoto-light.bin');
    })
    .catch((error) => {
      if (!tree.failed) console.warn('Using fitted tree colour', error);
    });
  return tree;
}

function regionVisibility() {
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  // Capture extents plus a 5 cm border. The solid floor hides buried splats.
  const tree = new THREE.Box3(
    new THREE.Vector3(-1.7, 0.215, -1.06),
    new THREE.Vector3(-0.89, 1.045, -0.48)
  );
  const garden = new THREE.Box3(
    new THREE.Vector3(-1.77, -0.02, 0.32),
    new THREE.Vector3(-0.59, 0.64, 1.76)
  );
  const visible = {};
  return (camera) => {
    if (camera) {
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix);
    }
    visible.tree = !camera || frustum.intersectsBox(tree);
    visible.garden = !camera || frustum.intersectsBox(garden);
    return visible;
  };
}

function colorLight(light, day, twilight, lightning, ring) {
  const boost = 1 + ring * (0.28 - 0.14 * day);
  light
    .setRGB(
      (1 + twilight * 0.18) * (1 + lightning * 0.42),
      (1 + twilight * 0.02) * (1 + lightning * 0.42),
      (1 - twilight * 0.16) * (1 + lightning * 0.55)
    )
    .multiplyScalar(boost);
}

function lightGarden(garden, visible, mix, day, light) {
  // Keep one exposure opaque throughout twilight, even if streaming the
  // other takes longer than the user's sweep across the clock face.
  const night = garden.get('night'),
    sun = garden.get('day');
  const blend = !sun?.ready ? 0 : !night?.ready ? 1 : mix;
  for (const { mesh, ready } of garden.values()) {
    const isDay = mesh === sun?.mesh;
    const weight = isDay ? blend : 1 - blend;
    mesh.visible = visible && ready && weight > 0;
    if (!mesh.visible) continue;
    mesh.opacity = Math.min(1, weight * 2);
    const dusk = 0.84 + 0.16 * THREE.MathUtils.smoothstep(day, 0.56, 0.86);
    const dawn = 1 + 0.14 * THREE.MathUtils.smoothstep(day, 0.2, 0.48);
    mesh.recolor.copy(light).multiplyScalar(isDay ? dusk : dawn);
  }
}

function updateFilm(uniforms, day, ring, hero) {
  uniforms.uDayFactor.value = day;
  uniforms.uRingLight.value = ring;
  if (!hero) return;
  uniforms.uHeroPos.value.copy(hero.pos);
  uniforms.uHeroShadowStrength.value = hero.strength;
  uniforms.uHeroShadowRadius.value = hero.radius;
}
