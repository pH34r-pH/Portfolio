// The exported moss bed gives the position and growth plane of each
// rosette. Close leaves gain a raised midrib and a whorl of younger growth.
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

// The compact-geometry selector uses the instance scale as the blade
// length. Encode spread in the tuft itself to keep that estimate stable.
const spread = 1.57;

// Older skirt leaves arch over the soil. Newer shoots stay clasped near
// the centre. Spend the extra stations on hooked ends that break silhouette.
const skirt = [.16,.35,.57,.78,.92];
const middle = [.18,.42,.68,.89];
const bud = [.24,.54,.83];

function phyllid(g, i, noise) {
  const age = i / 13;
  const a = i * 2.399963 + .61 * noise();
  const c = Math.cos(a), s = Math.sin(a);
  const reach = (.93 - .74 * age) * (.76 + .43 * noise());
  const height = .35 + .74 * age + .26 * noise();
  const arch = .85 - .69 * age + .36 * noise();
  const width = (.134 - .075 * age) * (.77 + .42 * noise());
  const hook = .49 * (noise() - .5);
  const roll = 1.86 * (noise() - .5);
  const tone = .39 + .22 * age + .39 * noise();
  const sweep = i < 4 ? skirt : i < 10 ? middle : bud;
  const curl = .29 * noise() * (1.-age);

  function vertex(t, side) {
    const span = t === 0 || t === 1 ? 0 : Math.sin(Math.PI * t ** .82) ** .72 * (1.1 - .38*t);
    const w = width * span * (1.+side*.13*Math.sin(13.*t+a));
    const bend = t*t*(1.-t);
    const u = reach * (.14 + .86 * t) * t + curl * bend;
    const y = height * t + arch * t * (1 - t) + curl * bend;
    const du = (reach * (.14 + 1.72 * t) + curl * t * (2.-3.*t)) * spread;
    const dy = height + arch * (1 - 2 * t) + curl * t * (2.-3.*t);
    const angle = roll * (t-.27) + .23*Math.sin(6.2*t+a);
    const ridge = w * spread * ((side === 0 ? .31 : 0) + side * Math.sin(angle)) / Math.hypot(du,dy);
    const long = u - ridge * dy / spread;
    const across = hook * (t*t-.66*bend) + side * w * Math.cos(angle);
    const id = g.xyz.length / 3;
    g.xyz.push(spread * (long * c - across * s), y + ridge * du, spread * (long * s + across * c));
    g.leaf.push(side * span, span);
    // Blue distinguishes the age of this blade from its longitudinal
    // coordinate. Zero is reserved for the original distant batches.
    g.color.push(t, tone, (i+1) / 14);
    return id;
  }
  const base = vertex(0, 0), tip = vertex(1, 0);
  let prev;
  for (const t of sweep) {
    const row = [-1, 0, 1].map(side => vertex(t, side));
    for (let j = 0; j < 2; j++) {
      if (!prev) g.faces.push(base, row[j + 1], row[j]);
      else g.faces.push(prev[j], prev[j + 1], row[j], row[j], prev[j + 1], row[j + 1]);
    }
    prev = row;
  }
  g.faces.push(prev[0], prev[1], tip, prev[1], prev[2], tip);
}

// Only the inspection batch uses this topology. The shadow maps and
// offline visibility bake retain the much smaller ordinary crown.
export function mossInspectionGeometry() {
  const g = { xyz: [], color: [], leaf: [], faces: [] };
  let state = 46913;
  const noise = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 14; i++) phyllid(g, i, noise);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.xyz, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.color, 3));
  geo.setAttribute('aPhyllid', new THREE.Float32BufferAttribute(g.leaf, 2));
  geo.setIndex(g.faces);
  geo.computeVertexNormals();
  return geo;
}

function createMossTuftGeometry() {
  const positions = [];
  const colors = [];
  const indices = [],
    folded = [];

  function pushV(x, y, z, r, g, b) {
    const idx = positions.length / 3;
    positions.push(x * spread, y, z * spread);
    colors.push(r, g, b);
    return idx;
  }

  let seed = 77139;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Alternate squat, spreading skirts with fine inward-curled shoots.
  // In both models each blade turns away from its shoulder. The solid
  // model splits its faces around a central ridge and adds three buds.
  for (let i = 0; i < 6; i++) {
    const a = i * 2.399963 + 0.42 * (rand() - 0.5);
    const ca = Math.cos(a), sa = Math.sin(a);
    const outer = i < 4;
    const reach = outer ? 0.72 + 0.32 * rand() : 0.36 + 0.28 * rand();
    const h = outer ? 0.57 + 0.29 * rand() : 0.92 + 0.23 * rand();
    const width = (outer ? 0.25 : 0.17) * (0.85 + 0.28 * rand());
    const hook = (rand() - 0.5) * 0.44;
    const green = 0.44 + 0.52 * rand();
    function point(u, v, y, age, light = green) {
      return pushV(u * ca - v * sa, y * h, u * sa + v * ca, age, light, 0);
    }
    const base = point(0.02, 0, 0, 0.025);
    const left = point(0.43 * reach, width, 0.53, 0.43);
    const right = point(0.59 * reach, -width * 0.92, 0.68, 0.59);
    const shoulder = point(0.78 * reach, width * 0.72 + 0.25 * hook, 0.88, 0.83);
    const tip = point(reach, hook, 1, 1, green + 0.04);
    folded.push(base, left, right, left, shoulder, right, shoulder, tip, right);
    const rib = point(0.47 * reach, 0, 0.73, 0.65, 1);
    indices.push(base, left, rib, base, rib, right, left, shoulder, rib, rib, shoulder, right, shoulder, tip, right);
    if (i % 2 === 0) {
      const root = point(0, 0, 0.23, 0.22);
      const l = point(-0.12, -0.115, 0.85, 0.72);
      const r = point(-0.17, 0.095, 0.93, 0.77);
      const heart = point(-0.22 - 0.16 * rand(), hook, 1.28, 1, 0.91);
      indices.push(root, l, r, l, heart, r);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aPhyllid', new THREE.BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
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
  return makeTufts(data, material ?? createMossTuftMaterial(sharedUniforms), pause);
}

export async function makeTufts(data, mat, pause) {
  const STRIDE = 8; // px, py, pz, nx, ny, nz, scale, hue
  const count = Math.floor(data.length / STRIDE);
  if (count <= 0) return null;

  const geo = createMossTuftGeometry();
  const hueArr = new Float32Array(count);
  const aoArr = new Float32Array(count);
  geo.setAttribute('aTuftHue', new THREE.InstancedBufferAttribute(hueArr, 1));
  geo.setAttribute('aTuftAO', new THREE.InstancedBufferAttribute(aoArr, 1));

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
    // Neighbours share pockets of moisture and growth. Keep finer
    // variation within each colony so no two rosettes turn as a unit.
    const x = pos.x, z = pos.z;
    const wave = Math.sin(51 * x + 4 * Math.cos(28 * z)) * Math.cos(83 * z - 22 * x);
    const fleck = Math.sin(187 * x - 106 * z) * Math.cos(71 * x + 224 * z);
    const dry = 0.5 + 0.34 * wave + 0.16 * fleck;
    const hue = Math.min(1, Math.max(0, 1.28 * dry + 0.45 * data[o + 7] - 0.38));
    const height = 1.25 - 0.51 * dry + 0.14 * fleck;
    const width = (1.42 - 0.16 * wave) / spread;
    const skew = 0.8 + 0.42 * ((i * 0.417) % 1);

    quat.setFromUnitVectors(up, norm);
    spinQ.setFromAxisAngle(up, (i * 2.399963) % (Math.PI * 2));
    quat.multiply(spinQ);
    scl.set(sc * width * skew, sc * height * (0.8 + 0.49 * ((i * 0.618) % 1)), sc * width / skew);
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
