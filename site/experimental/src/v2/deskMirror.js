import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y } from './deskBuilder.js';

// Project the reflected subject back onto the slab, keeping the environment
// for everything outside its silhouette. The target holds premultiplied HDR.
const composite = /* glsl */ `
  vec3 mirrorPt = cameraPosition - vec3(vec4(vViewPosition,0.) * viewMatrix);
  if (mirrorOn > .5 && mirrorPt.y > .418) {
    vec4 clip = mirrorMatrix * vec4(mirrorPt, 1.);
    vec3 n = inverseTransformDirection(normal, viewMatrix);
    vec2 uv = .5 + .5 * clip.xy / max(.001, clip.w) + n.xz * .124;
    float border = min(min(uv.x, uv.y), 1.-max(uv.x, uv.y));
    if (border > 0. && clip.w > 0.) {
      float lod = clamp(material.roughness * 6.8, .8, 4.);
      vec4 o = textureLod(mirrorTex, uv, lod) * smoothstep(0., .04, border);
      float facing = clamp(dot(normalize(cameraPosition-mirrorPt), n), 0., 1.);
      vec3 f = mix(material.specularColorBlended, vec3(material.specularF90), pow(1.-facing, 5.));
      // The reflected toy occludes the environment. The projector already
      // masks the lamps and sun independently for their actual directions.
      vec3 blocked = reflectedLight.indirectSpecular;
      outgoingLight = max(vec3(0.), outgoingLight - o.a * blocked) + o.rgb * f;
    }
  }
`;

function addReflection(material, texture) {
  const uniforms = {
    mirrorTex: { value: texture },
    mirrorOn: { value: 0 },
    mirrorMatrix: { value: new THREE.Matrix4() },
  };
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      `
      uniform sampler2D mirrorTex;
      uniform mat4 mirrorMatrix;
      uniform float mirrorOn;
    ` +
      shader.fragmentShader.replace('#include <opaque_fragment>', composite + '\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => key + '-reflection';
  material.needsUpdate = true;
  return uniforms;
}

// Keep the reflected pass independent of Spark sorting, refraction capture,
// shadow-map updates and transparent particles. Geometry and materials are
// shared, including the changing cloth vertices and current gemstone cut.
function reflectSubject(root, scene) {
  const pairs = [];
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.material.blending === THREE.AdditiveBlending) return;
    // Tiny instanced ash flakes and inlaid leaves contribute less than one pixel.
    if (mesh.isInstancedMesh) return;
    const proxy = new THREE.Mesh(mesh.geometry, mesh.material);
    proxy.matrixAutoUpdate = false;
    scene.add(proxy);
    pairs.push({ mesh, proxy });
  });
  return (visible) => {
    if (visible) root.updateWorldMatrix(true, true);
    for (const { mesh, proxy } of pairs) {
      proxy.visible = visible && mesh.visible;
      if (!proxy.visible) continue;
      proxy.geometry = mesh.geometry;
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
    }
  };
}

function draw(renderer, scene, camera, target, pass) {
  const prior = renderer.getRenderTarget();
  const alpha = renderer.getClearAlpha();
  const clear = renderer.getClearColor(scene.userData.clear);
  const shadows = renderer.shadowMap.autoUpdate;
  try {
    renderer.shadowMap.autoUpdate = false;
    pass.value = 1;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  } finally {
    pass.value = 0;
    renderer.setRenderTarget(prior);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setClearColor(clear, alpha);
  }
}

// The reflection depends on the eye position, not its orientation. Reuse
// only the settled linen pass, invalidating even on a moisture-only change.
function settledReflection(cloth, scene, sources) {
  const eye = new THREE.Vector3();
  const transform = new THREE.Matrix4();
  let previous = '';
  return (camera, enabled, detail) => {
    if (!enabled) {
      previous = '';
      return false;
    }
    const { geometry, material, matrixWorld } = cloth.mesh;
    const { position, moistureFold } = geometry.attributes;
    const key = [
      position.version,
      moistureFold.version,
      material.color.getHex(),
      material.map?.version,
      material.normalMap?.version,
      material.roughnessMap?.version,
      scene.environment?.id,
      scene.environmentRotation.y,
      Math.round(detail * 16),
      ...sources.map((light) => Math.round(light.intensity * 512)),
      Math.round(sources[0].position.x * 1024),
      Math.round(sources[0].position.y * 1024),
    ].join('/');
    if (previous === key && transform.equals(matrixWorld) && eye.distanceToSquared(camera.position) < 1e-10)
      return true;
    previous = key;
    transform.copy(matrixWorld);
    eye.copy(camera.position);
    return false;
  };
}

export function createDeskMirror({ desk, cloth, hero, scene, sources, isMobileGPU }) {
  const size = isMobileGPU ? 224 : 320;
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const mirror = new THREE.PerspectiveCamera(40, 1, 0.015, 12);
  const view = new THREE.Scene();
  view.userData.clear = new THREE.Color();
  const mats = addReflection(desk.graniteMat, rt.texture);
  const subjects = [cloth.mesh, hero.ferroMesh, hero.prismGroup.children[0], hero.incense.group];
  const setSubject = subjects.map((mesh) => reflectSubject(mesh, view));
  const lights = sources.map((l) => l.clone());
  for (const light of lights) {
    light.castShadow = false;
    view.add(light);
    if (light.target) view.add(light.target);
  }
  const center = new THREE.Vector3();
  const radius = [0.47, 0.235, 0.228, 0.26];
  const reuse = settledReflection(cloth, scene, sources);
  function render(renderer, camera, demo, lift, detail) {
    mats.mirrorOn.value = 0;
    if (demo < 0 || lift < 0.55 || camera.position.y <= DESK_Y + 0.02) return;
    const object = subjects[demo];
    if (!object.visible) return;
    if (demo === 0) object.updateWorldMatrix(true, false);
    if (reuse(camera, demo === 0 && lift === 1, detail)) {
      mats.mirrorOn.value = 1;
      return;
    }
    for (let i = 0; i < setSubject.length; i++) setSubject[i](i === demo);
    if (demo === 0) center.copy(cloth.center).applyMatrix4(object.matrixWorld);
    else object.getWorldPosition(center);
    mirror.position.copy(camera.position);
    mirror.position.y = 2 * DESK_Y - camera.position.y;
    mirror.lookAt(center);
    mirror.fov = (2 * Math.atan(radius[demo] / mirror.position.distanceTo(center)) * 180) / Math.PI;
    mirror.updateProjectionMatrix();
    mirror.updateMatrixWorld();
    mats.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    view.environment = scene.environment;
    view.environmentIntensity = scene.environmentIntensity;
    view.environmentRotation.copy(scene.environmentRotation);
    lights.forEach((light, i) => {
      light.position.copy(sources[i].position);
      if (light.target) light.target.position.copy(sources[i].target.position);
      light.intensity = sources[i].intensity;
      light.color.copy(sources[i].color);
    });
    draw(renderer, view, mirror, rt, hero.prismUniforms.uMirror);
    mats.mirrorOn.value = 1;
  }
  return { render, view };
}
