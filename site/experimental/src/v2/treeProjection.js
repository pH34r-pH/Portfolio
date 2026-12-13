import * as THREE from 'three';

// The movable inspection camera never owns the light-space geometry.
// It can clip away entire boughs that still shade other parts of the tree.
const focus = new THREE.Vector3(-1.32, 0.63, -0.78);
// The master is taller than it is wide. Matching the projection aspect
// preserves square texels and avoids allocating empty strips on the sides.
const aspect = 0.75;

function comparisonTexture(width, height) {
  const depth = new THREE.DepthTexture(width, height, THREE.UnsignedShortType);
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  depth.compareFunction = THREE.LessEqualCompare;
  // The red channel holds linear blocker distance for contact hardening.
  // Hardware comparison on the depth channel filters the needle silhouette.
  return {
    format: THREE.RedFormat,
    depthTexture: depth,
    generateMipmaps: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  };
}

function makeProjector(camera, height, coverage) {
  const width = height * aspect;
  const settings = coverage
    ? { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }
    : comparisonTexture(width, height);
  const target = new THREE.WebGLRenderTarget(width, height, settings);
  const matrix = new THREE.Matrix4();
  function capture(renderer, casters, source) {
    camera.position.copy(source);
    if (camera.isOrthographicCamera) camera.position.add(focus);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const previous = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel(),
      alpha = renderer.getClearAlpha();
    const color = renderer.getClearColor(new THREE.Color());
    try {
      renderer.setRenderTarget(target);
      renderer.setClearColor(coverage ? 0 : 0xffffff, 1);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(casters, camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.setClearColor(color, alpha);
    }
    return target.depthTexture ?? target.texture;
  }
  return { camera, matrix, target, capture };
}

// Both levels share the same light-space footprint, including through
// the inspection handoff. Only the sampling resolution and payload vary.
export function treeMaps(mobile, coverage = false) {
  const compact = mobile ? [512, 384] : [768, 512];
  const detailed = mobile ? [1024, 768] : [2048, 1024];
  const [sunHeight, lampHeight] = coverage ? compact : detailed;
  const a = 0.43 * aspect;
  const sun = new THREE.OrthographicCamera(-a, a, 0.405, -0.455, 0.48, 1.52);
  const lamp = new THREE.PerspectiveCamera(56, aspect, 0.25, 1.65);
  return {
    sunMap: makeProjector(sun, sunHeight, coverage),
    lampMap: makeProjector(lamp, lampHeight, coverage),
  };
}
