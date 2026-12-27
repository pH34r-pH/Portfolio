import * as THREE from 'three';
import { DESK_Y, DESK_Z } from './deskBuilder.js';
import { MAGNETIC_VERTEX } from './magneticSurface.js';
import { createDesktopTransmission, linkCaster } from './desktopTransmission.js';
import { installDeskReceivers } from './deskVisibility.js';

// Three tiles in a single texture. Each projects exactly the worktop plus
// a guard band. A millimetre on the desk always covers the same texels,
// even at grazing solar angles or on the far side of the lamp.
const halfWidth = 0.84,
  halfDepth = 0.48;
const center = new THREE.Vector3(0, DESK_Y, DESK_Z);
export function aimAtDesk(camera, source) {
  if (camera.isOrthographicCamera) {
    camera.position.copy(center).addScaledVector(source, 3);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    // Shear into the plane along the light direction. Keep the view
    // rotation for incidence-dependent shaders such as the cut crystal.
    const dx = source.x / source.y,
      dz = source.z / source.y;
    camera.projectionMatrix.set(
      1,
      -dx,
      0,
      dx * DESK_Y,
      0,
      dz,
      -1,
      DESK_Z - dz * DESK_Y,
      0,
      -1,
      0,
      DESK_Y,
      0,
      0,
      0,
      1
    );
    const e = camera.projectionMatrix.elements;
    for (let i = 0; i < 16; i += 4) {
      e[i] /= halfWidth;
      e[i + 1] /= halfDepth;
    }
    camera.projectionMatrix.multiply(camera.matrixWorld);
  } else {
    const h = source.y - DESK_Y;
    camera.position.copy(source);
    camera.rotation.set(-Math.PI / 2, 0, 0);
    camera.updateMatrixWorld();
    const s = 0.012 / h;
    camera.projectionMatrix.makePerspective(
      (-halfWidth - source.x) * s,
      (halfWidth - source.x) * s,
      (source.z - DESK_Z + halfDepth) * s,
      (source.z - DESK_Z - halfDepth) * s,
      0.012,
      h + 0.001
    );
  }
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

// The room pass handles hard daylight. Reuse local geometry to integrate
// the larger desk lamp and ring over actual blocker distances on both tiers.
const solid = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `
    varying vec3 vWorldPos;
    void main() {
      vec4 local = vec4(position,1.);
      #ifdef USE_INSTANCING
        local = instanceMatrix * local;
      #endif
      vWorldPos = (modelMatrix * local).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos,1.);
    }`,
  fragmentShader: `
    varying vec3 vWorldPos;
    void main(){
      if (vWorldPos.y <= ${DESK_Y}) discard;
      gl_FragColor = vec4(0.,0.,0.,1.-clamp((vWorldPos.y-${DESK_Y})/.8,0.,1.));
    }`,
});

function opaqueCasters(scene, desk, hero) {
  const syncs = [];
  const magnetic = new THREE.ShaderMaterial({
    uniforms: hero.ferroUniforms,
    glslVersion: THREE.GLSL3,
    vertexShader: MAGNETIC_VERTEX,
    fragmentShader: solid.fragmentShader.replace('varying', 'out vec4 c; in').replace('gl_FragColor', 'c'),
  });
  function add(source) {
    if (!source.isMesh || !source.castShadow) return;
    const proxy = source.isInstancedMesh
      ? new THREE.InstancedMesh(source.geometry, solid, 0)
      : new THREE.Mesh(source.geometry, source === hero.ferroMesh ? magnetic : solid);
    proxy.layers.set(1);
    const sync = linkCaster(scene, source, proxy);
    if (source.isInstancedMesh) {
      // The display feet, notebook rings and falling ash share their live
      // transforms with the depth pass. No second upload or stale bounds.
      proxy.frustumCulled = false;
      syncs.push(() => {
        sync();
        proxy.instanceMatrix = source.instanceMatrix;
        proxy.count = source.count;
      });
    } else syncs.push(sync);
  }
  for (const item of desk.group.children) {
    if (item !== desk.deskGroup && item !== desk.zabuton) item.traverse(add);
  }
  hero.incense.group.traverse(add);
  add(hero.ferroMesh);
  return () => {
    for (const sync of syncs) sync();
  };
}

function targetFor(width) {
  const height = width / 2;
  const target = new THREE.WebGLRenderTarget(width, height * 3, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: true,
  });
  target.texture.name = 'Worktop | sun, lamp, ring';
  target.scissorTest = true;
  return target;
}

// Preserve the compositor's target, mip level and clear colour. Retain
// unchanged tiles and rebuild the mip chain only after the last dirty one.
function paint(renderer, scene, target, dirty) {
  const original = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(),
    mip = renderer.getActiveMipmapLevel();
  const color = renderer.getClearColor(scene.userData.clear),
    alpha = renderer.getClearAlpha();
  const height = target.height / 3;
  try {
    renderer.setClearColor(0xffffff, 1);
    for (const tile of dirty) {
      target.viewport.set(0, tile.index * height, target.width, height);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target);
      target.texture.generateMipmaps = tile === dirty.at(-1);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene, tile.camera);
    }
  } finally {
    target.texture.generateMipmaps = true;
    renderer.setRenderTarget(original, face, mip);
    renderer.setClearColor(color, alpha);
  }
}

function createTile(index, opaque) {
  const camera = index ? new THREE.PerspectiveCamera() : new THREE.OrthographicCamera();
  if (opaque) camera.layers.enable(1);
  const matrix = new THREE.Matrix4();
  const previous = new THREE.Vector3();
  let lastPose;
  return {
    camera,
    index,
    matrix,
    invalidate() {
      lastPose = undefined;
    },
    changed(source, pose) {
      if (pose !== null && pose === lastPose && previous.distanceToSquared(source) < 4e-7) return false;
      previous.copy(source);
      lastPose = pose;
      aimAtDesk(camera, source);
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      return true;
    },
  };
}

function filterKey(cloth, active, pose, parked) {
  if (pose === null || (!parked && active !== 0)) return null;
  if (parked) return 'parked/' + pose;
  const { position, moistureFold } = cloth.mesh.geometry.attributes;
  return [pose, position.version, moistureFold.version, cloth.mesh.material.color.getHex()].join('/');
}

export function createDeskProjector(renderer, desk, hero, cloth, lamp, ring, mobile) {
  const scene = new THREE.Scene();
  scene.name = 'Worktop light filters';
  scene.userData.clear = new THREE.Color();
  const updateSolid = opaqueCasters(scene, desk, hero);
  const updateFilter = createDesktopTransmission(scene, hero, cloth);
  // A binary cloth depth would erase its coloured transmission before
  // the receiver has a chance to evaluate overlapping folds.
  cloth.mesh.castShadow = false;
  const target = targetFor(mobile ? 640 : 1024);
  const tiles = [createTile(0, false), createTile(1, true), createTile(2, true)];
  const power = new THREE.Vector3();
  const uniforms = {
    worktopAtlas: { value: target.texture },
    worktopMatrix: { value: tiles.map((tile) => tile.matrix) },
    worktopPower: { value: power },
    worktopLamp: { value: lamp.position },
    worktopRing: { value: ring.position },
    worktopSun: { value: new THREE.Vector3() },
  };
  installDeskReceivers(uniforms, desk, cloth, hero);
  renderer.domElement.addEventListener('webglcontextrestored', () => tiles.forEach((t) => t.invalidate()));
  const dirty = [];
  const source = [uniforms.worktopSun.value, lamp.position, ring.position];
  function project(sun, active, pose, parked, visible = true) {
    if (!visible) return;
    source[0].copy(sun);
    const filter = !parked && active !== 1;
    power.set(+filter, 1, +(ring.intensity > 0.002 && ring.position.y > DESK_Y + 0.035));
    const key = filterKey(cloth, active, pose, parked);
    dirty.length = 0;
    for (const tile of tiles) {
      if (power.getComponent(tile.index) && tile.changed(source[tile.index], key)) dirty.push(tile);
    }
    if (!dirty.length) return;
    updateFilter();
    if (dirty.some((tile) => tile.camera.layers.isEnabled(1))) updateSolid();
    paint(renderer, scene, target, dirty);
  }
  project.uniforms = uniforms;
  project.view = scene;
  return project;
}
