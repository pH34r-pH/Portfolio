// The exported moss bed gives the position and growth plane of each
// rosette. Close leaves gain a raised midrib and a whorl of younger growth.
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

function createMossTuftGeometry() {
  const positions = [];
  const colors = [];
  const indices = [],
    folded = [];

  function pushV(x, y, z, r, g, b) {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(r, g, b);
    return idx;
  }

  let seed = 77139;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Outer leaves form a padded cushion and overlap the humus underneath.
  const fronds = 6;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const px = -sa,
      pz = ca;
    const h = 0.72 + rand() * 0.52;
    const lean = 0.42 + rand() * 0.48;
    const w = 0.24 + rand() * 0.14;
    const gv = 0.55 + rand() * 0.45;

    // 3-tri curved tapered tiny moss blade (base-left, base-right, mid-left, mid-right, sharp tip)
    const bL = pushV(px * w * 0.45, 0.0, pz * w * 0.45, 0.06, gv, 0.0);
    const bR = pushV(-px * w * 0.45, 0.0, -pz * w * 0.45, 0.06, gv, 0.0);
    const mX = ca * lean * 0.48,
      mY = h * 0.58,
      mZ = sa * lean * 0.48;
    const mL = pushV(mX + px * w * 0.52, mY, mZ + pz * w * 0.52, 0.58, gv, 0.0);
    const mR = pushV(mX - px * w * 0.52, mY, mZ - pz * w * 0.52, 0.58, gv, 0.0);
    const tip = pushV(ca * lean, h, sa * lean, 1.0, gv, 0.0);

    folded.push(bL, bR, mR, bL, mR, mL, mL, mR, tip);
    const rib = pushV(mX - 0.078 * ca, mY + 0.025, mZ - 0.078 * sa, 0.62, 1, 0);
    indices.push(bL, bR, rib, bL, rib, mL, bR, mR, rib, mL, rib, tip, rib, mR, tip);
    if (i % 2 === 0) {
      const root = pushV(0, 0.3, 0, 0.24, gv, 0);
      const left = pushV(px * w * 0.39, h * 0.76, pz * w * 0.39, 0.67, gv, 0);
      const right = pushV(-px * w * 0.39, h * 0.76, -pz * w * 0.39, 0.67, gv, 0);
      const heart = pushV(-ca * 0.22, h + 0.07, -sa * 0.22, 1, gv, 0);
      indices.push(root, right, left, left, right, heart);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.userData.folded = new Uint16Array(folded);
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMossTuftMaterial(sharedUniforms) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.88,
    sheenColor: new THREE.Color('#3b5a22'),
    envMapIntensity: 0.14,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCyclesDay = sharedUniforms.uCyclesDay;
    shader.uniforms.uCyclesTwilight = sharedUniforms.uCyclesTwilight;
    shader.uniforms.uCyclesLightning = sharedUniforms.uCyclesLightning;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aTuftHue;
        attribute float aTuftAO;
        varying float vTuftHue;
        varying float vTuftAO;
        varying vec3 vTuftMeta;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTuftHue = aTuftHue;
        vTuftAO = aTuftAO;
        vTuftMeta = color;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCyclesDay;
        uniform float uCyclesTwilight;
        uniform float uCyclesLightning;
        varying float vTuftHue;
        varying float vTuftAO;
        varying vec3 vTuftMeta;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float hTip = vTuftMeta.r;
        vec3 soilBase = vec3(0.025, 0.032, 0.018);
        vec3 deepMoss = mix(vec3(0.048, 0.115, 0.028), vec3(0.072, 0.145, 0.032), vTuftHue);
        vec3 lushTip  = mix(vec3(0.145, 0.255, 0.048), vec3(0.245, 0.315, 0.068), vTuftHue);
        vec3 col = mix(soilBase, deepMoss, smoothstep(0.0, 0.55, hTip));
        col = mix(col, lushTip, smoothstep(0.50, 1.0, hTip));
        diffuseColor.rgb = col * mix(0.75, 1.15, vTuftMeta.g);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float ao = clamp(vTuftAO, 0.18, 1.0) * mix(0.45, 1.0, vTuftMeta.r);
        vec3 nightAmb = vec3(0.22, 0.18, 0.13);
        vec3 dayAmb   = vec3(0.76, 0.84, 0.92);
        vec3 amb = mix(nightAmb, dayAmb, uCyclesDay);
        vec3 twi = mix(vec3(1.0), vec3(1.24, 0.86, 0.62), uCyclesTwilight * 0.72);
        amb = amb * twi + vec3(0.25, 0.35, 0.55) * uCyclesLightning * 0.40;
        reflectedLight.indirectDiffuse = diffuseColor.rgb * amb * ao * 0.96;
        reflectedLight.indirectSpecular *= ao * 0.35;`
      );
  };
  mat.customProgramCacheKey = () => 'v11-kyoto-moss-3d-tufts';
  return mat;
}

/**
 * Loads `moss_tufts.bin` (8 floats per tuft: px, py, pz, nx, ny, nz, scale, hue)
 * and builds the single-draw-call GPU-instanced 3D velvety Kyoto cushion moss!
 */
export async function loadTrue3DKyotoMoss(sharedUniforms, material, pause) {
  const res = await fetch(V4_BASE + 'moss_tufts.bin');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading moss_tufts.bin`);
  }
  const buf = await res.arrayBuffer();
  const data = new Float32Array(buf);
  const STRIDE = 8; // px, py, pz, nx, ny, nz, scale, hue
  const count = Math.floor(data.length / STRIDE);
  if (count <= 0) return null;

  const geo = createMossTuftGeometry();
  const hueArr = new Float32Array(count);
  const aoArr = new Float32Array(count);
  geo.setAttribute('aTuftHue', new THREE.InstancedBufferAttribute(hueArr, 1));
  geo.setAttribute('aTuftAO', new THREE.InstancedBufferAttribute(aoArr, 1));

  const mat = material ?? createMossTuftMaterial(sharedUniforms);
  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.name = 'Bonsai_KyotoMoss3D_Instanced';
  inst.castShadow = false;
  inst.receiveShadow = true;
  inst.frustumCulled = false;

  const up = new THREE.Vector3(0, 1, 0);
  const norm = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const spinQ = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const m4 = new THREE.Matrix4();

  for (let i = 0; i < count; i++) {
    if (i > 0 && i % 2048 === 0) await pause?.();
    const o = i * STRIDE;
    pos.set(data[o], data[o + 1], data[o + 2]);
    norm.set(data[o + 3], data[o + 4], data[o + 5]).normalize();
    const sc = data[o + 6];
    const hue = data[o + 7];

    quat.setFromUnitVectors(up, norm);
    spinQ.setFromAxisAngle(up, (i * 2.399963) % (Math.PI * 2));
    quat.multiply(spinQ);
    scl.set(sc, sc * (0.85 + 0.35 * ((i * 0.618) % 1.0)), sc);
    m4.compose(pos, quat, scl);
    inst.setMatrixAt(i, m4);

    hueArr[i] = hue;
    // Slight natural occlusion under dominant bonsai trunks (near x=-1.39, z=-0.79)
    const dTrunk = Math.hypot(pos.x + 1.39, pos.z + 0.79);
    aoArr[i] = Math.min(1.0, 0.42 + dTrunk * 3.8);
  }
  inst.instanceMatrix.needsUpdate = true;
  geo.attributes.aTuftHue.needsUpdate = true;
  geo.attributes.aTuftAO.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}
