import * as THREE from 'three';

// The movable inspection camera never owns the light-space geometry.
// It can clip away entire boughs that still shade other parts of the tree.
const focus = new THREE.Vector3(-1.32, 0.63, -0.78);
// The master is taller than it is wide. Matching the projection aspect
// preserves square texels and avoids allocating empty strips on the sides.
const aspect = 0.75;

function makeProjector(camera, height) {
  const width = height * aspect;
  const depth = new THREE.DepthTexture(width, height, THREE.UnsignedShortType);
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  depth.compareFunction = THREE.LessEqualCompare;
  // The red channel holds linear blocker distance for contact hardening.
  // Hardware comparison on the depth channel filters the needle silhouette.
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RedFormat,
    depthTexture: depth,
    generateMipmaps: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const matrix = new THREE.Matrix4();
  function capture(renderer, casters, position) {
    camera.position.copy(position);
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
      renderer.setClearColor(0xffffff, 1);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(casters, camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.setClearColor(color, alpha);
    }
    return depth;
  }
  return { matrix, target, capture };
}

function casterMaterial(plant) {
  return new THREE.ShaderMaterial({
    vertexColors: !!plant,
    side: THREE.DoubleSide,
    vertexShader: `
      ${plant}
      varying float blocker;
      void main(){
        vec3 p = position;
        #ifdef USE_INSTANCING
          vec3 n = normal;
          float ao, wax;
          plant(p,n,ao,wax);
          vec4 view = modelViewMatrix * instanceMatrix * vec4(p,1.);
        #else
          vec4 view = modelViewMatrix * vec4(p,1.);
        #endif
        blocker = -view.z / 1.8;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying float blocker;
      void main(){ gl_FragColor = vec4(blocker,0.,0.,1.); }`,
  });
}

function captureScene(group, sources, shaders) {
  const rigid = casterMaterial('');
  const leaves = casterMaterial(shaders.leaves);
  const ground = casterMaterial(shaders.ground);
  const scene = new THREE.Scene();
  scene.name = 'Domoto shadow casters';
  for (const m of group.children) {
    if (m.isMesh && !m.isInstancedMesh) scene.add(new THREE.Mesh(m.geometry, rigid));
  }
  for (const m of sources) {
    m.material = m.geometry.attributes.aBlade ? leaves : ground;
    m.frustumCulled = false;
    scene.add(m);
  }
  return scene;
}

// One bilinearly filtered depth comparison per light on a leaf. The much
// smaller rigid surfaces can afford a variable disk and a blocker lookup.
export const treeProjectors = /* glsl */ `
  uniform highp sampler2DShadow uTreeSunDepth, uTreeLampDepth;
  uniform mat4 uTreeSunMatrix, uTreeLampMatrix;
  uniform vec3 uTreeLampPosition;
  uniform vec2 uTreeMapWeight;
`;

const filtering = /* glsl */ `
  uniform sampler2D uTreeSunBlocker, uTreeLampBlocker;
  uniform vec3 uGroveSun;
  float treeFilter(highp sampler2DShadow mapDepth, sampler2D blockers, vec4 clip, bool sun) {
    vec3 coord = clip.xyz / clip.w * .5 + .5;
    if (any(greaterThan(abs(coord-.5),vec3(.50)))) return 1.;
    float distanceToEye = sun ? .48+coord.z*1.04 : clip.w;
    float separation = max(0., distanceToEye-texture(blockers,coord.xy).r*1.8-.0035);
    float radius = sun ? .00038+.0054*separation : .00042+.037*separation;
    float w = min(radius, sun ? .0028 : .0056);
    coord.z -= sun ? .00021 : .00013;
    vec2 extent = vec2(w/.75, w);
    vec2 a = vec2(.86,.33)*extent;
    vec2 b = vec2(-.33,.86)*extent;
    float light = texture(mapDepth,coord)*.28;
    light += .18*(texture(mapDepth,coord + vec3(a,0.)) + texture(mapDepth,coord - vec3(a,0.)));
    light += .18*(texture(mapDepth,coord + vec3(b,0.)) + texture(mapDepth,coord - vec3(b,0.)));
    return light;
  }
`;

// Modulate only the emitter seen by the corresponding light-space map.
// Existing room shadows, reflected sky, hall light and ring stay separate.
const illuminate = THREE.ShaderChunk.lights_fragment_begin
  .replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `
    getDirectionalLightInfo( directionalLight, directLight );
    if (uTreeMapWeight.x>0. && dot(directLight.direction,mat3(viewMatrix)*uGroveSun)>.99998) {
      float visibility = treeFilter(uTreeSunDepth,uTreeSunBlocker,
        uTreeSunMatrix * vec4(treePosition + treeNormal * sign(dot(normal,directLight.direction)) * .00055,1.),true);
      directLight.color *= mix(1.,visibility,.94*uTreeMapWeight.x);
    }`
  )
  .replace(
    'getSpotLightInfo( spotLight, geometryPosition, directLight );',
    `
    getSpotLightInfo( spotLight, geometryPosition, directLight );
    if (uTreeMapWeight.y>0. && directLight.visible &&
        distance(spotLight.position,(viewMatrix * vec4(uTreeLampPosition,1.)).xyz)<.001) {
      float visibility = treeFilter(uTreeLampDepth,uTreeLampBlocker,
        uTreeLampMatrix * vec4(treePosition + treeNormal * sign(dot(normal,directLight.direction)) * .00082,1.),false);
      directLight.color *= mix(1.,visibility,.91*uTreeMapWeight.y);
    }`
  );

function skyOcclusion(shader) {
  shader.vertexShader =
    'attribute float aTreeAmbient; varying float vTreeAmbient;\n' +
    shader.vertexShader.replace(
      '#include <color_vertex>',
      '#include <color_vertex>\n vTreeAmbient = .16 + .84*aTreeAmbient;'
    );
  shader.fragmentShader =
    'varying float vTreeAmbient;\n' +
    shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
       reflectedLight.indirectDiffuse *= vTreeAmbient;
       #if defined(USE_ENVMAP) && defined(STANDARD)
         reflectedLight.indirectSpecular *= computeSpecularOcclusion(
           saturate(dot(geometryNormal,geometryViewDir)),vTreeAmbient,material.roughness);
       #endif`
    );
}

function receiver(material, uniforms, sky) {
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (sky) skyOcclusion(shader);
    shader.fragmentShader =
      treeProjectors +
      filtering +
      shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        `
      vec3 treePosition = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 treeNormal = normal * mat3(viewMatrix);
      ${illuminate}
    `
      );
  };
  material.customProgramCacheKey = () => key + (sky ? '-domoto-sky-projectors' : '-domoto-projectors');
  material.needsUpdate = true;
}

function bindReceivers(group, stand, uniforms) {
  const materials = new Set();
  for (const m of group.children) if (m.isMesh && !m.isInstancedMesh) materials.add(m.material);
  if (stand) receiver(stand.children[0].material, uniforms, false);
  materials.forEach((mat) => receiver(mat, uniforms, true));
}

export function createTreeShadowPass(group, sources, shaders, context) {
  const { scene, renderer, uniforms, mobile, lamp } = context;
  const casters = captureScene(group, sources, shaders);
  const a = 0.43 * aspect;
  const sunMap = makeProjector(
    new THREE.OrthographicCamera(-a, a, 0.405, -0.455, 0.48, 1.52),
    mobile ? 1024 : 2048
  );
  const lampMap = makeProjector(new THREE.PerspectiveCamera(56, aspect, 0.25, 1.65), mobile ? 768 : 1024);
  const previous = new THREE.Vector3(),
    position = new THREE.Vector3();
  Object.assign(uniforms, {
    uTreeSunMatrix: { value: sunMap.matrix },
    uTreeSunDepth: { value: null },
    uTreeSunBlocker: { value: null },
    uTreeLampMatrix: { value: lampMap.matrix },
    uTreeLampDepth: { value: null },
    uTreeLampBlocker: { value: null },
    uTreeMapWeight: { value: new THREE.Vector2() },
  });
  let lampReady = false,
    attached = false;

  // A suspended mobile tab can lose the depth attachments even if the
  // camera never moved. The stand may be visible before the tree returns.
  renderer.domElement?.addEventListener('webglcontextrestored', () => {
    previous.set(0, 0, 0);
    lampReady = false;
  });

  // Stagger the two uploads across the approach. Keep the entire unculled
  // tree attached to this private scene while the main view compacts.
  return (coverage, visible) => {
    const weight = uniforms.uTreeMapWeight.value;
    weight.set(0, 0);
    if (!visible && !(attached && previous.lengthSq() === 0)) return;
    const W = uniforms.uGroveSun.value;
    if (previous.distanceToSquared(W) > 2.25e-6) {
      uniforms.uTreeSunDepth.value = sunMap.capture(renderer, casters, position.copy(focus).add(W));
      uniforms.uTreeSunBlocker.value = sunMap.target.texture;
      previous.copy(W);
      if (!lampReady) {
        // A sampler2DShadow cannot use the default RGBA placeholder,
        // even if its weight is zero. Prime both slots with valid depth.
        uniforms.uTreeLampDepth.value = uniforms.uTreeSunDepth.value;
        uniforms.uTreeLampBlocker.value = sunMap.target.texture;
      }
      if (!attached) {
        bindReceivers(group, scene.getObjectByName('Redwood display stand'), uniforms);
        attached = true;
      }
    } else if (lamp && !lampReady) {
      uniforms.uTreeLampDepth.value = lampMap.capture(renderer, casters, lamp.position);
      uniforms.uTreeLampBlocker.value = lampMap.target.texture;
      lampReady = true;
    }
    if (visible) weight.set(coverage, lampReady ? coverage : 0);
  };
}
