import * as THREE from 'three';

function createOverlay() {
  const texture = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(1, 1),
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const overlay = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: {
        color: { value: texture.texture },
        zBuffer: { value: texture.depthTexture },
        roomLimit: { value: 1 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      vertexShader: `
      varying vec2 screen;
      void main() { screen = uv; gl_Position = vec4(position.xy,0.,1.); }
    `,
      fragmentShader: `
      uniform sampler2D color, zBuffer;
      uniform float roomLimit;
      varying vec2 screen;
      void main() {
        vec4 c = texture2D(color,screen);
        // Depth was captured at pixel centres. The temporal camera shifts
        // the live backer by up to 3/8 px per axis. Cover that slope before
        // discarding, and cap the bias at silhouettes to keep live occluders.
        float z = min(roomLimit,texture2D(zBuffer,screen).r);
        float margin = min(.000024, .4*fwidth(z)) + .0000006;
        if (c.a < .0001) discard;
        gl_FragDepth = z - margin;
        gl_FragColor = c;
      }
    `,
    })
  );
  overlay.frustumCulled = false;
  overlay.visible = false;
  return { texture, overlay };
}

const SPLATS = 2,
  DEPTH = 3;
function createCapture(renderer, scene, spark, texture, overlay) {
  const depth = new THREE.MeshBasicMaterial({ colorWrite: false });
  const clearColor = new THREE.Color();
  return function capture(camera, w, h) {
    texture.setSize(w, h);
    const mask = camera.layers.mask,
      clear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate,
      target = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    const override = scene.overrideMaterial;
    try {
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = false;
      renderer.setRenderTarget(texture);
      renderer.setClearColor(0, 0);
      renderer.clear();
      camera.layers.set(DEPTH);
      scene.overrideMaterial = depth;
      renderer.render(scene, camera);
      scene.overrideMaterial = override;
      camera.layers.set(SPLATS);
      spark.autoUpdate = false;
      renderer.render(scene, camera);
      const { near, far } = camera;
      // The city begins behind the room, so the backdrop remains visible
      // through the window and the room still occludes passing aircraft.
      overlay.material.uniforms.roomLimit.value = (far * (1 - near / 5)) / (far - near);
    } finally {
      spark.autoUpdate = true;
      camera.layers.mask = mask;
      scene.overrideMaterial = override;
      renderer.setRenderTarget(target);
      renderer.setClearColor(clearColor, alpha);
      renderer.autoClear = clear;
      renderer.shadowMap.autoUpdate = shadows;
    }
  };
}

function markReceivers(architecture,desk,cabinet) {
  for (const root of [
    ...architecture,
    desk.deskGroup,
    desk.zabuton,
    ...cabinet.drawers.map((d) => d.group),
  ]) {
    root.traverse((m) => {
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.every(mat => mat.visible && !mat.alphaTest)) m.layers.enable(DEPTH);
    });
  }
}

// The meshes are registered before the first sort finishes. Don't cache
// the temporary backers while the worker is still preparing the fronts.
function panelsReady(spark, drawers) {
  const { display } = spark;
  if (spark.sorting || spark.sortDirty || !spark.activeSplats || display !== spark.current) return false;
  return drawers.every(({ skin }) =>
    skin?.numSplats && display.mapping.some(({ node }) => node === skin));
}

// Reuse only the premultiplied splat pass while the tripod, lighting and
// drawer fronts are stationary. The window, water, cloth and every other
// live object continue rendering with their own depth on every frame.
export function createDeskSplatCache(renderer, scene, room, desk, cabinet, architecture) {
  const { spark } = room;
  spark.layers.enable(SPLATS);
  markReceivers(architecture,desk,cabinet);
  const { texture, overlay } = createOverlay();
  overlay.renderOrder = spark.renderOrder;
  scene.add(overlay);
  const capture = createCapture(renderer, scene, spark, texture, overlay);
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  // Test the individual fronts, including travel. In portrait Inspect
  // the frustum can pass between drawers without touching either side.
  const faces = new THREE.Box3();
  const size = new THREE.Vector3(0.408, 0.166, 0.13);
  function inView(camera) {
    if (!room.isReady()) return true;
    if (room.group.children.some((m) => m.visible && m.numSplats)) return true;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    return cabinet.drawers.some(({ group }) => {
      faces.setFromCenterAndSize(group.position, size);
      return frustum.intersectsBox(faces);
    });
  }
  let lastKey = '',
    stable = 0;
  return function update(camera, rt, enabled) {
    if (!enabled) {
      stable = 0;
      overlay.visible = false;
      spark.visible = inView(camera);
      lastKey = '';
      return false;
    }
    const key = [
      rt.width,
      rt.height,
      camera.fov,
      ...cabinet.drawers.map((d) => d.group.position.z),
      ...room.group.children
        .filter((m) => m.visible && m.numSplats)
        .map((m) => [m.id, m.recolor.r, m.recolor.g, m.recolor.b, m.opacity].join('/')),
      cabinet.drawers[0].skin?.numSplats,
      cabinet.drawers[0].skin?.recolor.r,
      desk.woodTrimMat.map.version,
      desk.woodTrimMat.roughnessMap.version,
    ].join('|');
    const changed =
      key !== lastKey ||
      camera.position.distanceToSquared(position) > 1e-10 ||
      1 - Math.abs(rotation.dot(camera.quaternion)) > 1e-11;
    if (changed) {
      lastKey = key;
      stable = 0;
      overlay.visible = false;
      spark.visible = true;
      position.copy(camera.position);
      rotation.copy(camera.quaternion);
    } else if (!overlay.visible && ++stable >= 4 && panelsReady(spark, cabinet.drawers)) {
      capture(camera, rt.width, rt.height);
      spark.visible = false;
      overlay.visible = true;
    }
    return overlay.visible;
  };
}
