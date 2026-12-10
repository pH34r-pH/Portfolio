/**
 * V9 True 3D Solid-Needle Coast Redwood (Sequoia sempervirens) GPU-Instanced Foliage Engine.
 *
 * ZERO flat 2D alpha cards or billboards! Every single needle on the Domoto #139 Coast Redwood
 * bonsai forest is a genuine 3D solid keeled prism blade with physical thickness (~0.45mm),
 * raised dorsal midrib, sharp pointed apex, natural two-ranked feathery comb splay, waxy
 * cuticle clearcoat micro-specular, spectral chlorophyll backlit transmission (SSS), and
 * deep interior canopy ambient occlusion — rendered in ONE GPU InstancedMesh draw call!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

/**
 * Constructs ONE watertight true-3D Coast Redwood shoot sprig in local space:
 *  - Length 1.0 along +Z, arched gently upward (+Y) then drooping subtly at tip
 *  - Tapered 3D woody rachis stem
 *  - 26 individual 3D SOLID keeled prism needles (12 opposite two-ranked pairs + 2 apical tips)
 *  - Vertex colors encode:
 *      R = freshness (0.08 mature dark conifer base -> 0.96 bright spring-green growing tip)
 *      G = dorsal/ventral light-catching shading (0.58 underside keel -> 1.0 glossy upper midrib)
 *      B = woody stem mask (1.0 on central twig stem, 0.0 on evergreen needles)
 */
function createTrue3DRedwoodSprigGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];

  function pushVert(x, y, z, r, g, b) {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(r, g, b);
    return idx;
  }

  function pushTri(a, b, c) {
    indices.push(a, b, c);
  }

  // Spine arch curve along local +Z (t in 0..1)
  function spinePoint(t) {
    const z = t;
    const y = Math.sin(t * Math.PI) * 0.065 - t * t * 0.14;
    const x = Math.sin(t * Math.PI * 1.15) * 0.018;
    return [x, y, z];
  }

  // 1. 3D Tapered Woody Rachis Shoot (4-sided diamond prism tube, 6 spine segments)
  const stemSegs = 6;
  const stemRings = [];
  for (let i = 0; i <= stemSegs; i++) {
    const t = i / stemSegs;
    const [sx, sy, sz] = spinePoint(t * 0.94);
    const rad = 0.022 * (1.0 - t * 0.68);
    const r = 0.25 + t * 0.45; // Browner at base -> greenish young shoot toward tip
    const ring = [
      pushVert(sx, sy + rad, sz, r, 0.95, 1.0),
      pushVert(sx + rad, sy, sz, r, 0.78, 1.0),
      pushVert(sx, sy - rad, sz, r, 0.55, 1.0),
      pushVert(sx - rad, sy, sz, r, 0.78, 1.0),
    ];
    stemRings.push(ring);
  }
  for (let i = 0; i < stemSegs; i++) {
    const r0 = stemRings[i];
    const r1 = stemRings[i + 1];
    for (let s = 0; s < 4; s++) {
      const sn = (s + 1) % 4;
      pushTri(r0[s], r0[sn], r1[sn]);
      pushTri(r0[s], r1[sn], r1[s]);
    }
  }
  const stemTip = pushVert(...spinePoint(0.97), 0.80, 0.92, 1.0);
  const lastR = stemRings[stemRings.length - 1];
  for (let s = 0; s < 4; s++) {
    pushTri(lastR[s], lastR[(s + 1) % 4], stemTip);
  }

  // 2. Helper to append ONE genuine 3D SOLID keeled Coast Redwood needle (watertight 12-tri prism spear!)
  function addSolid3DNeedle(ox, oy, oz, dx, dy, dz, len, halfW, halfThick, freshness, rollRad) {
    // Orthonormal local frame for the needle: forward = d, right = side, up = thickness keel
    const dLen = Math.hypot(dx, dy, dz) || 1.0;
    const fx = dx / dLen, fy = dy / dLen, fz = dz / dLen;
    // Cross(up(0,1,0), fwd) -> right
    let rx = fz, ry = 0, rz = -fx;
    const rLen = Math.hypot(rx, ry, rz) || 1.0;
    rx /= rLen; rz /= rLen;
    // up = cross(fwd, right)
    let ux = fy * rz - fz * ry;
    let uy = fz * rx - fx * rz;
    let uz = fx * ry - fy * rx;
    // Apply natural slight roll twist around needle axis
    const cr = Math.cos(rollRad), sr = Math.sin(rollRad);
    const rx2 = rx * cr + ux * sr, ry2 = ry * cr + uy * sr, rz2 = rz * cr + uz * sr;
    const ux2 = -rx * sr + ux * cr, uy2 = -ry * sr + uy * cr, uz2 = -rz * sr + uz * cr;

    // 3 cross-sections along needle blade: base (0.0), broad mid-blade (0.48), sharp pointed apex (1.0)
    // Mid-blade bows slightly upward (+up) like a living turgid conifer needle!
    const bX = ox, bY = oy, bZ = oz;
    const mX = ox + fx * (len * 0.48) + ux2 * (len * 0.045);
    const mY = oy + fy * (len * 0.48) + uy2 * (len * 0.045);
    const mZ = oz + fz * (len * 0.48) + uz2 * (len * 0.045);
    const tX = ox + fx * len + ux2 * (len * 0.012);
    const tY = oy + fy * len + uy2 * (len * 0.012);
    const tZ = oz + fz * len + uz2 * (len * 0.012);

    const fBase = Math.max(0.05, freshness * 0.62);
    const fMid = Math.min(1.0, freshness * 0.90 + 0.06);
    const fTip = Math.min(1.0, freshness * 1.05 + 0.14);

    // Base narrow petiole ring (4 verts: top-keel, right-edge, bot-keel, left-edge)
    const bw = halfW * 0.42;
    const bt = halfThick * 0.85;
    const bTop = pushVert(bX + ux2 * bt, bY + uy2 * bt, bZ + uz2 * bt, fBase, 0.94, 0.0);
    const bRgt = pushVert(bX + rx2 * bw, bY + ry2 * bw, bZ + rz2 * bw, fBase, 0.78, 0.0);
    const bBot = pushVert(bX - ux2 * bt * 0.7, bY - uy2 * bt * 0.7, bZ - uz2 * bt * 0.7, fBase, 0.56, 0.0);
    const bLft = pushVert(bX - rx2 * bw, bY - ry2 * bw, bZ - rz2 * bw, fBase, 0.78, 0.0);

    // Mid broad keeled blade ring (4 verts — crisp physical 3D thickness!)
    const mTop = pushVert(mX + ux2 * halfThick, mY + uy2 * halfThick, mZ + uz2 * halfThick, fMid, 1.00, 0.0);
    const mRgt = pushVert(mX + rx2 * halfW, mY + ry2 * halfW, mZ + rz2 * halfW, fMid, 0.84, 0.0);
    const mBot = pushVert(mX - ux2 * halfThick * 0.75, mY - uy2 * halfThick * 0.75, mZ - uz2 * halfThick * 0.75, fMid, 0.58, 0.0);
    const mLft = pushVert(mX - rx2 * halfW, mY - ry2 * halfW, mZ - rz2 * halfW, fMid, 0.84, 0.0);

    // Sharp pointed apex tip
    const vTip = pushVert(tX, tY, tZ, fTip, 0.96, 0.0);

    // 4 quads (8 tris) base -> mid
    const bRing = [bTop, bRgt, bBot, bLft];
    const mRing = [mTop, mRgt, mBot, mLft];
    for (let s = 0; s < 4; s++) {
      const sn = (s + 1) % 4;
      pushTri(bRing[s], mRing[s], mRing[sn]);
      pushTri(bRing[s], mRing[sn], bRing[sn]);
    }
    // 4 tris mid -> pointed apex tip
    for (let s = 0; s < 4; s++) {
      const sn = (s + 1) % 4;
      pushTri(mRing[s], vTip, mRing[sn]);
    }
  }

  // Deterministic micro-variation for natural botanical irregularity
  let seed = 1391960;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // 12 opposite two-ranked pairs of flat pointed Coast Redwood needles (24 solid 3D blades!)
  const pairs = 12;
  for (let i = 0; i < pairs; i++) {
    const t = 0.07 + (i / (pairs - 1)) * 0.84;
    const [sx, sy, sz] = spinePoint(t);
    // Authentic Sequoia leaf-length envelope: shorter near shoot base & tip, lush in middle
    const env = Math.pow(Math.sin(Math.min(0.95, Math.max(0.08, t)) * Math.PI), 0.48);
    for (const side of [-1, 1]) {
      const jitter = (rand() - 0.5) * 0.14;
      // Forward angle sweeps tighter toward tip (62 deg at base -> 32 deg near apex!)
      const splayRad = side * (1.06 - t * 0.48 + jitter * 0.5);
      // Slight upward V-cup dihedral + tiny natural flutter
      const pitchY = 0.14 + (rand() - 0.5) * 0.24 - t * 0.10;
      const dx = Math.sin(splayRad);
      const dz = Math.cos(splayRad);
      const nLen = (0.24 + 0.26 * env) * (0.88 + rand() * 0.24);
      const nHalfW = (0.036 + 0.018 * env) * (0.90 + rand() * 0.20);
      const nHalfT = 0.0165 + 0.006 * env; // Real visible 3D thickness & dorsal keel!
      const fresh = Math.min(1.0, Math.max(0.0, t * 0.78 + 0.12 + (rand() - 0.5) * 0.14));
      const roll = side * (0.16 + (rand() - 0.5) * 0.28);
      addSolid3DNeedle(sx + side * 0.008, sy, sz, dx, pitchY, dz, nLen, nHalfW, nHalfT, fresh, roll);
    }
  }

  // 2 delicate terminal apical tip needles extending forward from the shoot tip
  const [tx, ty, tz] = spinePoint(0.94);
  addSolid3DNeedle(tx, ty, tz, -0.22, 0.08, 0.96, 0.22, 0.028, 0.013, 0.94, -0.12);
  addSolid3DNeedle(tx, ty, tz,  0.22, 0.10, 0.96, 0.21, 0.028, 0.013, 0.96,  0.12);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates the physically-based Coast Redwood botanical material for the true-3D instanced needles:
 *  - Per-instance canopy occlusion (`aSprigAO`) & botanical hue variation (`aSprigHue`)
 *  - Waxy conifer cuticle specular clearcoat sheen (catches crisp glints at close range!)
 *  - Spectral chlorophyll absorption & backlit translucent SSS glow from the Tokyo window & architect lamp!
 *  - Synchronized Day/Night Cycles GI irradiance scaling!
 */
function createTrue3DNeedleMaterial(sharedUniforms) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.36,
    sheen: 0.06,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color('#34581e'),
    envMapIntensity: 0.26,
    vertexColors: true,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCyclesDay = sharedUniforms.uCyclesDay;
    shader.uniforms.uCyclesTwilight = sharedUniforms.uCyclesTwilight;
    shader.uniforms.uCyclesLightning = sharedUniforms.uCyclesLightning;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSprigAO;
        attribute float aSprigHue;
        varying float vSprigAO;
        varying float vSprigHue;
        varying vec3 vNeedleWorldPos;
        varying vec3 vNeedleWorldNorm;
        varying vec3 vNeedleMeta;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSprigAO = aSprigAO;
        vSprigHue = aSprigHue;
        vNeedleMeta = color;
        vec4 instWPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vNeedleWorldPos = instWPos.xyz;
        vNeedleWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCyclesDay;
        uniform float uCyclesTwilight;
        uniform float uCyclesLightning;
        varying float vSprigAO;
        varying float vSprigHue;
        varying vec3 vNeedleWorldPos;
        varying vec3 vNeedleWorldNorm;
        varying vec3 vNeedleMeta;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Decode botanical vertex attributes -> true Pacific Coast Redwood (Sequoia sempervirens) spectral albedo!
        float freshness = vNeedleMeta.r;
        float keelShade = vNeedleMeta.g;
        float isWoodStem = vNeedleMeta.b;

        // Mature deep Pacific pine-emerald -> luminous chartreuse-emerald new spring growth tips (matched to Domoto #139!)
        vec3 matureDark = mix(vec3(0.016, 0.062, 0.016), vec3(0.026, 0.082, 0.019), vSprigHue);
        vec3 sunlitMid  = mix(vec3(0.052, 0.158, 0.028), vec3(0.095, 0.215, 0.034), vSprigHue);
        vec3 freshTip   = mix(vec3(0.145, 0.285, 0.042), vec3(0.215, 0.355, 0.052), vSprigHue);

        vec3 needleCol = mix(matureDark, sunlitMid, smoothstep(0.05, 0.62, freshness));
        needleCol = mix(needleCol, freshTip, smoothstep(0.58, 0.98, freshness));
        // Subtle cool stomatal underside
        float underMask = clamp(1.0 - keelShade * 1.25, 0.0, 1.0);
        needleCol = mix(needleCol, needleCol * vec3(0.74, 0.88, 0.86), underMask * 0.38);
        needleCol *= mix(0.66, 1.12, keelShade);

        // Slender reddish-brown woody rachis twig color
        vec3 stemCol = mix(vec3(0.14, 0.075, 0.042), vec3(0.12, 0.14, 0.052), freshness);
        diffuseColor.rgb = mix(needleCol, stemCol, isWoodStem);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Restrained waxy cuticle needles (~0.48-0.60, NO silvery sky glare!) vs matte woody shoot stem (~0.86)
        roughnessFactor = mix(mix(0.60, 0.46, vNeedleMeta.r), 0.86, vNeedleMeta.b);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // 1. Physically grounded Cycles ambient light + deep interior canopy self-occlusion!
        float ao = clamp(vSprigAO, 0.12, 1.0);
        float aoSq = ao * ao;
        vec3 nightAmb = vec3(0.24, 0.20, 0.15) * (0.48 + 0.52 * ao);
        vec3 dayAmb   = vec3(0.78, 0.86, 0.94) * (0.36 + 0.64 * ao);
        vec3 ambIrrad = mix(nightAmb, dayAmb, uCyclesDay);
        vec3 twiTint  = mix(vec3(1.0), vec3(1.18, 0.88, 0.70), uCyclesTwilight * 0.65);
        ambIrrad = ambIrrad * twiTint + vec3(0.28, 0.38, 0.58) * uCyclesLightning * 0.42;

        // Upper canopy pads receive crisp sky/window bounce; deep interior cavities stay velvety dark!
        float upWrap = 0.55 + 0.45 * clamp(vNeedleWorldNorm.y, -1.0, 1.0);
        reflectedLight.indirectDiffuse = diffuseColor.rgb * ambIrrad * ao * upWrap * 0.95;

        // Lagarde/Frostbite physically based specular occlusion inside dense redwood boughs
        vec3 vDir = normalize(cameraPosition - vNeedleWorldPos);
        float ndotv = clamp(dot(vNeedleWorldNorm, vDir), 0.0, 1.0);
        float specOcc = clamp(pow(ndotv + ao, exp2(-16.0 * roughnessFactor - 1.0)) - 1.0 + ao, 0.0, 1.0);
        reflectedLight.indirectSpecular *= specOcc * mix(0.25, 1.0, ao);
        reflectedLight.directDiffuse *= mix(0.22, 1.0, aoSq);
        reflectedLight.directSpecular *= mix(0.14, 1.0, ao);

        // 2. Spectral Chlorophyll Translucent Subsurface Scattering (backlit emerald-gold glow!)
        if (vNeedleMeta.b < 0.5) {
          vec3 winL  = normalize(vec3(0.12, 0.46, -1.0));
          vec3 lampL = normalize(vec3(-1.02, 1.18, -0.22) - vNeedleWorldPos);
          float backWin  = pow(clamp(dot(vDir, -winL + vNeedleWorldNorm * 0.32), 0.0, 1.0), 2.6);
          float backLamp = pow(clamp(dot(vDir, -lampL + vNeedleWorldNorm * 0.32), 0.0, 1.0), 2.8);
          // Only outer thin needle tips transmit strong chlorophyll green-gold light!
          float thinMask = (0.35 + 0.65 * vNeedleMeta.r) * smoothstep(0.22, 0.88, ao);
          vec3 chloroSpectrum = vec3(0.42, 0.86, 0.14);
          vec3 sssWin  = chloroSpectrum * backWin  * (0.16 + 0.88 * uCyclesDay) * 0.44;
          vec3 sssLamp = chloroSpectrum * vec3(1.18, 0.90, 0.55) * backLamp * mix(0.68, 0.18, uCyclesDay) * 0.38;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (sssWin + sssLamp) * thinMask;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'v9-true3d-redwood-needles-pbr';
  return mat;
}

/**
 * Loads `redwood_sprigs.bin` (exported from Blender with exact branch-tip transforms & canopy AO)
 * and builds the single-draw-call GPU-instanced true-3D solid Coast Redwood foliage canopy!
 */
export async function loadTrue3DRedwoodFoliage(sharedUniforms) {
  const res = await fetch(V4_BASE + 'redwood_sprigs.bin');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading redwood_sprigs.bin`);
  }
  const buf = await res.arrayBuffer();
  const data = new Float32Array(buf);
  const STRIDE = 12; // px, py, pz, qx, qy, qz, qw, sx, sy, sz, ao, hue
  const count = Math.floor(data.length / STRIDE);
  if (count <= 0) return null;

  const geo = createTrue3DRedwoodSprigGeometry();
  const aoArr = new Float32Array(count);
  const hueArr = new Float32Array(count);
  geo.setAttribute('aSprigAO', new THREE.InstancedBufferAttribute(aoArr, 1));
  geo.setAttribute('aSprigHue', new THREE.InstancedBufferAttribute(hueArr, 1));

  const mat = createTrue3DNeedleMaterial(sharedUniforms);
  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.name = 'Redwood_True3DNeedles_Instanced';
  inst.castShadow = true;
  inst.receiveShadow = true;
  inst.frustumCulled = false;

  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  for (let i = 0; i < count; i++) {
    const o = i * STRIDE;
    dummyPos.set(data[o], data[o + 1], data[o + 2]);
    dummyQuat.set(data[o + 3], data[o + 4], data[o + 5], data[o + 6]).normalize();
    dummyScale.set(data[o + 7], data[o + 8], data[o + 9]);
    mat4.compose(dummyPos, dummyQuat, dummyScale);
    inst.setMatrixAt(i, mat4);
    aoArr[i] = data[o + 10];
    hueArr[i] = data[o + 11];
  }
  inst.instanceMatrix.needsUpdate = true;
  geo.attributes.aSprigAO.needsUpdate = true;
  geo.attributes.aSprigHue.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}
