import * as THREE from 'three';
import { interimRedwood } from './domotoProxy.js';
import { treeMaps } from './treeProjection.js';

const origin = new THREE.Vector3(-1.32, 0, -0.78);

// A porous spray for each measured pad of shoot sockets. Shared geometry
// keeps all the gaps between sprays, even before the detailed tree streams.
function leafFans() {
  const positions = [];
  for (let i = 0; i < 36; i++) {
    const heading = 2.39996 * i;
    // Densest in the core. Only outer blade tips reach the pad boundary.
    const r = 0.885 * Math.sqrt((i + 0.5) / 36);
    const start = new THREE.Vector3(
      r * Math.cos(heading),
      0.74 * Math.sin(i * 19.47) * Math.sqrt(1 - r * r),
      r * Math.sin(heading)
    );
    const forward = new THREE.Vector3(Math.cos(heading), 0.64 * Math.sin(i * 63.21), Math.sin(heading));
    const across = new THREE.Vector3(-forward.z, Math.cos(4.86 * i), forward.x);
    for (let j = 0; j < 10; j++) {
      const base = start.clone().addScaledVector(forward, 0.049 * j - 0.32);
      const tip = base
        .clone()
        .addScaledVector(forward, 0.19)
        .addScaledVector(across, j % 2 ? 0.25 : -0.25);
      tip.y += 0.13 + 0.18 * Math.cos(3.72 * i + 4.87 * j);
      positions.push(...base.toArray(), ...tip.toArray(), ...base.addScaledVector(forward, 0.115).toArray());
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry.scale(0.96, 0.96, 0.96);
}

function blocker(leaf) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `
      varying float range;
      void main() {
        vec4 local = vec4(position, 1.);
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
        #endif
        vec4 eye = modelViewMatrix * local;
        range = -eye.z / 1.8;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying float range;
      void main() { gl_FragColor = vec4(range, 1., ${leaf ? '1.' : '0.'}, 1.); }`,
  });
}

function shadowTree() {
  const scene = new THREE.Scene();
  const tree = interimRedwood(origin);
  const rigid = blocker(false);
  for (const mesh of tree.children) {
    if (mesh.isInstancedMesh && mesh.instanceColor) {
      mesh.geometry = leafFans();
      mesh.material = blocker(true);
    } else mesh.material = rigid;
  }
  scene.add(tree);
  return scene;
}

// Red stores coverage-weighted blocker range, green the coverage itself
// and blue the fraction occupied by living foliage. A mip footprint grows
// with the source's apparent diameter and the distance behind the blocker.
// Only XY bounds the projection. The wall can lie well past the caster map.
const optics = /* glsl */ `
  uniform sampler2D uBoughSun, uBoughLamp;
  uniform mat4 uBoughSunVP, uBoughLampVP;
  uniform vec3 uBoughDirection, uBoughBulb;
  uniform vec2 uBoughDetail;
  vec3 throughBoughs(sampler2D atlas, vec4 clip, bool solar, float detail) {
    if (clip.w <= 0. || detail >= 1.) return vec3(1.);
    vec2 uv = clip.xy / clip.w * .5 + .5;
    if (any(greaterThan(abs(uv-.5), vec2(.5)))) return vec3(1.);
    float receiver = solar ? 1.+.52*clip.z : clip.w;
    vec2 sampleArea = textureLod(atlas, uv, solar ? 2. : 4.).rg;
    float blocker = sampleArea.g > .001 ? 1.8*sampleArea.r/sampleArea.g : (solar ? 1. : .82);
    float gap = max(0., receiver - blocker);
    float footprint = solar ? .0093*gap/.86 : .105*gap/max(.01, 1.063*receiver*blocker);
    float lod = log2(max(1., footprint * float(textureSize(atlas,0).y)));
    vec3 mask = textureLod(atlas, uv, lod).rgb;
    float separation = receiver - 1.8*mask.r/max(.001, mask.g);
    float hit = smoothstep(.001, .009, separation);
    vec3 shade = (solar ? .94 : .91)*vec3(mask.g) - vec3(.045, .13, .026)*mask.b;
    vec3 transmission = 1. - hit*shade;
    return detail <= 0. ? transmission : pow(transmission, vec3(1.-detail));
  }
`;

function applyProjection(material, uniforms, detail) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uBoughDetail: detail });
    shader.fragmentShader =
      optics +
      shader.fragmentShader
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin)
        .replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          `$&
        if (dot(directLight.direction,mat3(viewMatrix)*uBoughDirection) > .99998) {
          vec3 p = cameraPosition + geometryPosition * mat3(viewMatrix);
          directLight.color *= throughBoughs(uBoughSun, uBoughSunVP*vec4(p,1.), true, uBoughDetail.x);
        }`
        )
        .replace(
          'getSpotLightInfo( spotLight, geometryPosition, directLight );',
          `$&
        if (directLight.visible && distance(spotLight.position,(viewMatrix*vec4(uBoughBulb,1.)).xyz)<.001) {
          vec3 p = cameraPosition + geometryPosition * mat3(viewMatrix);
          directLight.color *= throughBoughs(uBoughLamp, uBoughLampVP*vec4(p,1.), false, uBoughDetail.y);
        }`
        );
  };
  material.customProgramCacheKey = () => key + '-domoto-room';
  material.needsUpdate = true;
}

function bindRoom(room, uniforms, detail) {
  const stand = room.getObjectByName('Redwood display stand');
  const lamp = room.getObjectByName('Counterbalanced architect lamp');
  const top = stand?.children[0]?.material;
  const materials = new Set();
  const distant = { value: new THREE.Vector2() };
  function add({ material }) {
    if (material?.isMeshStandardMaterial && !material.transparent) materials.add(material);
  }
  stand?.traverse(add);
  lamp?.traverse(add);
  for (const child of room.children) {
    if (child.isMesh && child.receiveShadow && child.position.x <= 0) add(child);
  }
  for (const mat of materials) applyProjection(mat, uniforms, mat === top ? detail : distant);
}

export function createTreeRoomShadow(scene, renderer, sun, lamp, mobile, uniforms) {
  const room = scene.getObjectByName('executive-office-10x10');
  if (!room || !renderer || !sun || !lamp) return () => {};
  const { sunMap, lampMap } = treeMaps(mobile, true);
  const direction = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const bulb = new THREE.Vector3();
  const casters = shadowTree();
  uniforms.uTreeMapWeight = { value: new THREE.Vector2() };
  bindRoom(
    room,
    {
      uBoughSun: { value: sunMap.target.texture },
      uBoughSunVP: { value: sunMap.matrix },
      uBoughLamp: { value: lampMap.target.texture },
      uBoughLampVP: { value: lampMap.matrix },
      uBoughDirection: { value: previous },
      uBoughBulb: { value: bulb },
    },
    uniforms.uTreeMapWeight
  );
  renderer.domElement?.addEventListener('webglcontextrestored', () => {
    previous.set(0, 0, 0);
    bulb.set(0, 0, 0);
  });
  return () => {
    direction.subVectors(sun.position, sun.target.position).normalize();
    if (previous.distanceToSquared(direction) > 2.25e-6) {
      sunMap.capture(renderer, casters, direction);
      previous.copy(direction);
    }
    if (!bulb.equals(lamp.position)) {
      lampMap.capture(renderer, casters, lamp.position);
      bulb.copy(lamp.position);
    }
  };
}
