// Two independently culled subjects. Only the lantern needs a night capture.
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { createDeskFilm } from './deskFilm.js';

const SPLAT_BASE = new URL('../../assets/v17_splats/', import.meta.url).href;

function createRenderer(scene, renderer, isMobile) {
  const spark = new SparkRenderer({
    renderer,
    sortRadial: true,
    minSortIntervalMs: isMobile ? 24 : 0,
    maxStdDev: isMobile ? Math.sqrt(6.8) : Math.sqrt(8.0),
    minPixelRadius: isMobile ? 1.5 : 1.0,
    maxPixelRadius: isMobile ? 110 : 180,
    minAlpha: 0.008,
    clipXY: 1.18,
  });
  spark.renderOrder = 1;
  scene.add(spark);

  return spark;
}

export function createSplatSanctuary(scene, renderer, deskWetTex, isMobile, initialDay) {
  const group = new THREE.Group();
  group.name = 'v17-3dgs-sanctuary';
  const spark = createRenderer(scene, renderer, isMobile);
  const overlay = createDeskFilm(deskWetTex);
  group.add(overlay);
  const garden = new Map();
  const tree = subject(group, 'redwood');
  const initial = loadGarden(group, garden, initialDay >= 0.5 ? 'day' : 'night');
  let ready = false;
  let displayed = false;
  const loadPromise = Promise.all([tree.initialized, initial]).then(() => {
    ready = true;
  });
  const cull = regionVisibility();
  const light = new THREE.Color();
  const shade = new THREE.Color(0.48, 0.62, 0.43);

  function update(
    dayFactor,
    twilight,
    lightning,
    ringVal = 0,
    heroShadow = null,
    camera = null,
    coverage = 0
  ) {
    updateFilm(overlay.material.uniforms, dayFactor, ringVal, heroShadow);
    if (!ready) return;
    // Decoder completion can precede the first GPU sort. Until Spark has
    // mapped a region, retain the complete solid fallback, even offscreen.
    displayed ||= spark.display?.mapping?.some(({ node }) => node === tree) ?? false;
    const visible = cull(displayed ? camera : null);
    // Quantize changes below the visible threshold to avoid needless sorts.
    const day = Math.round(dayFactor * 512) / 512;
    const mix = twilightBlend(group, garden, day);
    colorLight(light, day, Math.round(twilight * 512) / 512, lightning, Math.round(ringVal * 512) / 512);
    lightGarden(garden, visible.garden, mix, day, light);
    tree.visible = !displayed || (visible.tree && coverage < 1);
    if (tree.visible) {
      tree.opacity = displayed ? 1 - coverage : 1;
      tree.recolor
        .copy(light)
        .multiply(shade)
        .multiplyScalar(0.46 + 0.54 * day);
    }
  }

  return {
    group,
    spark,
    film: overlay.material.uniforms,
    get daySplat() {
      return garden.get('day')?.mesh;
    },
    get nightSplat() {
      return garden.get('night')?.mesh;
    },
    loadPromise,
    isReady: () => displayed,
    update,
  };
}

function twilightBlend(group, garden, day) {
  const mix = THREE.MathUtils.smoothstep(day, 0.44, 0.56);
  if (mix < 1 && !garden.has('night')) loadGarden(group, garden, 'night').catch(console.warn);
  if (mix > 0 && !garden.has('day')) loadGarden(group, garden, 'day').catch(console.warn);
  return mix;
}

function subject(group, name) {
  const mesh = new SplatMesh({ url: SPLAT_BASE + name + '.spz', raycastable: false });
  mesh.name = name;
  mesh.visible = false;
  group.add(mesh);
  return mesh;
}

async function loadGarden(group, garden, state) {
  const variant = { mesh: subject(group, 'garden_' + state), ready: false };
  garden.set(state, variant);
  await variant.mesh.initialized;
  variant.ready = true;
}

function regionVisibility() {
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const tree = new THREE.Box3(
    new THREE.Vector3(-1.76, 0.223, -1.155),
    new THREE.Vector3(-0.905, 1.31, -0.44)
  );
  const garden = new THREE.Box3(new THREE.Vector3(-1.89, -0.16, 0.2), new THREE.Vector3(-0.47, 0.77, 1.88));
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
